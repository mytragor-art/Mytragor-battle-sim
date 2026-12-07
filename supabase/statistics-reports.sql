-- Somente administracao autorizada: Dashboard > SQL Editor.
-- Consultas de leitura; nao aplicar este arquivo como migracao.
-- Listas salvas incluem rascunhos. Nao representam participacoes em partidas.
select card_name, recognized, saved_decks, accounts, copies
from public.mytragor_admin_saved_card_usage
order by saved_decks desc, copies desc, card_name;

-- Cartas em partidas: ajuste periodo/modo. PvP inclui os dois participantes.
-- Win rate = vitorias / participacoes concluidas; empate entra no denominador.
-- Carta gerada/roubada com copies=0 conta jogadas, mas nao presenca ou win rate.
-- Nao comparar taxa de vitoria sem considerar o tamanho da amostra.
with settings as (
  select statement_timestamp() - interval '30 days' as since, 'pvp'::text as mode
)
select c.card_id, min(c.card_name) as card_name,
  count(*) filter (where c.copies>0) as deck_participations,
  sum(c.copies) as copies, sum(c.plays) as resolved_plays,
  count(*) filter (where c.copies>0 and c.result is not null) as completed_decks,
  count(*) filter (where c.copies>0 and c.result='win') as wins,
  count(*) filter (where c.copies>0 and c.result='loss') as losses,
  count(*) filter (where c.copies>0 and c.result='draw') as draws,
  round(100.0 * count(*) filter (where c.copies>0 and c.result='win')
    / nullif(count(*) filter (where c.copies>0 and c.result is not null),0),2) as win_rate
from public.mytragor_admin_match_cards c cross join settings s
where c.started_at >= s.since and c.mode=s.mode
group by c.card_id
order by deck_participations desc, card_name;

-- Escolhidos por modo. Troque solo por ai para analisar o oponente automatico.
with settings as (
  select statement_timestamp() - interval '30 days' as since, 'solo'::text as mode
)
select p.leader_id, min(p.leader_name) as leader_name,
  count(*) as participations, count(p.result) as completed_decks,
  count(*) filter (where p.result='win') as wins,
  count(*) filter (where p.result='loss') as losses,
  count(*) filter (where p.result='draw') as draws,
  round(100.0 * count(*) filter (where p.result='win') / nullif(count(p.result),0),2) as win_rate
from public.mytragor_admin_match_seats p cross join settings s
where p.started_at >= s.since and p.mode=s.mode
group by p.leader_id
order by participations desc, leader_name;

-- Partidas, nao participacoes: motivos de termino e duracao media em minutos.
select mode, status, reason, count(*) as matches,
  round(avg(extract(epoch from ended_at-started_at)/60),2) as average_minutes,
  round(avg(turns),2) as average_turns
from public.mytragor_stats_matches
where started_at >= statement_timestamp() - interval '30 days'
group by mode,status,reason
order by mode,matches desc;

-- Diagnostico: inicios antigos sem resultado (por exemplo, queda abrupta).
-- Nao converter automaticamente em derrota nem incluir no denominador do win rate.
select mode, count(*) as unfinished_starts, min(started_at) as oldest_start
from public.mytragor_stats_matches
where status='active' and started_at < statement_timestamp() - interval '1 day'
group by mode;
