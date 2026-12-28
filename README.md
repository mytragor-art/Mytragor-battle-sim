# Mytragor Sim

Simulador multiplayer com frontend em Vite + TypeScript e backend em Colyseus + Express.

Quando um efeito busca ou adiciona uma carta à mão, os jogadores e espectadores
veem a carta escolhida. As demais opções da busca, a mão inicial, o mulligan e
as compras (inclusive por efeito) não são revelados por essa regra.

## Contas e baralhos (Supabase, etapa 1)

Cadastro/login por e-mail, recuperação de senha, apelido e baralhos por conta:
veja [configuração, migração segura e checklist de validação](supabase/README.md).
Cadastro exige apelido exclusivo, ignorando caixa, acentos e espaços extras.
Cada conta pode guardar até 15 baralhos na nuvem; o limite não se aplica ao modo local.
Sem Supabase, o teste local mostra **Modo visitante** e guarda baralhos no navegador.
No celular, toque em **Salvar** na barra inferior. Se faltar o nome, o montador abre o campo para
preenchimento; depois de nomear o baralho, toque em **Salvar** novamente. Se aparecer a escolha de
fragmento, selecione uma opção e toque em **Continuar** para concluir o salvamento.
**Contas indisponíveis** indica falha na consulta; **Contas: em breve** indica
que o banco confirmou que o acesso ainda não está liberado.

Em 22/12/2026, a consulta pública de `accounts_and_decks` confirmou a liberação
no Supabase. Com a integração ativa, jogar solo ou PvP exige login; assistir não.
O build de produção da Vercel exige `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`
e `VITE_SERVER_URL` (`wss://`). O servidor no Railway ou com `NODE_ENV=production`
valida `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY` antes de abrir a porta.
Essas verificações locais de configuração não confirmam conectividade ou validade
das chaves. Publique cliente e servidor juntos e valide login, retorno de e-mail,
baralhos e entrada em partidas no domínio publicado.

**Estado em 04/12/2026:** calendário, hooks Auth, estatísticas e limite de contas
aplicados no Supabase autorizado e testes reais A/B concluídos. A publicação foi
adiada por decisão do responsável para uma janela sem partidas. Não houve push
nem merge; Vercel/Railway continuam no commit `e62076d`. O botão do site ainda
não acompanha o calendário até a publicação da versão nova.

## Ambientes

O projeto foi preparado para trabalhar com dois ambientes:

- `teste`: seu simulador pessoal para experimentar cartas, imagens e regras novas.
- `producao`: versão estável para os jogadores.

O recomendado é manter um único repositório com duas branches:

- `main`: produção.
- `dev`: teste.

Fluxo sugerido:

1. Você desenvolve e valida na branch `dev`.
2. Publica o ambiente de teste usando as variáveis de `teste`.
3. Quando aprovar, faz merge para `main`.
4. Publica a versão dos jogadores com as variáveis de `producao`.

## Configuração do cliente

O frontend agora aceita a URL do backend por variável de ambiente `VITE_SERVER_URL`.

Arquivos de exemplo:

- `client/.env.test.example`
- `client/.env.production.example`

Exemplo local para teste:

```bash
cd client
copy .env.test.example .env.test
npm.cmd run dev:test
```

Se nenhuma variável for definida, o cliente usa automaticamente o host atual com porta `2567`.

### Capas do simulador

As capas ficam em `client/public/bgambientes/pagina desktop.png` e
`client/public/bgambientes/pagina mobile.png`. Substitua essas imagens em PNG
mantendo os caminhos para preservar o enquadramento, as sobreposições e a
troca responsiva já usados pelas páginas.

## Configuração do servidor

O backend aceita:

- `PORT`: porta do servidor Colyseus.
- `CORS_ORIGIN`: origem ou lista de origens liberadas, separadas por vírgula.

Arquivos de exemplo:

- `server/.env.test.example`
- `server/.env.production.example`

Exemplo local:

```bash
cd server
npm install
npm run dev
```

Sem `CORS_ORIGIN`, o servidor aceita qualquer origem. Para produção, defina explicitamente o domínio do client.

## Scripts do cliente

