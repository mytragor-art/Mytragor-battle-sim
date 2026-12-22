import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { performance } from 'node:perf_hooks';
import { readFile, stat } from 'node:fs/promises';
import sharp from 'sharp';

const require = createRequire(import.meta.url);
const { MatchState } = require('../../server/dist/rooms/schema/MatchState.js');
const { attack, endTurn } = require('../../server/dist/rooms/match/matchEngine.js');
const { findCardDef, getCardDefs } = require('../../server/dist/game/cardCatalog.js');
const { SoloMatchRoom } = require('../../server/dist/rooms/SoloMatchRoom.js');
const RANZA = 'Ranza, o Arqueiro das Trevas';
const TARGET = 'Cervo de Galhos Brancos';
const LOW = 'Aranhas Negras, Agiota';
const FOUR = 'Cão de Caça Feroz';
const HIGH = getCardDefs().find(card => card.kind === 'ally' && card.cost === 5)?.name;
assert.ok(HIGH, 'Need a real cost-five ally');
assert.equal(findCardDef(LOW).cost, 3);
assert.equal(findCardDef(FOUR).cost, 4);
assert.equal(findCardDef(RANZA).text.match(/custo 3 ou menos/g)?.length, 2, 'Both displayed abilities use cost three');

function fixture(slot = 'p1', attacker = LOW, target = TARGET) {
  const state = new MatchState();
  state.game.turn = 5;
  state.game.turnSlot = slot;
  state.game.phase = 'COMBAT';
  const own = state.game[slot];
  const foe = state.game[slot === 'p1' ? 'p2' : 'p1'];
  for (const player of [own, foe]) {
    player.leaderId = RANZA;
    player.deck.push(...Array(20).fill(TARGET));
    for (let pos = 0; pos < 5; pos++) {
      player.field.push('');
      for (const field of ['fieldHp', 'fieldFrozen', 'fieldPinnedUntilTurn', 'fieldAtkTemp', 'fieldAtkPerm', 'fieldAcPerm', 'fieldSedeMark', 'fieldBloodMarks', 'fieldBlessing', 'fieldVitalMarks']) player[field].push(0);
      player.fieldTapped.push(false);
    }
  }
  own.field[0] = attacker;
  own.fieldHp[0] = 10;
  own.fieldAtkPerm[0] = 20;
  foe.field[0] = target;
  foe.fieldHp[0] = 1;
  const attacked = { p1: new Set(), p2: new Set() };
  const summoned = { p1: new Set(), p2: new Set() };
  const triggered = { p1: new Set(), p2: new Set() };
  const events = [];
  const broadcast = (name, payload) => events.push({ name, ...payload });
  let block = false;
  const ask = (_slot, request, resolve) => {
    const option = block ? request.options.find(entry => entry.id === 'block-1') : null;
    resolve(option?.id ?? null);
  };
  const run = (pos = 0, targetChoice = { type: 'ally', targetPos: 0 }) => attack(state, slot, pos, targetChoice, broadcast, attacked, summoned, triggered, ask);
  return { state, own, foe, events, attacked, summoned, triggered, broadcast, ask, run, setBlock: () => { block = true; } };
}

for (const slot of ['p1', 'p2']) {
  const test = fixture(slot);
  test.run();
  assert.equal(test.own.hand.length, 1, `${slot}: cost three draws`);
  assert.ok(test.foe.grave.includes(TARGET));
  assert.equal(test.events.filter(event => event.effect === 'ranza_shadow_archer_draw').length, 1);
  test.own.field[1] = LOW;
  test.own.fieldHp[1] = 10;
  test.own.fieldAtkPerm[1] = 20;
  test.foe.field[0] = TARGET;
  test.foe.fieldHp[0] = 1;
  test.run(1);
  assert.equal(test.own.hand.length, 1, 'Second kill must not draw again');
  endTurn(test.state, test.broadcast, test.attacked, test.summoned, test.triggered, test.ask);
  endTurn(test.state, test.broadcast, test.attacked, test.summoned, test.triggered, test.ask);
  test.state.game.phase = 'COMBAT';
  const before = test.own.hand.length;
  test.foe.field[0] = TARGET;
  test.foe.fieldHp[0] = 1;
  test.run();
  assert.equal(test.own.hand.length, before + 1, 'Draw resets next turn');
}

