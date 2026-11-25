import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';

class Element {
  constructor() {
    this.children = [];
    this.dataset = {};
    this.hidden = false;
    this.style = { setProperty(name, value) { this[name] = value; } };
    this.attributes = new Map();
    this.classes = new Set();
    this.classList = {
      toggle: (name, enabled) => enabled ? this.classes.add(name) : this.classes.delete(name),
      contains: name => this.classes.has(name)
    };
  }
  appendChild(child) { this.children.push(child); return child; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
  set innerHTML(value) { assert.equal(value, ''); this.children = []; }
  setAttribute(name, value) { this.attributes.set(name, value); }
}

const elements = new Map();
const document = {
  getElementById: id => {
    if (!elements.has(id)) elements.set(id, new Element());
    return elements.get(id);
  },
  createElement: () => new Element()
};
const warnings = [];
const context = vm.createContext({ window: {}, document, console: { warn: (...args) => warnings.push(args) } });
vm.runInContext(await readFile(new URL('../public/cards/cartas.js', import.meta.url), 'utf8'), context);
vm.runInContext(await readFile(new URL('../public/ui/deckShared.js', import.meta.url), 'utf8'), context);
vm.runInContext(await readFile(new URL('../public/ui/deckCharts.js', import.meta.url), 'utf8'), context);
const shared = context.window.MytragorDeckShared;
const catalog = context.window.CARD_DEFS;
const zero = catalog.find(card => card.cost === 0);
const one = catalog.find(card => card.cost === 1);
const high = { name: 'Carta de teste custo 10', kind: 'ally', cost: 10 };
catalog.push(high);
assert.ok(zero && one && high);
const leader = catalog.find(card => card.kind === 'leader');
const aliased = catalog.find(card => card.cost != null && card.aliases?.length);
const deck = { cards: [zero.name, one.name, one.name, high.name, leader.name, aliased.aliases[0]] };
const curve = shared.getFragmentCurve(deck.cards);
assert.equal(curve.total, 5, 'Every copy counts; leaders do not');
assert.equal(curve.counts[0], 1);
assert.ok(curve.counts[1] >= 2);
assert.ok(curve.counts[7] >= 1);
assert.equal(curve.counts.reduce((sum, count) => sum + count, 0), 5);
assert.equal(curve.average, (one.cost * 2 + high.cost + aliased.cost) / 5, '7+ uses real costs in the average');
assert.equal(shared.getFragmentCurve([]).average, null);
assert.equal(shared.getFragmentCurve(['Carta desconhecida']).unavailable.length, 1);
catalog.push({ name: 'Custo ausente', kind: 'ally' }, { name: 'Negativo', kind: 'ally', cost: -1 },
  { name: 'Custo textual', kind: 'ally', cost: '2' }, { name: 'Fragmento visual', kind: 'fragment', cost: 0 });
const invalid = shared.getFragmentCurve(['Custo ausente', 'Negativo', 'Custo textual', 'Fragmento visual']);
assert.equal(invalid.total, 0);
assert.equal(invalid.unavailable.length, 3, 'Unknown costs must not become free cards');

const html = await readFile(new URL('../public/ui/decks_salvos.html', import.meta.url), 'utf8');
const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n');
const parsed = ts.createSourceFile('saved.js', inline, ts.ScriptTarget.Latest, true);
const savedRenderer = parsed.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'renderDeckDetail');
assert.ok(savedRenderer.getText(parsed).includes('window.MytragorDeckCharts.render(deck.cards || [])'));
const charts = context.window.MytragorDeckCharts;
charts.renderFragmentCurve(deck.cards);
const bars = document.getElementById('fragmentCurveBars');
assert.equal(bars.children.length, 8);
assert.ok(bars.children[7].attributes.get('aria-label').includes('7 ou mais'));
assert.equal(bars.children[0].children[1].children[0].style['--curve-height'],
  `${curve.counts[0] / Math.max(...curve.counts) * 100}%`);
