-- =====================================================================
-- Koliko prostora za screenshotove troši prijavljeni korisnik (u bajtovima)
-- Pokreni u Supabase: SQL Editor -> New query -> Run
-- =====================================================================
create or replace function public.storage_usage()
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum((o.metadata ->> 'size')::bigint), 0)
  from storage.objects o
  where o.bucket_id = 'screenshots'
    and (storage.foldername(o.name))[1] = (select auth.uid())::text;
$$;

revoke all on function public.storage_usage() from public, anon;
grant execute on function public.storage_usage() to authenticated;
