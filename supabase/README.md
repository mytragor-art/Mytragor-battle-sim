# Contas e baralhos (etapa 1)

**Estado:** implementação local validada e migração aplicada, após autorização,
no projeto `vuxldhzbcszujeupaznu` (**Mytragor simulador brasil**, `sa-east-1`, Free).
A inspeção prévia encontrou o schema `public` vazio, sem histórico de migrações.
A verificação posterior à primeira migração confirmou duas tabelas com RLS, sete políticas,
dois triggers, nenhum SELECT para `anon` e nenhuma permissão de UPDATE do dono
para `authenticated`. Aplicação manual pelo SQL Editor: **não reaplicar** essa
versão; reconciliar o histórico antes de futuramente usar `db push`.
O projeto de Oregon não foi utilizado. Não publicar como integração concluída
antes dos testes remotos abaixo.
Não há ranking, moedas, loja, passe nem fluxo de aquisição de itens.
A base de posse de cosméticos está implementada e testada localmente.
A migração `202612020002` também foi autorizada e aplicada pelo SQL Editor no
mesmo projeto de São Paulo. As flags de posse permanecem desligadas: faltam a
validação autenticada A/B do novo inventário e a ativação coordenada local.
O código em modo de compatibilidade permite somente os 19 itens gratuitos originais.

**Atualização de 04/12/2026, antes da publicação:** foram aplicadas por API
administrativa no projeto autorizado as migrações `202612020003`,
`202612040001`, `202612040002` e `202612040003`. Ambos os Auth Hooks estão
habilitados. O calendário está em `scheduled`, `2026-12-20T13:00:00Z`, público
fechado. Testes reais de Auth/RLS/concorrência passaram; 2 contas temporárias
foram removidas e checksums dos 2 perfis e 15 baralhos originais ficaram idênticos.
Variáveis de produção foram preparadas sem disparar deploy (Railway
`skipDeploys=true`; Vercel somente `production`). Preview não recebeu chaves.
**O responsável optou por aguardar uma janela sem partidas: sem push, merge
ou publicação.** Vercel e Railway permanecem no commit `e62076d`. A interface
online ainda não segue o calendário; a liberação completa só pode ser considerada
implantada depois da publicação e validação online. Não reaplicar essas migrações.

## Limite de baralhos e apelido exclusivo

A [migração de limites](migrations/202612040002_account_limits.sql), aplicada,
limita **novos baralhos na nuvem a 15 por conta**. Não limita armazenamento de
visitante, não apaga listas existentes e permite editar/excluir listas no limite.
Inserções concorrentes são serializadas por proprietário no banco; importação
repetida não ocupa novas vagas. Importação que excederia a capacidade é recusada
antes de enviar e não escolhe nem importa parcialmente uma seleção silenciosa.
O banco confirma novamente o limite, inclusive em chamadas diretas.

O apelido é obrigatório **já no cadastro** e reservado no perfil na mesma transação
do usuário Auth. O formulário envia `options.data.nickname`; a validação do hook
não substitui o índice único, que resolve a corrida entre cadastros simultâneos.
`João`, `joao`, formas Unicode compostas/decompostas e espaços extras são
equivalentes. O nome exibido mantém caixa/acentos e tem de 1 a 18 caracteres.
Apelidos compostos apenas de marcas combinantes não são válidos.
Perfis antigos não são renomeados; vazios antigos são preservados até a escolha
de um apelido. Depois de escolhido, não pode ser esvaziado.

Antes de aplicar: verificar colisões normalizadas e quantidades existentes.
Conflito no índice aborta a migração inteira; não renomear nem excluir usuários
automaticamente. Não testar o cadastro com calendário de produção forçado aberto.
O trigger de `auth.users` exige apelido também em criação administrativa de
novas contas: informar `user_metadata.nickname`. Contas antigas são preservadas.
Falha do trigger pode bloquear cadastro; validar SQL e Auth hospedado antes de
considerar a publicação pronta. Não desabilitar confirmação de e-mail.

Testes isolados: `npm.cmd --prefix client run test:account-limits` e
`npm.cmd --prefix client run test:accounts`. O primeiro cobre banco/índice/hooks;
o segundo, SDK, importação sem duplicação no limite e preservação dos locais.
A [guarda complementar](migrations/202612040003_deck_limit_owner_guard.sql),
também aplicada, rejeita outro proprietário antes de consultar ou bloquear sua
linha para o controle de capacidade.

## Estatísticas no banco (publicação pendente)

Branch de trabalho: `feature/database-statistics`, baseada no commit local das
contas/lançamento. **Banco aplicado; sem push, merge ou deploy.**
A [migração de estatísticas](migrations/202612040001_database_statistics.sql)
e as [consultas administrativas](statistics-reports.sql) estão preparadas.
O código mantém `MYTRAGOR_STATS_BACKEND=file` por padrão. O Railway foi preparado
com `supabase` para a próxima publicação, sem reiniciar a versão atual.

### Duas fontes com significados diferentes

- `mytragor_admin_saved_card_usage`: uso nas **listas atualmente salvas na conta**.
  Conta listas distintas, contas distintas e cópias; normaliza nomes/aliases pelo
  mesmo catálogo do jogo. Inclui rascunhos, não valida um baralho para jogar e
  marca entradas desconhecidas com `recognized=false`. Editar/excluir uma lista
  altera essa visão; não altera partidas anteriores. Não é a fonte do Top 10 público.
- `mytragor_stats_matches`: um UUID aleatório por partida iniciada, modo, instantes
  UTC, turnos, estado/resultado e o snapshot inicial de cada participante.
  Presença/cópias vêm da mão + monte na abertura do mulligan, antes de jogar.
  Contém apenas IDs/nomes públicos de cartas/Escolhidos, cópias e jogadas.
  Não armazena ID da conta, nome do jogador/baralho, token, IP, sessão ou sala.
  Partidas de visitantes também entram. Não relaciona uma lista privada a um jogador.
- `mytragor_stats_catalog`: catálogo/aliases sincronizado pelo backend, com
  identificadores derivados da chave canônica já usada pelo coletor do jogo.
  Sincronizar não exclui fatos anteriores; aliases de entradas retiradas deixam
  de resolver listas atuais. Colisões de identidade são erros explícitos.
- `mytragor_admin_match_seats` / `mytragor_admin_match_cards`: fatos detalhados,
  por participação/carta, para filtrar períodos e modos nas consultas.
- `mytragor_admin_card_performance` / `mytragor_admin_leader_performance`:
  agregados de todo o histórico por modo, com amostra concluída, W/L/D e win rate.
  Para recortes por período, usar as consultas prontas sobre os fatos detalhados.

PvP conta os dois jogadores; `solo` é apenas o humano e `ai` apenas o bot.
Win rate é **vitórias / participações concluídas**, multiplicado por 100.
Empate explícito entra no denominador; hoje o motor não produz empates.
Partidas ativas ou abandonadas não entram nesse denominador.
Não apresentar uma porcentagem sem o tamanho da amostra, nem inferir que uma
carta causa uma vitória. Presença no baralho não significa compra ou uso.
Cartas geradas/roubadas resolvidas da mão podem ter jogadas com `copies=0`,
sem ganhar presença ou win rate de uma carta do baralho inicial.