assert.equal(document.getElementById('fragmentCurveAverage').textContent,
  curve.average.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
charts.renderFragmentCurve(['Carta desconhecida']);
assert.equal(bars.children.length, 8, 'Switching decks replaces the old graph');
assert.ok(document.getElementById('fragmentCurveNote').textContent.includes('fora do cálculo'));
assert.equal(warnings.length, 1);
charts.renderFragmentCurve([]);
assert.equal(document.getElementById('fragmentCurveAverage').textContent, '—');
assert.equal(document.getElementById('fragmentCurveNote').classList.contains('fragmentCurveWarning'), false);
assert.ok(bars.children.every(bin => bin.children[1].children[0].style['--curve-height'] === '0%'));

catalog.push(
  { name: 'Aliado base', aliases: ['Nome antigo'], kind: 'ally', cost: 2, damage: 3, ac: 2 },
  { name: 'Ataque zero', kind: 'ally', cost: 0, damage: 0, atkBonus: 99, ac: 0 },
  { name: 'Ataque alternativo', kind: 'ally', cost: 1, atkBonus: 1, ac: 4 },
  { name: 'Equipamento com bônus', kind: 'equip', cost: 1, atkBonus: 50, acBonus: 50 },
  { name: 'Atributos inválidos', kind: 'ally', damage: -1, ac: NaN }
);
const powerNames = ['Aliado base', 'Nome antigo', 'Ataque zero', 'Ataque alternativo', 'Equipamento com bônus', leader.name];
const power = shared.getDeckPower(powerNames);
assert.equal(power.attack, 7, 'Count duplicates and aliases; damage=0 must not fall through to atkBonus');
assert.equal(power.resistance, 8, 'Use base ac, excluding equipment bonuses and the leader');
assert.equal(power.total, 4);
assert.equal(power.unavailable.length, 0);
assert.equal(shared.getDeckPower(['Atributos inválidos', 'Carta desconhecida']).unavailable.length, 2);
charts.render(powerNames);
assert.equal(document.getElementById('powerAttackTotal').textContent, '7');
assert.equal(document.getElementById('powerResistanceTotal').textContent, '8');
assert.equal(document.getElementById('powerAttackFill').style['--power-height'], '87.5%');
assert.equal(document.getElementById('powerResistanceFill').style['--power-height'], '100%');
assert.ok(document.getElementById('powerChartPlot').attributes.get('aria-label').includes('abaixo do eixo'));
assert.ok(document.getElementById('powerChartNote').textContent.includes('4 Aliados'));
assert.ok(document.getElementById('fragmentCurveNote').textContent.includes('5 cartas'));
charts.renderPowerChart(['Atributos inválidos']);
assert.ok(document.getElementById('powerChartNote').classList.contains('fragmentCurveWarning'));
charts.render([]);
assert.equal(document.getElementById('powerAttackTotal').textContent, '0');
assert.equal(document.getElementById('powerResistanceTotal').textContent, '0');
assert.equal(document.getElementById('powerAttackFill').style['--power-height'], '0%');
assert.equal(document.getElementById('powerResistanceFill').style['--power-height'], '0%');
assert.equal(document.getElementById('powerChartNote').classList.contains('fragmentCurveWarning'), false);

const builderHtml = await readFile(new URL('../public/ui/deckbuilder.html', import.meta.url), 'utf8');
const builderInline = [...builderHtml.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map(match => match[1]).join('\n');
const builder = ts.createSourceFile('builder.js', builderInline, ts.ScriptTarget.Latest, true);
const builderRender = builder.statements.find(node => ts.isFunctionDeclaration(node) && node.name.text === 'renderDeck');
assert.ok(builderRender.getText(builder).includes('window.MytragorDeckCharts.render(deck.map(card => card.name))'),
  'Every deck mutation updates both charts through the existing render path');
for (const markup of [html, builderHtml]) {
  for (const id of ['fragmentCurveBars', 'powerAttackFill', 'powerResistanceFill', 'powerChartPlot']) {
    assert.equal(markup.split(`id="${id}"`).length - 1, 1, `Exactly one ${id} per page`);
  }
  assert.ok(markup.includes('powerChartHalf--attack') && markup.includes('powerChartHalf--resistance'));
  assert.ok(markup.includes('deckCharts.js?v=2026-11-25-1'));
}

for (const extension of ['ts', 'js']) {
  const source = await readFile(new URL(`../src/pages/game.${extension}`, import.meta.url), 'utf8');
  const ast = ts.createSourceFile(`game.${extension}`, source, ts.ScriptTarget.Latest, true);
  const functions = ast.statements.filter(node => ts.isFunctionDeclaration(node)
    && ['syncMulliganOrder', 'syncMulliganUi', 'updateMulliganModal', 'submitMulliganSelection'].includes(node.name?.text));
  assert.equal(functions.length, 4);
  const harness = ts.transpileModule(`
    let slot = 'p1', isSpectator = false, currentPhase = 'MULLIGAN', mulliganSubmitted = false;
    const mulliganSelectedIndexes = new Set(), currentMyHand = ['a', 'b', 'c'], calls = [];
    const room = { send: (...args) => calls.push(args) };
    const clearMulliganCountdown = () => {}, syncMulliganCountdown = () => {};
    const hideMulliganModal = () => { document.getElementById('mulliganModal').style.display = 'none'; };
    const buildHandCard = (cardId, selected, onclick) => ({ cardId, selected, onclick });
    ${functions.map(node => node.getText(ast)).join('\n')}
    globalThis.api = {
      sync: syncMulliganUi, submit: submitMulliganSelection,
      setSlot: value => { slot = value; }, setSpectator: value => { isSpectator = value; }, calls
    };
  `, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
  const sandbox = vm.createContext({ document });
  vm.runInContext(harness, sandbox);
  const api = sandbox.api;
  const notice = document.getElementById('mulliganOrder');
  for (const local of ['p1', 'p2']) {
    api.setSlot(local);
    for (const starter of ['p1', 'p2']) {
      const state = { game: { phase: 'MULLIGAN', starterSlot: starter } };
      api.sync(state, ['a', 'b', 'c']);
      const first = local === starter;
      assert.equal(notice.hidden, false);
      assert.equal(notice.dataset.order, first ? 'odd' : 'even');
      assert.equal(document.getElementById('mulliganOrderBadge').textContent, first ? 'ÍMPAR' : 'PAR');
      assert.ok(document.getElementById('mulliganOrderDescription').textContent.includes(first ? '1 → 3 → 5 → 7 → 9 → 10' : '2 → 4 → 6 → 8 → 10'));
      const text = document.getElementById('mulliganOrderTitle').textContent;
      document.getElementById('mulliganGrid').children[0].onclick();
      assert.equal(document.getElementById('mulliganOrderTitle').textContent, text, 'Selecting a replacement preserves the order');
      api.submit();
      assert.equal(document.getElementById('mulliganConfirmButton').disabled, true);
      assert.equal(notice.hidden, false, 'The order remains visible while waiting');
      state.game.p1MulliganDone = state.game.p2MulliganDone = true;
      api.sync(state, ['a', 'b', 'c']);
      assert.equal(document.getElementById('mulliganOrderTitle').textContent, text, 'Reconnection uses starterSlot, never the dice winner');
      api.sync({ game: { phase: 'PREP', starterSlot: starter } }, []);
      assert.equal(notice.hidden, true);
    }
  }
  api.sync({ game: { phase: 'MULLIGAN' } }, []);
  assert.equal(notice.hidden, true, 'Do not guess an order before the state arrives');
  api.setSpectator(true);
  api.sync({ game: { phase: 'MULLIGAN', starterSlot: 'p1' } }, []);
  assert.equal(notice.hidden, true, 'Spectators never see a personal mulligan');
}
console.log('Deck insights: curve, total power, duplicates, aliases, zero/missing stats, shared live charts and JS/TS mulligan parity passed.');
