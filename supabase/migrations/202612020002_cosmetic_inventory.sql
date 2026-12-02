begin;

create table public.mytragor_cosmetics (
  id text primary key check (char_length(id) between 1 and 120),
  category text not null check (category ~ '^[a-z][a-z0-9_-]{0,39}$'),
  free_for_all boolean not null default false,
  enabled boolean not null default true
);

create table public.mytragor_cosmetic_ownership (
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id text not null references public.mytragor_cosmetics(id),
  granted_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

insert into public.mytragor_cosmetics (id, category, free_for_all) values
  ('chosen:valbrak', 'icon', true),
  ('chosen:katsu', 'icon', true),
  ('chosen:leafae', 'icon', true),
  ('chosen:ademais', 'icon', true),
  ('filiacao:arcana', 'icon', true),
  ('filiacao:marcial', 'icon', true),
  ('filiacao:religioso', 'icon', true),
  ('filiacao:sombras', 'icon', true),
  ('no-playmat', 'playmat', true),
  ('mytragor-classic', 'playmat', true),
  ('playmat-executor', 'playmat', true),
  ('playmat-leao-rei-sagrado', 'playmat', true),
  ('playmat-livro-arcano', 'playmat', true),
  ('playmat-sede-de-vinganca', 'playmat', true),
  ('no-sleeve', 'sleeve', true),
  ('sleeve-arcano', 'sleeve', true),
  ('sleeve-marcial', 'sleeve', true),
  ('sleeve-religioso', 'sleeve', true),
  ('sleeve-sombras', 'sleeve', true);

alter table public.mytragor_cosmetics enable row level security;
alter table public.mytragor_cosmetic_ownership enable row level security;
revoke all on public.mytragor_cosmetics, public.mytragor_cosmetic_ownership from public, anon, authenticated;
grant select on public.mytragor_cosmetics to anon, authenticated;
grant select on public.mytragor_cosmetic_ownership to authenticated;

create policy cosmetics_catalog_read on public.mytragor_cosmetics
for select to anon, authenticated using (enabled);
create policy cosmetics_ownership_read on public.mytragor_cosmetic_ownership
for select to authenticated using ((select auth.uid()) = user_id);

-- No owner argument: even a direct RPC call can only resolve the caller's items.
create function public.mytragor_inventory()
returns table (item_id text, category text, free_for_all boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.category, c.free_for_all
  from public.mytragor_cosmetics c
  where c.enabled and (
    c.free_for_all or exists (
      select 1 from public.mytragor_cosmetic_ownership o
      where o.item_id = c.id and o.user_id = (select auth.uid())
    )
  )
  order by c.category, c.id;
$$;
revoke all on function public.mytragor_inventory() from public, anon, authenticated;
grant execute on function public.mytragor_inventory() to anon, authenticated;

create function public.mytragor_require_cosmetic(owner_id uuid, item_category text, item text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if item is null or item = '' then return; end if;
  if not exists (
    select 1 from public.mytragor_cosmetics c
    where c.id = item and c.category = item_category and c.enabled
      and (c.free_for_all or exists (
        select 1 from public.mytragor_cosmetic_ownership o
        where o.item_id = c.id and o.user_id = owner_id
      ))
  ) then
    raise exception 'Cosmetico indisponivel para esta conta: %', item using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.mytragor_require_cosmetic(uuid, text, text) from public, anon, authenticated;

create function public.mytragor_validate_cosmetics()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  slot text;
  chosen jsonb;
begin
  if tg_table_name = 'mytragor_profiles' then
    if tg_op = 'UPDATE' then
      if new.avatar is not distinct from old.avatar then return new; end if;
    end if;
    perform public.mytragor_require_cosmetic(new.user_id, 'icon', new.avatar);
  else
    if new.payload ? 'accessories' and new.payload->'accessories' <> 'null'::jsonb
       and jsonb_typeof(new.payload->'accessories') <> 'object' then
      raise exception 'Acessorios invalidos' using errcode = '22023';
    end if;
    foreach slot in array array['playmat', 'sleeve'] loop
      chosen := new.payload->'accessories'->slot;
      if chosen is not null and chosen <> 'null'::jsonb and jsonb_typeof(chosen) <> 'string' then
        raise exception 'Acessorio invalido: %', slot using errcode = '22023';
      end if;
      perform public.mytragor_require_cosmetic(new.user_id, slot, new.payload->'accessories'->>slot);
      chosen := new.payload->(slot || 'Id');
      if chosen is not null and chosen <> 'null'::jsonb and jsonb_typeof(chosen) <> 'string' then
        raise exception 'Acessorio invalido: %', slot using errcode = '22023';
      end if;
      perform public.mytragor_require_cosmetic(new.user_id, slot, new.payload->>(slot || 'Id'));
    end loop;
  end if;
  return new;
end;
$$;
revoke all on function public.mytragor_validate_cosmetics() from public, anon, authenticated;

create trigger mytragor_profile_cosmetics before insert or update of avatar on public.mytragor_profiles
for each row execute function public.mytragor_validate_cosmetics();
create trigger mytragor_deck_cosmetics before insert or update of payload on public.mytragor_decks
for each row execute function public.mytragor_validate_cosmetics();

create function public.mytragor_ownership_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id
     or new.item_id is distinct from old.item_id
     or new.granted_at is distinct from old.granted_at then
    raise exception 'A concessao nao pode mudar de proprietario ou identidade' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.mytragor_ownership_immutable() from public, anon, authenticated;
create trigger mytragor_ownership_update before update on public.mytragor_cosmetic_ownership
for each row execute function public.mytragor_ownership_immutable();

commit;