Em **Baralhos Salvos**, a Curva de Fragmentos agrupa as cartas pelo custo impresso (0 a 6 e 7+),
contando todas as cópias. O custo médio usa os valores reais, inclusive acima de 7; Escolhidos e
fragmentos visuais não entram no cálculo. Cartas não reconhecidas são indicadas fora do cálculo.
O **Gráfico de Poder** compara os totais de Ataque (acima do eixo) e Resistência (abaixo),
na mesma escala, somando os atributos base dos Aliados e suas cópias. Escolhido, bônus de
equipamentos e efeitos condicionais não entram nessa soma. Os dois gráficos também aparecem
no montador e atualizam ao adicionar, remover, limpar, importar ou aplicar um baralho pronto.

Durante o mulligan, um aviso persistente mostra a ordem definida pela iniciativa: quem joga primeiro
segue a curva base ímpar (1, 3, 5, 7, 9, 10); quem joga depois, a par (2, 4, 6, 8, 10).
O aviso continua visível depois de confirmar a mão, até o fim do mulligan, inclusive ao reconectar.
Validação dessas interfaces: `npm.cmd --prefix client run smoke:deck-insights`.

**Copiar código** exporta o formato compacto `MTG2:`, com identificadores permanentes de cartas,
texto UTF-8 e uma soma de verificação para detectar cópias incompletas ou alteradas. Escolhido,
ordem e quantidade das cartas, nome do baralho e fragmento visual são preservados. A importação
continua aceitando os códigos antigos `MTG:` e os baralhos prontos existentes, sem cadastro ou
consulta ao servidor. Clientes antigos precisam ser atualizados para importar `MTG2:`.
Em `client/public/ui/deckCode.js`, os índices de `CARD_NAMES` e `FRAGMENT_IMAGES` são permanentes:
apenas acrescente entradas ao final, sem reordenar, remover ou reutilizar índices. Renomeações
de cartas precisam manter o nome antigo em `aliases`. Cartas novas ainda sem índice são exportadas
por nome. Validação de compatibilidade, integridade e redução de tamanho:
`npm.cmd --prefix client run smoke:deck-codes`.

**Copiar link** gera `https://seu-dominio/ui/deckbuilder.html?lista=CODIGO`, codificando o parâmetro
para URL. Abrir esse endereço importa automaticamente o baralho no montador, sem salvá-lo ou
sobrescrever um baralho existente; o jogador revisa e salva quando desejar. O parâmetro `lista`
tem prioridade sobre `edit=1`, sem apagar o rascunho de edição anterior. O campo de importação
também aceita o link completo. Links com códigos antigos `MTG:` continuam funcionando.

```bash
cd client
npm install
npm.cmd run dev
npm.cmd run dev:test
npm.cmd run build:test
npm.cmd run build:prod
```

### Padrão para incluir ou substituir ilustrações de cartas

Toda arte nova ou substituída deve usar o formato **63 × 88 mm incluindo as bordas pretas**.
Coloque o original na pasta da categoria em `client/public`, nunca diretamente em
`publicadas`. Para uma nova coleção, use uma subpasta de `coleções`.
Em desenvolvimento, execute `npm.cmd run assets:thumbs` em `client` após a troca
e confira a moldura e os créditos na prévia. Não recorte o original manualmente.

Os builds do cliente regeneram automaticamente as artes de exibição e miniaturas em `client/public/publicadas` antes do `vite build`.
Isso evita que a grade do deckbuilder e de decks salvos fique com thumbs antigas quando a arte original muda mantendo o mesmo nome.
Para atualizar somente as miniaturas dos equipamentos, execute `npm.cmd run assets:thumbs -- --folders equip` na pasta `client`.
Para as artes dos aliados, execute `npm.cmd run assets:thumbs -- --folders allies`.
O gerador também salva artes de exibição em PNG em `client/public/publicadas`,
recortando somente as margens pretas externas das cartas e preservando os créditos
do ilustrador. A carta inteira, incluindo a borda preta, tem proporção **63:88**.
A arte é centralizada sem distorção, com margem mínima equivalente a 1 mm
por lado e miniaturas padrão de 378 × 528 px.

**Exceção — Full Art:** use `full-art` no nome do arquivo (ex.: `ranza-full-art.png`)
ou da pasta. O gerador remove a sangria preta externa e preenche o formato 63:88
sem adicionar bordas. Se a proporção da arte for diferente, o recorte central
pode atingir as extremidades; confira os créditos e os textos antes de publicar.

