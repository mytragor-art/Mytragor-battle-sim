import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MatchState } = require('../../server/dist/rooms/schema/MatchState.js');
const { playCard, attack, endTurn, nextPhase, activateLeaderPower, activateFieldEffect, getReadyFieldActivations } = require('../../server/dist/rooms/match/matchEngine.js');
const { findCardDef, getCardDefs } = require('../../server/dist/game/cardCatalog.js');

function fixture(cardId, slot = 'p1') {
  const state = new MatchState();
  state.game.phase = 'PREP';
  state.game.turn = 5;
  state.game.turnSlot = slot;
  for (const player of [state.game.p1, state.game.p2]) {
    player.leaderId = 'Ranza, o Arqueiro das Trevas';
    player.fragments = 6;
    player.deck.push(...Array(20).fill('Cão de Caça Feroz'));
    for (let pos = 0; pos < 5; pos++) {
      player.field.push('');
      player.support.push('');
      for (const name of ['fieldHp', 'fieldFrozen', 'fieldPinnedUntilTurn', 'fieldAtkTemp', 'fieldAtkPerm', 'fieldAcPerm', 'fieldSedeMark', 'fieldBloodMarks', 'fieldBlessing', 'fieldVitalMarks']) player[name].push(0);
      player.fieldTapped.push(false);
      player.supportAttachTo.push(-2);
      player.supportCounters.push(0);
    }
  }
  const enemy = slot === 'p1' ? 'p2' : 'p1';
  state.game[enemy].field[0] = 'Cão de Caça Feroz';
  state.game[enemy].fieldHp[0] = 5;
  state.game[slot].hand.push(cardId);
  const choices = [];
  const events = [];
  const summoned = { p1: new Set(), p2: new Set() };
  const triggered = { p1: new Set(), p2: new Set() };
  const broadcast = (name, payload) => events.push({ name, ...payload });
  const ask = (owner, payload, resolve) => choices.push({ owner, payload, resolve });
  const run = () => playCard(state, slot, cardId, undefined, undefined, broadcast, summoned, triggered, ask);
  return { state, slot, enemy, cardId, choices, events, summoned, triggered, broadcast, ask, run };
}

function untouched(test) {
  const own = test.state.game[test.slot];
  assert.deepEqual(Array.from(own.hand), [test.cardId]);
  assert.equal(own.grave.length, 0);
  assert.equal(own.fragments, 6);
  assert.equal(test.events.filter(event => event.name === 'card_played').length, 0);
}

for (const slot of ['p1', 'p2']) {
  const cancel = fixture('Mãos Flamejantes', slot);
  cancel.run();
  assert.equal(cancel.choices.length, 1);
  untouched(cancel);
  cancel.choices.shift().resolve(null);
  untouched(cancel);
  assert.equal(cancel.state.game[cancel.enemy].fieldHp[0], 5);

  const resolve = fixture('Mãos Flamejantes', slot);
  resolve.run();
  untouched(resolve);
  const target = resolve.choices.shift();
  target.resolve(target.payload.options.find(option => option.pos === 0 && option.side === resolve.enemy)?.id);
  assert.equal(resolve.state.game[slot].hand.length, 0);
  assert.equal(resolve.state.game[slot].fragments, 4);
  assert.deepEqual(Array.from(resolve.state.game[slot].grave), ['Mãos Flamejantes']);
  assert.equal(resolve.state.game[resolve.enemy].fieldHp[0], 3);
  assert.equal(resolve.events.filter(event => event.name === 'card_played').length, 1);
  target.resolve(null);
  assert.equal(resolve.events.filter(event => event.name === 'card_played').length, 1);

  const nested = fixture('Tônico Revigorante', slot);
  nested.run();
  nested.choices.shift().resolve('choice-a');
  assert.equal(nested.choices.length, 1);
  untouched(nested);
  nested.choices.shift().resolve(null);
  untouched(nested);
}

console.log('Spell transactions: both slots, pending targets, cancellation, nested cancellation and exactly-once resolution passed.');

for (const slot of ['p1', 'p2']) {
  const insufficient = fixture('Orbe de Absorção', slot);
  insufficient.state.game[slot].fragments = 3;
  insufficient.run();
  assert.equal(insufficient.choices.length, 0, 'Three fragments cannot activate Orbe');
  assert.deepEqual(Array.from(insufficient.state.game[slot].hand), [insufficient.cardId]);
  assert.equal(insufficient.state.game[slot].fragments, 3);
  assert.ok(insufficient.events.some(event => event.name === 'error' && event.text === 'Fragmentos insuficientes.'));

  const paid = fixture('Orbe de Absorção', slot);
  paid.state.game[slot].fragments = 4;
  paid.run();
  const carrier = paid.choices.shift();
  assert.ok(carrier.payload.options.some(option => option.id === 'equip-leader'));
  carrier.resolve('equip-leader');
  assert.equal(paid.state.game[slot].fragments, 0, 'Orbe consumes exactly four fragments');
  assert.equal(paid.state.game[slot].hand.length, 0);
  assert.ok(paid.state.game[slot].support.includes(paid.cardId));
  assert.equal(paid.events.filter(event => event.name === 'card_played').length, 1);
}
console.log('Orbe: rejects three fragments and equips with exactly four for both players.');

