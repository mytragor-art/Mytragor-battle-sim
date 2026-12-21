import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const context = vm.createContext({
  window: { location: { href: 'https://mytragor-battle-sim.vercel.app/ui/decks_salvos.html' } },
  console, URL, TextEncoder, TextDecoder, Uint8Array, atob, btoa
});
for (const file of ['cards/cartas.js', 'ui/deckShared.js', 'ui/deckCode.js', 'ui/presetDeckCatalog.js']) {
  vm.runInContext(await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8'), context);
}
const { encodeDeck, decodeDeck, getDeckShareUrl } = context.window.MytragorDeckShared;
const plain = value => JSON.parse(JSON.stringify(value));
const oldCode = deck => `MTG:${btoa(JSON.stringify(deck))}`;
const results = [];
for (const preset of context.window.MytragorPresetDeckCatalog) {
  const deck = decodeDeck(preset.code);
  const compact = encodeDeck(deck);
  assert.deepEqual(plain(decodeDeck(compact)), plain(deck));
  assert.equal(deck.cards.length, 40);
  assert.ok(compact.length <= 350, `${preset.label}: code must stay small`);
  assert.ok(compact.length <= preset.code.length * 0.2, `${preset.label}: at least 80% reduction`);
  const link = getDeckShareUrl(deck);
  const url = new URL(link);
  assert.equal(url.pathname, '/ui/deckbuilder.html');
  assert.equal(url.searchParams.get('lista'), compact);
  assert.deepEqual(plain(decodeDeck(link)), plain(deck), 'Pasting the complete link works');
  assert.deepEqual(plain(decodeDeck(url.searchParams.get('lista'))), plain(deck));
  const legacyUrl = new URL('https://mytragor-battle-sim.vercel.app/ui/deckbuilder.html');
  legacyUrl.searchParams.set('lista', preset.code);
  assert.deepEqual(plain(decodeDeck(legacyUrl.href)), plain(deck));
  results.push({ deck: preset.label, old: preset.code.length, compact: compact.length,
    reduction: `${(100 * (1 - compact.length / preset.code.length)).toFixed(1)}%` });
}
assert.equal(results.length, 4, 'Exercise all four real preset decks');

const ranza = {
  leader: 'Ranza, o Arqueiro das Trevas', leaderKey: 'ranza', deckName: 'Ranza',
  fragImg: '../fragments/layout-fragmento_sombras.png',
  cards: [
    ...['Aranhas Negras, Executor', 'Aranhas Negras, Informante', 'Aranhas Negras, Observadora',
      'Aranhas Negras, Agiota', 'Cão de Caça Feroz', 'Goblin Sabotador', 'Gamboa, a Caçadora',
      'Gladiador Ousado'].flatMap(name => Array(3).fill(name)),
    'Hiena Carniceira', 'Hiena Carniceira', 'Profanação de Terreno',
    ...['Manto de Couro', 'Aranhas Negras, Quelíceras', 'Aranhas Negras, Emboscada', 'Xamã Kobold']
      .flatMap(name => Array(3).fill(name)),
    'Hiena Carniceira'
  ]
};
assert.equal(ranza.cards.length, 40);
const ranzaCode = encodeDeck(ranza);
assert.deepEqual(plain(decodeDeck(ranzaCode).cards), ranza.cards);
assert.equal(decodeDeck(ranzaCode).leaderKey, 'ranza');
assert.deepEqual(plain(decodeDeck(oldCode(ranza))), plain(decodeDeck(ranzaCode)));
assert.deepEqual(plain(decodeDeck(` \n${ranzaCode.slice(0, 30)}\n${ranzaCode.slice(30)} `)), plain(decodeDeck(ranzaCode)));
results.push({ deck: 'Ranza', old: oldCode(ranza).length, compact: ranzaCode.length,
  reduction: `${(100 * (1 - ranzaCode.length / oldCode(ranza).length)).toFixed(1)}%` });

const unicode = { ...ranza, deckName: 'Dragões 🐉 日本語', fragImg: '/fragments/visual personalizado.png?skin=1&tipo=2' };
assert.equal(decodeDeck(encodeDeck(unicode)).deckName, unicode.deckName);
assert.equal(decodeDeck(encodeDeck(unicode)).fragImg, unicode.fragImg);
const alias = { ...ranza, leaderKey: '', leader: 'Valbrak, Heroi do Povo', cards: ['Valbrak, Heroi do Povo'] };
assert.equal(decodeDeck(encodeDeck(alias)).leaderKey, 'valbrak');
const oldTrick = { ...ranza, cards: ['Contrição'] };
assert.equal(encodeDeck(oldTrick), encodeDeck({ ...oldTrick, cards: ['Constrição'] }));
assert.deepEqual(plain(decodeDeck(encodeDeck(oldTrick)).cards), ['Constrição']);
assert.deepEqual(plain(decodeDeck(encodeDeck({ cards: [], leader: '', deckName: '' }))),
  { leaderName: '', leaderKey: '', cards: [], fragImg: null, deckName: '' });

const catalog = context.window.CARD_DEFS;
catalog.push({ name: 'Carta futura 🐉', kind: 'ally', cost: 2 });
const future = { ...ranza, cards: ['Carta futura 🐉'] };
assert.equal(decodeDeck(encodeDeck(future)).cards[0], 'Carta futura 🐉');
catalog.reverse();
assert.deepEqual(plain(decodeDeck(ranzaCode).cards), ranza.cards, 'IDs do not depend on runtime catalog order');
catalog.reverse();

function signedPayload(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return `MTG2:${Buffer.from(bytes).toString('base64url')}.${hash.toString(16).padStart(8, '0')}`;
}
assert.deepEqual(plain(decodeDeck(signedPayload([4, [13, 69, 51], 3, 'Golden IDs'])).cards),
  ['Aranhas Negras, Executor', 'Aranhas Negras, Informante', 'Manto de Couro']);
for (const code of [
  ranzaCode.slice(0, -1),
  ranzaCode.replace('.', 'A.'),
  ranzaCode.slice(0, -8) + (ranzaCode.endsWith('00000000') ? '11111111' : '00000000'),
  'MTG:invalid', 'MTG3:unsupported', '',
  signedPayload([4, [999], 3, 'Invalid ID']),
  signedPayload([4, [-1], 3, 'Invalid ID']),
  signedPayload([4, [1.5], 3, 'Invalid ID']),
  signedPayload([4, [null], 3, 'Invalid ID']),
  signedPayload([4, ['Carta inexistente'], 3, 'Unknown']),
  signedPayload([4, [13], 99, 'Invalid fragment']),
  signedPayload([4, [13], 3, {}, 'Extra data']),
  signedPayload([13, [13], 3, 'Ally as leader']),
  oldCode({ ...ranza, cards: Array(41).fill('Manto de Couro') }),
  oldCode({ ...ranza, cards: ['Carta inexistente'] }),
  'https://mytragor-battle-sim.vercel.app/ui/deckbuilder.html',
  'x'.repeat(17001)
]) assert.throws(() => decodeDeck(code), `Reject invalid code before importing: ${code.slice(0, 35)}`);
assert.throws(() => encodeDeck({ ...ranza, cards: ['Carta inexistente'] }));
assert.throws(() => encodeDeck({ ...ranza, leaderKey: 'does-not-exist' }));
assert.throws(() => encodeDeck({ ...ranza, cards: Array(41).fill('Manto de Couro') }));

const builder = await readFile(new URL('../public/ui/deckbuilder.html', import.meta.url), 'utf8');
const saved = await readFile(new URL('../public/ui/decks_salvos.html', import.meta.url), 'utf8');
for (const markup of [builder, saved]) {
  assert.match(markup, /deckCode\.js\?v=/);
  assert.ok(markup.indexOf('deckShared.js') < markup.indexOf('deckCode.js'));
}
assert.match(builder, /linkedDeckCode == null \? readEditDraft\(\) : null/);
assert.match(builder, /get\('lista'\)/);
assert.match(builder, /applyImportedDeck\(linkedDeck, \{ sourceLabel: 'link' \}\)/);
assert.match(saved, /createActionButton\('Copiar link'/);
assert.match(saved, /await navigator\.clipboard\.writeText\(link\)/);
console.table(results);
console.log('Deck codes: real decks, 80%+ reduction, old/new formats, Unicode, aliases, stable IDs, integrity, share URLs and import wiring passed.');
