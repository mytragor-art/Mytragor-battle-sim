begin;

-- Deliberately fail on name collisions: inspect the target before applying.
create table public.mytragor_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nickname text not null default '' check (char_length(nickname) <= 18),
  avatar text not null default '' check (char_length(avatar) <= 120),
  version integer not null default 1,
  updated_at timestamptz not null default now()
);

create table public.mytragor_decks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null check (
    jsonb_typeof(payload) = 'object'
    and jsonb_typeof(payload->'cards') = 'array'
    and payload ? 'cards'
    and octet_length(payload::text) <= 262144
  ),
  import_key text check (char_length(import_key) <= 100),
  version integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, import_key)
);

create index mytragor_decks_owner on public.mytragor_decks(user_id);

create function public.mytragor_guard_update()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id then
    raise exception 'Record owner cannot change' using errcode = '42501';
  end if;
  if tg_table_name = 'mytragor_decks' then
    if new.id is distinct from old.id
       or new.import_key is distinct from old.import_key
       or new.created_at is distinct from old.created_at then
      raise exception 'Record identity cannot change' using errcode = '42501';
    end if;
  end if;
  new.version := old.version + 1;
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create trigger mytragor_profile_update before update on public.mytragor_profiles
for each row execute function public.mytragor_guard_update();
create trigger mytragor_deck_update before update on public.mytragor_decks
for each row execute function public.mytragor_guard_update();

alter table public.mytragor_profiles enable row level security;
alter table public.mytragor_decks enable row level security;

revoke all on public.mytragor_profiles, public.mytragor_decks from public, anon, authenticated;
grant select, insert, delete on public.mytragor_decks to authenticated;
grant update (payload) on public.mytragor_decks to authenticated;
grant select, insert on public.mytragor_profiles to authenticated;
grant update (nickname, avatar) on public.mytragor_profiles to authenticated;
revoke all on function public.mytragor_guard_update() from public, anon, authenticated;

create policy profile_read on public.mytragor_profiles for select to authenticated
using ((select auth.uid()) = user_id);
create policy profile_create on public.mytragor_profiles for insert to authenticated
with check ((select auth.uid()) = user_id);
create policy profile_edit on public.mytragor_profiles for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy deck_read on public.mytragor_decks for select to authenticated
using ((select auth.uid()) = user_id);
create policy deck_create on public.mytragor_decks for insert to authenticated
with check ((select auth.uid()) = user_id);
create policy deck_edit on public.mytragor_decks for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy deck_delete on public.mytragor_decks for delete to authenticated
using ((select auth.uid()) = user_id);

commit;