const token = fixture('p1', LOW, 'token_povo');
token.run();
assert.equal(token.foe.field[0], '');
assert.equal(token.foe.grave.length, 0);
assert.equal(token.own.hand.length, 0, 'Tokens do not trigger grave draw');

for (const slot of ['p1', 'p2']) {
  for (const card of [FOUR, HIGH]) {
    const expensive = fixture(slot, card);
    expensive.run();
    assert.equal(expensive.state.game.seq, 0, `${slot}/${card}: cost above three cannot attack a ready ally`);
    assert.equal(expensive.own.fieldTapped[0], false);
    assert.equal(expensive.attacked[slot].size, 0);
    expensive.foe.fieldTapped[0] = true;
    expensive.run();
    assert.ok(expensive.foe.grave.includes(TARGET), `${slot}/${card}: tapped ally remains a valid target`);
    assert.equal(expensive.own.hand.length, 0, `${slot}/${card}: cost above three does not draw`);
  }
}

for (const starter of ['p1', 'p2']) {
  const second = starter === 'p1' ? 'p2' : 'p1';
  for (const [slot, card, turn, expected] of [[starter, FOUR, 1, 0], [second, FOUR, 2, 0], [starter, FOUR, 3, 1], [second, FOUR, 4, 1]]) {
    const opening = fixture(slot, card);
    opening.state.game.starterSlot = starter;
    opening.state.game.turn = turn;
    opening.summoned[slot].add(0);
    opening.run(0, { type: 'leader' });
    opening.run(0, { type: 'leader' });
    assert.equal(opening.events.filter(event => event.name === 'attack_resolved').length, expected, `${slot}: ${card}, turn ${turn}`);
  }
  const test = fixture(starter);
  test.state.game.starterSlot = starter;
  test.state.game.turn = 1;
  test.run();
  assert.equal(test.own.fieldTapped[0], false);
  test.state.game.turn = 3;
  test.run();
  assert.equal(test.own.fieldTapped[0], true, `${starter}: first legal attack must resolve`);
  assert.equal(test.events.filter(event => event.name === 'attack_resolved').length, 1);
}

{
  const test = fixture('p2');
  test.state.game.phase = 'PREP';
  test.own.fragments = 0;
  test.own.hand.push('Aranhas Negras, Novato');
  for (let pos = 1; pos < 5; pos++) {
    test.own.field[pos] = 'Gladiador Aposentado';
    test.own.fieldHp[pos] = 8;
  }
  const bot = Object.create(SoloMatchRoom.prototype);
  Object.defineProperty(bot, 'state', { value: test.state });
  Object.assign(bot, {
    summonedThisTurn: test.summoned, attackedThisTurn: test.attacked, triggeredLeaderThisTurn: test.triggered,
    pendingChoices: new Map(), failedBotReplacementCardIds: new Set(), botActivationAttempts: new Map(), broadcastMatchEvent() {},
    askChoice(_slot, request, resolve) { resolve(this.chooseBotOption(request)); }
  });
  bot.askChoice = bot.askChoice.bind(bot);
  assert.equal(bot.pickBotReplacement(test.own.hand[0]), null);
  assert.equal(bot.performBotPrep(), false, 'Do not activate Agiota for a refused replacement');
  assert.equal(bot.performBotPrep(), false, 'Agiota must not retry a refused replacement forever');
  assert.equal(test.own.fieldHp[0], 10);
  bot.refreshInactivityTimer = () => {};
  bot.queueBotTurn = () => {};
  bot.runBotTurn();
  assert.equal(test.state.game.phase, 'COMBAT', 'A full board must not stall preparation');
  test.state.game.phase = 'PREP';
  test.own.field[4] = '';
  test.state.game.seq++;
  assert.equal(bot.performBotPrep(), true);
  assert.equal(test.own.field[4], 'Aranhas Negras, Novato');
  test.summoned.p2.clear();
  test.own.fieldHp[4] = 1;
  test.own.fieldTapped[4] = true;
  test.own.hand.push(FOUR);
  test.own.fragments = 4;
  bot.runBotTurn();
  assert.equal(test.own.field[4], FOUR, 'A beneficial full-board replacement must complete');
  assert.equal(test.own.grave.filter(id => id === 'Aranhas Negras, Novato').length, 1);
  bot.runBotTurn();
  assert.equal(test.state.game.phase, 'COMBAT', 'A successful replacement must not repeat');
}

