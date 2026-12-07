begin;

create function public.mytragor_nickname_key(value text)
returns text language sql immutable strict set search_path = '' as $$
  select btrim(regexp_replace(
    regexp_replace(lower(normalize(value,NFD)),U&'[\0300-\036f]','','g'),
    '[[:space:]]+',' ','g'));
$$;

create function public.mytragor_checked_nickname(value text)
returns text language plpgsql immutable set search_path = '' as $$
declare cleaned text := btrim(regexp_replace(value,'[[:space:]]+',' ','g'));
begin
  if cleaned is null or char_length(cleaned) not between 1 and 18
    or public.mytragor_nickname_key(cleaned)='' then
    raise exception 'Informe um apelido de 1 a 18 caracteres.' using errcode='23514';
  end if;
  return cleaned;
end;
$$;

-- Blank legacy profiles are preserved; a chosen nickname cannot be cleared.
create unique index mytragor_profiles_nickname_unique
on public.mytragor_profiles(public.mytragor_nickname_key(nickname))
where public.mytragor_nickname_key(nickname)<>'';

create function public.mytragor_profile_nickname()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.nickname='' then
    if tg_op='INSERT' then return new; end if;
    if public.mytragor_nickname_key(old.nickname)='' then return new; end if;
  end if;
  new.nickname := public.mytragor_checked_nickname(new.nickname);
  return new;
end;
$$;
create trigger mytragor_profile_nickname before insert or update on public.mytragor_profiles
for each row execute function public.mytragor_profile_nickname();

create function public.mytragor_signup_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_nickname text;
begin
  if jsonb_typeof(new.raw_user_meta_data->'nickname') is distinct from 'string' then
    raise exception 'Informe seu apelido no cadastro.' using errcode='23514';
  end if;
  v_nickname := public.mytragor_checked_nickname(new.raw_user_meta_data->>'nickname');
  insert into public.mytragor_profiles(user_id,nickname) values (new.id,v_nickname);
  return new;
end;
$$;
-- The unique index reserves the nickname in the same transaction as the Auth user.
create trigger mytragor_signup_profile after insert on auth.users
for each row execute function public.mytragor_signup_profile();

create or replace function public.mytragor_before_user_created(event jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_nickname text;
begin
  if not public.mytragor_feature_allowed('accounts_and_decks',null) then
    return jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Cadastro ainda nao liberado.'));
  end if;
  if jsonb_typeof(event->'user'->'user_metadata'->'nickname') is distinct from 'string' then
    return jsonb_build_object('error',jsonb_build_object('http_code',400,'message','Informe seu apelido no cadastro.'));
  end if;
  begin
    v_nickname := public.mytragor_checked_nickname(event->'user'->'user_metadata'->>'nickname');
  exception when check_violation then
    return jsonb_build_object('error',jsonb_build_object('http_code',400,'message','Informe um apelido de 1 a 18 caracteres.'));
  end;
  if exists (select 1 from public.mytragor_profiles p
    where public.mytragor_nickname_key(p.nickname)=public.mytragor_nickname_key(v_nickname)) then
    return jsonb_build_object('error',jsonb_build_object('http_code',409,'message','Este apelido ja esta em uso. Escolha outro.'));
  end if;
  return '{}'::jsonb;
end;
$$;

create function public.mytragor_deck_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Serialize inserts per owner, including concurrent requests on different devices.
  perform 1 from auth.users where id=new.user_id for update;
  if exists (select 1 from public.mytragor_decks d where d.user_id=new.user_id
    and (d.id=new.id or (new.import_key is not null and d.import_key=new.import_key))) then
    return new;
  end if;
  if (select count(*) from public.mytragor_decks where user_id=new.user_id)>=15 then
    raise exception 'Limite de 15 baralhos na nuvem por conta. Exclua um baralho para salvar outro.'
      using errcode='23514',constraint='mytragor_decks_limit_15';
  end if;
  return new;
end;
$$;
create trigger mytragor_deck_limit before insert on public.mytragor_decks
for each row execute function public.mytragor_deck_limit();

revoke all on function public.mytragor_nickname_key(text),
  public.mytragor_checked_nickname(text),public.mytragor_profile_nickname(),
  public.mytragor_signup_profile(),public.mytragor_deck_limit()
  from public,anon,authenticated;
-- PostgreSQL needs the immutable index expression when players update their profile.
grant execute on function public.mytragor_nickname_key(text) to authenticated,service_role;

commit;