Os PNGs originais não são modificados. As miniaturas usam o mesmo
recorte, e o jogo exibe essas cartas sem cortar suas laterais com `object-fit: cover`.
Jogo, baralhos, lobbies e galeria usam as versões recortadas.
Ao substituir artes mantendo os nomes, atualize também `ASSET_CACHE_VERSION` no jogo (`client/src/pages/game.ts` e `game.js`)
e em `client/public/ui/deckShared.js`, junto da versão desse script em `deckbuilder.html` e `decks_salvos.html` e de `cartas.js` nas páginas do jogo e lobbies, para invalidar o cache do navegador.

As 36 artes novas de aliados usam a ordem **Ataque → Resistência → Vida**, também aplicada à barra em campo e às prévias do jogo e do deckbuilder (desktop e celular).
Esta atualização é visual: os valores e efeitos do catálogo continuam valendo, mesmo quando a impressão da nova arte diverge. Os identificadores antigos das imagens continuam reconhecidos.
Em toda troca de layout, compare também o texto impresso com o catálogo e com o efeito implementado, não apenas os atributos. OCR é auxiliar: confirme a leitura na imagem, desconsidere o texto narrativo e separe redação equivalente de mudança de regra.
Os textos equivalentes das novas artes foram alinhados ao catálogo. A arte corrigida de Aerin Nieloy agora corresponde ao jogo: Interpor e +1 de Vida para Cidadãos, com Ataque 2, Resistência 1 e Vida 6. A miniatura e o cache da arte foram atualizados sem mudar suas regras.
Charlatão da Vila teve a mudança de regra confirmada: ao ser convocado, o jogador pode recusar a compra e o descarte sem consumir a ativação. Ao aceitar, compra 1 e deve descartar 1; o efeito só pode ser ativado uma vez por turno, mesmo entre cópias.
As 14 novas artes de Escolhidos, Ambientes e Equipamentos também estão integradas. Gere suas miniaturas com `npm.cmd run assets:thumbs -- --folders chosens,envs,equip`. Baralhos salvos com as imagens antigas dos quatro Escolhidos exibem as novas artes sem alterar seus dados.
As 14 Magias, 4 Truques e 4 Fragmentos completam a atualização (`npm.cmd run assets:thumbs -- --folders spell,trick,fragments`). Constrição mantém o nome antigo “Contrição” como alias e o mesmo código de baralho.
Alerta de Fuga só reage quando um aliado do seu lado vai ao cemitério por combate, não por efeitos. Ajuda do Povo convoca automaticamente até dois Totens conforme as vagas. A arte corrigida de Sede de Vingança confirma o limite de uma ativação por turno.
Catedral Ensolarada agora oferece +2 de Vida a um aliado do próprio lado na Preparação, inclusive quando entra em campo nessa fase. O bônus expira no início do próximo turno do jogador e não conta como cura; duas Catedrais não acumulam o bônus.
Nesta leva, foram confirmadas a mudança de regra da Catedral e a correção do custo do Orbe de Absorção para **4 fragmentos**. A nova imagem de Campos Ensanguentados já traz o nome correto; sua miniatura e o cache foram atualizados.
Pendências nas artes: Leafae e Redoma Santa imprimem cura apenas do próprio lado, enquanto o jogo mantém aliados em campo; Orbe de Absorção imprime deslocamento obrigatório, mas o jogo mantém a escolha opcional, sem mudança autorizada nesse efeito.
Valide com `node --test scripts/card-layout-smoke.mjs scripts/stable-rendering-smoke.mjs scripts/deck-insights-smoke.mjs` na pasta `client`.
Para as regras, compile o servidor (`npm.cmd run build` em `server`) e rode `node --test scripts/activation-engine-smoke.mjs scripts/aranhas-engine-smoke.mjs scripts/field-choice-catalog-smoke.mjs` em `client`. O teste de escolhas do Agiota usa a ativação direta no campo, seguida da escolha da carta na mão e do alvo do efeito.

## Ranza: revisão de balanceamento

Nenhum jogador pode atacar no próprio primeiro turno, mesmo com Investida.

Com o campo cheio, a IA só ativa o Agiota para convocar um aliado se aceitar a substituição.

