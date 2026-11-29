create or replace function public.record_consent(p_terms text, p_privacy text, p_adult boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if p_adult is not true then raise exception 'adult confirmation required'; end if;
  if pg_catalog.length(coalesce(p_terms, '')) not between 1 and 32 or pg_catalog.length(coalesce(p_privacy, '')) not between 1 and 32 then raise exception 'bad version'; end if;
  insert into public.consents (user_id, terms_version, privacy_version, adult_confirmed, accepted_at)
  values (auth.uid(), p_terms, p_privacy, true, pg_catalog.now())
  on conflict (user_id) do update set terms_version = excluded.terms_version, privacy_version = excluded.privacy_version, adult_confirmed = true, accepted_at = pg_catalog.now();
end $$;
revoke all on function public.record_consent(text, text, boolean) from public, anon;
grant execute on function public.record_consent(text, text, boolean) to authenticated;