for (const slot of ['p1', 'p2']) {
  const test = fixture('Catedral Ensolarada', slot);
  const own = test.state.game[slot];
  const foe = test.state.game[test.enemy];
  own.leaderId = foe.leaderId = 'Leafae, Guardião da Floresta';
  own.field[0] = foe.field[0] = 'Cão de Caça Feroz';
  own.fieldHp[0] = foe.fieldHp[0] = 4;
  test.run();
  assert.equal(own.env, test.cardId);
  assert.equal(test.choices.length, 1, 'Catedral offers its bonus in the turn it enters play');
  const bless = () => {
    const choice = test.choices.shift();
    assert.equal(test.state.game.phase, 'PREP', 'The choice belongs to Preparation, not Initial');
    assert.ok(choice.payload.options.every(option => option.side === choice.owner && option.lane === 'field'));
    choice.resolve('catedral-0');
    assert.equal(test.state.game[choice.owner].fieldHp[0], 6);
    assert.equal(test.state.game[choice.owner].fieldBlessing[0], 2);
    assert.equal(test.state.game[choice.owner].leaderVitalMarks, 0, 'Temporary life is not healing');
  };
  bless();
  const attacked = { p1: new Set(), p2: new Set() };
  endTurn(test.state, test.broadcast, attacked, test.summoned, test.triggered, test.ask);
  assert.equal(test.state.game.phase, 'INITIAL');
  assert.equal(test.choices.length, 0, 'Catedral no longer triggers in Initial');
  assert.equal(own.fieldHp[0], 6, 'The bonus survives the opponent turn');
  nextPhase(test.state, test.broadcast, test.ask);
  bless();
  assert.equal(own.fieldHp[0], 6);
  endTurn(test.state, test.broadcast, attacked, test.summoned, test.triggered, test.ask);
  assert.equal(test.choices.length, 0);
  assert.equal(own.fieldHp[0], 4, 'The bonus expires at the next owner turn start');
  assert.equal(own.fieldBlessing[0], 0);
  assert.equal(foe.fieldHp[0], 6);
  nextPhase(test.state, test.broadcast, test.ask);
  bless();
  own.hand.push('Caminhos Perigosos');
  own.fragments = 6;
  playCard(test.state, slot, 'Caminhos Perigosos', undefined, undefined, test.broadcast, test.summoned, test.triggered, test.ask);
  assert.equal(own.env, 'Caminhos Perigosos');
  assert.equal(own.fieldHp[0], 4);
  assert.equal(foe.fieldHp[0], 4, 'Removing Catedral clears both players temporary life');

  const second = fixture('Catedral Ensolarada', slot);
  const player = second.state.game[slot];
  player.leaderId = 'Leafae, Guardião da Floresta';
  second.state.game[second.enemy].env = 'Catedral Ensolarada';
  player.field[0] = 'Cão de Caça Feroz';
  player.fieldHp[0] = 6;
  player.fieldBlessing[0] = 2;
  player.field[1] = 'Cervo de Galhos Brancos';
  player.fieldHp[1] = 3;
  second.run();
  second.choices.shift().resolve('catedral-1');
  assert.equal(player.fieldHp[0], 4, 'A second Catedral does not leave untracked life on the previous target');
  assert.equal(player.fieldBlessing[0], 0);
  assert.equal(player.fieldHp[1], 5);
  assert.equal(player.fieldBlessing[1], 2);
  nextPhase(second.state, second.broadcast, second.ask);
  assert.equal(second.state.game.phase, 'COMBAT');
  assert.equal(second.choices.length, 0, 'Advancing beyond Preparation does not offer another bonus');

  const ineligible = fixture('Catedral Ensolarada', slot);
  ineligible.state.game[slot].field[0] = 'Cão de Caça Feroz';
  ineligible.state.game[slot].fieldHp[0] = 4;
  ineligible.run();
  assert.equal(ineligible.choices.length, 0, 'A non-Religious leader is ineligible');
  assert.equal(ineligible.state.game[slot].fieldHp[0], 4);
  const empty = fixture('Catedral Ensolarada', slot);
  empty.state.game[slot].leaderId = 'Leafae, Guardião da Floresta';
  empty.run();
  assert.equal(empty.choices.length, 0, 'An empty friendly field has no bonus target');
  assert.equal(empty.state.game[slot].env, empty.cardId);

  const legacy = fixture('/envs/layout-catedralensolarada.ai.png', slot);
  legacy.state.game[slot].leaderId = 'Leafae, Guardião da Floresta';
  legacy.state.game[slot].field[0] = 'Cão de Caça Feroz';
  legacy.state.game[slot].fieldHp[0] = 4;
  legacy.run();
  legacy.choices.shift().resolve('catedral-0');
  assert.equal(legacy.state.game[slot].fieldHp[0], 6, 'Old artwork identifiers still activate the real Catedral effect');
}
console.log('Catedral: same-turn Preparation, both sides, friendly targets, expiration, removal, non-stacking and no healing triggers passed.');