As duas habilidades de Ranza beneficiam apenas aliados de **custo 3 ou menos**.
Aliados de custo 4 ou mais não podem atacar inimigos dispostos por esse efeito e
não ativam sua compra de carta, mesmo ao derrotar um inimigo exaurido.
A compra continua limitada a uma vez por turno e exige enviar o aliado derrotado
ao cemitério; fichas que desaparecem não a ativam. A IA usa o mesmo limite.
A arte e sua miniatura acompanham essa revisão; baralhos salvos mantêm seus IDs.
O novo frame do Ranza usa o mesmo caminho de imagem, sem o sufixo "(2)",
com miniatura regenerada e cache atualizado no jogo, nos lobbies e nos baralhos.
A troca é visual: o texto impresso menciona derrotar um personagem e tirá-lo do
campo, mas a compra no simulador continua exigindo enviar um aliado ao cemitério.

Validação: `npm.cmd --prefix server run build`, seguida de
`npm.cmd --prefix client run smoke:ranza-combat` e
`npm.cmd --prefix client run smoke:ranza-engine`.

Se o backend local estiver executando `node dist/index.js`, o build sozinho
nao atualiza as regras carregadas nesse processo. Depois de encerrar as partidas
locais, reinicie esse backend e teste uma nova partida pelo endereco local.
Isso nao atualiza o servidor publicado.

## Valbrak e cura

Valbrak compra uma carta na primeira convocação de um Cidadão em cada turno,
inclusive no turno do oponente por convocação especial. Convocações normais,
especiais e fichas compartilham o limite; sem espaço para convocar, não há compra.

Curas podem ser ativadas em personagens com vida cheia, mas só contam como cura
quando recuperam vida de fato. Leafae e Porco-espinho Furioso não recebem marcadores
por cura zero. O limite de vida considera equipamentos, bônus e marcadores atuais;
curar o Escolhido não ativa o efeito de Leafae, que exige um aliado curado.

Validação: `npm.cmd --prefix server run build`, seguida de
`node client/scripts/activation-engine-smoke.mjs`.

## Combate: Interpor e Desafio

Desafio continua restringindo a escolha do alvo inicial do ataque. Depois de declarado um ataque válido,
outro aliado com Interpor pode bloquear, mesmo quando o alvo tem Desafio. O bloqueador precisa estar
vivo e não exaurido; ao interpor, fica exaurido e recebe o ataque no lugar do alvo original.
Decisões de combate, incluindo Interpor, mantêm o modal centralizado com imagens, nomes e
identificação do atacante e do alvo original antes das opções. Atualizações do campo não
substituem esse modal pela seleção direta nas cartas.
Os modais usam fundo azul-noite opaco, detalhes dourados e ações textuais para recusar efeitos.
O contexto e os custos ficam visíveis; a prévia ampliada e os detalhes da carta podem ser abertos
em “Consultar carta e detalhes”. “Ver campo” minimiza sem responder, enquanto “Cancelar” envia
o cancelamento da escolha. Listas longas rolam sem esconder o cabeçalho; a espera usa uma janela compacta.

Teste de regressão (servidor e cliente): `npm.cmd --prefix server run build`, seguido de
`npm.cmd --prefix client run smoke:interpor-combat`.

## Indicação pública dos ataques

Jogadores e espectadores veem uma seta do atacante ao alvo, destaques nas duas cartas
e um aviso textual, mesmo quando não há reação disponível. A declaração permanece por
pelo menos 750 ms antes da apresentação do resultado; Interpor identifica o alvo original
e redireciona a seta ao bloqueador. Ataques negados também são identificados.
Decisões privadas não são atrasadas nem expostas ao espectador. A pausa é somente visual:
o servidor continua sendo responsável pelas regras e pelo dano. Uma reconexão ou entrada
durante uma reação recupera a indicação pública da partida.

Validação: `npm.cmd --prefix server run build`, seguida de
`npm.cmd --prefix client run smoke:combat-presentation` e
`npm.cmd --prefix client run smoke:interpor-combat`.

## Apresentação do campo

No celular, os D20 da iniciativa rolam em uma área centralizada na tela, tanto em pé quanto deitado.
Se o 3D estiver indisponível, os dados aparecem em SVG com os mesmos resultados.

