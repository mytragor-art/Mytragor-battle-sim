begin;

create table public.mytragor_stats_catalog (
  id text primary key check (id ~ '^c_[a-z0-9]+$'),
  name text not null check (char_length(name) between 1 and 200),
  kind text not null,
  aliases text[] not null
);
create index mytragor_stats_catalog_aliases on public.mytragor_stats_catalog using gin (aliases);

create table public.mytragor_stats_matches (
  id uuid primary key,
  mode text not null check (mode in ('pvp', 'solo')),
  started_at timestamptz not null,
  ended_at timestamptz,
  status text not null check (status in ('active', 'completed', 'abandoned')),
  winner text check (winner in ('p1', 'p2', 'draw')),
  reason text check (char_length(reason) between 1 and 80),
  turns integer not null check (turns between 0 and 1000000),
  p1 jsonb not null check (jsonb_typeof(p1) = 'object'),
  p2 jsonb not null check (jsonb_typeof(p2) = 'object'),
  received_at timestamptz not null default clock_timestamp(),
  check (ended_at is null or ended_at >= started_at),
  check (
    (status = 'active' and ended_at is null and winner is null and reason is null)
    or (status = 'completed' and ended_at is not null and winner is not null and reason is not null)
    or (status = 'abandoned' and ended_at is not null and winner is null and reason is not null)
  )
);
create index mytragor_stats_matches_date on public.mytragor_stats_matches (started_at, mode);
alter table public.mytragor_stats_catalog enable row level security;
alter table public.mytragor_stats_matches enable row level security;
revoke all on public.mytragor_stats_catalog, public.mytragor_stats_matches from public, anon, authenticated, service_role;
grant select on public.mytragor_stats_catalog, public.mytragor_stats_matches to service_role;
grant select on public.mytragor_decks to service_role;

create function public.mytragor_stats_normalize(value text)
returns text language sql immutable strict set search_path = '' as $$
  select regexp_replace(lower(normalize(value, NFD)), '[^a-z0-9]', '', 'g');
$$;
revoke all on function public.mytragor_stats_normalize(text) from public, anon, authenticated;
grant execute on function public.mytragor_stats_normalize(text) to service_role;

create function public.mytragor_stats_sync_catalog(p_catalog jsonb)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_catalog) is distinct from 'array' or jsonb_array_length(p_catalog) not between 1 and 5000 then
    raise exception 'Invalid statistics catalog' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_catalog) c
    where jsonb_typeof(c->'id') is distinct from 'string'
      or jsonb_typeof(c->'name') is distinct from 'string'
      or jsonb_typeof(c->'kind') is distinct from 'string'
      or jsonb_typeof(c->'aliases') is distinct from 'array'
  ) then raise exception 'Invalid catalog entry' using errcode = '22023'; end if;
  insert into public.mytragor_stats_catalog(id, name, kind, aliases)
  select c->>'id', c->>'name', c->>'kind', array(select jsonb_array_elements_text(c->'aliases'))
  from jsonb_array_elements(p_catalog) c
  on conflict (id) do update set name = excluded.name, kind = excluded.kind, aliases = excluded.aliases;
  update public.mytragor_stats_catalog set aliases='{}'
  where id not in (select c->>'id' from jsonb_array_elements(p_catalog) c);
end;
$$;