for (const slot of ['p1', 'p2']) {
  const test = fixture('Charlatão da Vila', slot);
  const own = test.state.game[slot];
  const deckSize = own.deck.length;
  test.run();
  const decline = test.choices.shift();
  assert.equal(decline.payload.allowCancel, true);
  assert.equal(own.deck.length, deckSize, 'Charlatão must ask before drawing');
  decline.resolve(null);
  assert.equal(own.deck.length, deckSize);
  assert.equal(own.hand.length, 0);
  assert.equal(own.grave.length, 0);
  assert.equal(own.charlataoTriggerTurn, -1, 'Declining does not consume the activation');
  assert.ok(own.field.includes(test.cardId), 'Declining the effect does not cancel the summon');

  own.hand.push(test.cardId);
  test.run();
  const activate = test.choices.shift();
  activate.resolve('draw-discard');
  assert.equal(own.deck.length, deckSize - 1);
  assert.equal(own.charlataoTriggerTurn, test.state.game.turn);
  const discard = test.choices.shift();
  assert.equal(discard.payload.allowCancel, false, 'Discard is mandatory after accepting the draw');
  assert.deepEqual(Array.from(own.hand), ['Cão de Caça Feroz']);
  discard.resolve(discard.payload.options[0].id);
  assert.equal(own.hand.length, 0);
  assert.deepEqual(Array.from(own.grave), ['Cão de Caça Feroz']);
  activate.resolve('draw-discard');
  assert.equal(own.deck.length, deckSize - 1, 'Do not draw twice for the same accepted choice');

  own.hand.push(test.cardId);
  test.run();
  assert.equal(test.choices.length, 0, 'Other copies cannot activate again in the same turn');
  const cloned = test.state.clone();
  cloned.game[slot].fragments = 6;
  cloned.game[slot].hand.push(test.cardId);
  playCard(cloned, slot, test.cardId, undefined, undefined, test.broadcast, test.summoned, test.triggered,
    () => assert.fail('Schema cloning must preserve the once-per-turn activation'));
  assert.equal(cloned.game[slot].deck.length, deckSize - 1);
  assert.equal(test.state.game[test.enemy].charlataoTriggerTurn, -1, 'Players track their activations independently');

  test.state.game.turn += 1;
  own.fragments = 6;
  own.hand.push(test.cardId);
  test.run();
  const nextTurn = test.choices.shift();
  assert.ok(nextTurn, 'The effect becomes optional again next turn');
  nextTurn.resolve('draw-discard');
  test.choices.shift().resolve('charlatao-0');
  assert.equal(own.deck.length, deckSize - 2);
  assert.equal(own.charlataoTriggerTurn, test.state.game.turn);
}
console.log('Charlatão: optional activation, mandatory discard, declined reuse, copies, cloning and turn reset passed for both players.');

for (const slot of ['p1', 'p2']) {
  const test = fixture('Batedor Kobold', slot);
  test.state.game[slot].leaderId = 'Valbrak, O Mago Popular';
  const draws = () => test.events.filter(event => event.effect === 'valbrak').length;
  test.run();
  test.state.game[slot].hand.push(test.cardId);
  test.run();
  assert.equal(draws(), 1, 'Two normal Citizen summons draw once');

  const attacked = { p1: new Set(), p2: new Set() };
  endTurn(test.state, test.broadcast, attacked, test.summoned, test.triggered, test.ask);
  test.state.game.phase = 'COMBAT';
  for (const pos of [0, 1]) {
    const own = test.state.game[slot];
    const foe = test.state.game[test.enemy];
    own.field[pos + 2] = 'Bartolomeu, o Inspirador';
    own.fieldHp[pos + 2] = 1;
    own.fieldTapped[pos + 2] = true;
    own.hand.push(test.cardId);
    foe.field[pos] = 'Cão de Caça Feroz';
    foe.fieldHp[pos] = 4;
    foe.fieldAtkPerm[pos] = 10;
    const before = own.deck.length;
    attack(test.state, test.enemy, pos, { type: 'ally', targetPos: pos + 2 },
      test.broadcast, attacked, test.summoned, test.triggered, test.ask);
    const choice = test.choices.shift();
    assert.ok(choice, 'Combat defeat offers Bartolomeu special summon');
    assert.equal(choice.owner, slot);
    choice.resolve(choice.payload.options.find(option => option.cardId === test.cardId).id);
    assert.equal(own.field[pos + 2], test.cardId);
    assert.equal(own.deck.length, before - (pos === 0 ? 1 : 0), 'Opponent turn has its own once-per-turn draw');
    assert.equal(draws(), 2);
  }
  endTurn(test.state, test.broadcast, attacked, test.summoned, test.triggered, test.ask);
  test.state.game.phase = 'PREP';
  test.state.game[slot].hand.push(test.cardId);
  test.run();
  assert.equal(draws(), 3, 'Draw is available again on the next own turn');

  for (const vacancy of [0, 2, 4]) {
    const tokens = fixture('Ajuda do Povo', slot);
    const player = tokens.state.game[slot];
    for (let pos = 0; pos < 5; pos++) {
      if (pos === vacancy) continue;
      player.field[pos] = 'Batedor Kobold';
      player.fieldHp[pos] = 2;
    }
    const expected = Array.from(player.field);
    expected[vacancy] = 'Cidadãos Unidos';
    tokens.run();
    const resolved = tokens.state.game[slot];
    assert.deepEqual(Array.from(resolved.field), expected);
    assert.equal(resolved.fragments, 3);
    assert.deepEqual(Array.from(resolved.grave), [tokens.cardId]);
    assert.deepEqual([...tokens.summoned[slot]], [vacancy]);
  }

  for (const full of [false, true]) {
    const tokens = fixture('Ajuda do Povo', slot);
    tokens.state.game[slot].leaderId = 'Valbrak, O Mago Popular';
    if (full) {
      for (let pos = 0; pos < 5; pos++) {
        tokens.state.game[slot].field[pos] = 'Batedor Kobold';
        tokens.state.game[slot].fieldHp[pos] = 2;
      }
    }
    tokens.run();
    assert.equal(tokens.events.filter(event => event.effect === 'valbrak').length, full ? 0 : 1,
      'Valbrak draws only for a token actually summoned, once for two tokens');
    if (!full) {
      tokens.state.game[slot].hand.push(tokens.cardId);
      tokens.run();
      assert.equal(tokens.state.game[slot].field.filter(Boolean).length, 4);
      assert.equal(tokens.events.filter(event => event.effect === 'valbrak').length, 1,
        'Spell draft cloning preserves the used draw for this turn');
    }
  }
}
console.log('Valbrak: normal and special Citizen summons in both turns, once per global turn, token summons and full-field no-op passed for both slots.');

