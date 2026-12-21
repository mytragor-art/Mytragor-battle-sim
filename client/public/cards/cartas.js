// Arquivo central de cartas para Mytragor
// Adicione novas cartas neste array!

const CARD_DEFS = [
  // --- Escolhidos / Líderes ---
  {
    name: 'Valbrak, O Mago Popular',
    aliases: ['Valbrak, Heroi do Povo', 'layout-valbrak'],
    key: 'valbrak',
    kind: 'leader',
    img: '/chosens/layout-escolhido_valbrak.png',
    classe: 'Mago',
    tipo: 'Anão',
    filiacao: 'Arcana',
    hp: 30,
    maxHp: 30,
    effectA: 'valbrak',
    effectB: 'valbrak_citizen_boost',
    effect: 'valbrak',
    text: '• 1x por turno, quando você convocar um aliado\n"Cidadão", compre 1 carta.\n\n• 1x por turno, você pode pagar 2 fragmentos\nativos, seus aliados "Cidadão" recebem +1 de Ataque\naté o final do turno.'
  },
  {
    name: 'Katsu, o Vingador',
    key: 'katsu',
    kind: 'leader',
    aliases: ['layout-katsuvingador'], img: '/chosens/layout-escolhido_katsuvingador.png',
    classe: 'Guerreiro',
    tipo: 'Humano',
    filiacao: 'Marcial',
    hp: 30,
    maxHp: 30,
    effectA: 'katsu',
    effectB: 'katsu_warrior_burn',
    effect: 'katsu',
    text: '• Aliados "Guerreiro" que você controla, podem atacar\npersonagens que estejam dispostos.\n\n• 1x por turno, se um aliado "Guerreiro" que você\ncontrola derrotar um personagem inimigo por combate\ne tirá-lo do campo, cause 2 de dano no Escolhido do\noponente.'
  },
  {
    name: 'Leafae, Guardião da Floresta',
    key: 'leafae',
    kind: 'leader',
    aliases: ['layout-leafaefloresta'], img: '/chosens/layout-escolhido_leafaefloresta.png',
    classe: 'Druida',
    tipo: 'Elfo',
    filiacao: 'Religioso',
    hp: 30,
    maxHp: 30,
    effectA: 'leafae',
    effectB: 'leafae_vital_guard',
    effect: 'leafae',
    text: '• Sempre que um Aliado que você controla for curado,\ncoloque um marcador "Elo Vital" neste Escolhido.\n\n• Uma vez por turno, você pode remover 3 marcadores\n"Elo Vital" deste Escolhido, então cure 2 de vida de um\nAliado em campo.'
  },
  {
    name: 'Ademais, Aranhas Negras',
    key: 'ademais',
    kind: 'leader',
    aliases: ['layout-ademais'], img: '/chosens/layout-escolhido_Ademais.png',
    classe: 'Clérigo',
    tipo: 'Humano',
    filiacao: 'Sombras',
    ac: 0,
    hp: 30,
    maxHp: 30,
    effectA: 'ademais_spider_mark',
    effectB: 'ademais_spider_burst',
    effect: 'ademais_spider_mark',
    text: '• Quando 1 aliado "Aranhas Negras" for convocado,\neste Escolhido recebe 1 marcador "Aranhas".\n\n• 1x por turno, você pode remover 4 marcadores\n"Aranhas" deste Escolhido, então escolha 1\npersonagem inimigo e cause 3 de dano.'
  },
  {
    name: 'Ranza, o Arqueiro das Trevas',
    key: 'ranza',
    kind: 'leader',
    img: '/coleções/primeiro conflito/Escolhidos/Ranza, o arqueiro das trevas.png',
    classe: 'Guerreiro',
    tipo: 'Humano',
    filiacao: 'Sombras',
    hp: 30,
    maxHp: 30,
    effectA: 'ranza_shadow_archer',
    effectB: 'ranza_shadow_archer_draw',
    effect: 'ranza_shadow_archer',
    text: '• Aliados, custo 3 ou menos, do seu lado do campo,\npodem atacar inimigos que estejam dispostos.\n\n• 1 vez por turno, quando 1 Aliado, custo 3 ou menos, do\nseu lado do campo, derrotar um Aliado do Oponente em\ncombate e enviá-lo para o cemitério, compre 1 carta.'
  },
    // Nota: recebeu stats padrão para ser alvo de ataques/efeitos.
  // Exemplos de outras cartas (adicione todas as cartas reais aqui)
  {
  name: 'Cervo de Galhos Brancos', key: 'cervo_ga_brancos', aliases: ['Cervo dos Galhos Brancos', 'cervo de galhos brancos', 'cervo dos galhos brancos', 'layout-cervogalhosbrancos'], kind: 'ally', img: '/allies/layout-cervobranco.png', cost: 3, classe: 'Criatura', tipo: 'Animal', filiacao: 'Religioso', ac: 0, hp: 3, maxHp: 3, damage: 1, atkBonus: 1, keywords: [], effect: 'curar_animal', effectValue: 1, text: 'Quando este Aliado for convocado, cure 1 de vida de outro aliado "Animal" no seu lado do campo.'
  },
{
  name: 'Cão de Caça Feroz', kind: 'ally', aliases: ['layout-caocacaferoz'], img: '/allies/layout-caoferoz.png', cost: 4, classe: 'Criatura', tipo: 'Animal', filiacao: 'Neutra', ac: 0, hp: 4, maxHp: 4, damage: 4, atkBonus: 4, keywords: ['investida'], text: 'Investida — Este personagem pode atacar no turno que foi convocado.'
},
  {
  name: 'Jabuti Barreira', kind: 'ally', img: '/allies/layout-Jabutibarreira.png', cost: 4, classe: 'Criatura', tipo: 'Animal', filiacao: 'Religioso', ac: 1, hp: 8, maxHp: 8, damage: 1, atkBonus: 1, keywords: ['bloquear'], text: 'Interpor — Este personagem pode bloquear um ataque\ndirecionado a outro personagem.'
  },
  // Carta de teste: Aranhas Negras (aliado de teste)
  {
    name: 'Aranhas Negras, Agiota', kind: 'ally', img: '/allies/layout-agiota.png', cost: 3, classe: 'Ladino', tipo: 'Humano', filiacao: 'Neutra', ac: 0, hp: 4, maxHp: 4, damage: 1, atkBonus: 1, keywords: [], effect: 'agiota', text: '1x por turno, você pode causar 2 de dano neste Aliado, então jogue 1 carta custo 2 ou menos da sua mão, sem pagar o custo em fragmentos daquela carta.'
  },
  {
    name: 'Aranhas Negras, Novato', kind: 'ally', aliases: ['layout-aranhasnovato'], img: '/allies/layout-novato.png', cost: 1, classe: 'Ladino', tipo: 'Humano', filiacao: 'Neutra', ac: 0, hp: 2, maxHp: 2, damage: 1, atkBonus: 1, keywords: [], text: ''
  },
  {
    name: 'Aranhas Negras, Novato', key: 'token_aranhas', kind: 'ally', img: '/tokens/layout-aranhastoken.ai.png', cost: 1, classe: 'Criatura', tipo: 'Animal', filiacao: 'Neutra', ac: 1, hp: 1, maxHp: 1, damage: 1, atkBonus: 1, keywords: [], text: 'Token.'
  },
  {
    name: 'Cidadãos Unidos', key: 'token_povo', kind: 'ally', img: '/tokens/layout-cidadaotoken.ai.png', cost: 0, classe: 'Cidadão', tipo: 'Humano', filiacao: 'Arcana', ac: 1, hp: 1, maxHp: 1, damage: 1, atkBonus: 1, keywords: [], text: 'Token.'
  },
	{
    name: 'Aranhas Negras, Mascote', kind: 'ally', aliases: ['layout-aranhasmascote'], img: '/allies/layout-mascota.png', cost: 6, classe: 'Criatura', tipo: 'Animal', filiacao: 'Sombras', ac: 0, hp: 5, maxHp: 5, damage: 3, atkBonus: 3, keywords: [], effect: 'aranhas_mascote', text: 'Quando este Aliado for convocado, crie até 2 Totens "Aranhas Negras", Criatura, Animal, Neutro, Ataque 1, Resistência 1 e vida 1.'
  },
  {
    name: 'Gladiador Aposentado', kind: 'ally', img: '/allies/layout-gladiadoraposentado.png', cost: 7, classe: 'Cidadão', tipo: 'Humano', filiacao: 'Neutra', ac: 2, hp: 8, maxHp: 8, damage: 6, atkBonus: 6, keywords: [], text: ''
  },
  {
    name: 'Aranhas Negras, Executor', kind: 'ally', aliases: ['layout-aranhasexecutor'], img: '/allies/layout-Executor.png', cost: 7, classe: 'Ladino', tipo: 'Humano', filiacao: 'Sombras', ac: 1, hp: 6, maxHp: 6, damage: 3, atkBonus: 3, keywords: [],
    // Ao entrar, permite banir uma carta; também fornece aura de +1 ATK a aliados com "Aranhas Negras" no nome
    effect: 'ban_on_enter', effectValue: 1, auraTarget: { nameIncludes: 'Aranhas Negras' }, auraScope: 'allies', auraProp: 'atk', text: 'Quando este Aliado for convocado, você pode deslocar uma carta em campo.\nAliados com "Aranhas Negras" no nome, que você controle, recebem +1 de ataque.'
  },
  {
    name: 'Goblin Sabotador', kind: 'ally', img: '/allies/layout-goblinsabotador.png', cost: 3, classe: 'Ladino', tipo: 'Humanóide', filiacao: 'Neutra', ac: 1, hp: 4, maxHp: 4, damage: 2, atkBonus: 2, keywords: [], effect: 'destroy_equip_on_enter', text: 'Quando este Aliado for convocado, você pode destruir 1 equipamento no campo do Oponente.'
  },
  {
  name: 'Thorn, o Martelo da Montanha', kind: 'ally', aliases: ['layout-thornmartelomontanha'], img: '/allies/layout-thornmontanha.png', cost: 7, classe: 'Guerreiro', tipo: 'Anão', filiacao: 'Neutra', ac: 1, hp: 8, maxHp: 8, damage: 6, atkBonus: 6, keywords: ['atropelar'], effect: '', text: 'Atropelar — O excesso de dano em um combate, atinge diretamente a vida do Escolhido Oponente.'
  },
 {
  name: 'Urso Negro', key: 'Urso Negro Tanque', kind: 'ally', img: '/allies/layout-ursonegro.png', cost: 5, classe: 'Criatura', tipo: 'Animal', filiacao: 'Neutra', ac: 1, hp: 7, maxHp: 7, damage: 4, atkBonus: 4, keywords: [], effect: '', text: ''
 },
  {
    name: 'Bartolomeu, o Inspirador', kind: 'ally', aliases: ['layout-bartolomeuinspirador'], img: '/allies/layout-bartolomeu.png', cost: 4, classe: 'Cidadão', tipo: 'Humano', filiacao: 'Arcana', ac: 1, hp: 5, maxHp: 5, damage: 2, atkBonus: 2, keywords: [], effect: 'chamar_cidadao', text: 'Quando este Aliado for derrotado em combate e enviado para o cemitério, você pode convocar um aliado "Cidadão", com nome diferente deste, da sua mão, sem pagar o custo dele em fragmentos.', chamarEspecial: { classe: 'Cidadão', origem: ['hand'] }
  },
  {
      name: 'Batedor Kobold', kind: 'ally', img: '/allies/layout-batedorkobold.png', cost: 1, classe: 'Cidadão', tipo: 'Humanoide', filiacao: 'Sombras', ac: 0, hp: 2, maxHp: 2, damage: 2, atkBonus: 2, keywords: [], effect: '', text: ''
  },
  {
  name: 'Aprendiz de Magia', kind: 'ally', img: '/allies/layout-aprendizmagia.png', cost: 1, classe: 'Cidadão', tipo: 'Humano', filiacao: 'Neutra', ac: 0, hp: 2, maxHp: 2, damage: 1, atkBonus: 1, keywords: [], text: ''
  },
  {
  name: 'Gladiador Impenetrável', kind: 'ally', img: '/allies/layout-gladiadorimpenetravel.png', cost: 4, classe: 'Guerreiro', tipo: 'Humano', filiacao: 'Marcial', ac: 1, hp: 7, maxHp: 7, damage: 1, atkBonus: 1, keywords: ['bloquear', 'provocar'], text: 'Interpor — Este personagem pode bloquear um ataque direcionado a outro personagem.\nDesafio — Enquanto este Aliado estiver exaurido, seus Oponentes atacam apenas aliados com desafio.'
  },
  {
  name: 'Gladiador Ousado', kind: 'ally', img: '/allies/layout-gladiadorousado.png', cost: 3, classe: 'Guerreiro', tipo: 'Humano', filiacao: 'Neutra', ac: 1, hp: 5, maxHp: 5, damage: 2, atkBonus: 2, keywords: ['provocar'], text: 'Desafio — Enquanto este Aliado estiver exaurido, seus Oponentes atacam apenas aliados com desafio.'
  },
  {
name: 'Tamanduá Guardião', kind: 'ally', aliases: ['layout-tamanduaguardiao'], img: '/allies/layout-tamandua.png', cost: 2, classe: 'Criatura', tipo: 'Animal', filiacao: 'Religioso', ac: 0, hp: 6, maxHp: 6, damage: 1, atkBonus: 1, keywords: ['provocar'], effect: '', text: 'Desafio — Enquanto este Aliado estiver exaurido, seus Oponentes atacam apenas aliados com desafio.'
  },
    {
    name: 'Leão Rei Sagrado', kind: 'ally', aliases: ['layout-leaoreisagrado'], img: '/allies/layout-leãoreibarreira.png', cost: 6, classe: 'Criatura', tipo: 'Animal', filiacao: 'Religioso', ac: 1, hp: 5, maxHp: 5, damage: 4, atkBonus: 4, keywords: [], effect: 'search_deck_animal_aura_atk', effectValue: 1, query: { maxCost: 4 }, auraTarget: { tipo: 'Animal' }, auraProp: 'atk', text: 'Quando este Aliado for convocado, adicione 1 aliado "Animal", custo 4 ou menos, do seu baralho para sua mão. Embaralhe seu baralho.\nEnquanto este Aliado estiver em campo, seus aliados "Animal" recebem +1 de ataque.'
    },
  {
  name: 'Aerin Nieloy', kind: 'ally', aliases: ['layout-aerynnieloy'], img: '/allies/layout-aerinnieloyl.png', cost: 3, classe: 'Guerreiro', tipo: 'Elfo', filiacao: 'Marcial', ac: 1, hp: 6, maxHp: 6, damage: 2, atkBonus: 2, keywords: ['bloquear'],
    effect: 'aura_hp', effectValue: 1, auraTarget: { classe: 'Cidadão' }, auraScope: 'allies',
    text: 'Interpor — Este personagem pode bloquear um ataque direcionado a outro personagem.\nEnquanto este Aliado estiver em campo, seus personagens "Cidadão" recebem +1 de vida.'
  },

  {
  name: 'Informante do Beco', kind: 'ally', img: '/allies/layout-informantebeco.png', cost: 2, classe: 'Cidadão', tipo: 'Elfo', filiacao: 'Neutra', ac: 1, hp: 3, maxHp: 3, damage: 2, atkBonus: 2, keywords: [], effect: 'informante_beco',text: 'Quando este Aliado for convocado, revele a carta do topo do baralho do Oponente, depois volte a carta para o topo.'
  },
  {
    name: 'Gamboa, a Caçadora',
    key: 'gamboa_selva',
    aliases: ['Gamboa, Arqueira da Selva', 'layout-gamboacacadora'],
    kind: 'ally',
    img: '/allies/layout-Gamboa.png',
    cost: 4,
    classe: 'Ladino',
    tipo: 'Elfo',
    filiacao: 'Neutra',
    ac: 0,
    hp: 4,
    maxHp: 4,
    damage: 3,
    atkBonus: 3,
    keywords: [],
    effect: 'discard_enemy_hand',
    text: 'Quando este Aliado for convocado, você pode olhar a mão do seu Oponente. Escolha 1 carta na mão dele e descarte.'
  },
  {
  name: 'Miliciano da Vila', kind: 'ally', img: '/allies/layout-milicianovila.png', cost: 2, classe: 'Cidadão', tipo: 'Humano', filiacao: 'Neutra', ac: 0, hp: 2, maxHp: 2, damage: 2, atkBonus: 2, keywords: [], text: ''
  },
  {
  name: 'Charlatão da Vila', kind: 'ally', img: '/allies/layout-charlataovila.png', cost: 2, classe: 'Cidadão', tipo: 'Elfo', filiacao: 'Arcana', ac: 0, hp: 3, maxHp: 3, damage: 1, atkBonus: 1, keywords: [], effect: 'charlatao_da_vila', text: 'Quando este Aliado for convocado, você pode comprar 1 carta, em seguida descarte 1 carta da sua mão. O efeito de "Charlatão da Vila" só pode ser ativado 1x por turno.'
  },
  {
  name: 'Estudante Arcano', kind: 'ally', img: '/allies/layout-estudantearcano.png', cost: 1, classe: 'Mago', tipo: 'Elfo', filiacao: 'Arcana', ac: 0, hp: 2, maxHp: 2, damage: 1, atkBonus: 1, keywords: [], effect: 'estudante_arcano', text: 'Quando este Aliado for convocado, você pode colocar 1 carta da sua mão no fundo do seu baralho. Se o fizer, compre 1 carta.'
  },
  {
  name: 'Xamã Kobold', kind: 'ally', img: '/allies/layout-xamakobold.png', cost: 2, classe: 'Mago', tipo: 'Humanoide', filiacao: 'Sombras', ac: 0, hp: 2, maxHp: 2, damage: 1, atkBonus: 1, keywords: [], effect: 'xama_kobold', text: 'Quando este Aliado for convocado, você pode deslocar 1 Aliado, com "Kobold" no nome, que estiver no seu Cemitério, então compre 1 carta.'
  },
{
    name: 'Toupeira Escavadora', kind: 'ally', img: '/allies/layout-Toupeiraescavadora.png', cost: 1, classe: 'Criatura', tipo: 'Animal', filiacao: 'Neutra', ac: 0, hp: 3, maxHp: 3, damage: 1, atkBonus: 1, keywords: [], effect: 'olhar_topo', text: 'Quando este Aliado for convocado, olhe a carta do topo do seu baralho. Você deve colocá-la no fundo ou voltá-la para o topo do seu baralho.'
},
  {
    name: 'Porco-espinho Furioso', kind: 'ally', aliases: ['layout-porcoespinhofurioso'], img: '/allies/layout-porcoespinho.png', cost: 3, classe: 'Criatura', tipo: 'Animal', filiacao: 'Religioso', ac: 0, hp: 4, maxHp: 4, damage: 2, atkBonus: 2, keywords: [], effect: 'ally_heal_buff', text: 'Sempre que 1 personagem que você controla for curado, coloque 1 marcador "Elo Vital" neste Aliado.\nEste Aliado recebe +1 de ataque e +1 de vida para cada marcador "Elo Vital" nele.'
  },
  {
    name: 'Hiena Carniceira', kind: 'ally', img: '/allies/layout-Hienacarniceira.png', cost: 3, classe: 'Criatura', tipo: 'Animal', filiacao: 'Neutra', ac: 0, hp: 4, maxHp: 4, damage: 3, atkBonus: 3, keywords: [],
    text: 'Quando este Aliado for derrotado por combate e enviado para o cemitério, escolha 1 aliado custo 3 ou menos, no seu cemitério que não seja "Hiena Carniceira", convoque para o seu lado do campo.',
    // Configuração para o mecanismo genérico de "chamar especial" usado por outras cartas
    chamarEspecial: { origem: ['grave'], maxCost: 3 }
  },
  {
    name: 'Arnold, o Escudeiro', kind: 'ally', img: '/allies/layout-Arnoldescudeiro.png',
    cost: 2,
    classe: 'Cidadão', tipo: 'Humano', filiacao: 'Marcial',
    ac: 1, hp: 4, maxHp: 4, damage: 2, atkBonus: 2,
    keywords: [], effect: 'search_deck', query: { kind: 'equip' }, max: 12, shuffleAfter: true,
    text: 'Quando este Aliado for convocado, você pode procurar 1 carta de equipamento no seu baralho, revele e adicione à sua mão. Depois embaralhe seu baralho.'
  },
  {
    name: 'O Protetor', kind: 'ally', aliases: ['layout-oprotetor'], img: '/allies/layout-protetor.png', cost: 3, classe: 'Cidadão', tipo: 'Humano', filiacao: 'Arcana', ac: 0, hp: 4, maxHp: 4, damage: 1, atkBonus: 1, keywords: ['bloquear'], effect: 'aura_hp', effectValue: 1, auraTarget: { classe: 'Cidadão' }, auraScope: 'allies', text: 'Interpor — Este personagem pode bloquear um ataque direcionado a outro personagem.\nEnquanto este Aliado estiver em campo, seus personagens "Cidadão" recebem +1 de vida.'
  },
  {
    name: 'Gladiador Veloz', kind: 'ally', img: '/allies/layout-gladiadorveloz.png', cost: 4, classe: 'Guerreiro', tipo: 'Humano', filiacao: 'Marcial', ac: 0, hp: 3, maxHp: 3, damage: 4, atkBonus: 4, keywords: ['investida'], text: 'Investida — Este personagem pode atacar no turno\nque foi convocado.'
  },

  // Magias, Equipamentos, Ambientes, Truques
  {
  name: 'Mãos Flamejantes', kind: 'spell', img: '/spell/layout-maosflamejantes.png', cost: 2, classe: '', tipo: 'Magia', filiacao: 'Arcana', effect: 'dano_2_inimigo', text: 'Escolha 1 personagem em campo, cause 2 de dano nele.'
  },
  {
    name: 'Espionagem Sorrateira', kind: 'spell', img: '/spell/layout-espionagemsorrateira.png', cost: 4, classe: '', tipo: 'Magia', filiacao: 'Sombras', effect: 'espionagem_sorrateira',
    text: 'Olhe as cartas da mão do seu oponente. Escolha 1 carta "Religioso", "Marcial" ou "Arcano" dentre elas e descarte-a.'
  },
  {
    name: 'Profanação de Terreno', kind: 'spell', img: '/spell/layout-profanacaoterreno.png', cost: 3, classe: '', tipo: 'Magia', filiacao: 'Neutra', effect: 'destroy_env',
    text: 'Destrua 1 Ambiente em campo.'
  },
  {
    name: 'Controle de Correntezas', kind: 'spell', img: '/spell/layout-controlecorrenteza.png', cost: 4, classe: '', tipo: 'Magia', filiacao: 'Religioso', effect: 'destroy_enemy_ally',
    text: 'Destrua 1 aliado no campo do oponente.'
  },
  {
    name: 'Ajuda do Povo', kind: 'spell', img: '/spell/layout-ajudapovo.png', cost: 3, classe: '', tipo: 'Magia', filiacao: 'Arcana', effect: 'ajuda_do_povo',
    text: 'Convoque até 2 Totens "Cidadãos Unidos", Cidadão, Humano, Ataque 1, Resistência 1 e Vida 1, no seu lado do campo.'
  },
    {
      name: 'Constrição',
      kind: 'truque',
      aliases: ['Contrição', 'layout-constricaoll'], img: '/trick/layout-constricao.png',
      cost: 4,
      classe: '',
      tipo: 'Truque',
      filiacao: 'Religioso',
      effect: 'freeser',
      text: 'Quando um oponente declarar ataque: Negue esse\nataque. O personagem atacante permanece exaurido\naté o fim do próximo turno do controlador dele.'
    },
    {
      name: 'Aranhas Negras, Emboscada',
      kind: 'truque',
      aliases: ['layout-aranhasemboscada'], img: '/trick/layout-truque_emboscada.png',
      cost: 3,
      classe: '',
      tipo: 'Truque',
      filiacao: 'Sombras',
      effect: 'aranhas_emboscada',
      effectValue: 3,
      text: 'Quando um oponente declarar um ataque: o personagem atacante recebe -3 de ataque até o final daquele embate. Se você controlar 1 aliado com "Aranhas Negras" no nome, compre 1 carta.'
    },
  {
    name: 'Interrupção Perfeita', kind: 'truque', aliases: ['layout-interrupcaoperfeita'], img: '/trick/layout-truque_interrupçãoperfeita.png', cost: 2, classe: '', tipo: 'Truque', filiacao: 'Arcana', effect: 'anular_magia_truque', text: 'Quando um oponente ativar 1 carta de magia: anule o efeito da carta ativada.'
  },
    {
      name: 'Alerta de Fuga',
      kind: 'truque',
      aliases: ['layout-alertafuga'], img: '/trick/layout-truque_alertadefuga.png',
      cost: 2,
      classe: '',
      tipo: 'Truque',
      filiacao: 'Marcial',
      effect: 'bem_treinado',
      text: 'Quando um aliado do seu lado do campo for enviado para o cemitério devido a um combate: escolha 1 aliado "Marcial", custo 5 ou menos, no seu cemitério e convoque-o para seu lado do campo.'
    },
  {
    name: 'Tempestade Arcana', kind: 'env', aliases: ['layout-tempestadearcana'], img: '/envs/layout-ambiente-tempestade.png', cost: 3, classe: '', tipo: 'Ambiente', filiacao: 'Arcana', effect: 'arcana_draw', text: 'Enquanto esta carta estiver em campo, jogadores cujo\nEscolhido seja "Arcano", compram 1 carta adicional na\nsua Fase Inicial. Este efeito não é opcional. Este efeito\nnão é acumulativo, caso haja outra "Tempestade Arcana"\nem campo.'
  },
  {
    name: 'Caminhos Perigosos', kind: 'env', aliases: ['layout-caminhosperigosos'], img: '/envs/layout-ambiente-caminhos.png', cost: 3, classe: '', tipo: 'Ambiente', filiacao: 'Sombras', effect: 'sombra_penalty', text: 'Enquanto esta carta estiver em campo, jogadores cujo\nEscolhido não seja "Sombras", têm 1 fragmento ativo a\nmenos.'
  },
  {
    name: 'Campos Ensanguentados', kind: 'env', aliases: ['layout-camposensanguentados'], img: '/envs/layout-ambiente-campos.png', cost: 4, classe: '', tipo: 'Ambiente', filiacao: 'Marcial', effect: 'marcial_bonus', text: 'Enquanto esta carta estiver em campo, personagens\n"Marcial" recebem +1 de ataque.'
  },
  {
    name: 'Catedral Ensolarada', kind: 'env', aliases: ['layout-catedralensolarada'], img: '/envs/layout-ambiente-catedral.png', cost: 3, classe: '', tipo: 'Ambiente', filiacao: 'Religioso', effect: 'religioso_protecao', text: 'Durante a Fase de Preparação, jogadores com Escolhido\n"Religioso", escolhem 1 aliado no seu lado do campo.\nO aliado selecionado recebe +2 de vida até o início do\npróximo turno do jogador.'
  },
  {
    name: 'Lâmina Serralhada', kind: 'equip', img: '/equip/layout-laminaserrilhada.png', cost: 2, classe: '', tipo: 'Equipamento', filiacao: 'Marcial', atkBonus: 2, text: 'O personagem equipado recebe +2 de ataque.'
  },
  {
  name: 'Manto de Couro', kind: 'equip', img: '/equip/layout-mantocouro.png', cost: 1, classe: '', tipo: 'Equipamento', filiacao: 'Neutra', acBonus: 1, hpBonus: 1, text: 'O personagem equipado recebe +1 de Resistência e +1 de Vida.'
  },
  {
    name: 'Orbe de Absorção',
    kind: 'equip',
    img: '/equip/layout-orbeabsorcao.png',
    cost: 4,
    classe: '',
    tipo: 'Equipamento',
    filiacao: 'Arcana',
    effect: 'draw_bonus',
    effectValue: 1,
    atkBonus: 0,
    text: 'Quando este equipamento entrar em campo, você pode\ndeslocar qualquer quantidade de cartas de Magia no\nseu cemitério. O personagem equipado, com esta carta,\nrecebe +1 de Ataque para cada carta deslocada por este\nefeito.'
  },
  {
    name: 'Redoma Santa', kind: 'equip', img: '/equip/layout-redomasanta.png', cost: 5, classe: '', tipo: 'Equipamento', filiacao: 'Religioso', acBonus: 1, effect: 'redoma_santa', text: 'O personagem equipado recebe +1 de Resistência.\nQuando este equipamento entrar em campo, cure 3 de\nvida de um Aliado em campo.'
  },
  {
    name: 'Aranhas Negras, Quelíceras',
    kind: 'equip',
    aliases: ['layout-aranhasqueliceras'], img: '/equip/layout-Queliceras.png',
    cost: 3,
    classe: '',
    tipo: 'Equipamento',
    filiacao: 'Sombras',
    effect: 'on_grave_damage_leader',
    effectValue: 2,
    atkBonus: 1,
    text: 'O personagem equipado recebe +1 de ataque.\nQuando esta carta for do campo para o cemitério,\ncause 2 de dano ao Escolhido do oponente.'
  },
  {
    name: 'Tônico Revigorante', kind: 'spell', img: '/spell/layout-tonicorevigorante.png', cost: 2, classe: '', tipo: 'Magia', filiacao: 'Arcana',
    escolha1: true, effectA: { type: 'heal', value: 3 }, effectB: { type: 'draw', value: 1 }, text: 'Escolha 1:\n• Escolha 1 personagem, cure 3 de vida dele.\n• Compre 1 carta.'
  },
   {
    name: 'Bem Treinado', kind: 'spell', aliases: ['layout-bemtreinado'], img: '/spell/layout-magia_bemtreinado.png',
    cost: 5,
    classe: '', tipo: 'Magia', filiacao: 'Marcial', escolha1: true,
    effectA: { type: 'exhaust_martial_to_displace_ally' }, effectB: { type: 'search_deck', query: {kind: 'spell', filiacao: 'Marcial'}, max:12, shuffleAfter: true }, text: 'Escolha 1:\n• Exaure 1 aliado "Marcial" que você controla, então desloque 1 aliado do oponente.\n• Adicione 1 carta de magia "Marcial" do seu baralho para sua mão. Depois embaralhe seu baralho.'
  },
  {
  name: 'Fruto Abençoado', kind: 'spell', aliases: ['layout-frutoabencoado'], img: '/spell/layout-frutoabencoadoai.png', cost: 0, classe: '', tipo: 'Magia', filiacao: 'Neutra', escolha1: true, resolveZone: 'banished',
    effectA: { type: 'heal', value: 1 },
    effectB: { type: 'fragment_back', value: 1 },
    text: 'Escolha 1:\n• Cure 1 de vida de 1 personagem no campo.\n• Recupere 1 Fragmento.\n\nDesloque esta carta após a resolução deste efeito.'
  },
  {
    name: 'Invasão de Cativeiro', kind: 'spell', img: '/spell/layout-invasaocativeiro.png', cost: 3, classe: '', tipo: 'Magia', filiacao: 'Neutra', escolha1: true,
    effectA: { type: 'tap_enemy_ally' },
    effectB: { type: 'atk_temp', value: 1 },
    text: 'Escolha 1:\n• Exaure 1 aliado do oponente.\n• Escolha 1 aliado em campo, ele recebe +1 de ataque até o fim do turno.'
  },
  {
    name: 'Quebra-Aço', kind: 'spell', aliases: ['Quebra aço', 'layout-quebraaco'], img: '/spell/layout-magia_quebraaco.png', cost: 1, classe: '', tipo: 'Magia', filiacao: 'Neutra', effect: 'destroy_equip', text: 'Destrua 1 equipamento em campo.'
  },
  {
    name: 'Sede de Vingança', kind: 'spell', img: '/spell/layout-sedevinganca.png', cost: 5, classe: '', tipo: 'Magia', filiacao: 'Marcial', effect: 'sede_vinganca', effectValue: 3, text: 'Escolha 1 personagem "Guerreiro" que você controla. Ele recebe +3 de ataque até o final do turno. Se ele derrotar 1 aliado do oponente em combate neste turno e tirá-lo de campo, compre 1 carta.\nVocê pode ativar "Sede de Vingança" apenas 1x por turno.'
  },
  {
    name: 'Gladiador Implacável', kind: 'ally', img: '/allies/layout-gladiadorimplacavel.png', cost: 5, classe: 'Guerreiro', tipo: 'Humano', filiacao: 'Marcial', ac: 0, hp: 4, maxHp: 4, damage: 3, atkBonus: 3, keywords: [], effect: 'buff_on_kill', effectValue: { atk: 1, ac: 1 }, text: 'Quando este Aliado Derrotar 1 personagem em combate e enviá-lo para o cemitério, coloque 1 marcador "Sangue" neste Aliado. Ele recebe +1 de ataque e +1 de resistência para cada marcador "sangue" nele.'
  },
  {
  name: 'Yohan, Ronin Vigilante', aliases: ['Yoran, Ronin Vigilante'], kind: 'ally', img: '/allies/layout-Yohanronin.png', cost: 2, classe: 'Guerreiro', tipo: 'Humano', filiacao: 'Marcial', ac: 0, hp: 2, maxHp: 2, damage: 1, atkBonus: 1, keywords: [], effect: 'kornex_buff_per_marcial_in_play', effectValue: 1, text: 'Este Aliado recebe +1 de ataque para cada outra carta\n"Marcial" no campo de qualquer jogador.'
  },
  {
    name: 'Livro Arcano Instável', kind: 'equip', aliases: ['layout-livroinstavel'], img: '/equip/layout-livroarcanoinstavel.png', cost: 2, classe: '', tipo: 'Equipamento', filiacao: 'Arcana', effect: 'olhar_topo', atkBonus: 1, text: 'O personagem equipado recebe +1 de ataque.\nQuando esta carta entrar em campo, olhe a carta do\ntopo do seu baralho. Volte-a para o topo ou coloque-a\nno fundo do seu baralho.'
  },
  // Exemplo: carta que exige pagar vida de um aliado em vez de fragmentos
  {
    name: 'Aranhas Negras, Milícia', kind: 'spell', aliases: ['layout-aranhasmilicia'], img: '/spell/layout-milicia.png', cost: 3, classe: '', tipo: 'Magia', filiacao: 'Sombras', effect: 'blood_sacrifice', effectValue: { selfDamage: 3, enemyDamage: 4 }, text: 'Cause 3 de dano em 1 personagem que você controla. Se o fizer, cause 4 de dano em 1 personagem inimigo.'
  },
   // Adicione todas as cartas reais aqui!
  {
    name: 'Pica-pau Agulheiro', kind: 'ally', aliases: ['layout-picapauagulheiro'], img: '/allies/layout-picapau.png', cost: 2, classe: 'Criatura', tipo: 'Animal', filiacao: 'Neutra', ac: 0, hp: 3, maxHp: 3, damage: 2, atkBonus: 2, keywords: [],
    effect: 'damage_ally_on_enter', effectValue: 1, text: 'Quando este Aliado for convocado, você pode causar 1 de dano a outro Aliado que você controla, então compre 1 carta.'
  },
  
  // --- Cartas de exemplo para testar search_deck ---
 {
    name: 'Bom Fruto', kind: 'spell', img: '/spell/layout-bomfruto.png', cost: 2, classe: '', tipo: 'Magia', filiacao: 'Religioso',
    effect: 'search_deck', query: { name: 'Fruto Abençoado' }, max: 12, title: 'Buscar Fruto Abençoado', shuffleAfter: true, text: 'Procure em seu baralho 1 carta "Fruto Abençoado", revele-a e coloque-a em sua mão. Embaralhe seu baralho.'
  },
  {
    name: 'Aranhas Negras, Observadora', kind: 'ally', aliases: ['layout-aranhasobservadora'], img: '/allies/observadora, aranhas.png', cost: 1, classe: 'Cidadão', tipo: 'Elfo', filiacao: 'Sombras',
    ac: 0, hp: 2, maxHp: 2, damage: 1, atkBonus: 1,
    effect: 'aranhas_observadora', max: 5, text: 'Quando este Aliado for convocado, olhe 5 cartas do topo do seu baralho, escolha 1 carta com "Aranhas Negras" dentre elas e adicione à sua mão, então coloque as restantes no fundo do seu baralho. Aranhas Negras, Observadora só pode ser ativada 1x por turno.'
  },
  {
    name: 'Troca de Energia', kind: 'spell', img: '/spell/layout-trocaenergia.png', cost: 4, classe: '', tipo: 'Magia', filiacao: 'Religioso',
    effect: 'amizade_floresta', effectValue: { damageToAnimal: 2, healValue: 4 }, text: 'Escolha 1 aliado "Animal" que você controla. Cause 2 de dano no aliado selecionado, então cure 4 de vida do seu Escolhido.'
  },
  // Cartão de teste para self_discard -> força o inimigo a descartar 1 carta aleatória
  {
    name: 'Aranhas Negras, Informante',
    kind: 'ally',
    aliases: ['layout-aranhasinformante'], img: '/allies/layout-informante.png',
    cost: 5,
    classe: 'Guerreiro',
    tipo: 'Humano',
    filiacao: 'Sombras',
    ac: 1,
    hp: 5,
    maxHp: 5,
    damage: 3,
    atkBonus: 3,
    keywords: [],
    effect: 'aranhas_informante',
    effectValue: { damage: 4, discard: 1 },
    text: 'Quando este Aliado for convocado, cause 4 de dano no seu Escolhido, então seu Oponente descarta 1 carta aleatória da mão dele.'
  },
];

