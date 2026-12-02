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

## Lançamento programado de contas e baralhos (somente preparado localmente)

**Ainda não está efetivamente agendado em produção.**
A nova [migração 003](migrations/202612020003_feature_releases.sql) não foi
aplicada remotamente, os hooks Auth não foram ativados e não houve push/deploy.
O código está na branch `feature/scheduled-accounts-launch`, preservando o
trabalho local anterior. Não publicar apenas o cliente como se isso protegesse
as APIs existentes.

### Calendário e administração

- `mytragor_feature_releases`: `id` estável, `name`, `starts_at` (`timestamptz`),
  `control` e `updated_at` atualizado pelo banco. O primeiro registro é
  `accounts_and_decks`, **20/12/2026 às 10h de Brasília**,
  **`2026-12-20T13:00:00Z`**.
- `scheduled`: abre quando `statement_timestamp() >= starts_at`.
  `forced_off`: bloqueia inclusive testadores antecipados.
  `forced_on`: libera independentemente da data.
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

Na inspeção somente leitura desta tarefa, o projeto hospedado estava **sem hooks
configurados**. Não foram adicionados/ativados durante os testes.
Criar as funções SQL não habilita os hooks no serviço hospedado.
O [config.toml](config.toml) prepara essa ligação apenas para uma futura stack
Supabase **local/isolada**; não altera o painel remoto.
Se já houver hooks na próxima inspeção, compor as regras antes de substituí-los.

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

### Deploys e previews conferidos sem mudanças

Inspeção em 02/12/2026:

| Plataforma | Produção | Outras branches/previews |
| --- | --- | --- |
| Vercel, `mytragors-projects/mytragor-battle-sim` | `main`, integração Git com criação de deploys habilitada | Tratar push da branch de trabalho como capaz de publicar preview automaticamente; não foi feito |
| Railway, serviço `Mytragor-battle-sim`, projeto `fortunate-delight` | `main`, auto-deploy ativo | Só existe `production`; **PR Environments desabilitado** |

Na Vercel, as consultas somente leitura do projeto e das variáveis não encontraram
URL/chave Supabase configuradas nem variáveis compartilhadas. Portanto os previews
atuais não têm conexão Supabase configurada por essas variáveis. Não existe
preview Railway para comparar. Conferir novamente antes de qualquer push,
incluindo eventuais overrides por branch; configurações podem mudar.

O arquivo local ignorado `client/.env.local` aponta para o projeto de São Paulo.
Ele **não foi alterado**, copiado para preview nem usado para gravar dados de
teste. Os testes usam PGlite/HTTP interceptado em memória, não esse banco.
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

**Limite:** os hooks SQL e o contrato do SDK foram testados com HTTP Auth
simulado; não foi executado GoTrue real nesta máquina (sem Docker/Supabase CLI).
Isso não substitui testar as rotas Auth hospedadas depois de configurar os hooks.

Antes de qualquer alteração/publicação, apresentar e obter autorização para:
1. Inspecionar novamente São Paulo e aplicar **somente a migração 003**; não
   reaplicar 001/002 nem usar `db push` sem reconciliar o histórico manual.
2. Configurar e habilitar os dois Auth Hooks. A alteração será imediata no
   projeto inteiro, inclusive outros ambientes que eventualmente o compartilhem.
3. Configurar cliente/servidor e um projeto Supabase isolado para previews,
   sem alterar o calendário de produção para testes.
4. Antes de push, informar que Vercel pode publicar preview da branch e que
   `main` publica cliente Vercel + servidor Railway. Revisar todo o trabalho
   acumulado que entrará no commit, não apenas esta migração.
5. Validar em produção cadastro/login/refresh diretos bloqueados antes da data,
   acesso antecipado autorizado, RLS A/B/visitante, recuperação, suspensão sem
   perda, salas e retomada. Só então informar que está efetivamente agendado.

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