for (const slot of ['p1', 'p2']) {
  for (const target of ['ally', 'leader']) {
    for (const missingHp of [0, 1]) {
      const test = fixture('Tônico Revigorante', slot);
      const own = test.state.game[slot];
      own.leaderId = 'Leafae, Guardião da Floresta';
      own.field[0] = 'Porco-espinho Furioso';
      own.fieldHp[0] = 4;
      own.field[1] = 'Cão de Caça Feroz';
      own.fieldHp[1] = 4 - (target === 'ally' ? missingHp : 0);
      own.hp = 30 - (target === 'leader' ? missingHp : 0);
      test.run();
      test.choices.shift().resolve('choice-a');
      test.choices.shift().resolve(target === 'ally' ? 'heal-1' : 'heal-leader');
      const result = test.state.game[slot];
      assert.equal(result.fieldHp[1], 4);
      assert.equal(result.hp, 30);
      assert.equal(result.leaderVitalMarks, target === 'ally' ? missingHp : 0,
        'Leafae triggers only when an ally actually recovers HP');
      assert.equal(result.fieldVitalMarks[0], missingHp, 'Porco-espinho triggers only on real healing');
      assert.equal(result.fieldHp[0], 4 + missingHp, 'One healing event grants one HP bonus, not one per HP healed');
      assert.ok(result.grave.includes(test.cardId), 'Healing may be activated on a full-HP character');
      if (!missingHp) assert.ok(test.events.some(event => event.effect === 'heal' && /nenhuma cura/.test(event.text)));
    }
  }

  for (const missingHp of [0, 1]) {
    const test = fixture('Troca de Energia', slot);
    const own = test.state.game[slot];
    own.leaderId = 'Leafae, Guardião da Floresta';
    own.hp = 30 - missingHp;
    own.field[0] = 'Porco-espinho Furioso';
    own.fieldHp[0] = 4;
    own.field[1] = 'Cão de Caça Feroz';
    own.fieldHp[1] = 4;
    test.run();
    test.choices.shift().resolve('amizade-1');
    const result = test.state.game[slot];
    assert.equal(result.fieldHp[1], 2, 'Damage is still paid even when the leader cannot heal');
    assert.equal(result.hp, 30);
    assert.equal(result.leaderVitalMarks, 0);
    assert.equal(result.fieldVitalMarks[0], missingHp);
    assert.ok(test.events.some(event => event.effect === 'amizade_floresta' && event.text.includes(`curou ${missingHp} do líder`)));
  }

  for (const scenario of ['full', 'damaged', 'removed', 'boosted']) {
    const test = fixture('Cervo de Galhos Brancos', slot);
    const own = test.state.game[slot];
    own.leaderId = 'Leafae, Guardião da Floresta';
    own.field[0] = 'Porco-espinho Furioso';
    own.fieldVitalMarks[0] = scenario === 'boosted' ? 2 : 0;
    own.fieldHp[0] = scenario === 'boosted' ? 5 : scenario === 'damaged' ? 3 : 4;
    test.run();
    const choice = test.choices.shift();
    assert.ok(choice, 'Cervo healing remains selectable, including full HP');
    if (scenario === 'removed') {
      own.field[0] = '';
      own.fieldHp[0] = 0;
    }
    choice.resolve('heal-animal-0');
    const healed = scenario === 'damaged' || scenario === 'boosted';
    assert.equal(own.leaderVitalMarks, healed ? 1 : 0);
    assert.equal(own.fieldVitalMarks[0], scenario === 'boosted' ? 3 : healed ? 1 : 0);
    assert.equal(own.fieldHp[0], scenario === 'removed' ? 0 : scenario === 'boosted' ? 7 : healed ? 5 : 4,
      'Healing uses the actual maximum HP, including existing vital marks, and never heals a removed target');
  }

  const power = fixture('Tônico Revigorante', slot);
  const own = power.state.game[slot];
  own.leaderId = 'Leafae, Guardião da Floresta';
  own.leaderVitalMarks = 3;
  own.field[0] = 'Porco-espinho Furioso';
  own.fieldHp[0] = 3;
  assert.equal(activateLeaderPower(power.state, slot, power.broadcast, power.ask), true);
  power.choices.shift().resolve('leafae-heal-0');
  assert.equal(own.leaderVitalMarks, 1, 'Leafae spends three marks and receives one for the actual healing');
  assert.equal(own.fieldVitalMarks[0], 1);
  assert.equal(own.fieldHp[0], 5, 'The ally recovers one HP and gains one HP from its mark');
}
console.log('Healing: full HP vs actual recovery, ally vs leader triggers, partial healing, sacrifice, dynamic maximum HP and removed targets passed for both slots.');

