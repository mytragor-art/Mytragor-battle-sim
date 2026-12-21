import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import vm from 'node:vm';
import sharp from 'sharp';
import ts from 'typescript';
import { createRenderingHarness, Element } from './helpers/rendering-harness.mjs';

function extractFunctions(source, names) {
  const parsed = ts.createSourceFile('layout.ts', source, ts.ScriptTarget.Latest, true);
  const functions = parsed.statements.filter(node => ts.isFunctionDeclaration(node) && names.includes(node.name?.text));
  assert.equal(functions.length, names.length, 'Exercise the actual presentation functions');
  return functions.map(node => node.getText(parsed)).join('\n');
}

const catalogContext = vm.createContext({ window: {} });
vm.runInContext(await readFile(new URL('../public/cards/cartas.js', import.meta.url), 'utf8'), catalogContext);
const catalog = JSON.parse(JSON.stringify(catalogContext.window.CARD_DEFS));
const allies = catalog.filter(card => card.kind === 'ally' && card.img.startsWith('/allies/'));
const updatedCards = catalog.filter(card => /^\/(?:allies|chosens|envs|equip|spell|trick)\//.test(card.img));
const fragments = ['arcano', 'marcial', 'religioso', 'sombras'].map(name => ({
  name, img: `/fragments/layout-fragmento_${name}.png`
}));
const definitions = Object.fromEntries(updatedCards.map(card => [card.name, card]));
assert.equal(allies.length, 36, 'All 36 replacement artworks must be used');
assert.equal(updatedCards.length, 68, 'Use all starter card artworks');
for (const card of [...updatedCards, ...fragments]) {
  assert.ok(!card.img.endsWith('.ai.png'), `Use the new layout for ${card.name}`);
  const original = new URL(`../public${card.img}`, import.meta.url);
  const thumbnail = new URL(`../public/publicadas${card.img.replace(/\.png$/, '.thumb.webp')}`, import.meta.url);
  const [originalStat, thumbnailStat, thumbnailBytes] = await Promise.all([
    stat(original), stat(thumbnail), readFile(thumbnail)
  ]);
  const metadata = await sharp(thumbnailBytes).metadata();
  assert.equal(metadata.format, 'webp');
  assert.ok(metadata.width <= 420 && metadata.height <= 580);
  assert.ok(thumbnailStat.size < originalStat.size / 2, `Thumbnail must reduce transfer size: ${card.name}`);
  const expected = await sharp(await readFile(original))
    .resize({ width: 420, height: 580, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 }).toBuffer();
  assert.deepEqual(thumbnailBytes, expected, `Thumbnail must reflect the current artwork: ${card.name}`);
}

const gallery = await readFile(new URL('../public/ui/cards.html', import.meta.url), 'utf8');
const galleryInline = [...gallery.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n');
const galleryParsed = ts.createSourceFile('gallery.js', galleryInline, ts.ScriptTarget.Latest, true);
for (const [collection, folder] of [['ALLIES', 'allies'], ['CHOSENS', 'chosens'], ['ENVS', 'envs'], ['EQUIP', 'equip'], ['SPELL', 'spell'], ['TRICK', 'trick']]) {
  const declaration = galleryParsed.statements.filter(ts.isVariableStatement)
    .flatMap(node => [...node.declarationList.declarations]).find(node => node.name.getText(galleryParsed) === collection);
  assert.ok(declaration);
  assert.deepEqual(Array.from(vm.runInNewContext(declaration.initializer.getText(galleryParsed))).sort(),
    updatedCards.filter(card => card.img.startsWith(`/${folder}/`)).map(card => card.img.split('/').pop()).sort(),
    `${collection}: collection and simulator must show the same artworks`);
}

const legacyCards = [
  ['layout-aerynnieloy', 'Aerin Nieloy'],
  ['layout-cervogalhosbrancos', 'Cervo de Galhos Brancos'],
  ['layout-aranhasnovato', 'Aranhas Negras, Novato'],
  ['layout-aranhasexecutor', 'Aranhas Negras, Executor'],
  ['layout-gamboacacadora', 'Gamboa, a Caçadora'],
  ['layout-valbrak', 'Valbrak, O Mago Popular', 'chosens'],
  ['layout-katsuvingador', 'Katsu, o Vingador', 'chosens'],
  ['layout-leafaefloresta', 'Leafae, Guardião da Floresta', 'chosens'],
  ['layout-ademais', 'Ademais, Aranhas Negras', 'chosens'],
  ['layout-caminhosperigosos', 'Caminhos Perigosos', 'envs'],
  ['layout-camposensanguentados', 'Campos Ensanguentados', 'envs'],
  ['layout-catedralensolarada', 'Catedral Ensolarada', 'envs'],
  ['layout-tempestadearcana', 'Tempestade Arcana', 'envs'],
  ['layout-aranhasqueliceras', 'Aranhas Negras, Quelíceras', 'equip'],
  ['layout-laminaserrilhada', 'Lâmina Serralhada', 'equip'],
  ['layout-livroinstavel', 'Livro Arcano Instável', 'equip'],
  ['layout-mantocouro', 'Manto de Couro', 'equip'],
  ['layout-orbeabsorcao', 'Orbe de Absorção', 'equip'],
  ['layout-redomasanta', 'Redoma Santa', 'equip'],
  ['layout-aranhasmilicia', 'Aranhas Negras, Milícia', 'spell'],
  ['layout-bemtreinado', 'Bem Treinado', 'spell'],
  ['layout-frutoabencoado', 'Fruto Abençoado', 'spell'],
  ['layout-quebraaco', 'Quebra-Aço', 'spell'],
  ['layout-constricaoll', 'Constrição', 'trick'],
  ['layout-aranhasemboscada', 'Aranhas Negras, Emboscada', 'trick'],
  ['layout-alertafuga', 'Alerta de Fuga', 'trick'],
  ['layout-interrupcaoperfeita', 'Interrupção Perfeita', 'trick']
];
for (const extension of ['js', 'ts']) {
  const source = await readFile(new URL(`../src/pages/game.${extension}`, import.meta.url), 'utf8');
  const parsed = ts.createSourceFile(`game.${extension}`, source, ts.ScriptTarget.Latest, true);
  const lookupLoop = parsed.statements.find(node => ts.isForOfStatement(node) && node.expression.getText(parsed) === 'cardDefs');
  assert.ok(lookupLoop);
  const functions = extractFunctions(source, [
    'normalizeCardId', 'pathNoAssetsPrefix', 'basenameNoExt', 'basenameCardKey', 'envAliasesForCard',
    'resolveCard', 'normalizeKind', 'getCardKind', 'getBaseAllyInspectorStats', 'formatStatWithDelta',
    'getFallbackFieldInspectorStats', 'getYohanInspectorStats', 'getInspectorStats',
    'appendAllyStatsBar', 'appendChosenStatsBar'
  ]);
  const context = vm.createContext({
    cardDefs: catalog, cardLookup: new Map(),
    document: { createElement: tag => new Element(tag) },
    currentMyFieldHp: [2], currentEnemyFieldHp: [4],
    getMarcialBattleBonus: () => 3, getFieldAttackValue: () => 7,
    getFieldResistanceValue: () => 2, getDisplayedFieldMaxHp: () => 10,
    isYohanCard: id => id === 'Yohan, Ronin Vigilante'
  });
  vm.runInContext(ts.transpileModule(`${functions}\n${lookupLoop.getText(parsed)}`, {}).outputText, context);
  for (const [stem, name, folder = 'allies'] of legacyCards) {
    for (const identifier of [stem, `${stem}.ai`, `${stem}.ai.png`, `/${folder}/${stem}.ai.png`, `/assets/${folder}/${stem}.ai.png`]) {
      const card = context.resolveCard(identifier);
      assert.equal(card?.name, name, `${extension}: preserve legacy identifier ${identifier}`);
      assert.ok(card.img.startsWith(`/${folder}/`), 'Preserve the original card collection, including Novato versus its token');
    }
  }
  const card = definitions['Aerin Nieloy'];
  const labels = stats => Array.from(stats, item => item.label);
  const values = stats => Array.from(stats, item => item.value);
  const expectedOrder = ['Ataque', 'Resistência', 'Vida'];
  const base = context.getBaseAllyInspectorStats(card);
  assert.deepEqual(labels(base), expectedOrder);
  assert.deepEqual(values(base), ['2', '1', '6'], 'Reorder labels without swapping their semantic values');
  for (const side of ['you', 'ai']) {
    const view = { cardId: card.name, lane: 'field', side, index: 0 };
    const stats = context.getInspectorStats(view);
    assert.deepEqual(labels(stats).slice(0, 3), expectedOrder);
    assert.deepEqual(values(stats).slice(0, 3), ['7', '2 (+1)', `${side === 'you' ? 2 : 4}/10 (+4)`]);
    assert.equal(stats[2].tone, 'bad', 'Low-life warning follows Vida in its new position');
    const fallback = context.getFallbackFieldInspectorStats(view, card);
    assert.deepEqual(labels(fallback).slice(0, 3), expectedOrder);
    assert.deepEqual(values(fallback).slice(0, 3), ['5 (+3)', '1', `${side === 'you' ? 2 : 4}/6`]);
    const yohan = context.getInspectorStats({ ...view, cardId: 'Yohan, Ronin Vigilante' });
    assert.deepEqual(labels(yohan).slice(0, 3), expectedOrder, 'Yohan special preview uses the same order');
  }
  const barCard = new Element();
  context.appendAllyStatsBar(barCard, { hp: 2, maxHp: 10, attack: 7, resistance: 0 });
  const tags = barCard.querySelector('.allyStatsRow').children;
  assert.deepEqual(tags.map(tag => tag.querySelector('.allyStatValue').textContent), ['7', '0', '2']);
  assert.ok(tags[0].classList.contains('allyStatTag--attack'));
  assert.ok(tags[1].classList.contains('allyStatTag--resistance'));
  assert.ok(tags[2].classList.contains('allyStatTag--hp') && tags[2].classList.contains('low'));
  const healthyCard = new Element();
  context.appendAllyStatsBar(healthyCard, { hp: 9, maxHp: 10, attack: 7, resistance: 2 });
  assert.ok(!healthyCard.querySelector('.allyStatTag--hp').classList.contains('low'));
  const leader = new Element();
  context.appendChosenStatsBar(leader, { hp: 20, maxHp: 20, resistance: 3 });
  assert.deepEqual(leader.querySelector('.allyStatsRow').children
    .map(tag => tag.querySelector('.allyStatValue').textContent), ['20', '3'], 'Preserve the unchanged leader layout');

  const ui = await createRenderingHarness(extension, {}, definitions);
  for (const card of updatedCards) {
    const [handCard] = ui.render([card.name]);
    const image = handCard.querySelector('.slotCardImg');
    const pathname = decodeURIComponent(new URL(image.src, 'http://localhost').pathname);
    assert.equal(pathname, `/publicadas${card.img.replace(/\.png$/, '.thumb.webp')}`,
      `${extension}: actually request the new thumbnail for ${card.name}`);
  }

  const storeSource = await readFile(new URL(`../src/ui/deckStore.${extension}`, import.meta.url), 'utf8');
  const storeParsed = ts.createSourceFile(`store.${extension}`, storeSource, ts.ScriptTarget.Latest, true);
  const artworkMap = storeParsed.statements.find(node => ts.isVariableStatement(node)
    && node.declarationList.declarations.some(declaration => declaration.name.getText(storeParsed) === 'LEADER_ART_BY_KEY'));
  assert.ok(artworkMap);
  const storeContext = vm.createContext({ exports: {} });
  vm.runInContext(ts.transpileModule(`${artworkMap.getText(storeParsed)}\n${extractFunctions(storeSource, ['resolveDeckAssetPath', 'resolveLeaderArtwork'])}`,
    { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, storeContext);
  for (const [stem, name, folder] of legacyCards.filter(card => card[2] === 'chosens')) {
    for (const leaderImg of [`/${folder}/${stem}.ai.png`, `../${folder}/${stem}.ai.png`, `/assets/${folder}/${stem}.ai.png?v=old`]) {
      const deck = { leaderImg, leaderName: name };
      assert.equal(storeContext.exports.resolveLeaderArtwork(deck), definitions[name].img,
        `${extension}: saved leader images must resolve to current artwork`);
      assert.equal(storeContext.exports.resolveLeaderArtwork({ leaderImg }), definitions[name].img);
      assert.equal(deck.leaderImg, leaderImg, 'Do not rewrite saved deck data');
    }
  }
  assert.equal(storeContext.exports.resolveLeaderArtwork({ leaderImg: 'data:image/png;base64,custom', leaderKey: 'valbrak' }),
    'data:image/png;base64,custom', 'Preserve custom artwork');
}

const sharedContext = vm.createContext({ window: { CARD_DEFS: catalog } });
vm.runInContext(await readFile(new URL('../public/ui/deckShared.js', import.meta.url), 'utf8'), sharedContext);
for (const [stem, name, folder] of legacyCards.filter(card => card[2] === 'chosens')) {
  const leaderImg = `../${folder}/${stem}.ai.png?v=old`;
  assert.equal(sharedContext.window.MytragorDeckShared.resolveLeaderImage({ leaderImg, leaderName: name }),
    `..${definitions[name].img}`, 'Saved-deck pages display the current leader artwork');
  assert.equal(sharedContext.window.MytragorDeckShared.resolveLeaderImage({ leaderImg }), `..${definitions[name].img}`);
}
assert.equal(sharedContext.window.MytragorDeckShared.resolveLeaderImage({ leaderImg: 'data:image/png;base64,custom', leaderKey: 'valbrak' }),
  'data:image/png;base64,custom');

const builder = await readFile(new URL('../public/ui/deckbuilder.html', import.meta.url), 'utf8');
const builderInline = [...builder.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n');
const builderContext = vm.createContext({
  document: { createElement: tag => new Element(tag) },
  previewImg: new Element('img'), previewTitle: new Element(), previewSub: new Element(),
  previewStats: new Element(), previewText: new Element(), CARD_BACK_IMAGE: 'back.png',
  resolveImg: image => image, cardSubclassLine: () => '', cardDetailsLine: () => '',
  formatCardEffectText: () => '', escapeCardText: text => text
});
vm.runInContext(extractFunctions(builderInline, ['setPreview', 'buildMobileInspectCard']), builderContext);
const previewCard = { kind: 'ally', name: 'Prévia', img: '/allies/layout-Jabutibarreira.png', hp: 8, atkBonus: 4, damage: 4, ac: 0 };
builderContext.setPreview(previewCard);
const expectedPreview = ['Ataque: 4', 'Resistência: 0', 'Vida: 8'];
assert.deepEqual(builderContext.previewStats.children.map(item => item.textContent), expectedPreview);
assert.deepEqual(Array.from(builderContext.buildMobileInspectCard(previewCard).stats), expectedPreview,
  'Desktop and mobile previews use the new attribute order, including zero resistance');
console.log('Card layouts: 68 cards and 4 fragments, collections, JS/TS requests, legacy IDs and saved leaders, live stats and desktop/mobile previews passed.');