Os campos são espelhados verticalmente: aliados e Escolhidos ficam frente a frente, perto do centro,
e os fragmentos nas bordas externas (os do oponente no alto, os seus embaixo). Os fragmentos mantêm
o tamanho de carta e a sobreposição horizontal; aliados, Escolhidos e ambientes são um pouco maiores.
A faixa de identificação e os intervalos junto aos controles centrais são compactos para aproximar
os personagens sem reduzir o tamanho das cartas.
Fragmentos disponíveis mostram a frente; indisponíveis mostram o verso, sem transparência.
Os slots de ambiente ficam dentro de cada playmat, à lateral e perto da divisória central, sem
moldura ou título adicional. No celular em pé, ficam na mesma lateral das pilhas para não reduzir
a largura dos aliados. Os mesmos slots e ações de consulta e arraste são preservados.
Equipamentos vinculados mostram uma faixa sob seu personagem, também espelhada no campo do oponente;
passe o mouse ou use a consulta por toque para ver a carta inteira.
As faixas são compactas e a linha de suportes não estica os espaços vazios: os fragmentos continuam
abaixo dos aliados, mas ficam mais próximos deles (com o movimento espelhado para o oponente).
Suportes sem vínculo continuam em sua própria faixa. Slots, índices, regras e ações não são alterados
por essa organização visual.

A mão do jogador fica sobreposta à borda inferior, podendo cobrir parte dos fragmentos sem reservar
uma faixa que reduza o campo. As cartas formam um leque discreto, centralizado, com sobreposição
adaptativa e destaque por mouse ou teclado. Quando a quantidade não cabe sem prejudicar a seleção,
a mão permite rolagem horizontal, inclusive por toque. Os custos ficam na parte exposta das cartas;
no PC, a altura da mão acompanha o espaço liberado pelos fragmentos, mantendo a maior parte das cartas
visível, e somente a carta apontada ou focada sobe para consulta.
Cliques, arraste e consulta por toque são preservados. Em celulares deitados, a base da mão é recortada
para não invadir a linha dos personagens; a consulta continua mostrando a carta inteira.
O oponente tem uma faixa centralizada com contagem de cartas, versos de tamanho fixo e sobreposição
adaptativa em todas as telas; mãos muito numerosas permitem rolagem sem ocultar cartas nem revelar sua frente.
Cartas e imagens que não mudaram são reaproveitadas nas atualizações da partida, evitando piscadas
na mão, no campo e nas pilhas. Compras e entradas reais continuam animadas; estados, custos disponíveis
e marcadores continuam sendo atualizados normalmente.
Magias não exigem espaço livre nos suportes. Com uma única vaga entre os aliados, **Ajuda do Povo**
convoca um **Cidadãos Unidos**. Toque na magia na mão ou arraste-a para a vaga.

Na preparação do seu turno, todas as cartas com custo disponível e condições de entrada atendidas
recebem brilho, independentemente da seleção. O destaque acompanha os fragmentos restantes a cada
atualização da partida. Truques reativos não recebem esse brilho: seus gatilhos continuam sendo
oferecidos pelas escolhas de reação existentes.
Os destaques usam contorno luminoso e halo curto: dourado para cartas jogáveis, atacante selecionado
e poder do Escolhido; vermelho para atacantes disponíveis; verde para alvos válidos; coral para
o alvo apontado; azul para escolhas de efeito; turquesa para destino de arraste. A aura do Escolhido
pulsa suavemente apenas no contorno e fica estática com a preferência de movimento reduzido.
Efeitos com alvos identificáveis no campo, como Mãos Flamejantes, permitem escolher diretamente nas
cartas destacadas, por clique, toque ou Enter/Espaço, sem abrir modal. Uma indicação curta mostra
a instrução, o prazo e as opções de cancelar ou confirmar seleções múltiplas, quando permitidas.
Os mesmos IDs e limites de escolha são enviados ao servidor; dano, custos, gatilhos e regras não mudam.
As escolhas diferenciam alvo de efeito (azul), ativação (violeta) e substituição de aliado com campo
cheio (laranja). A instrução identifica a ação também por texto e fica junto das cartas destacadas,
abaixo ou acima delas conforme o espaço; escolhas que abrangem os dois campos usam a divisória central
quando há espaço sem cobrir as cartas.
O aviso acompanha redimensionamento, rolagem e atualizações do campo, sem cobrir as cartas quando há espaço.
Buscas, cartas fora da mesa e escolhas ambíguas continuam no modal original centralizado.
Os modais de confirmação de ataque e espera também permanecem na posição original.