for (const slot of ['p1', 'p2']) {
  const spell = 'Espionagem Sorrateira';
  const eligible = 'Mãos Flamejantes';
  const protectedCard = 'Cão de Caça Feroz';
  const spent = test => {
    assert.equal(test.state.game[slot].fragments, 2);
    assert.deepEqual(Array.from(test.state.game[slot].hand), []);
    assert.deepEqual(Array.from(test.state.game[slot].grave), [spell]);
    assert.equal(test.events.filter(event => event.name === 'card_played').length, 1);
  };
  const cancel = fixture(spell, slot);
  cancel.state.game[cancel.enemy].hand.push(eligible, protectedCard);
  cancel.run();
  const confirmation = cancel.choices.shift();
  assert.equal(confirmation.payload.choiceKind, 'activation');
  assert.ok(confirmation.payload.options.every(option => !option.cardId && !option.lane),
    'Confirmation must not reveal any opponent card');
  untouched(cancel);
  confirmation.resolve(null);
  untouched(cancel);
  assert.equal(cancel.choices.length, 0);
  assert.deepEqual(Array.from(cancel.state.game[cancel.enemy].hand), [eligible, protectedCard]);

  for (const answer of ['espiao-0', null, 'forged-option', 'espiao-1', 'espiao-0|espiao-0']) {
    const test = fixture(spell, slot);
    test.state.game[test.enemy].hand.push(eligible, protectedCard);
    const ask = (owner, payload, resolve) => {
      if (payload.commitBeforeReveal) spent(test);
      test.ask(owner, payload, resolve);
    };
    playCard(test.state, slot, spell, undefined, undefined, test.broadcast, test.summoned, test.triggered, ask);
    test.choices.shift().resolve('espiao-reveal');
    const reveal = test.choices.shift();
    assert.equal(reveal.payload.allowCancel, false);
    assert.equal(reveal.payload.options.length, 2);
    assert.equal(reveal.payload.options[1].disabled, true);
    spent(test);
    reveal.resolve(answer);
    spent(test);
    assert.deepEqual(Array.from(test.state.game[test.enemy].hand), [protectedCard]);
    assert.deepEqual(Array.from(test.state.game[test.enemy].grave), [eligible]);
    if (answer !== 'espiao-0') assert.ok(test.events.some(event => event.name === 'error'));
    reveal.resolve('espiao-0');
    test.run();
    spent(test);
    assert.equal(test.choices.length, 0, 'A spent spell cannot be replayed');
    assert.equal(test.state.game[test.enemy].grave.length, 1);
  }

  const noEligible = fixture(spell, slot);
  noEligible.state.game[noEligible.enemy].hand.push(protectedCard);
  noEligible.run();
  noEligible.choices.shift().resolve('espiao-reveal');
  const reveal = noEligible.choices.shift();
  assert.deepEqual(reveal.payload.options.filter(option => !option.disabled).map(option => option.id), ['espiao-done']);
  spent(noEligible);
  reveal.resolve('espiao-done');
  spent(noEligible);
  assert.deepEqual(Array.from(noEligible.state.game[noEligible.enemy].hand), [protectedCard]);
  assert.equal(noEligible.state.game[noEligible.enemy].grave.length, 0);

  const emptyHand = fixture(spell, slot);
  emptyHand.run();
  spent(emptyHand);
  assert.equal(emptyHand.choices.length, 0);

  const immediate = fixture(spell, slot);
  immediate.state.game[immediate.enemy].hand.push(eligible);
  playCard(immediate.state, slot, spell, undefined, undefined, immediate.broadcast, immediate.summoned, immediate.triggered,
    (_owner, payload, resolve) => {
      if (payload.commitBeforeReveal) spent(immediate);
      resolve(payload.options.find(option => !option.disabled).id);
    });
  spent(immediate);
  assert.equal(immediate.state.game[immediate.enemy].hand.length, 0);
  assert.deepEqual(Array.from(immediate.state.game[immediate.enemy].grave), [eligible]);
}
console.log('Espionagem: private confirmation, payment before reveal, mandatory discard, invalid/cancelled replies, no eligible cards and no replay passed for both slots.');

