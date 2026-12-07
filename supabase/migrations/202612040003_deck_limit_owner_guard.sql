begin;

create or replace function public.mytragor_deck_limit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and auth.uid() is distinct from new.user_id then
    raise exception 'O baralho deve pertencer a conta autenticada.' using errcode='42501';
  end if;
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

commit;