create function public.mytragor_stats_validate_player(player jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare card jsonb;
begin
  if jsonb_typeof(player) is distinct from 'object'
    or jsonb_typeof(player->'leader_id') is distinct from 'string'
    or (player->>'leader_id') !~ '^c_[a-z0-9]+$'
    or jsonb_typeof(player->'leader_name') is distinct from 'string'
    or char_length(player->>'leader_name') not between 1 and 200
    or jsonb_typeof(player->'cards') is distinct from 'array'
    or jsonb_array_length(player->'cards') > 256
    or exists (select 1 from jsonb_object_keys(player) k where k not in ('leader_id','leader_name','cards'))
  then raise exception 'Invalid statistics participant' using errcode = '22023'; end if;
  for card in select * from jsonb_array_elements(player->'cards') loop
    if jsonb_typeof(card) is distinct from 'object'
      or jsonb_typeof(card->'id') is distinct from 'string'
      or (card->>'id') !~ '^c_[a-z0-9]+$'
      or jsonb_typeof(card->'name') is distinct from 'string'
      or char_length(card->>'name') not between 1 and 200
      or coalesce(card->>'copies','') !~ '^[0-9]+$'
      or coalesce(card->>'plays','') !~ '^[0-9]+$'
      or jsonb_typeof(card->'copies') is distinct from 'number'
      or jsonb_typeof(card->'plays') is distinct from 'number'
      or (card->>'copies')::numeric > 100 or (card->>'plays')::numeric > 1000000
      or exists (select 1 from jsonb_object_keys(card) k where k not in ('id','name','copies','plays'))
    then raise exception 'Invalid statistics card' using errcode = '22023'; end if;
  end loop;
  if (select coalesce(sum((c->>'copies')::int),0) from jsonb_array_elements(player->'cards') c) > 100
    or (select count(*) <> count(distinct c->>'id') from jsonb_array_elements(player->'cards') c)
  then raise exception 'Invalid statistics deck' using errcode = '22023'; end if;
end;
$$;

create function public.mytragor_stats_deck_identity(player jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('leader', player->>'leader_id', 'cards', coalesce((
    select jsonb_agg(jsonb_build_object('id',c->>'id','copies',c->'copies') order by c->>'id')
    from jsonb_array_elements(player->'cards') c where (c->>'copies')::int > 0
  ),'[]'::jsonb));
$$;

create function public.mytragor_stats_record(p_match jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  incoming public.mytragor_stats_matches;
  saved public.mytragor_stats_matches;
begin
  if jsonb_typeof(p_match) is distinct from 'object'
    or exists (select 1 from jsonb_object_keys(p_match) k where k not in
      ('id','mode','started_at','ended_at','status','winner','reason','turns','p1','p2'))
  then raise exception 'Invalid match document' using errcode = '22023'; end if;
  perform public.mytragor_stats_validate_player(p_match->'p1');
  perform public.mytragor_stats_validate_player(p_match->'p2');
  select * into incoming from jsonb_populate_record(null::public.mytragor_stats_matches, p_match);
  if incoming.started_at > clock_timestamp() + interval '5 minutes'
    or incoming.ended_at > clock_timestamp() + interval '5 minutes' then
    raise exception 'Match timestamp is in the future' using errcode = '22023';
  end if;
  insert into public.mytragor_stats_matches(id,mode,started_at,ended_at,status,winner,reason,turns,p1,p2)
  values (incoming.id,incoming.mode,incoming.started_at,incoming.ended_at,incoming.status,
    incoming.winner,incoming.reason,incoming.turns,incoming.p1,incoming.p2)
  on conflict (id) do nothing;
  select * into saved from public.mytragor_stats_matches where id = incoming.id for update;
  if saved.mode <> incoming.mode or saved.started_at <> incoming.started_at
    or public.mytragor_stats_deck_identity(saved.p1) <> public.mytragor_stats_deck_identity(incoming.p1)
    or public.mytragor_stats_deck_identity(saved.p2) <> public.mytragor_stats_deck_identity(incoming.p2) then
    raise exception 'Match identity cannot change' using errcode = '23505';
  end if;
  if saved.status <> 'active' then
    if incoming.status = 'active' then return; end if;
    if (to_jsonb(saved) - 'received_at') = (to_jsonb(incoming) - 'received_at') then return; end if;
    raise exception 'Match result already finalized' using errcode = '23505';
  end if;
  update public.mytragor_stats_matches set ended_at=incoming.ended_at,status=incoming.status,
    winner=incoming.winner,reason=incoming.reason,turns=incoming.turns,p1=incoming.p1,p2=incoming.p2
  where id=incoming.id;
end;
$$;

revoke all on function public.mytragor_stats_sync_catalog(jsonb), public.mytragor_stats_record(jsonb),
  public.mytragor_stats_validate_player(jsonb), public.mytragor_stats_deck_identity(jsonb)
  from public, anon, authenticated;
grant execute on function public.mytragor_stats_sync_catalog(jsonb), public.mytragor_stats_record(jsonb)
  to service_role;

create view public.mytragor_admin_match_seats with (security_invoker = true) as
select m.id as match_id, m.started_at, m.ended_at, m.status, m.reason, m.turns,
  case when m.mode='solo' and s.slot='p2' then 'ai' else m.mode end as mode,
  s.slot, s.player->>'leader_id' as leader_id, s.player->>'leader_name' as leader_name,
  s.player->'cards' as cards,
  case when m.status <> 'completed' then null
    when m.winner='draw' then 'draw'
    when m.winner=s.slot then 'win' else 'loss' end as result
from public.mytragor_stats_matches m
cross join lateral (values ('p1',m.p1),('p2',m.p2)) s(slot,player);

create view public.mytragor_admin_match_cards with (security_invoker = true) as
select s.match_id,s.started_at,s.ended_at,s.mode,s.status,s.reason,s.slot,s.leader_id,s.result,
  c->>'id' as card_id,c->>'name' as card_name,
  (c->>'copies')::int as copies,(c->>'plays')::int as plays
from public.mytragor_admin_match_seats s cross join lateral jsonb_array_elements(s.cards) c;

create view public.mytragor_admin_card_performance with (security_invoker = true) as
select mode,card_id,min(card_name) as card_name,
  count(*) filter (where copies>0) as deck_participations,
  sum(copies) as copies,sum(plays) as resolved_plays,
  count(*) filter (where copies>0 and result is not null) as completed_decks,
  count(*) filter (where copies>0 and result='win') as wins,
  count(*) filter (where copies>0 and result='loss') as losses,
  count(*) filter (where copies>0 and result='draw') as draws,
  round(100.0 * count(*) filter (where copies>0 and result='win')
    / nullif(count(*) filter (where copies>0 and result is not null),0),2) as win_rate
from public.mytragor_admin_match_cards group by mode,card_id;

create view public.mytragor_admin_leader_performance with (security_invoker = true) as
select mode,leader_id,min(leader_name) as leader_name,count(*) as deck_participations,
  count(result) as completed_decks,
  count(*) filter (where result='win') as wins,
  count(*) filter (where result='loss') as losses,
  count(*) filter (where result='draw') as draws,
  round(100.0 * count(*) filter (where result='win') / nullif(count(result),0),2) as win_rate
from public.mytragor_admin_match_seats group by mode,leader_id;

create view public.mytragor_admin_saved_card_usage with (security_invoker = true) as
with expanded as (
  select d.id as deck_id,d.user_id,
    case jsonb_typeof(raw)
      when 'string' then raw #>> '{}'
      when 'object' then coalesce(raw->>'name',raw->>'id',raw->>'cardId',raw::text)
      else raw::text end as card
  from public.mytragor_decks d cross join lateral jsonb_array_elements(d.payload->'cards') raw
), resolved as (
  select e.*,c.id as canonical_id,c.name as canonical_name,
    coalesce(c.id,'unknown:'||public.mytragor_stats_normalize(e.card)) as group_id
  from expanded e left join public.mytragor_stats_catalog c
    on c.aliases @> array[public.mytragor_stats_normalize(e.card)]
)
select group_id as card_id,
  coalesce(min(canonical_name),min(card)) as card_name, bool_or(canonical_id is not null) as recognized,
  count(distinct deck_id) as saved_decks,count(distinct user_id) as accounts,sum(1) as copies
from resolved group by group_id;

revoke all on public.mytragor_admin_match_seats, public.mytragor_admin_match_cards,
  public.mytragor_admin_card_performance, public.mytragor_admin_leader_performance,
  public.mytragor_admin_saved_card_usage from public, anon, authenticated;
grant select on public.mytragor_admin_match_seats, public.mytragor_admin_match_cards,
  public.mytragor_admin_card_performance, public.mytragor_admin_leader_performance,
  public.mytragor_admin_saved_card_usage to service_role;

create function public.mytragor_public_usage_stats(p_mode text default 'all', p_days int default 30)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare output jsonb;
begin
  if p_mode not in ('all','pvp','solo','ai') or p_mode is null
    or p_days not in (7,30,90) or p_days is null then
    raise exception 'Invalid statistics filters' using errcode = '22023';
  end if;
  with seats as (
    select * from public.mytragor_admin_match_seats
    where (p_mode='all' or mode=p_mode)
      and started_at >= ((statement_timestamp() at time zone 'UTC')::date - (p_days-1))::timestamp at time zone 'UTC'
      and started_at < ((statement_timestamp() at time zone 'UTC')::date + 1)::timestamp at time zone 'UTC'
  ), leaders as (
    select leader_id,min(leader_name) as name,count(*) as uses from seats group by leader_id
  ), cards as (
    select c->>'id' as id,min(c->>'name') as name,
      count(*) filter (where (c->>'copies')::int>0) as uses,sum((c->>'plays')::int) as plays
    from seats cross join lateral jsonb_array_elements(cards) c group by c->>'id'
  )
  select jsonb_build_object(
    'updatedAt',statement_timestamp(),'days',p_days,'mode',p_mode,
    'empty',not exists(select 1 from seats),
    'leaders',coalesce((select jsonb_agg(jsonb_build_object('name',name) order by uses desc,name)
      from (select * from leaders order by uses desc,name limit 10) top),'[]'::jsonb),
    'cards',coalesce((select jsonb_agg(jsonb_build_object('name',name) order by uses desc,plays desc,name)
      from (select * from cards order by uses desc,plays desc,name limit 10) top),'[]'::jsonb),
    'cardsByPlays',coalesce((select jsonb_agg(jsonb_build_object('name',name) order by plays desc,uses desc,name)
      from (select * from cards order by plays desc,uses desc,name limit 10) top),'[]'::jsonb)
  ) into output;
  return output;
end;
$$;
revoke all on function public.mytragor_public_usage_stats(text,int) from public, anon, authenticated;
grant execute on function public.mytragor_public_usage_stats(text,int) to anon, authenticated, service_role;

commit;
