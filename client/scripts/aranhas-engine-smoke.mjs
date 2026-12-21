import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { MatchState } = require('../../server/dist/rooms/schema/MatchState.js');
const { activateLeaderPower, attack, initGame, playCard } = require('../../server/dist/rooms/match/matchEngine.js');
const { findCardDef } = require('../../server/dist/game/cardCatalog.js');
const { relaySpectatorEvent, subscribeSpectatorChannel } = require('../../server/dist/rooms/spectatorBridge.js');
const observer = 'Aranhas Negras, Observadora';
const executor = 'Aranhas Negras, Executor';
const mascot = 'Aranhas Negras, Mascote';
const gladiator = 'Gladiador Ousado';
const guardian = 'Tamanduá Guardião';
const leader = 'Ademais, Aranhas Negras';
const noop = () => {};
const sets = () => ({ p1: new Set(), p2: new Set() });

function fixture() {
  const state = new MatchState();
  const deck = { leaderId: leader, cards: Array(40).fill(gladiator) };
  initGame(state, deck, deck, noop, sets(), sets(), sets());
  state.game.phase = 'PREP';
  state.game.turnSlot = 'p1';
  state.game.turn = 5;
  const { p1, p2 } = state.game;
  for (const player of [p1, p2]) {
    player.hand.clear();
    player.deck.clear();
    player.fragments = 10;
  }
  return { state, p1, p2 };
}

{
  const { state, p1 } = fixture();
  p1.deck.push(executor, guardian, gladiator, mascot, guardian, gladiator, observer);
  p1.hand.push(observer, observer);
  const picks = [mascot, guardian, observer, gladiator];
  const revealed = [];
  const unsubscribe = subscribeSpectatorChannel('observer-test', {
    onSnapshot: noop,
    onEvent: (name, payload) => {
      if (name === 'revealed_hand_addition') revealed.push(payload);
    }
  });
  playCard(state, 'p1', observer, 0, 'ally', (name, payload) => relaySpectatorEvent('observer-test', name, payload), sets(), sets(), (_, request, resolve) => {
    if (picks.length === 4) {
      assert.equal(revealed.length, 0);
      assert.equal(request.options.length, 5);
      assert.deepEqual(request.options.filter(o => !o.disabled).map(o => o.cardId), [observer, mascot]);
    }
    const next = picks.shift();
    resolve(request.options.find(o => o.cardId === next).id);
  });
  unsubscribe();
  assert.deepEqual(revealed, [{ ownerSlot: 'p1', sourceCardId: observer, cardId: mascot }]);
  assert.deepEqual(Array.from(p1.hand), [observer, mascot]);
  assert.deepEqual(Array.from(p1.deck), [guardian, observer, gladiator, gladiator, executor, guardian]);
  playCard(state, 'p1', observer, 1, 'ally', noop, sets(), sets(), () => assert.fail('Second search in one turn'));
  assert.equal(p1.hand.length, 1);
}

{
  const { state, p1 } = fixture();
  p1.deck.push(guardian, gladiator);
  p1.hand.push(observer);
  playCard(state, 'p1', observer, 0, 'ally', name => assert.notEqual(name, 'revealed_hand_addition'), sets(), sets(), (_, request, resolve) => resolve(request.options[0].id));
  assert.deepEqual(Array.from(p1.deck), [gladiator, guardian]);
  assert.equal(p1.hand.length, 0);
}

{
  const { state, p1, p2 } = fixture();
  p1.leaderSpiderMarks = 8;
  activateLeaderPower(state, 'p1', noop, (_, request, resolve) => resolve(null));
  assert.equal(p1.leaderSpiderMarks, 8);
  assert.equal(p1.leaderTapped, false);
  activateLeaderPower(state, 'p1', noop, (_, request, resolve) => resolve(request.options.find(o => o.cardId === leader).id));
  assert.equal(p2.hp, 27);
  assert.equal(p1.leaderSpiderMarks, 4);
  assert.equal(activateLeaderPower(state, 'p1', noop, noop), false);
}

for (const [source, target, cancel] of [
  ['Bom Fruto', 'Fruto Abençoado', true],
  ['Bom Fruto', 'Fruto Abençoado', false],
  ['Bem Treinado', 'Bem Treinado', false],
  ['Leão Rei Sagrado', guardian, false],
  ['Arnold, o Escudeiro', 'Lâmina Serralhada', false]
]) {
  const { state, p1 } = fixture();
  const reveals = [];
  p1.hand.push(source);
  p1.deck.push(gladiator, target);
  const kind = findCardDef(source).kind;
  playCard(state, 'p1', source, kind === 'ally' ? 0 : undefined, kind, (name, payload) => {
    if (name === 'revealed_hand_addition') reveals.push(payload);
  }, sets(), sets(), (_, request, resolve) => {
    const choice = request.options.find(o => o.id === 'choice-b' || o.cardId === target);
    resolve(cancel ? null : choice.id);
  });
  assert.deepEqual(reveals, cancel ? [] : [{ ownerSlot: 'p1', sourceCardId: source, cardId: target }], source);
}

{
  const { state, p1 } = fixture();
  p1.hand.push('Charlatão da Vila', guardian);
  p1.deck.push(gladiator);
  playCard(state, 'p1', 'Charlatão da Vila', 0, 'ally', name => assert.notEqual(name, 'revealed_hand_addition'),
    sets(), sets(), (_, request, resolve) => resolve(request.options.find(o => o.id === 'draw-discard' || o.cardId === guardian).id));
  assert.deepEqual(Array.from(p1.hand), [gladiator]);
}

for (const [combat, cost] of [[false, 5], [true, 5], [true, 6]]) {
  const { state, p1, p2 } = fixture();
  const martial = 'Gladiador Implacável';
  const def = findCardDef(martial);
  const originalCost = def.cost;
  try {
    def.cost = cost;
    p1.leaderSpiderMarks = 4;
    p2.field[0] = gladiator;
    p2.fieldHp[0] = 3;
    p2.grave.push(martial);
    p2.hand.push('Alerta de Fuga');
    const revive = combat && cost === 5;
    const choose = (slot, request, resolve) => {
      if (slot === 'p1') {
        assert.ok(request.options.every(o => o.side === 'p2'));
        resolve(request.options.find(o => o.cardId === gladiator).id);
      } else {
        assert.ok(revive, 'Alerta requires a combat loss and an eligible target');
        resolve(request.options[0].id);
      }
    };
    if (combat) {
      state.game.phase = 'COMBAT';
      p1.field[0] = 'Cão de Caça Feroz';
      p1.fieldHp[0] = 4;
      p2.fieldTapped[0] = true;
      attack(state, 'p1', 0, { type: 'ally', targetPos: 0 }, noop, sets(), sets(), sets(), choose);
    } else {
      activateLeaderPower(state, 'p1', noop, choose);
    }
    assert.equal(p2.hp, 30);
    assert.ok(p2.grave.includes(gladiator));
    assert.equal(p2.field[0], revive ? martial : '');
    assert.equal(p2.fragments, revive ? 8 : 10);
    assert.equal(p2.hand.includes('Alerta de Fuga'), !revive);
  } finally {
    def.cost = originalCost;
  }
}
console.log('Observadora, Ademais e Alerta de Fuga: OK');
