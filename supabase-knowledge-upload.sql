begin;

create table if not exists public.knowledge_upload_chunks (
  upload_id uuid not null,
  chunk_index integer not null check (chunk_index >= 0),
  content text not null,
  embedding extensions.vector(1536) not null,
  created_at timestamptz not null default now(),
  primary key (upload_id, chunk_index)
);

alter table public.knowledge_upload_chunks enable row level security;
revoke all on table public.knowledge_upload_chunks from public, anon, authenticated;
grant select, insert, delete on table public.knowledge_upload_chunks to service_role;

create or replace function public.commit_knowledge_upload(
  p_upload_id uuid, p_title text, p_expected_ids text[], p_chunk_count integer
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  current_ids bigint[];
  expected_ids bigint[] := coalesce(p_expected_ids, array[]::text[])::bigint[];
  new_id public.documents.id%type;
  inserted_count integer;
begin
  if p_title is null or btrim(p_title) = '' or p_chunk_count is null or p_chunk_count < 1 then
    raise invalid_parameter_value using message = 'Missing document title or chunks';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('knowledge:' || p_title, 0));
  -- Porównujemy cały zestaw wersji, który użytkownik zobaczył przy potwierdzaniu.
  select coalesce(array_agg(id), array[]::bigint[]) into current_ids
  from public.documents where title = p_title;

  if not (current_ids @> expected_ids and current_ids <@ expected_ids) then
    return false;
  end if;

  delete from public.chunks where document_id = any(current_ids);
  delete from public.documents where id = any(current_ids);

  insert into public.documents (title) values (p_title) returning id into new_id;
  insert into public.chunks (document_id, chunk_index, content, embedding)
    select new_id, chunk_index, content, embedding
    from public.knowledge_upload_chunks where upload_id = p_upload_id;
  get diagnostics inserted_count = row_count;

  if inserted_count <> p_chunk_count then
    raise check_violation using message = 'Incomplete document';
  end if;

  delete from public.knowledge_upload_chunks
    where upload_id = p_upload_id or created_at < now() - interval '1 day';
  return true;
end;
$$;

create or replace function public.delete_knowledge_document(p_id text)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  target_id bigint := p_id::bigint;
  document_title text;
begin
  select title into document_title from public.documents where id = target_id;
  if not found then return false; end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('knowledge:' || document_title, 0));
  delete from public.chunks as c where c.document_id = target_id;
  delete from public.documents where id = target_id;
  return found;
end;
$$;

revoke all on function public.commit_knowledge_upload(uuid, text, text[], integer) from public, anon, authenticated;
revoke all on function public.delete_knowledge_document(text) from public, anon, authenticated;
grant execute on function public.commit_knowledge_upload(uuid, text, text[], integer) to service_role;
grant execute on function public.delete_knowledge_document(text) to service_role;

notify pgrst, 'reload schema';
commit;
