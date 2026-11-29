create table public.consents (
 user_id uuid primary key references auth.users(id) on delete cascade,
 terms_version text not null,
 privacy_version text not null,
 adult_confirmed boolean not null default false,
 accepted_at timestamptz not null default now()
);
alter table public.consents enable row level security;
revoke all on public.consents from anon, authenticated;
create policy consents_read_own on public.consents for select to authenticated using (user_id = auth.uid());
grant select on public.consents to authenticated;