Escolhas diretas revisadas no catálogo:

- Dano e cura: Mãos Flamejantes, Aranhas Negras, Milícia (as duas etapas), Cervo de Galhos Brancos,
  Pica-pau Agulheiro, Troca de Energia, Tônico Revigorante, Fruto Abençoado, Redoma Santa e o poder de Leafae.
- Controle, bônus e remoção: Aranhas Negras, Executor, Goblin Sabotador, Profanação de Terreno,
  Controle de Correntezas, Quebra-Aço, Sede de Vingança, Invasão de Cativeiro e Bem Treinado.
- Catedral Ensolarada, pagamento alternativo com Aranhas Negras, Agiota e substituição de aliados
  também usam os alvos do campo. Em cartas de escolha A/B, a decisão do efeito continua no modal;
  somente a etapa seguinte de selecionar um alvo no campo dispensa o modal.
- Interpor permite clicar no bloqueador: Jabuti Barreira, Gladiador Impenetrável, Aerin Nieloy e O Protetor.
  A opção de não interpor permanece disponível na indicação da escolha.
- Para equipar Lâmina Serralhada, Manto de Couro, Orbe de Absorção, Redoma Santa,
  Aranhas Negras, Quelíceras ou Livro Arcano Instável, clique diretamente no portador destacado.
  Ao destruir ou deslocar equipamentos acoplados, os elegíveis se abrem temporariamente em cartas
  inteiras separadas, sobre a faixa de suportes/fragmentos, sem cobrir os portadores ou redimensionar
  o campo. A mão fica oculta apenas durante essa seleção para não cobrir os equipamentos.
  Cada equipamento selecionável identifica o personagem ao qual está acoplado, o lado e a posição
  (ou Escolhido), tanto no campo quanto no modal, distinguindo inclusive cópias de personagens iguais.
  Passar o mouse ou focar o equipamento ilumina seu personagem em roxo. No celular, segurar por
  450 ms mostra o mesmo destaque sem selecionar; um toque rápido continua selecionando normalmente.
  Nessas escolhas, os destaques substituem o painel de instruções. Somente os controles necessários
  (Cancelar, Confirmar ou prazo) aparecem, sem painel e em espaço próprio acima do campo, sem cobrir cartas.
  Ao escolher, cancelar ou esgotar o prazo, as faixas compactas e a mão voltam ao normal.

Escolhas da mão, deck e cemitério continuam no modal, mesmo quando existe uma cópia idêntica no campo.
Isso inclui buscas, descartes, Orbe de Absorção e a decisão de topo do Livro Arcano Instável;
confirmações de ativação de truques também permanecem no modal.
Efeitos de entrada reavaliam os alvos quando a atualização do campo chega, sem reiniciar o prazo da escolha.

Espionagem Sorrateira pede confirmação sem mostrar cartas inimigas. Cancelar nessa etapa preserva
a magia e os Fragmentos. Confirmar gasta ambos antes de revelar a mão; depois da revelação não há
cancelamento ou devolução. O descarte é obrigatório se houver carta elegível. Sem cartas elegíveis,
o jogador pode concluir a visualização, mas a magia continua gasta. Respostas inválidas após revelar
são notificadas e resolvem a primeira opção elegível, sem permitir reutilizar a magia.
Teste dessa transação: `npm.cmd --prefix server run build` e
`node client/scripts/activation-engine-smoke.mjs`.

Testes de apresentação: `npm.cmd --prefix client run smoke:field-layout` e
`npm.cmd --prefix client run smoke:hand-layout`.
Testes de escolhas: `npm.cmd --prefix client run smoke:field-choice`; para conferir o catálogo
contra as escolhas reais do motor, execute `npm.cmd --prefix server run build` e depois
`npm.cmd --prefix client run smoke:field-choice-catalog`.

## Estatísticas de uso (sem Vercel Pro)

Abra `/stats.html` no frontend ou use o link **Estatísticas** na página inicial.
O painel consulta o backend configurado em `VITE_SERVER_URL` e não usa eventos pagos da Vercel.