for (const slot of ['p1', 'p2']) {
  const test = fixture('Mãos Flamejantes', slot);
  const source = 'Aranhas Negras, Agiota';
  test.state.game[slot].field[0] = source;
  test.state.game[slot].fieldHp[0] = 4;
  const ready = () => getReadyFieldActivations(test.state, slot, test.summoned, test.triggered);
  const activate = () => activateFieldEffect(test.state, slot, 0, source, test.broadcast, test.summoned, test.triggered, test.ask);
  assert.equal(ready().length, 1);
  test.run();
  const normalPlay = test.choices.shift();
  assert.match(normalPlay.payload.title, /escolha alvo/);
  assert.ok(!normalPlay.payload.options.some(option => option.id.startsWith('agiota-')), 'Hand play must not offer Agiota');
  normalPlay.resolve(null);
  untouched(test);
  test.state.game.phase = 'COMBAT';
  assert.equal(ready().length, 0);
  activate();
  assert.equal(test.choices.length, 0);
  test.state.game.phase = 'PREP';
  test.state.game[slot].fieldHp[0] = 2;
  assert.equal(ready().length, 1, 'Agiota can pay lethal damage with exactly two HP');
  activate();
  test.choices.shift().resolve(null);
  assert.equal(test.state.game[slot].fieldHp[0], 2);
  test.state.game[slot].fieldHp[0] = 1;
  assert.equal(ready().length, 0);
  test.state.game[slot].fieldHp[0] = 4;
  activate();
  const confirmation = test.choices.shift();
  assert.deepEqual(confirmation.payload.options.map(option => option.id), ['activate']);
  assert.deepEqual(confirmation.payload.options, [{ id: 'activate', label: 'Sim, ativar' }], 'Confirmation must use a modal action, not require choosing the source again');
  assert.equal(confirmation.payload.allowCancel, true);
  confirmation.resolve(null);
  untouched(test);
  assert.equal(ready().length, 1);
  activate();
  test.choices.shift().resolve('activate');
  test.choices.shift().resolve('play:Mãos Flamejantes');
  untouched(test);
  assert.equal(test.state.game[slot].fieldHp[0], 4);
  test.choices.shift().resolve(null);
  untouched(test);
  assert.equal(test.state.game[slot].fieldHp[0], 4);
  assert.equal(ready().length, 1);
  activate();
  test.choices.shift().resolve('activate');
  test.choices.shift().resolve('play:Mãos Flamejantes');
  const target = test.choices.shift();
  target.resolve(target.payload.options.find(option => option.pos === 0 && option.side === test.enemy)?.id);
  assert.equal(test.state.game[slot].fieldHp[0], 2);
  assert.equal(test.state.game[slot].fragments, 6);
  assert.equal(test.state.game[slot].hand.length, 0);
  assert.equal(ready().length, 0);
  test.state.game[slot].fieldHp[0] = 4;
  test.state.game[slot].hand.push('Mãos Flamejantes');
  assert.equal(ready().length, 0, 'Once-per-turn use must survive healing');
  test.triggered[slot].clear();
  assert.equal(ready().length, 1);
  test.state.game[slot].hand.clear();
  assert.equal(ready().length, 0, 'No eligible hand card means no activation glow');

  const lethal = fixture('Mãos Flamejantes', slot);
  lethal.state.game[slot].field[0] = source;
  lethal.state.game[slot].fieldHp[0] = 2;
  const lethalActivate = () => {
    activateFieldEffect(lethal.state, slot, 0, source, lethal.broadcast, lethal.summoned, lethal.triggered, lethal.ask);
    lethal.choices.shift().resolve('activate');
    lethal.choices.shift().resolve('play:Mãos Flamejantes');
    return lethal.choices.shift();
  };
  const cancelledLethal = lethalActivate();
  untouched(lethal);
  assert.equal(lethal.state.game[slot].field[0], source);
  assert.equal(lethal.state.game[slot].fieldHp[0], 2);
  cancelledLethal.resolve(null);
  untouched(lethal);
  assert.equal(lethal.state.game[slot].field[0], source);
  assert.equal(getReadyFieldActivations(lethal.state, slot, lethal.summoned, lethal.triggered).length, 1);
  const lethalTarget = lethalActivate();
  assert.ok(!lethalTarget.payload.options.some(option => option.side === slot && option.lane === 'field' && option.pos === 0), 'Dead Agiota cannot be selected as a spell target');
  lethalTarget.resolve(lethalTarget.payload.options.find(option => option.side === lethal.enemy && option.pos === 0).id);
  assert.equal(lethal.state.game[slot].field[0], '');
  assert.ok(lethal.state.game[slot].grave.includes(source));
  assert.ok(lethal.state.game[slot].grave.includes('Mãos Flamejantes'));
  assert.equal(lethal.state.game[slot].hand.length, 0);
  assert.equal(lethal.state.game[slot].fragments, 6);
  assert.equal(lethal.state.game[lethal.enemy].fieldHp[0], 3);
  assert.equal(lethal.events.filter(event => event.name === 'card_played').length, 1);

  const cheapAlly = getCardDefs().find(card => card.kind === 'ally' && card.cost > 0 && card.cost <= 2 && !card.effect);
  assert.ok(cheapAlly, 'Catalog needs a low-cost ally without target choices for this regression');
  const summon = fixture(cheapAlly.name, slot);
  summon.state.game[slot].field[0] = source;
  summon.state.game[slot].fieldHp[0] = 2;
  activateFieldEffect(summon.state, slot, 0, source, summon.broadcast, summon.summoned, summon.triggered, summon.ask);
  summon.choices.shift().resolve('activate');
  summon.choices.shift().resolve(`play:${cheapAlly.name}`);
  assert.ok(summon.state.game[slot].field.includes(cheapAlly.name), 'Ally summon continues after Agiota dies');
  assert.ok(!summon.state.game[slot].field.includes(source));
  assert.ok(summon.state.game[slot].grave.includes(source));
  assert.equal(summon.state.game[slot].fragments, 6);
  assert.equal(summon.state.game[slot].hand.length, 0);
}

