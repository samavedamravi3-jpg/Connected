-- A block ends contact: no new messages in an already accepted chat (either direction) and no accepting a pending
-- request across a block. Declining and cancelling still work. History stays readable by its two participants.
create or replace function public.requests_before_update()
returns trigger
language plpgsql
set search_path = '' -- pinned live by migration 20261126223554
as $$
begin
  if new.from_user <> old.from_user or new.to_user <> old.to_user or new.message <> old.message or new.created_at <> old.created_at then
    raise exception 'Only the status of a request can change';
  end if;
  if new.status = old.status then
    return new;
  end if;
  if new.status in ('accepted', 'declined') and not (old.status = 'requested' and auth.uid() = old.to_user) then
    raise exception 'Only the recipient can accept or decline a pending request';
  end if;
  if new.status = 'accepted' and not (public.is_real_member(old.from_user) and public.is_real_member(old.to_user)) then
    raise exception 'id_required' using errcode = '42501';
  end if;
  if new.status = 'accepted' and public.is_blocked(old.from_user, old.to_user) then
    raise exception 'blocked' using errcode = '42501';
  end if;
  if new.status = 'cancelled' and not (old.status in ('requested', 'accepted') and auth.uid() in (old.from_user, old.to_user)) then
    raise exception 'This request can no longer be cancelled';
  end if;
  if new.status = 'requested' then
    raise exception 'A request cannot go back to pending';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop policy if exists "messages: send when accepted" on public.messages;
create policy "messages: send when accepted" on public.messages
  for insert to authenticated
  with check (
    sender = (select auth.uid())
    and exists (
      select 1 from public.connection_requests r
      where r.id = request_id and r.status = 'accepted' and (select auth.uid()) in (r.from_user, r.to_user)
        and public.is_real_member(r.from_user) and public.is_real_member(r.to_user)
        and not public.is_blocked(r.from_user, r.to_user) -- a block ends contact, even in a chat accepted earlier
    )
  );
