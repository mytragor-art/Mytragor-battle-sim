begin;

create table public.mytragor_feature_releases (
  id text primary key check (id ~ '^[a-z][a-z0-9_]{0,79}$'),
  name text not null check (char_length(name) between 1 and 160),
  starts_at timestamptz not null,
  control text not null default 'scheduled'
    check (control in ('scheduled', 'forced_off', 'forced_on')),
  updated_at timestamptz not null default clock_timestamp()
);

create table public.mytragor_feature_early_access (
  feature_id text not null references public.mytragor_feature_releases(id),
  user_id uuid not null references auth.users(id) on delete cascade,
  granted_at timestamptz not null default clock_timestamp(),
  primary key (feature_id, user_id)
);

alter table public.mytragor_feature_releases enable row level security;
alter table public.mytragor_feature_early_access enable row level security;
revoke all on public.mytragor_feature_releases, public.mytragor_feature_early_access
  from public, anon, authenticated;
grant select, insert, update, delete on public.mytragor_feature_releases,
  public.mytragor_feature_early_access to service_role;

create function public.mytragor_release_updated()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id then
    raise exception 'O identificador do lancamento nao pode mudar' using errcode = '42501';
  end if;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;
revoke all on function public.mytragor_release_updated() from public, anon, authenticated;
create trigger mytragor_release_update before update on public.mytragor_feature_releases
for each row execute function public.mytragor_release_updated();

-- Only the database supplies checked_at in public entry points.
create function public.mytragor_release_open(control text, starts_at timestamptz, checked_at timestamptz)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(control = 'forced_on' or (control = 'scheduled' and checked_at >= starts_at), false);
$$;
revoke all on function public.mytragor_release_open(text, timestamptz, timestamptz)
  from public, anon, authenticated;

create function public.mytragor_feature_allowed(feature text, subject uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select public.mytragor_release_open(r.control, r.starts_at, statement_timestamp())
      or (r.control = 'scheduled' and exists (
        select 1 from public.mytragor_feature_early_access a
        where a.feature_id = r.id and a.user_id = subject
      ))
    from public.mytragor_feature_releases r where r.id = feature
  ), false);
$$;
revoke all on function public.mytragor_feature_allowed(text, uuid)
  from public, anon, authenticated;

create function public.mytragor_feature_available(feature text)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.mytragor_feature_allowed(feature, (select auth.uid()));
$$;
revoke all on function public.mytragor_feature_available(text) from public, anon, authenticated;
grant execute on function public.mytragor_feature_available(text) to anon, authenticated;

create function public.mytragor_feature_status(p_feature_id text)
returns table (feature_id text, name text, starts_at timestamptz, public_enabled boolean, enabled boolean)
language sql stable security definer set search_path = '' as $$
  select r.id, r.name, r.starts_at,
    public.mytragor_release_open(r.control, r.starts_at, statement_timestamp()),
    public.mytragor_feature_allowed(r.id, (select auth.uid()))
  from public.mytragor_feature_releases r where r.id = p_feature_id;
$$;
revoke all on function public.mytragor_feature_status(text) from public, anon, authenticated;
grant execute on function public.mytragor_feature_status(text) to anon, authenticated;

insert into public.mytragor_feature_releases(id, name, starts_at, control)
values ('accounts_and_decks', 'Login, perfil e baralhos na nuvem', '2026-12-20T13:00:00Z', 'scheduled')
on conflict (id) do nothing;

-- Restrictive policies are ANDed with the existing owner policies, never ORed.
create policy profile_release on public.mytragor_profiles as restrictive
for all to authenticated
using ((select public.mytragor_feature_available('accounts_and_decks')))
with check ((select public.mytragor_feature_available('accounts_and_decks')));
create policy deck_release on public.mytragor_decks as restrictive
for all to authenticated
using ((select public.mytragor_feature_available('accounts_and_decks')))
with check ((select public.mytragor_feature_available('accounts_and_decks')));
create policy ownership_release on public.mytragor_cosmetic_ownership as restrictive
for select to authenticated
using ((select public.mytragor_feature_available('accounts_and_decks')));

create or replace function public.mytragor_inventory()
returns table (item_id text, category text, free_for_all boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.category, c.free_for_all
  from public.mytragor_cosmetics c
  where c.enabled and (
    c.free_for_all or (public.mytragor_feature_available('accounts_and_decks') and exists (
      select 1 from public.mytragor_cosmetic_ownership o
      where o.item_id = c.id and o.user_id = (select auth.uid())
    ))
  )
  order by c.category, c.id;
$$;

-- These hooks must ALSO be enabled in Authentication > Hooks. RLS alone is insufficient.
create function public.mytragor_before_user_created(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if public.mytragor_feature_allowed('accounts_and_decks', null) then return '{}'::jsonb; end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Cadastro ainda nao liberado.'));
end;
$$;

create function public.mytragor_custom_access_token(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if public.mytragor_feature_allowed('accounts_and_decks', (event->>'user_id')::uuid) then
    return jsonb_build_object('claims', event->'claims');
  end if;
  return jsonb_build_object('error', jsonb_build_object(
    'http_code', 403, 'message', 'Login e renovacao de sessao ainda nao liberados.'));
end;
$$;
revoke all on function public.mytragor_before_user_created(jsonb),
  public.mytragor_custom_access_token(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.mytragor_before_user_created(jsonb),
  public.mytragor_custom_access_token(jsonb) to supabase_auth_admin;

commit;