const ally = findCardDef('Cão de Caça Feroz');
const previousActivation = ally.activation;
try {
  ally.activation = { effect: 'olhar_topo', fragmentCost: 2, selfDamage: 1, exhaust: true, oncePerTurn: true };
  const test = fixture('Mãos Flamejantes');
  test.state.game.p1.field[0] = ally.name;
  test.state.game.p1.fieldHp[0] = 5;
  const ready = () => getReadyFieldActivations(test.state, 'p1', test.summoned, test.triggered);
  const activate = () => activateFieldEffect(test.state, 'p1', 0, ally.name, test.broadcast, test.summoned, test.triggered, test.ask);
  activate();
  test.choices.shift().resolve('activate');
  test.choices.shift().resolve(null);
  assert.equal(test.state.game.p1.fragments, 6);
  assert.equal(test.state.game.p1.fieldHp[0], 5);
  assert.equal(test.state.game.p1.fieldTapped[0], false);
  assert.equal(ready().length, 1);
  activate();
  test.choices.shift().resolve('activate');
  test.choices.shift().resolve('keep-top');
  assert.equal(test.state.game.p1.fragments, 4);
  assert.equal(test.state.game.p1.fieldHp[0], 4);
  assert.equal(test.state.game.p1.fieldTapped[0], true);
  assert.equal(ready().length, 0);
} finally {
  ally.activation = previousActivation;
}

console.log('Field activations: Agiota eligibility/cancel/use/reset and configurable preparation ability costs passed.');

const { SoloMatchRoom } = require('../../server/dist/rooms/SoloMatchRoom.js');
const botTest = fixture('Mãos Flamejantes', 'p2');
botTest.state.game.p2.field[0] = 'Aranhas Negras, Agiota';
botTest.state.game.p2.fieldHp[0] = 4;
const activationBot = Object.create(SoloMatchRoom.prototype);
Object.defineProperty(activationBot, 'state', { value: botTest.state });
Object.assign(activationBot, {
  botActivationAttempts: new Map(),
  shouldUseBotLeaderPower: () => false,
  pendingChoices: new Map(),
  activeChoiceSessionId: null,
  summonedThisTurn: botTest.summoned,
  triggeredLeaderThisTurn: botTest.triggered,
  askChoice: botTest.ask,
  broadcastMatchEvent: botTest.broadcast,
  pickPlayableBotCards: () => { throw new Error('Bot must activate Agiota before playing from hand'); }
});
assert.equal(activationBot.performBotPrep(), true);
assert.match(botTest.choices[0].payload.title, /Agiota: ativar habilidade/);
assert.deepEqual(botTest.choices[0].payload.options.map(option => option.id), ['activate']);
console.log('Bot preparation: Agiota activates directly from the field before normal hand play.');