for (const card of [LOW, FOUR, HIGH]) {
  const test = fixture('p2', card);
  const bot = Object.create(SoloMatchRoom.prototype);
  Object.defineProperty(bot, 'state', { value: test.state });
  const eligible = card === LOW;
  assert.equal(bot.isRanzaAlly(findCardDef(card)), eligible, `${card}: AI synergy threshold`);
  assert.equal(bot.scoreRanzaPlan(card, findCardDef(card)) > 0, eligible, `${card}: AI play scoring`);
  assert.deepEqual(bot.pickBotAttackTarget(0), eligible ? { type: 'ally', targetPos: 0 } : { type: 'leader' },
    `${card}: AI never chooses an illegal ready target`);
  test.foe.fieldTapped[0] = true;
  assert.deepEqual(bot.pickBotAttackTarget(0), { type: 'ally', targetPos: 0 }, `${card}: AI can attack tapped targets`);
}

for (const interpose of [false, true]) {
  const test = fixture();
  test.foe.field[1] = 'Jabuti Barreira';
  test.foe.fieldHp[1] = 1;
  if (interpose) test.setBlock();
  test.run();
  assert.equal(test.own.hand.length, 1, 'Block/decline paths draw exactly once');
  assert.equal(test.foe.field[interpose ? 1 : 0], '');
}

// Both Ranza abilities must use the same leader identification, including saved
// decks serialized with image paths rather than the displayed leader name.
for (const leaderId of ['ranza', RANZA, findCardDef(RANZA).img]) {
  for (const tapped of [false, true]) {
    const test = fixture();
    test.own.leaderId = leaderId;
    test.foe.fieldTapped[0] = tapped;
    test.run();
    assert.equal(test.events.filter(event => event.name === 'attack_resolved').length, 1, `${leaderId}: attack must resolve`);
    assert.equal(test.own.hand.length, 1, `${leaderId}: graveyard kill must draw`);
  }
}
const rejected = fixture('p1', FOUR);
rejected.run();
assert.ok(rejected.events.some(event => event.effect === 'attack_rejected'));
assert.equal(rejected.own.fieldTapped[0], false, 'Rejected ready attack must not exhaust attacker');
assert.equal(rejected.attacked.p1.size, 0);
rejected.foe.fieldTapped[0] = true;
rejected.run();
assert.equal(rejected.events.filter(event => event.name === 'attack_resolved').length, 1, 'Attack after rejection must still resolve');

const image = new URL(`../public${findCardDef(RANZA).img}`, import.meta.url);
const thumb = new URL(image.href.replace('/public/', '/public/publicadas/').replace(/\.png$/, '.thumb.webp'));
const [originalStat, thumbStat, metadata] = await Promise.all([stat(image), stat(thumb), sharp(await readFile(thumb)).metadata()]);
assert.ok(thumbStat.size < originalStat.size / 2, 'Gameplay thumbnail must be substantially smaller');
assert.ok(metadata.width <= 420 && metadata.height <= 580);
assert.equal(metadata.width * 88, metadata.height * 63);
const display = new URL(image.href.replace('/public/', '/public/publicadas/'));
const resizedThumb = await sharp(await readFile(display))
  .resize({ width: 378, height: 528, fit: 'inside', withoutEnlargement: true })
  .webp({ quality: 82 }).toBuffer();
assert.deepEqual(await readFile(thumb), resizedThumb, 'Gameplay thumbnail must reflect the current original image without outside padding');

const { canAttackTargetQuiet } = await import(`data:text/javascript;base64,${Buffer.from(await readFile(new URL('../src/game/battle.js', import.meta.url))).toString('base64')}`);
const runtime = {
  state: { phase: 'combat', turnCount: { you: 2, ai: 2 }, you: { allies: [{ hp: 4, cost: 3 }] }, ai: { allies: [{ hp: 2 }] } },
  leaderIs: (_side, key) => key === 'ranza', hasKw: () => false
};
const started = performance.now();
for (let index = 0; index < 100_000; index++) assert.equal(canAttackTargetQuiet(runtime, { side: 'you', idx: 0 }, { type: 'ally', side: 'ai', index: 0 }), true);
console.log(`Ranza engine: human/AI, once-per-turn/reset, tokens, cost three/four/five, AI targets and both blocker paths passed.`);
console.log(`Thumbnail: ${originalStat.size} -> ${thumbStat.size} bytes; ${metadata.width}x${metadata.height}.`);
console.log(`Target validation: 100,000 checks in ${(performance.now() - started).toFixed(1)} ms (synthetic local benchmark).`);