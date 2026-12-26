begin;

-- Dotychczasowe dokumenty, fragmenty i profil zachowują dane bez właściciela.
-- Domyślne auth.uid() dotyczy tylko nowych wierszy.
alter table public.documents add column if not exists user_id uuid;
alter table public.chunks add column if not exists user_id uuid;
alter table public.knowledge_upload_chunks add column if not exists user_id uuid;

alter table public.documents
  alter column user_id set default auth.uid(),
  add constraint documents_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade,
  add constraint documents_id_user_id_key unique (id, user_id);
alter table public.chunks
  alter column user_id set default auth.uid(),
  add constraint chunks_user_id_fkey foreign key (user_id) references auth.users (id) on delete cascade,
  add constraint chunks_document_owner_fkey
    foreign key (document_id, user_id) references public.documents (id, user_id) on delete cascade;
alter table public.knowledge_upload_chunks
  alter column user_id set default auth.uid(),
  add constraint knowledge_upload_chunks_user_id_fkey
    foreign key (user_id) references auth.users (id) on delete cascade;

create index if not exists documents_user_title_idx on public.documents (user_id, title);
create index if not exists chunks_user_document_idx on public.chunks (user_id, document_id);
create index if not exists knowledge_upload_chunks_user_created_idx
  on public.knowledge_upload_chunks (user_id, created_at);

alter table public.documents enable row level security;
alter table public.chunks enable row level security;
alter table public.knowledge_upload_chunks enable row level security;

drop policy if exists documents_own_rows on public.documents;
create policy documents_own_rows on public.documents for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists chunks_own_rows on public.chunks;
create policy chunks_own_rows on public.chunks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists knowledge_upload_chunks_own_rows on public.knowledge_upload_chunks;
create policy knowledge_upload_chunks_own_rows on public.knowledge_upload_chunks for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

revoke all on table public.documents, public.chunks, public.knowledge_upload_chunks
  from public, anon, service_role;
grant select, insert, update, delete on table public.documents, public.chunks to authenticated;
grant select, insert, delete on table public.knowledge_upload_chunks to authenticated;

create or replace function public.match_chunks(query_embedding extensions.vector, match_count integer default 3)
returns table (id bigint, document_id bigint, title text, content text, similarity double precision)
language sql
stable
security invoker
set search_path = ''
as $$
  select c.id, c.document_id, d.title, c.content,
         1 - (c.embedding operator(extensions.<=>) query_embedding) as similarity
  from public.chunks c
  join public.documents d on d.id = c.document_id and d.user_id = c.user_id
  where c.user_id = (select auth.uid())
  order by c.embedding operator(extensions.<=>) query_embedding
  limit match_count
$$;

alter function public.commit_knowledge_upload(uuid, text, text[], integer) security invoker;
alter function public.delete_knowledge_document(text) security invoker;
revoke all on function public.match_chunks(extensions.vector, integer),
  public.commit_knowledge_upload(uuid, text, text[], integer), public.delete_knowledge_document(text)
  from public, anon, service_role;
grant execute on function public.match_chunks(extensions.vector, integer),
  public.commit_knowledge_upload(uuid, text, text[], integer), public.delete_knowledge_document(text)
  to authenticated;

-- Zostaje unikalny user_id. Stary indeks blokował drugi wiersz w całej tabeli.
drop index if exists public.user_profiles_single_owner_idx;

notify pgrst, 'reload schema';
commit;