if (process.env.ACTIVATION_LIVE_ENDPOINT) {
  const { Client } = await import('colyseus.js');
  const endpoint = process.env.ACTIVATION_LIVE_ENDPOINT;
  const pause = delay => new Promise(resolve => setTimeout(resolve, delay));
  async function wait(predicate, label) {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await pause(30);
    }
    throw new Error(`Timed out: ${label}`);
  }
  const source = 'Aranhas Negras, Agiota';
  const spell = 'Mãos Flamejantes';
  const token = `activation-${Date.now()}`;
  const cards = Array.from({ length: 40 }, (_, index) => index % 2 ? source : spell);
  const room = await new Client(endpoint).create('solo_match', {
    joinToken: token,
    seatReservation: { joinToken: token, lobbySessionId: token, slot: 'p1', displayName: 'Activation smoke' },
    p1: { leaderId: 'Ranza, o Arqueiro das Trevas', cards },
    p2: { leaderId: 'Ranza, o Arqueiro das Trevas', cards: Array(40).fill('Quebra-Aço') },
    bot: { displayName: 'Activation bot' }
  });
  let state;
  let ready = [];
  const choices = [];
  room.onStateChange(value => { state = value; });
  room.onMessage('field_activation_state', payload => { ready = payload.ready; });
  room.onMessage('effect_choice_required', payload => choices.push(payload));
  room.onMessage('*', () => {});
  async function nextChoice() {
    await wait(() => choices.length, 'activation choice');
    return choices.shift();
  }
  const submit = (choice, optionId) => room.send('effect_choice_submit', { choiceId: choice.choiceId, optionId });
  try {
    await wait(() => state, 'state');
    await wait(() => {
      if (state.initiativeStatus === 'ROLLING') room.send('roll_initiative');
      if (state.initiativeStatus === 'CHOOSING' && state.initiativeWinnerSlot === 'p1') room.send('choose_starter', { starterSlot: 'p1' });
      return state.game.phase === 'MULLIGAN';
    }, 'initiative');
    room.send('submit_mulligan', { indices: [] });
    for (let turn = 0; turn < 12; turn++) {
      await wait(() => state.game.turnSlot === 'p1' && state.game.phase === 'PREP', 'human preparation');
      if (state.game.p1.fragments >= 5 && state.game.p1.hand.includes(source) && state.game.p1.hand.includes(spell)) break;
      room.send('next_phase');
      await wait(() => state.game.phase === 'COMBAT', 'combat');
      room.send('next_phase');
      await wait(() => state.game.phase === 'END', 'end');
      room.send('end_turn');
      await wait(() => state.game.turnSlot === 'p2', 'bot turn');
    }
    assert.ok(state.game.p1.fragments >= 5 && state.game.p1.hand.includes(source) && state.game.p1.hand.includes(spell));
    const initialFragments = state.game.p1.fragments;
    const initialHand = Array.from(state.game.p1.hand);
    room.send('play_card', { cardId: spell });
    const cancelledSpell = await nextChoice();
    assert.deepEqual(Array.from(state.game.p1.hand), initialHand);
    assert.equal(state.game.p1.fragments, initialFragments);
    submit(cancelledSpell, null);
    await pause(100);
    assert.deepEqual(Array.from(state.game.p1.hand), initialHand);
    room.send('play_card', { cardId: source });
    await wait(() => state.game.p1.field.includes(source), 'Agiota summon');
    const pos = Array.from(state.game.p1.field).indexOf(source);
    await wait(() => ready.some(entry => entry.pos === pos), 'private activation readiness');
    const fragments = state.game.p1.fragments;
    const hand = Array.from(state.game.p1.hand);
    room.send('play_card', { cardId: spell });
    const normalHandPlay = await nextChoice();
    assert.match(normalHandPlay.title, /escolha alvo/);
    assert.ok(!normalHandPlay.options.some(option => option.id.startsWith('agiota-')));
    submit(normalHandPlay, null);
    await wait(() => ready.some(entry => entry.pos === pos), 'Agiota remains ready after normal hand play cancellation');
    assert.equal(state.game.p1.fieldHp[pos], 4);
    assert.deepEqual(Array.from(state.game.p1.hand), hand);
    const activate = async () => {
      room.send('activate_field_effect', { pos, cardId: source });
      const confirmation = await nextChoice();
      assert.deepEqual(confirmation.options.map(option => option.id), ['activate']);
      assert.equal(confirmation.allowCancel, true);
      submit(confirmation, 'activate');
      const handChoice = await nextChoice();
      submit(handChoice, handChoice.options.find(option => option.cardId === spell).id);
      return nextChoice();
    };
    submit(await activate(), null);
    await wait(() => ready.some(entry => entry.pos === pos), 'readiness restored after cancelling target');
    assert.deepEqual(Array.from(state.game.p1.hand), hand);
    assert.equal(state.game.p1.fieldHp[pos], 4);
    assert.equal(state.game.p1.fragments, fragments);
    const target = await activate();
    submit(target, 'target-enemy-leader');
    await wait(() => state.game.p1.fieldHp[pos] === 2 && state.game.p1.grave.includes(spell), 'activation resolved');
    assert.equal(state.game.p1.fragments, fragments);
    assert.equal(state.game.p1.hand.length, hand.length - 1);
    await wait(() => !ready.some(entry => entry.pos === pos), 'used ability no longer ready');
    console.log('Activation network: spell cancellation, private readiness, direct Agiota activation, nested cancellation and exactly-once payment passed.');
  } finally {
    await room.leave();
  }
}