O coletor só aceita eventos do motor, nunca um resultado declarado pelo cliente.
Concessão, desconexão com derrota confirmada e inatividade usam o vencedor/motivo
do motor. Caminhos antigos que não emitem motivo recebem `engine`, sem inventar
uma causa. Encerramento da sala sem resultado vira `abandoned`; uma queda abrupta
pode deixar apenas `active`, que continua fora da taxa de vitória.
Reconexão, espectador e reenvio não criam nova participação.

### Privacidade e acesso administrativo

RLS e permissões negam leitura/escrita de fatos, catálogo e views privadas a
`anon`/`authenticated`. As views são `security_invoker`; não contornam RLS por
acesso direto. Jogadores também não podem chamar as RPCs de escrita/catálogo.
Somente o backend confiável, usando a role `service_role`, chama
`mytragor_stats_record` / `mytragor_stats_sync_catalog`.
O banco valida o formato, fixa a identidade inicial e impede mudar resultado
terminal. Repetir a confirmação é idempotente; início atrasado não reabre partida.

No projeto autorizado, abrir **Dashboard > SQL Editor**, copiar uma consulta de
[statistics-reports.sql](statistics-reports.sql) e ajustar período/modo quando
necessário. Não há painel administrativo novo. Não entregar a chave secreta
para permitir consultas pelo navegador: usar o Dashboard com acesso administrativo.

A única RPC pública é `mytragor_public_usage_stats(mode, days)`: retorna somente
metadados de atualização/filtro/vazio e os **nomes do Top 10**, sem quantidades,
taxas ou registros individuais. Aceita `all/pvp/solo/ai` e 7/30/90 dias UTC.
`GET /usage-stats` mantém essa mesma limitação e acrescenta somente saúde de
persistência. O contrato antigo que entregava todas as contagens foi removido,
não apenas escondido visualmente. Cliente e backend exigem publicação coordenada.

### Configuração futura, sem alterar produção nos testes

1. As migrações listadas no estado atual já foram inspecionadas e aplicadas.
   Não executar `db push` às cegas nem reaplicá-las: o histórico CLI ainda precisa
   ser reconciliado. Estatísticas não alteram a data do calendário.
2. No **backend apenas**, configurar `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`
   e `SUPABASE_STATS_SECRET_KEY` com uma chave `sb_secret_` do projeto autorizado.
   Configurar localmente ou nas variáveis protegidas do provedor, nunca no chat,
   Git, navegador ou variável `VITE_`. A chave secreta tem poderes amplos e
   contorna RLS; não é uma chave limitada apenas a estatísticas.
   As escritas usam `apikey` secreto sem repassar JWT de jogador; a consulta
   pública usa somente a chave publicável.
3. Garantir armazenamento persistente já disponível para a outbox:
   `STATS_OUTBOX_FILE` com caminho absoluto ou `RAILWAY_VOLUME_MOUNT_PATH`
   (arquivo `match-stats-outbox.json`). Sem isso, o caminho padrão é
   `.data/match-stats-outbox.json` no diretório do processo e pode ser efêmero.
   Variável de caminho não cria volume. Não contratar serviço automaticamente.
   Nunca compartilhar o mesmo arquivo entre instâncias/réplicas.
4. Após autorização e testes hospedados, ativar `MYTRAGOR_STATS_BACKEND=supabase`
   numa publicação planejada e validar uma partida completa, permissões e API.
   Essa variável seleciona o backend na inicialização; não é flag de liberação
   de contas nem altera o calendário de lançamento.

O início da partida é enfileirado localmente; resultado/abandono enviam o snapshot
completo com as jogadas acumuladas. No modo banco, jogadas em andamento ainda
não aparecem até a confirmação final/encerramento da sala. Não há I/O de rede
aguardado no motor de combate. A fila tenta novamente após falha, preserva
eventos não confirmados em disco, só remove após confirmação remota e não reabre
resultados. Escrita local é assíncrona: queda antes da gravação ainda pode perder
o evento. Corrupção é reportada e preservada, não substituída por fila vazia.
Erro de consulta retorna 503, sem fallback silencioso para outra fonte.
Problema na coleta não interrompe partidas e não apaga contas, listas ou arquivo legado.

O JSON legado permanece intacto no modo `file`. Trocar para Supabase inicia
**novo histórico** para estatísticas de partidas, incluindo o Top 10; não mistura
as duas fontes nem importa agregados como partidas fictícias.
O arquivo antigo não contém resultados individuais: não permite reconstruir win
rate retroativo. Fazer backup antes de uma futura transição, sem apagar o original.
Já as listas atualmente salvas ficam disponíveis à consulta assim que o catálogo
for sincronizado, independentemente do início do histórico de partidas.
Fatos de partidas ficam retidos até uma política administrativa explícita; o
limite público de 90 dias é filtro de consulta, não rotina de exclusão.

Validação local isolada: `npm.cmd --prefix server run build`, depois
`npm.cmd --prefix client run test:database-stats`.
Usa PostgreSQL embarcado, transportes simulados e sala Colyseus/HTTP reais em
porta aleatória, sem projeto hospedado, credenciais reais ou configuração de preview.
Esses testes automatizados locais não usam o banco de produção. Também foram
executados testes hospedados controlados, descritos abaixo. A publicação ainda
exige validar a versão efetivamente servida e a durabilidade da fila. Não existe
volume persistente configurado no Railway; nenhum volume/serviço pago foi criado.

