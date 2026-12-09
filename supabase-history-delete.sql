begin;

create or replace function public.save_chat_turn(p_conversation_id uuid,
  p_message_id uuid,
  p_title text,
  p_user_content text,
  p_assistant_content text
)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  db_conversation_id public.conversations.id%type;
  next_position bigint;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_conversation_id::text, 0)
  );

  select id into db_conversation_id
  from public.conversations where chat_key = p_conversation_id;

  if not found then
    if p_title is null then
      raise no_data_found using message = 'Conversation no longer exists';
    end if;

    insert into public.conversations (chat_key, created_at, title)
    values (p_conversation_id, now(), p_title)
    returning id into db_conversation_id;
  end if;

  if exists (
    select 1 from public.messages
    where conversation_id = db_conversation_id and turn_key = p_message_id
  ) then
    return false;
  end if;

  select coalesce(max(position), 0) + 1 into next_position
  from public.messages where conversation_id = db_conversation_id;

  insert into public.messages (conversation_id, position, role, content, created_at, turn_key)
  values
    (db_conversation_id, next_position, 'user', p_user_content, now(), p_message_id),
    (db_conversation_id, next_position + 1, 'assistant', p_assistant_content, now(), null);

  return true;
end;
$$;

create or replace function public.delete_chat_conversation(p_conversation_id uuid)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  db_conversation_id public.conversations.id%type;
begin
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_conversation_id::text, 0)
  );

  select id into db_conversation_id
  from public.conversations where chat_key = p_conversation_id;

  if not found then
    return false;
  end if;

  delete from public.messages where conversation_id = db_conversation_id;
  delete from public.conversations where id = db_conversation_id;
  return true;
end;
$$;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;

revoke all on table public.conversations, public.messages from public, anon, authenticated;
grant select, insert, delete on table public.conversations, public.messages to service_role;

revoke all on function public.save_chat_turn(uuid, uuid, text, text, text) from public, anon, authenticated;
revoke all on function public.delete_chat_conversation(uuid) from public, anon, authenticated;
grant execute on function public.save_chat_turn(uuid, uuid, text, text, text) to service_role;
grant execute on function public.delete_chat_conversation(uuid) to service_role;

notify pgrst, 'reload schema';

commit;