- Escolhidos: participações em partidas que chegaram à abertura do mulligan.
- Cartas nos baralhos: uma ocorrência por carta diferente em cada participação.
- Jogadas: cartas resolvidas da mão que emitem `card_played`, inclusive gratuitas. Não inclui tokens gerados nem reações que só emitem `effect_log`.
- Filtros: PvP (os dois jogadores), Solo (humano), IA (oponente solo), ou todos; últimos 7, 30 ou 90 dias UTC.
- Público: somente nomes das primeiras 10 posições por categoria, sem contagens, cópias ou taxa de vitória, inclusive na resposta da API. Não há polling no painel.
- Reconexões e espectadores não contam novamente. Não há histórico retroativo de vitórias.

### Estatísticas no Supabase — banco pronto, publicação pendente

`MYTRAGOR_STATS_BACKEND=file` continua sendo o padrão. O modo `supabase` permite
consultas administrativas de cartas nas listas salvas, presenças/cópias/jogadas em
partidas, Escolhidos, vitórias/derrotas/empates, tamanho da amostra e win rate.
PvP, humano solo e IA ficam separados. Dados completos não são enviados à página pública.

As listas salvas incluem rascunhos e representam o estado atual, não partidas.
Os fatos das partidas são snapshots independentes produzidos pelo servidor:
edição/exclusão posterior do baralho não muda o histórico. Não incluem conta,
nome do jogador/baralho, IP, sessão, token ou identificação da sala.
Só resultados finais entram no denominador do win rate; abandonos e partidas
sem resultado não viram derrotas artificiais. Não é uma classificação competitiva.

Veja [migração, segurança e ativação controlada](supabase/README.md#estatísticas-no-banco-publicação-pendente)
e [consultas administrativas prontas](supabase/statistics-reports.sql).
Migrações e catálogo aplicados em São Paulo. Variáveis de produção preparadas
sem deploy; o backend online ainda é a versão antiga e não usa o banco de estatísticas.
Nenhum serviço pago ou volume novo foi criado. A fila não confirmada em disco
efêmero pode ser perdida num redeploy; registros já confirmados ficam no Supabase.
Cliente e backend precisam ser publicados coordenadamente pela mudança do contrato público.

Teste isolado, sem conexão com o banco hospedado:

```bash
npm.cmd --prefix server run build
npm.cmd --prefix client run test:database-stats
```

### Persistência no Railway — configuração necessária em produção

O arquivo local **não sobrevive obrigatoriamente a redeploys** em discos efêmeros.
No serviço do backend, configure um volume persistente, por exemplo montado em `/data`.
O coletor usa automaticamente `RAILWAY_VOLUME_MOUNT_PATH`, ou defina `USAGE_STATS_FILE=/data/usage-stats.json`.
Somente configurar a variável **não cria um volume**. O painel avisa quando o caminho persistente não está configurado ou houve erro de armazenamento.
Sem configuração, desenvolvimento local usa `server/.data/usage-stats.json` (quando iniciado pelo script do servidor), ignorado pelo Git.

Em modo `file`, gravações são agrupadas a cada 5 segundos; uma parada abrupta pode perder o último lote.
Esse armazenamento é para **uma única instância do backend**, não múltiplas réplicas escrevendo o mesmo arquivo.
Em modo `supabase`, partidas confirmadas ficam no banco compartilhado. A fila local de
reenvio também precisa de disco persistente e caminho exclusivo por instância;
ela é escrita assincronamente, não garante sobreviver a uma queda anterior à escrita.
Nenhuma infraestrutura paga é provisionada pelo código; confirme a disponibilidade e custo de volumes no plano do seu provedor.

API pública: `GET /usage-stats?mode=solo&days=30` (sem rota pública de escrita).
Teste isolado: `npm.cmd --prefix server run test:usage`.

## GitHub

Foi adicionada uma raiz `.gitignore` para evitar subir:

- `node_modules`
- `dist`
- arquivos `.env`
- logs e arquivos temporários do sistema

Antes de publicar no GitHub, crie seus arquivos reais de ambiente a partir dos arquivos `.example`.

Depois disso, o fluxo é:

```bash
git init
git add .
git commit -m "Initial commit"
git branch -M main
git checkout -b dev
```

## Execução local atual

Servidor:

```bash
cd server
npm.cmd run dev
```

Cliente:

```bash
cd client
npm.cmd run dev
```

Depois abra a URL mostrada pelo Vite, normalmente `http://localhost:5173`.