Referências oficiais:
[chaves publicáveis/secretas](https://supabase.com/docs/guides/getting-started/api-keys),
[RLS e views](https://supabase.com/docs/guides/database/postgres/row-level-security),
[funções e permissões](https://supabase.com/docs/guides/database/functions).

## Lançamento programado de contas e baralhos (publicação pendente)

**O banco está agendado, mas o site publicado ainda não está integrado ao calendário.**
A [migração 003](migrations/202612020003_feature_releases.sql) foi aplicada e
ambos os hooks Auth foram habilitados em 04/12/2026. Não houve push/deploy.
A base foi preparada em `feature/scheduled-accounts-launch`; o trabalho atual
está em `feature/database-statistics`. Não publicar apenas o cliente.

### Calendário e administração

- `mytragor_feature_releases`: `id` estável, `name`, `starts_at` (`timestamptz`),
  `control` e `updated_at` atualizado pelo banco. O primeiro registro é
  `accounts_and_decks`, **20/12/2026 às 10h de Brasília**,
  **`2026-12-20T13:00:00Z`**.
- `scheduled`: abre quando `statement_timestamp() >= starts_at`.
  `forced_off`: bloqueia inclusive testadores antecipados.
  `forced_on`: libera independentemente da data.
- A abertura pública torna o login obrigatório para entrar em salas e iniciar
  partidas solo e multiplayer, inclusive privadas. Antes dela, visitantes podem
  jogar. Consultas e espectadores continuam livres; partidas em curso não são
  interrompidas. A partir da abertura, a página inicial e os dois lobbies mostram
  aos visitantes um aviso com o link para entrar ou criar conta.
  Em produção, configure o Supabase mesmo com o inventário desligado.
- O estado é calculado em cada consulta pelo relógio do PostgreSQL. Não há
  cron, contador do navegador, flag de build ou parâmetro de horário do cliente
  capaz de antecipar o lançamento.
- O seed usa `ON CONFLICT (id) DO NOTHING`; a aplicação não executa seeds em
  inicialização/deploy. Editar a data não será desfeito em novas publicações.
- RLS e permissões negam leitura/escrita dessas tabelas aos jogadores.
  Administração é pelo Dashboard autorizado (`postgres`) ou ambiente confiável
  com `service_role`, nunca pelo navegador. Não colocar essa chave no cliente.
- `mytragor_feature_status(p_feature_id)` expõe somente identificador, nome,
  data prevista, liberação pública e liberação do próprio solicitante. Não
  retorna modo administrativo, lista de testadores ou dados de outras contas.
  IDs ausentes não liberam recursos. Outros IDs podem ter calendários próprios.

**Onde alterar a data depois da implantação:** no projeto de São Paulo,
**Table Editor > public > mytragor_feature_releases**, editar a linha
`accounts_and_decks`, coluna `starts_at`, com um instante ISO incluindo fuso
(`2026-12-20T13:00:00Z` ou `2026-12-20T10:00:00-03:00`).
Manter `control=scheduled` para obedecer à data. Para suspender sem apagar dados,
usar `forced_off`; para voltar ao calendário, usar `scheduled`. Não mudar o ID.
Para outro lançamento, inserir outra linha, sem editar a linha de contas.

Acesso antecipado é uma concessão administrativa na tabela
`mytragor_feature_early_access`, com `feature_id` e UUID de uma conta de teste
existente em Authentication > Users. A própria conta não consegue criar,
listar ou alterar concessões. Nem e-mail/metadata de usuário nem um botão/link
de teste concedem acesso. Remover a concessão revoga a exceção; não apaga a conta.
Não usar `forced_on` no banco de produção para testar um preview.

### Supabase Auth não é protegido pela RLS das tabelas

A migração acrescenta políticas **restritivas**, combinadas por AND com as
políticas de proprietário existentes, para todas as operações de perfil/baralho
e para leitura de posses. Assim, até um JWT emitido antes da suspensão fica sem
acesso aos dados privados. A RPC de inventário só retorna gratuitos quando a
funcionalidade está fechada para o solicitante.

Isso, sozinho, **não bloqueia** `/auth/v1/signup` ou `/auth/v1/token`.
Foram preparadas duas funções, disponíveis no plano Free, que precisam ser
conectadas separadamente no Dashboard **Authentication > Auth Hooks**:

1. **Before User Created**, tipo **Postgres**, função
   `public.mytragor_before_user_created`: rejeita cadastros antes da abertura.
2. **Custom Access Token**, tipo **Postgres**, função
   `public.mytragor_custom_access_token`: rejeita emissão de tokens em login,
   renovação e demais métodos enquanto o usuário não tiver liberação.

Na inspeção inicial de 02/12, o projeto estava sem hooks. Em 04/12 os dois foram
configurados e habilitados explicitamente, depois da aplicação das funções.
Os endpoints reais do Auth confirmaram bloqueio e acesso antecipado autorizado.
Criar apenas as funções SQL não habilita os hooks no serviço hospedado.
O [config.toml](config.toml) prepara essa ligação apenas para uma futura stack
Supabase **local/isolada**; não altera o painel remoto.
Na próxima alteração, preservar/compor esses hooks em vez de substituí-los cegamente.

Os hooks só podem ser chamados por `supabase_auth_admin`; jogadores não podem
chamá-los passando outro UUID. Não alteram claims ou senhas. Confirmação de
e-mail continua obrigatória. Logout permanece disponível; suspensão não exclui
contas, sessões locais, baralhos ou caches. Endpoints auxiliares do Auth, como
solicitar recuperação de senha, não são um acesso ao aplicativo: não prometemos
desabilitar toda a API Auth. A emissão de uma sessão pelo link de recuperação
também passa pelo hook de token. JWTs antigos podem continuar válidos no Auth
até expirar, mas não contornam a RLS de contas/baralhos.

### Cliente, servidor e falhas

- Abas consultam o estado ao abrir, a cada 30 segundos, ao ganhar foco e ao
  voltar à visibilidade. Abertura/suspensão não exige recarregar a página.
  Datas exibidas usam explicitamente `America/Sao_Paulo`, sem decidir liberação.
- Conta, importação, perfil e CRUD na nuvem revalidam a liberação. Consultas
  indisponíveis/malformadas ou respostas de uma conta anterior não liberam
  acesso nem substituem caches privados por uma lista vazia.
- Com o recurso fechado ou sem confirmação, o aplicativo usa o espaço de
  visitante. Caches, preferências e rascunhos por conta continuam armazenados
  separadamente; um editor já aberto não é recarregado nem apagado.
- O link/estado da conta é discreto. Falha de consulta do lançamento não cria
  aviso vermelho flutuante; o estado é informado na página e o diagnóstico
  permanece no console/evento de erro. Outros erros de operações mantêm o
  tratamento existente.
- O servidor verifica a RPC com o JWT real antes de aceitar recursos de conta
  em salas, inclusive criação direta de partidas e modo de inventário desligado.
  `SUPABASE_URL` e chave **publicável** são necessários no servidor para isso.
  Sem configuração/rede válida, acesso autenticado é recusado; visitante com os
  cosméticos gratuitos continua funcionando.
- Partidas em andamento não fazem polling de permissão nem são desconectadas.
  Novas operações/criações são revalidadas; suspensão não muda o motor de combate.
  O botão de acesso de teste apenas mostra login; autorização vem dos hooks,
  banco e servidor, nunca desse botão.

### Deploys e previews conferidos

Inspeção inicial em 02/12 e reconferência em 04/12/2026:

| Plataforma | Produção | Outras branches/previews |
| --- | --- | --- |
| Vercel, `mytragors-projects/mytragor-battle-sim` | `main`, integração Git com criação de deploys habilitada | Tratar push da branch de trabalho como capaz de publicar preview automaticamente; não foi feito |
| Railway, serviço `Mytragor-battle-sim`, projeto `fortunate-delight` | `main`, auto-deploy ativo | Só existe `production`; **PR Environments desabilitado** |

Na Vercel, URL/chave pública Supabase e flag de inventário foram configuradas
somente em `production`, sem deploy. Os previews continuam sem Supabase no
cliente. `VITE_SERVER_URL` já era compartilhado entre production/preview/
development e aponta para o backend de produção: preview não é sandbox de
partidas/estatísticas. Não executar testes de escrita nele. Não existe preview
Railway. Conferir novamente antes de qualquer push, incluindo overrides por branch.

O arquivo local ignorado `client/.env.local` aponta para o projeto de São Paulo.
Ele **não foi alterado**, copiado para preview nem usado para gravar dados de
teste local. A bateria isolada usa PGlite/HTTP interceptado; os testes hospedados
posteriores foram explicitamente autorizados e usaram somente registros temporários.
Os exemplos de teste não preenchem uma URL de produção.

### Validação local e próximo passo autorizado

Passaram: `npm run test:releases`, `npm run test:accounts`,
`npm run test:inventory`, `npx tsc --noEmit`, build do servidor,
`npx vite build`, `smoke:deck-codes` e `smoke:deck-insights`.
O teste de inventário usa o build do servidor; compilar `server` antes dele.

Cobertura nova: um microssegundo antes/no/depois do instante UTC, fuso de Brasília,
overrides, seed repetido preservando data, concessão antecipada A/B/visitante,
RLS com sessão antiga, hooks sob `supabase_auth_admin`, SDK de cadastro/login/
refresh/logout, falha de rede, resposta atrasada/malformada, preservação de dados
e relógio do navegador alterado. Salas Colyseus reais verificaram bloqueio de
novas salas autenticadas, visitante e preservação de partidas existentes.
No navegador, com armazenamento em memória e HTTP interceptado, a conta abriu/
fechou sem reload, manteve rascunho visitante e não mostrou aviso vermelho offline.

### Validação hospedada de 04/12 e próximos passos

Passaram com GoTrue/PostgREST reais, sem forçar a abertura do calendário:
- Cadastro público recusado com 403 pelo Before User Created.
- Contas técnicas criadas pelo Admin Auth com apelido e e-mail já confirmado,
  sem envio de mensagens. Isso não desligou a confirmação pública.
- Login/refresh negados antes da concessão; A autorizada pelo servidor não
  liberou B. Renovação autorizada funcionou; revogação voltou a bloquear login
  e tirou o acesso a dados mesmo com JWT ainda válido.
- Perfil criado atomicamente no cadastro administrativo; colisão de apelido
  retornou 23505. A/B/visitante não leram nem alteraram registros alheios.
- Duas conexões HTTP reais disputaram a 15ª vaga: exatamente uma salvou;
  a outra recebeu 23514. Edição, exclusão e repetição idempotente no limite passaram.
- RPC pública de estatísticas sem números e negação de fatos privados/escrita
  de resultados ao jogador. Catálogo sincronizado.
- Duas contas técnicas removidas; checksums completos dos registros originais
  de perfil/baralho idênticos antes/depois.

Teste opt-in: `npm.cmd --prefix server run test:accounts-hosted`, apenas com
credenciais de backend e `MYTRAGOR_HOSTED_SMOKE_PROJECT=vuxldhzbcszujeupaznu`.
Cria/remove somente contas técnicas próprias e exige lançamento público fechado.
Nunca colar segredos no chat ou definir chave secreta em `VITE_`.
Não testa entrega SMTP: esse fluxo precisa ser revalidado com um destinatário
real autorizado, sem abrir o calendário de produção para testes.

O usuário escolheu **aguardar janela sem partidas**. Antes de publicar:
1. Reconferir branches/settings e mudanças remotas. Não reaplicar SQL já aplicado.
2. Apresentar os testes e informar os efeitos: push de branch pode gerar preview;
   main publica cliente e reinicia backend. O reinício pode encerrar partidas.
3. Obter autorização para a janela antes de push/merge; não existe push nesta etapa.
4. Publicar cliente/backend coordenadamente; validar visitante com listas locais,
   salas, recuperação/redirects e estatísticas na versão hospedada.
5. Só então considerar o botão online efetivamente programado. Sem essa publicação,
   a preparação do banco não muda automaticamente o texto da versão antiga.

Documentação oficial:
[Auth Hooks e planos](https://supabase.com/docs/guides/auth/auth-hooks),
[Before User Created](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook),
[Custom Access Token](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook),
[deploys Git da Vercel](https://vercel.com/docs/git).

## Destino e aplicação segura

1. Abrir o Dashboard Supabase e conferir **Mytragor simulador brasil**, região
   **São Paulo (`sa-east-1`)**. Anotar o project ref da URL do Dashboard. O nome
   sozinho não identifica o projeto. Não utilizar nem excluir o projeto de Oregon.
2. Antes de qualquer alteração, apresentar ao responsável o nome, ref, região e
   conteúdo da migração que será executada; obter confirmação.
3. Executar somente a leitura de [inspect.sql](inspect.sql). Inspecionar tabelas,
   colunas, políticas, permissões e histórico existente. Se já existir qualquer
   objeto `mytragor_*`, parar e reconciliar o esquema; não apagar objetos/dados.
   Essa regra vale antes da primeira migração. Para a segunda, conferir que
   perfis/baralhos correspondem à primeira e que os novos objetos não existem.
4. Após revisão e autorização, aplicar
   [202612020001_accounts_decks.sql](migrations/202612020001_accounts_decks.sql)
   pelo SQL Editor (uma transação), ou via CLI autenticada localmente, com o
   projeto correto vinculado e o histórico de migrações previamente reconciliado.
   Não executar `db reset` nem `db push` às cegas em banco existente.
5. Se o SQL Editor for utilizado, registrar a versão executada no processo de
   migrações antes de posteriormente usar a CLI; não reaplicar a mesma migração.

A migração cria apenas duas tabelas novas, índice, função, triggers, grants e
políticas RLS. Não contém `DROP`, `TRUNCATE`, tabela de senhas ou mudança no motor
de partidas. Perfis são criados no primeiro salvamento de apelido autenticado,
sem trigger em `auth.users` capaz de bloquear cadastros. O proprietário é o UUID
do Auth, com foreign key. Permissões por coluna e triggers impedem transferência
de propriedade/identidade. As políticas restringem leituras e escritas ao dono;
visitantes não recebem acesso às tabelas.

## Posse de cosméticos (migração aplicada; ativação pendente)

[202612020002_cosmetic_inventory.sql](migrations/202612020002_cosmetic_inventory.sql)
adiciona, em uma transação, sem atualizar ou apagar perfis/baralhos existentes:

- `mytragor_cosmetics`: IDs, categorias, disponibilidade e gratuidade. Cadastrar
  arte no JavaScript **não concede posse**; itens novos são exclusivos por padrão
  no banco. O catálogo ativo é público, sem informações sobre seus proprietários.
- `mytragor_cosmetic_ownership`: concessões únicas por usuário/item, com RLS para
  leitura própria. Visitantes não podem consultar concessões; jogadores não podem
  inserir, editar ou excluir concessões, nem modificar o catálogo.
- `mytragor_inventory()`: retorna gratuitos ativos + concessões do usuário do JWT.
  Não recebe um dono como parâmetro. `SECURITY DEFINER` tem `search_path` vazio,
  objetos qualificados e filtro explícito por `auth.uid()`; somente essa consulta
  é executável por `anon`/`authenticated`.
- Triggers bloqueiam salvamento direto de sleeves/playmats ou ícones sem permissão,
  inclusive aliases legados `sleeveId`/`playmatId`. Os helpers de verificação não
  são RPCs disponíveis aos jogadores. Concessões não podem mudar de identidade.
- Os oito ícones, seis opções de playmat e cinco de sleeve atuais são gratuitos
  para todos, sem precisar inserir cópias de concessões para cada conta.

**Aplicação hospedada verificada:** o responsável autorizou somente essa
migração. Nome, ref, região e plano Free foram confirmados no painel; inspeção
prévia encontrou o esquema da primeira migração e nenhum dos novos objetos.
O SQL executado teve seu SHA-256 normalizado comparado com o arquivo versionado.
Após o sucesso, foram confirmados RLS, duas políticas de leitura, três novos
triggers, ausência de escrita nas tabelas para jogadores e helpers não executáveis
por `anon`/`authenticated`. A tabela de concessões permanece vazia.
Contagens e checksums de todos os registros existentes de perfis/baralhos ficaram
idênticos antes/depois; todos os IDs cosméticos já salvos são compatíveis.
A RPC hospedada com chave publicável e visitante retornou HTTP 200 com exatamente
19 opções gratuitas (8/6/5). A leitura de concessões como visitante foi negada:
HTTP 401, PostgreSQL `42501`.

Nenhum item exclusivo/concessão de teste foi criado remotamente. Testes A/B
com posses distintas no serviço hospedado **ainda não foram realizados** nesta
etapa. As flags não foram ligadas, processos LAN não foram reiniciados e não houve
deploy. As duas migrações foram aplicadas manualmente: **não reaplicar nenhuma
delas**; o histórico CLI continua não reconciliado.

Perfil, inventário, montador e ações Jogar usam a lista disponível da conta.
Uma falha de consulta é exibida e não libera itens. Não existe cache persistente
de posse considerado confiável. Troca de conta invalida a janela/seleção anterior.
Rascunhos/cartas continuam intactos: abrir um baralho com cosmético indisponível
preserva o ID no editor para o jogador substituí-lo; não troca automaticamente
por um padrão. O salvamento e o uso exigem permissão. Um avatar legado desconhecido
já salvo pode ser preservado ao editar só o apelido, mas não usado em partidas.

O servidor verifica a sessão no Auth e consulta a mesma RPC com a chave
**publicável** e o JWT do jogador, sem chave privilegiada. O JWT segue nos
argumentos de entrada e na mensagem Ready, nunca na URL, metadados ou estado público.
Ready envia a sessão atual/renovada; logout envia ausência de sessão.
Cada criação de partida revalida os itens dos dois jogadores; no solo, os
cosméticos da IA também precisam estar disponíveis para o humano. A validação
ocorre em `MatchRoom`/`SoloMatchRoom`, não apenas nos lobbies: criar uma partida
diretamente não contorna a regra. Erros devolvem o lobby ao estado não pronto.
Trocas de ícone durante a partida ficam limitadas aos direitos verificados para
aquele jogador na criação. Nenhuma regra do motor de combate foi alterada.

### Ativação coordenada (não implica deploy)

1. Confirmar destino São Paulo e autorização; inspecionar nomes, colunas,
   permissões, funções/triggers e histórico antes de executar a segunda migração.
   **Não reaplicar a primeira migração nem usar `db push` às cegas.**
2. Aplicar somente `202612020002_cosmetic_inventory.sql` após autorização.
3. Configurar `VITE_INVENTORY_ENABLED=true` no cliente e
   `MYTRAGOR_INVENTORY_ENABLED=true`, `SUPABASE_URL` e
   `SUPABASE_PUBLISHABLE_KEY=sb_publishable_...` no servidor. Usar arquivos locais
   ignorados ou variáveis do ambiente; nunca colocar segredo no cliente/Git.
4. Reiniciar os processos locais de forma coordenada e validar RPC, concessões
   temporárias e salvamentos com duas contas reais, visitante, revogação e salas.
   Os testes locais abaixo **não substituem** essa validação hospedada.
5. Produção permanece sem deploy. Loja/passe e qualquer endpoint que conceda
   itens ficam para outra etapa; nenhuma concessão pode ser aceita do navegador.

Neste projeto, os passos 1 e 2 já foram concluídos. Os demais dependem da
validação/ativação seguinte; não repetir a migração.

As flags começam em `false`: esse modo deliberado permite apenas a lista fixa
dos itens gratuitos originais, inclusive no servidor. Não é fallback de rede.
Novas artes/itens exclusivos não são liberados nesse modo. Com as flags em `true`,
erros de rede/configuração/migração falham explicitamente, sem retornar sucesso
com uma lista permissiva. Categorias futuras exigirão seu próprio encaixe de
seleção/validação; cartas adquiríveis ainda exigirão regras de quantidade e posse.

### Validação local da base de posse

- `npm run test:accounts`: migrações, CRUD/importação, perfil e UI; ícones/sleeves
  não disponíveis ocultos, clique sintético recusado e erro de inventário explícito.
- `npm run test:inventory`: PostgreSQL/PGlite + SDK real/HTTP simulado, isolamento
  A/B/visitante, 225 itens com paginação, catálogo/concessões não graváveis pelo
  cliente, triggers diretos, revogação, aliases, troca de conta, dados malformados
  e preservação dos originais em falhas.
- O mesmo teste inicia um Colyseus temporário em porta automática, com Auth/RPC
  simulados: recusa entradas diretas/itens alheios/IA indevida, recupera o lobby,
  aceita PvP/solo autorizados e valida troca de ícone na partida. Encerra ao final.
  Requer `npm run build` no servidor antes de executar.
- Navegador real com armazenamento isolado e itens/contas simulados: 11 verificações
  passaram para categorias privadas A/B, troca de conta, erro de rede e opções
  filtradas no montador. Nenhum perfil/baralho/concessão real foi alterado.
- Type-check do cliente, build do servidor e Vite, `smoke:deck-codes` e
  `smoke:deck-insights` passaram. Três contrapartes JS existentes foram regeneradas
  pelo TypeScript: lobbies e módulo de rede.

Referências oficiais: [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
e [chaves de API](https://supabase.com/docs/guides/getting-started/api-keys).

## Configuração local e Vercel

- Copiar `client/.env.example` para `client/.env.local` (ignorado pelo Git).
- Preencher URL e chave **publishable** (ou `anon` legada) somente do projeto
  confirmado. Nunca colocar `secret`, `service_role`, senha de banco, token de
  gestão ou credenciais SMTP no cliente, em `VITE_*`, no Git ou no chat.
  O build recusa chaves privilegiadas antes de gerar o bundle.
- No ambiente Vercel correspondente, definir as mesmas variáveis públicas e
  `VITE_AUTH_REDIRECT_URL=https://DOMINIO-REAL/account.html`, depois rebuild.
- Para desenvolvimento: `http://localhost:5173/account.html`. Se usar
  `127.0.0.1`, outra porta ou preview, configurar esse endereço exato em ambos
  os lugares. A aplicação só aceita retorno `/account.html` na própria origem.
- Auth/baralhos usam o SDK público e RLS. A ativação da posse de cosméticos também
  exige a configuração pública do servidor descrita acima; não foi feito deploy.
- Sem URL e chave, o visitante continua disponível. Configuração parcial/inválida
  falha explicitamente, em vez de usar outra conta/provedor.

Neste workspace, `client/.env.local` foi preparado com a URL e **somente a chave
publicável**, obtida no painel do projeto confirmado. O arquivo está ignorado
pelo Git. Após confirmação da URL pública pelo responsável, o Site URL foi
configurado e verificado como `https://mytragor-battle-sim.vercel.app`, com
exatamente estes retornos permitidos:

- `http://localhost:5173/account.html`
- `https://mytragor-battle-sim.vercel.app/account.html`

**Modelos de e-mail em português (20/12/2026):** assuntos e corpos dos seis
modelos de autenticação foram traduzidos e salvos no projeto de São Paulo:
confirmação de cadastro, convite, link de acesso, troca de e-mail, recuperação
de senha e reautenticação. A persistência de cada modelo foi confirmada após
recarregar o painel. Foram preservadas as variáveis `{{ .ConfirmationURL }}`,
`{{ .NewEmail }}` e `{{ .Token }}` nos respectivos modelos.
As alterações afetam novos envios, sem exigir deploy do simulador. SMTP,
URLs de retorno e regras de autenticação não foram alterados. As sete
notificações de segurança continuam desativadas e seus modelos não foram
alterados. Não houve envio de e-mail real nesta validação.
Para futuras traduções, usar **Authentication > Emails > Templates**; o idioma
do painel não traduz automaticamente os e-mails enviados aos jogadores.

Cadastro por e-mail e confirmação estão habilitados e não foram desativados.
O SMTP próprio foi salvo e sua configuração foi verificada após recarregar
o painel. O responsável confirmou o recebimento do e-mail real de cadastro do
Mytragor e o clique no link de confirmação. O navegador local confirmou o login,
o e-mail confirmado no Auth, a restauração após recarregar e a renovação da
sessão. O responsável confirmou o recebimento do e-mail de recuperação, a definição
da nova senha e o login com ela no computador. Essa última sequência foi relatada
pelo responsável, não verificada na aba compartilhada. Nenhuma variável
foi alterada na Vercel e nenhum deploy foi realizado. A publicação está adiada
por solicitação do responsável; a data será discutida ao final dos testes.

Na Brevo Free, foi autenticado o domínio `mytragor.com.br`.
Após autorização específica, foram adicionados no Registro.br somente o TXT
de verificação Brevo, os CNAMEs `brevo1._domainkey` e `brevo2._domainkey` e o TXT
`_dmarc` (monitoramento `p=none`, com relatórios agregados para a Brevo).
O painel confirmou a gravação e a zona reaberta manteve os quatro registros.
Os quatro registros A e o CNAME `www` existentes foram preservados, assim como
os servidores DNS. A consulta autoritativa posterior encontrou os quatro
registros, e a Brevo confirmou os valores e exibiu "All domains are authenticated".
O remetente `Mytragor <nao-responda@mytragor.com.br>`, escolhido pelo responsável,
foi cadastrado e aparece como "Verified", com DKIM do domínio e DMARC configurado.
Isso não cria uma caixa postal nesse endereço.
A pedido do responsável, uma chave SMTP dedicada foi gerada e transferida
diretamente entre os painéis Brevo e Supabase, sem inclusão no chat ou nos
arquivos do projeto. Após salvar e recarregar o painel do projeto confirmado,
o SMTP permaneceu habilitado com host `smtp-relay.brevo.com`, porta `587` e
o remetente acima. A chave usa a validade padrão de um ano (02/12/2027) e a
Brevo também informa expiração após 90 dias de inatividade: planejar sua rotação
diretamente nos painéis antes desses limites.
O primeiro envio real de confirmação de cadastro foi recebido, conforme relato
do responsável. O recebimento da recuperação também foi confirmado pelo responsável.
Isso não comprova a confiabilidade de envio público para outros destinatários.

Nos testes locais, abrir o retorno `localhost` no celular não acessa o servidor
do computador. A recuperação foi concluída abrindo o e-mail no computador;
o fluxo completo em outro dispositivo continua pendente.

## Auth e e-mails (obrigatório antes de abrir ao público)

Após um login por e-mail e senha confirmado pelo Auth, a página abre
`/index.html` automaticamente. O link "Minha conta / Entrar" aparece somente
na página inicial e permite acessar o perfil e a importação opcional, sem
redirecionar uma sessão já restaurada. As outras páginas mantêm a integração
com a conta, mas não exibem esse atalho.
Na página de conta, o inventário mostra somente os botões das categorias
Ícones, Playmats e Sleeves. Clicar no ícone do perfil ou em uma categoria abre
uma janela modal mostrando apenas os itens dessa categoria. Fechar, clicar
fora ou usar Escape dispensa a janela; trocar de conta também a fecha.
Os oito ícones existentes (quatro Escolhidos e quatro Filiações) são gratuitos
para todas as contas, com a opção de ficar sem ícone. Selecionar fecha a janela
e atualiza a prévia; "Salvar perfil" confirma apelido e ícone pelo mesmo salvamento
versionado no Supabase. A seleção é privada por conta e restaurada em outro
dispositivo. A janela não grava nada por ser aberta ou fechada.
Os playmats e sleeves existentes também estão disponíveis em todas as contas,
mas a escolha continua sendo por baralho no montador, sem alterar decks salvos
ao consultar o inventário. O montador e o inventário compartilham seu catálogo.
Categorias futuras, como Molduras e Cartas, poderão ser adicionadas à apresentação.
A base local de posse de cosméticos está descrita acima; aquisição, loja, passe
e validação de quantidade de cartas ainda não foram implementados.
O seletor de visitante da inicial reutiliza o mesmo catálogo de artes.
Cadastro, recuperação de senha e erros permanecem na página da conta para
exibir as orientações e permitir definir a nova senha.

No Supabase Authentication:

1. Habilitar e-mail/senha e **manter Confirm email ligado**; senha mínima de 8.
2. Configurar Site URL com a origem real de produção.
3. Adicionar Redirect URLs exatas:
   - `http://localhost:5173/account.html`
   - `https://DOMINIO-REAL/account.html`
   - endereços de preview/teste somente quando necessários.
4. Manter os links oficiais `{{ .ConfirmationURL }}` nos templates de confirmação
   e recuperação, respeitando o `redirectTo`. O SDK processa o retorno e remove
   os tokens da URL. Não instalar analytics de terceiros na página de retorno.
5. Configurar **SMTP próprio** no Dashboard, usando credenciais diretamente lá,
   não no chat. O SMTP padrão só envia para membros autorizados da equipe e
   possui limite baixo (a documentação consultada informa 2 e-mails/hora).
   Portanto, sem SMTP e teste real, cadastro público e recuperação estão bloqueados.
   Não contratar serviço pago automaticamente; escolher uma opção gratuita
   adequada e verificar limites/domínio com o responsável.
6. Confirmar remetente/domínio e SPF/DKIM conforme o provedor. Testar entrega em
   e-mail externo à equipe e em outro dispositivo, links expirados e limites.

### Opção gratuita: Brevo

A [integração oficial Brevo/Supabase](https://www.brevo.com/pt/integrations/supabase/)
informa plano Free sem cartão, até 300 e-mails/dia após aprovação para envio.
O responsável precisa criar/verificar a conta diretamente no provedor:

1. Escolher **Free**, sem contratar upgrade, e ativar o envio transacional.
2. Verificar o remetente e autenticar um domínio próprio já disponível
   (preferencialmente subdomínio de autenticação) com os registros DNS indicados.
3. Na área SMTP da Brevo, obter o **login SMTP** e gerar uma **chave SMTP**.
   Não confundir com a chave da API HTTP nem com a senha de acesso ao painel.
4. No Supabase, Authentication > Emails > SMTP Settings, inserir diretamente:
   - Host: `smtp-relay.brevo.com`
   - Porta: `587`
   - Username: o login SMTP mostrado na Brevo
   - Password: a chave SMTP, somente no painel Supabase
   - Sender email: remetente verificado
   - Sender name: `Mytragor`
5. Manter confirmação de e-mail ligada, respeitar os limites de ambos os serviços
   e testar entrega/recuperação antes de abrir ao público.

Não é necessário compartilhar credenciais no chat. Sem domínio próprio, não
prometer entrega pública confiável: a Brevo pode substituir temporariamente
remetentes gratuitos, mas [sua documentação](https://help.brevo.com/hc/pt/articles/14925263522578-Satisfazer-os-requisitos-do-Gmail-Yahoo-e-Microsoft-para-remetentes-de-e-mail)
explica que isso não é solução permanente para Gmail/Yahoo/Microsoft.
Não comprar domínio ou serviço automaticamente; resolver essa pendência com o
responsável caso não exista um domínio disponível.

Cadastro não cria uma sessão antes da confirmação. A tela oferece reenvio,
login, recuperação, nova senha, logout local e apelido. Sessões persistem e são
renovadas pelo SDK. Logout não apaga baralhos, nem os locais nem os da conta.

## Baralhos, importação e conflitos

- `mytragor_decks`, `mytragor_play_deck`, rascunho de edição, acessórios e perfil
  de visitante permanecem locais. A importação só ocorre pelo botão da conta,
  com confirmação da conta destinatária; os originais nunca são apagados.
- Dados da conta usam prefixo `mytragor.account.<UUID>.`, inclusive seleção de
  partida, rascunho, acessórios, apelido e avatar. Não há mistura com o visitante.
- O payload JSON preserva nome, cartas/ordem/cópias, Escolhido, fragmento, tags
  e acessórios. Rascunhos incompletos podem ser salvos. Antes de jogar, o cliente
  verifica Escolhido, 40 cartas, máximo de 3 cópias, cartas permitidas e filiação,
  seguindo as restrições já usadas pelo montador.
- Baralhos locais antigos sem ID continuam editáveis sem criar cópias
  involuntárias. O editor detecta alterações locais em relação à cópia aberta.
- Importação usa identidade local estável (ID ou conteúdo legado) com hash e
  unicidade `(user_id, import_key)`. Repetir não substitui nem duplica o registro.
  Uma seleção `mytragor_play_deck` já presente é deduplicada. A confirmação ocorre
  somente depois da resposta de gravação e da leitura de verificação.
  Se uma cópia importada for excluída remotamente, importar novamente a recria.
- Edição e exclusão exigem a versão lida. Um conflito mantém o editor e pede
  reabertura ou salvamento como novo, sem sobrescrita silenciosa. Não há fila
  automática offline. Falha de rede não escreve sobre os originais locais.
- Respostas atrasadas são descartadas após troca de conta. Um editor já aberto
  não permite enviar dados à nova conta: copie a lista/código e reabra o editor.
- O Firebase opcional não é mais utilizado por nenhum fluxo ativo de baralhos.
  Não existe migração automática do Firebase.
- O armazenamento local não é um cofre: não compartilhe o mesmo perfil de
  navegador com pessoas não confiáveis. RLS protege os registros remotos.

## Fontes TS/JS e build

O projeto já versionava `.js` lado a lado com `.ts`; o `tsconfig` permite emissão
nessa mesma pasta, mas o script Vite **não** executa `tsc` nem atualiza esses `.js`.
As contrapartes alteradas de `deckStore`, `profile`, `lobby` e `soloLobby` são
regeneradas usando TypeScript. A ordem de resolução existente do Vite foi
preservada para não mudar outros módulos. Novos módulos de conta têm fonte somente `.ts`.
Os HTMLs em `public/ui` não passam pelo Vite: carregam `/static/account.js`, entrada
estável do Rollup; no desenvolvimento um middleware resolve para `src/account.ts`.
As páginas raiz recebem o módulo pelo plugin HTML. Assets e motor não mudam.

## Validação

```powershell
npm.cmd --prefix client run test:accounts
npm.cmd --prefix client exec -- tsc --noEmit
npm.cmd --prefix client run smoke:deck-codes
npm.cmd --prefix client run smoke:deck-insights
npm.cmd --prefix client run build:prod
```

`test:accounts` executa a migração em PostgreSQL embutido (PGlite), testa grants,
RLS A/B/visitante e triggers. Exercita o SDK real e o armazenamento contra uma
API HTTP simulada apoiada nesse banco: CRUD, rascunhos, versões, perfis, importação
repetida, outro dispositivo, troca de conta e resposta atrasada, falha de rede,
dados locais inválidos e preservação dos originais. Também verifica o contrato
Auth com respostas HTTP simuladas: **isso não comprova envio real de e-mails nem
a configuração do serviço hospedado**.

Verificações locais realizadas nesta implementação:

| Verificação | Resultado |
|---|---|
| TypeScript `tsc --noEmit` | Passou |
| `test:accounts` (banco local + SDK real/HTTP simulado) | Passou |
| Paginação (202 baralhos) e importação em lotes (55 baralhos, repetida) | Passou |
| `smoke:deck-codes` e `smoke:deck-insights` | Passaram |
| Build de produção Vite e bundle estável dos HTMLs legados | Passaram |
| Bloqueio de chave `secret` sintética no build | Passou |
| Interface no navegador: rascunho local, lista, seleção no lobby e solo | Passou |
| Interface Auth com respostas simuladas: cadastro, login, perfil, restauração, logout, recuperação e nova senha | Passou |
| Migração e verificação remota de RLS/políticas/grants/triggers | Passaram |
| REST API real com chave publicável, visitante lendo perfis/baralhos | Ambas negadas: HTTP 401, PostgreSQL `42501` |
| Site URL e callbacks exatos de desenvolvimento/produção no Supabase | Salvos e verificados após recarregar o painel |
| SMTP próprio no Supabase | Salvo e verificado após recarregar o painel |
| E-mail real de cadastro e clique de confirmação | Recebimento relatado pelo responsável; e-mail confirmado verificado no Auth |
| Login real, restauração após recarregar e renovação da sessão | Passaram no navegador local usando o Auth hospedado |
| Perfil real da conta e apelido salvo | Leitura remota confirmada |
| Oito ícones gratuitos: seleção, remoção, salvamento e restauração | Passaram com SDK/PostgreSQL local e UI real com Auth/perfil simulados; contas reais não foram modificadas |
| Inventário em janelas por categoria | Passou no navegador com Auth/perfil simulados: oito ícones, seis opções de playmat e cinco de sleeve; artes acessíveis por HTTP; nenhuma gravação ao consultar categorias |
| Fechamento e isolamento do inventário | Escape, botões e clique fora fecharam; foco inicial/restaurado verificado; logout fechou a janela e B restaurou somente seu ícone na simulação A → logout → B |
| Modal em 320, 390, 768 e 1120 px | Sem rolagem horizontal; janela dentro da tela e conteúdo rolável em altura de 620 px |
| Catálogo compartilhado no montador | Oito verificações passaram no navegador: categorias, contagens, seleção, cancelamento sem gravar, salvamento e restauração; armazenamento substituído por memória somente na aba de teste |
| Visual da conta em telas de 320, 390, 768 e 1120 px | Sem rolagem horizontal; prévia e oito artes carregadas; controles e seleção verificados no navegador |
| CRUD remoto de rascunho, Escolhido e preferências visuais | Passou com registros temporários, removidos ao final |
| Conflitos remotos de edição e exclusão com versão antiga | Rejeitados, sem sobrescrita |
| Leitura remota usando um cache novo e vazio | Passou; não substitui o teste em outro dispositivo |
| Importação sintética remota repetida | Três baralhos confirmados no banco, mesmos IDs após repetir; registros de teste removidos |
| Importação de rascunho, cartas, Escolhido, nome e preferências visuais | Payload integral confirmado remotamente, incluindo preferências globais quando ausentes no baralho |
| Baralho selecionado em `mytragor_play_deck` | Incluído quando exclusivo; não contado novamente quando já está em `mytragor_decks` |
| Reimportação após editar a cópia remota | Edição e versão remotas preservadas, sem sobrescrita |
| Botão de importação na interface real, com respostas de confirmação simuladas | Cancelar não gravou; aceitar confirmou dois baralhos no Supabase; repetir manteve os mesmos IDs |
| Rede interrompida ao salvar/importar no cliente configurado | Falhas sinalizadas, sem sucesso falso; origem sintética preservada |
| Logout na interface local e remoção da sessão no SDK | Passaram; sessão nula e interface de visitante |
| Solicitação real de recuperação de senha | Aceita pelo Auth; recebimento confirmado pelo responsável |
| Recuperação completa e login com a nova senha no computador | Confirmados pelo responsável, sem verificação dessa sequência na aba compartilhada |
| Auth A/B real no Supabase hospedado de São Paulo | Passou nos dois sentidos com contas distintas confirmadas pelo Auth |
| Listagem e GET/PATCH/DELETE por ID de baralho alheio | HTTP 200 com zero registros visíveis ou afetados; conteúdo e proprietário intactos |
| Troca de proprietário de baralho/perfil e INSERT com dono alheio | HTTP 403, PostgreSQL `42501`, nas duas contas |
| Perfis privados A/B: listagem, leitura e atualização cruzadas | Sem acesso cruzado; perfis existentes, incluindo versões, preservados integralmente |
| A → logout → B no mesmo navegador | Visitante sem dados privados; lista, perfil, rascunho e seleção de B sem dados de A; caches separados |
| Corrida de leitura de perfil durante logout/troca | Reproduzida e corrigida; regressões automatizadas passaram; rechecagem no navegador após a correção interrompida por perda de conexão da ferramenta |
| Limpeza do teste hospedado A/B | Somente dois baralhos e duas chaves locais temporários removidos; dados anteriores preservados |
| Outro dispositivo, baralhos pessoais reais e partidas completas multiplayer/solo | **Pendentes** |
| Variáveis/deploy Vercel | Não realizados; publicação adiada, com data a definir ao final |

Na validação local do montador, o script já existente de Vercel Insights
retornou `text/html` no Vite, gerando `Unexpected token '<'`. Esse recurso
de analytics de produção não foi alterado; as verificações de acessórios
passaram apesar desse erro local.

Na rodada específica de importação, a aba autenticada em `localhost:5173`
não tinha baralhos locais nem baralho selecionado. Foram usados dados temporários
em um armazenamento isolado em memória, com gravação e leitura no Supabase real.
A comparação confirmou os dados importados, a leitura com cache novo e a
preservação dos registros anteriores e do armazenamento real do navegador.
A interrupção simulada da requisição de importação foi rejeitada, sem falso
sucesso nem cache de sucesso; a rede foi restaurada e a ausência dos registros
temporários foi verificada.

Também foi exercitado o botão na interface real, em uma aba auxiliar autenticada,
com dois baralhos temporários nas chaves locais antes ausentes. As respostas
ao pedido de confirmação foram simuladas: cancelar não gravou, aceitar confirmou
dois registros no Supabase e repetir não duplicou. As fontes permaneceram intactas
durante a importação; ao final, somente os dados temporários foram removidos.
A aba original continuou autenticada, com zero candidatos locais e zero baralhos
remotos, como antes do teste. Isso não comprova importar baralhos pessoais de
outro navegador ou origem.

### Validação hospedada com duas contas reais

O responsável autorizou a conta já conectada como A e autenticou uma segunda
conta B pela interface. As duas identidades foram confirmadas pelo Auth hospedado,
no projeto de São Paulo, sem uso de credenciais administrativas nos testes.
Cada conta criou um rascunho temporário e conseguiu ler o próprio registro.
As requisições REST autenticadas de A contra B e de B contra A retornaram zero
registros para listagem filtrada, leitura por ID, atualização e exclusão.
As tentativas de alterar o proprietário e criar um baralho para a outra conta
foram negadas com HTTP 403 / `42501`. O mesmo isolamento foi confirmado nos
perfis privados existentes, sem mudar campos, versões ou timestamps.

Na mesma aba, foi executado logout de A e login em B. O modo visitante não
carregou dados privados; em B, a lista real de baralhos exibiu apenas o rascunho
de B. Os dados privados de A permaneceram nas chaves próprias, sem serem lidos
como rascunho, seleção ou cache de B. Ao terminar, os dois baralhos temporários
foram excluídos pelas respectivas contas e as duas chaves locais de teste foram
removidas somente após conferir seu conteúdo. Listas remotas, perfis e
preferências anteriores foram comparados e preservados.

Foi encontrada uma corrida de interface: uma leitura de perfil iniciada antes
do logout podia terminar depois dele e mostrar um alerta indevido de troca de
conta. A leitura obsoleta agora é cancelada com registro de depuração, sem aplicar
o perfil, e uma renderização antiga não atualiza os campos da nova conta.
Erros reais de rede continuam sendo propagados; as proteções de gravação e as
políticas remotas não foram alteradas.
As regressões confirmaram o descarte do perfil atrasado, a preservação do cache
de B, a proteção dos campos contra renderização antiga e a propagação dos erros
de rede da conta atual. `test:accounts`, `tsc --noEmit` e o build Vite passaram.
A tentativa de repetir a checagem de logout no navegador após a correção foi
interrompida por perda de conexão da ferramenta com o navegador, inclusive após
o responsável reabrir a aba. Essa rechecagem visual permanece pendente; os
resultados A/B e a limpeza remota acima foram observados antes dessa interrupção.

O build conserva os avisos existentes sobre scripts clássicos HTML não
empacotados (analytics/mobile/cartas); eles permanecem referências estáticas.
Não houve publicação em produção.

Antes de publicar, testar no projeto remoto autorizado e apresentar resultados:

- Cadastro, entrega/confirmação por e-mail externo, login, restauração/renovação
  de sessão, logout, recuperação e definição de nova senha em outro dispositivo.
- Usuário A não lê/atualiza/exclui dados de B, inclusive por requisições diretas
  à REST API com o token público/autenticado. Visitante não acessa perfis/decks.
- CRUD e rascunhos, baralho completo no lobby multiplayer e solo, acessórios.
- Importação opcional duas vezes sem duplicação; conta diferente sem importação.
- Desconexão durante salvar/importar; dois dispositivos editando a mesma versão;
  troca de conta sem mistura; originais intactos em todas as falhas.

## Documentação oficial consultada

- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/guides/auth/redirect-urls
- https://supabase.com/docs/guides/auth/auth-smtp
- https://supabase.com/docs/guides/database/postgres/row-level-security
