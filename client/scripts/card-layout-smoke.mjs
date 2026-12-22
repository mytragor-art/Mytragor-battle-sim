import assert from 'node:assert/strict';
import { readFile, stat, mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import sharp from 'sharp';
import ts from 'typescript';
import { createRenderingHarness, Element } from './helpers/rendering-harness.mjs';

async function verifyTrimmedAssets() {
  const root = await mkdtemp(path.join(tmpdir(), 'mytragor-card-trim-'));
  try {
    const publicRoot = path.join(root, 'public');
    const outputRoot = path.join(root, 'output');
    const white = (width, height) => sharp({
      create: { width, height, channels: 3, background: '#ffffff' }
    }).png().toBuffer();
    const source = await sharp({
      create: { width: 142, height: 192, channels: 3, background: '#000000' }
    }).composite([
      { input: await white(122, 140), left: 10, top: 10 },
      { input: await white(40, 4), left: 12, top: 178 },
      { input: await white(1, 1), left: 85, top: 181 }
    ]).png().toBuffer();
    for (const folder of ['allies', 'ui']) {
      await mkdir(path.join(publicRoot, folder), { recursive: true });
      await writeFile(path.join(publicRoot, folder, 'fixture.png'), source);
    }
    const fullArt = await sharp(await white(130, 180))
      .extend({ top: 12, bottom: 12, left: 8, right: 8, background: '#000000' }).png().toBuffer();
    await writeFile(path.join(publicRoot, 'allies', 'fixture-full-art.png'), fullArt);
    await promisify(execFile)(process.execPath, [
      fileURLToPath(new URL('./build-thumbnails.mjs', import.meta.url)),
      '--public-root', publicRoot, '--output-root', outputRoot, '--folders', 'allies,ui'
    ]);
    for (const suffix of ['png', 'thumb.webp']) {
      const { data, info } = await sharp(await readFile(path.join(outputRoot, 'allies', `fixture-full-art.${suffix}`)))
        .removeAlpha().raw().toBuffer({ resolveWithObject: true });
      assert.equal(info.width * 88, info.height * 63);
      assert.ok(data.every(value => value > 245), 'Full Art must fill every edge without black padding');
    }
    const display = await readFile(path.join(outputRoot, 'allies', 'fixture.png'));
    const metadata = await sharp(display).metadata();
    assert.deepEqual([metadata.width, metadata.height], [126, 176],
      'Keep a thin border on every side rather than cropping flush with the card');
    const expectedPixels = await sharp(source)
      .extract({ left: 10, top: 10, width: 122, height: 172 }).raw().toBuffer();
    assert.deepEqual(await sharp(display)
      .extract({ left: 2, top: 2, width: 122, height: 172 }).raw().toBuffer(), expectedPixels,
      'Preserve every card and credit pixel, including the isolated one-pixel mark');
    const borderPixels = await sharp(display)
      .extract({ left: 0, top: 0, width: 2, height: 176 }).removeAlpha().raw().toBuffer();
    assert.ok(borderPixels.every(value => value === 0), 'The lateral border must remain visibly black');
    for (const folder of ['allies', 'ui']) {
      assert.deepEqual(await readFile(path.join(publicRoot, folder, 'fixture.png')), source);
      const expectedThumb = await sharp(folder === 'allies' ? display : source)
        .resize({ width: 420, height: 580, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 }).toBuffer();
      assert.deepEqual(await readFile(path.join(outputRoot, folder, 'fixture.thumb.webp')), expectedThumb);
    }
    await assert.rejects(stat(path.join(outputRoot, 'ui', 'fixture.png')), { code: 'ENOENT' });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
await verifyTrimmedAssets();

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
for (const card of [...updatedCards, ...fragments, catalog.find(card => card.key === 'ranza')]) {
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
  const trimmed = await sharp(await readFile(original))
    .trim({ background: '#000000', threshold: 12, lineArt: true }).png().toBuffer({ resolveWithObject: true });
  const display = await readFile(new URL(`../public/publicadas${card.img}`, import.meta.url));
  const { width, height } = await sharp(display).metadata();
  assert.equal(width * 88, height * 63, `63:88 display: ${card.name}`);
  assert.equal(metadata.width * 88, metadata.height * 63, `63:88 thumbnail: ${card.name}`);
  const inset = width / 63;
  const expected = await sharp(trimmed.data)
    .resize(width - 2 * inset, height - 2 * inset, { fit: 'contain', background: '#000000' })
    .raw().toBuffer();
  assert.ok((await sharp(display).extract({ left: inset, top: inset, width: width - 2 * inset,
    height: height - 2 * inset }).raw().toBuffer()).equals(expected), `Keep the entire artwork and credits: ${card.name}`);
  const expectedThumbnail = await sharp(display)
    .resize({ width: 378, height: 528, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 }).toBuffer();
  assert.deepEqual(thumbnailBytes, expectedThumbnail, `Thumbnail must reflect the current artwork: ${card.name}`);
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
    'resolveCard', 'asAssetPath', 'normalizeKind', 'getCardKind', 'getBaseAllyInspectorStats', 'formatStatWithDelta',
    'getFallbackFieldInspectorStats', 'getYohanInspectorStats', 'getInspectorStats',
    'appendAllyStatsBar', 'appendChosenStatsBar'
  ]);
  const context = vm.createContext({
    cardDefs: catalog, cardLookup: new Map(), ASSET_CACHE_VERSION: 'test',
    document: { createElement: tag => new Element(tag) },
    currentMyFieldHp: [2], currentEnemyFieldHp: [4],
    getMarcialBattleBonus: () => 3, getFieldAttackValue: () => 7,
    getFieldResistanceValue: () => 2, getDisplayedFieldMaxHp: () => 10,
    isYohanCard: id => id === 'Yohan, Ronin Vigilante'
  });
  vm.runInContext(ts.transpileModule(`${functions}\n${lookupLoop.getText(parsed)}`, {}).outputText, context);
  assert.equal(context.asAssetPath('/allies/card.png?skin=1#credits'),
    '/publicadas/allies/card.png?skin=1&v=test#credits');
  assert.equal(context.asAssetPath('data:image/png;base64,custom'), 'data:image/png;base64,custom');
  assert.equal(context.asAssetPath('https://example.com/allies/card.png'), 'https://example.com/allies/card.png');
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
    assert.equal(image.dataset.cardArtwork, 'true', 'Fit the whole card without clipping credits');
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
      const displayPath = `/publicadas${definitions[name].img}?v=2026-12-22-frame-63x88`;
      assert.equal(storeContext.exports.resolveLeaderArtwork(deck), displayPath,
        `${extension}: saved leader images must resolve to current artwork`);
      assert.equal(storeContext.exports.resolveLeaderArtwork({ leaderImg }), displayPath);
      assert.equal(deck.leaderImg, leaderImg, 'Do not rewrite saved deck data');
    }
  }
  assert.equal(storeContext.exports.resolveLeaderArtwork({ leaderImg: 'data:image/png;base64,custom', leaderKey: 'valbrak' }),
    'data:image/png;base64,custom', 'Preserve custom artwork');
  assert.equal(storeContext.exports.resolveDeckAssetPath('/chosens/card.png?skin=1#credits'),
    '/publicadas/chosens/card.png?skin=1&v=2026-12-22-frame-63x88#credits');
}

const sharedContext = vm.createContext({ URL, window: {
  CARD_DEFS: catalog, location: new URL('http://localhost/ui/deckbuilder.html')
} });
vm.runInContext(await readFile(new URL('../public/ui/deckShared.js', import.meta.url), 'utf8'), sharedContext);
assert.equal(new URL(sharedContext.window.MytragorDeckShared.resolveImg('/allies/card.png')).pathname,
  '/publicadas/allies/card.png', 'Deck previews use the trimmed full-resolution artwork');
assert.equal(new URL(sharedContext.window.MytragorDeckShared.resolveThumbImg('/allies/card.png')).pathname,
  '/publicadas/allies/card.thumb.webp', 'Do not duplicate the publicadas prefix on thumbnails');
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