if (typeof window !== 'undefined') {
  window.CARD_DEFS = CARD_DEFS;
  // Validador simples
  CARD_DEFS.forEach((card, idx) => {
    let missing = [];
    if (!('name' in card)) missing.push('name');
    if (!('kind' in card)) missing.push('kind');
    if (!('img' in card)) missing.push('img');
    if (!('classe' in card)) missing.push('classe');
    if (!('tipo' in card)) missing.push('tipo');
    if (!('filiacao' in card)) missing.push('filiacao');
    if (missing.length) {
      console.warn(`Carta ${idx} (${card.name||'sem nome'}): campos faltando:`, missing);
    }
  });
}
// Removido export para compatibilidade com <script> HTML

// Lista de efeitos customizados:
// - curar_animal: Ao entrar em campo, cura 1 de vida de um aliado do tipo Animal.
// - aura_hp: Aura que aumenta a vida máxima de aliados da Classe Cidadão.
// - buff_on_kill: Ao derrotar um inimigo, ganha bônus permanente.
// - olhar_topo: Revela a carta do topo do deck ao entrar em campo.
// - kornex_buff_per_marcial_in_play: Kornex Ronin ganha +1 ATK para cada outra carta Marcial em campo.
// - costHp: novo campo opcional que indica que o custo da carta deve ser pago com HP de um aliado (ex.: costHp: 2). O motor exibirá uma escolha de aliado/líder para pagar a vida antes de resolver a carta. Após o pagamento, a carta continua a ser resolvida normalmente (útil para efeitos como 'blood_sacrifice').
// Adicione novos efeitos aqui para referência e documentação.
