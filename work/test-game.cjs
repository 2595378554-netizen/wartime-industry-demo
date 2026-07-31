const fs = require('fs');
const vm = require('vm');
const path = require('path');

const element = () => ({
  open: false,
  style: {},
  className: '',
  innerHTML: '',
  textContent: '',
  addEventListener() {},
  querySelectorAll() { return []; },
  showModal() { this.open = true; },
  close() { this.open = false; }
});
const elements = new Map();
const document = {
  addEventListener() {},
  getElementById(id) {
    if (!elements.has(id)) elements.set(id, element());
    return elements.get(id);
  }
};
const context = vm.createContext({
  console,
  document,
  window: {},
  Intl,
  Object,
  Array,
  Math,
  Number,
  String,
  JSON
});
const source = fs.readFileSync(path.join(__dirname, '..', 'game.js'), 'utf8');
vm.runInContext(source + `
globalThis.TEST = {
  CONFIG, createInitialState, calculateMonthlyProduction, calculateSupportRatio,
  calculatePressureDelta, getActionAvailability, resolveAction, resolveBonds,
  changePressure, changeStability, calculateWarMonth, getSupportTier,
  getPressureTier, checkGameResult,
  checkImmediateCollapse,
  setState(value) { state = value; }, getState() { return state; }
};`, context);
const T = context.TEST;

function oneTurn(action) {
  const s = T.getState();
  const availability = T.getActionAvailability(action, s);
  if (!availability.enabled) throw new Error(`M${s.turn} ${action}: ${availability.reason}`);
  T.resolveAction(action);
  const production = T.calculateMonthlyProduction(T.getState());
  T.getState().equipment += production;
  T.getState().politicalPoints += T.CONFIG.politicalGain;
  const current = T.getState();
  const mob = T.CONFIG.mobilizationLevels[current.mobilizationIndex];
  const support = T.getSupportTier(T.calculateSupportRatio(current));
  const warMonth = T.calculateWarMonth(current.turn);
  T.changePressure(mob.monthlyPressure);
  T.changePressure(support.pressure);
  if (warMonth >= T.CONFIG.longWar.thresholdMonths) T.changePressure(T.CONFIG.longWar.monthlyPressure);
  T.resolveBonds();
  T.changeStability(mob.monthlyStability);
  const pressureTier = T.getPressureTier(T.getState().pressure);
  if (pressureTier.stabilityLoss) T.changeStability(-pressureTier.stabilityLoss);
  current.history.push({ turn: current.turn, pressure: current.pressure, equipment: current.equipment, production, action });
  const result = T.checkGameResult();
  if (!result) {
    current.turn += 1;
    if (current.turn === T.CONFIG.warStartTurn && current.mobilizationIndex === 0) current.mobilizationIndex = 1;
  }
  return result;
}

function run(name, actions) {
  const initial = T.createInitialState();
  T.setState(initial);
  let result = null;
  const used = [];
  const fallbackOrder = ['recovery','warBonds','occupation','rationing','lowerMobilization','buildMilitary','buildCivilian','convertFactories','raiseMobilization'];
  for (const desired of actions) {
    const action = T.getActionAvailability(desired).enabled
      ? desired
      : fallbackOrder.find(candidate => T.getActionAvailability(candidate).enabled);
    if (!action) throw new Error(`M${T.getState().turn}: 没有可执行行动`);
    used.push(action);
    result = oneTurn(action);
    if (result) break;
  }
  const s = T.getState();
  console.log(JSON.stringify({
    name,
    turns: s.history.length,
    victory: result && result.victory,
    reason: result && result.reason,
    equipment: s.equipment,
    pressure: s.pressure,
    stability: s.stability,
    pp: s.politicalPoints,
    civ: s.civilianFactories,
    mil: s.militaryFactories,
    mobilization: T.CONFIG.mobilizationLevels[s.mobilizationIndex].name,
    bonds: s.bonds.length,
    actions: used.join(',')
  }));
  return { state: s, result };
}

const balanced = [
  'buildMilitary','buildMilitary','buildMilitary','rationing','buildCivilian','buildCivilian',
  'convertFactories','recovery','recovery','buildCivilian','convertFactories','recovery',
  'recovery','buildCivilian','recovery','recovery','recovery','buildCivilian',
  'recovery','buildCivilian','recovery','buildCivilian','recovery','recovery'
];
const military = [
  'raiseMobilization','convertFactories','buildMilitary','convertFactories','recovery','buildMilitary',
  'raiseMobilization','convertFactories','raiseMobilization','buildMilitary','occupation','convertFactories',
  'warBonds','buildMilitary','occupation','warBonds','lowerMobilization','rationing',
  'raiseMobilization','occupation','buildMilitary','rationing','occupation','recovery'
];
const crisis = [
  'raiseMobilization','buildMilitary','buildMilitary','recovery','convertFactories','recovery',
  'raiseMobilization','warBonds','raiseMobilization','warBonds','rationing','occupation',
  'buildMilitary','occupation','warBonds','rationing','warBonds','occupation',
  'lowerMobilization','rationing','raiseMobilization','occupation','warBonds','rationing'
];

run('均衡发展', balanced);
run('快速扩军', military);
run('债务与危机维持', crisis);

// 固定种子探索民用优先路线，确认目标并非只对军备扩张开放。
let seed = 20260731;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
let bestBalanced = null;
const weighted = [
  ['buildCivilian',8],['buildMilitary',1],['convertFactories',1],['raiseMobilization',2],
  ['lowerMobilization',1],['warBonds',1],['rationing',1],['occupation',1],['recovery',4]
];
for (let trial = 0; trial < 20000; trial++) {
  T.setState(T.createInitialState());
  const used = [];
  let result = null;
  while (!result && T.getState().history.length < 24) {
    const available = weighted.filter(([id]) => T.getActionAvailability(id).enabled);
    const total = available.reduce((sum, item) => sum + item[1], 0);
    let pick = random() * total;
    let action = available.at(-1)[0];
    for (const [id, weight] of available) { pick -= weight; if (pick <= 0) { action = id; break; } }
    used.push(action);
    result = oneTurn(action);
  }
  const s = T.getState();
  const civ = s.actionCounts.buildCivilian;
  const mil = s.actionCounts.buildMilitary + s.actionCounts.convertFactories + s.actionCounts.raiseMobilization;
  const crisisCount = s.actionCounts.warBonds + s.actionCounts.rationing + s.actionCounts.occupation;
  if (result && result.victory && civ > mil + 1 && civ > crisisCount + 1) {
    const quality = s.equipment + s.stability * 10 - s.pressure * 10;
    if (!bestBalanced || quality > bestBalanced.quality) bestBalanced = { quality, equipment:s.equipment, pressure:s.pressure, stability:s.stability, civ, mil, crisis:crisisCount, actions:used.join(',') };
  }
}
if (!bestBalanced) throw new Error('20,000 次探索未找到可获胜的均衡发展路线');
console.log(JSON.stringify({ balancedSearch: 'PASS', ...bestBalanced }));

// 规则断言：债券恰在发行回合 +6 结算；和平期动员上限；数值均有限且非负。
T.setState(T.createInitialState());
oneTurn('warBonds');
const maturityTurn = T.getState().bonds[0].maturityTurn;
if (maturityTurn !== 7) throw new Error(`债券到期回合错误: ${maturityTurn}`);
for (let i = 0; i < 5; i++) oneTurn('recovery');
const before = T.getState().pressure;
oneTurn('recovery');
const bondLog = T.getState().logs.some(x => x.text.includes('债券到期'));
if (!bondLog || T.getState().bonds.length !== 0 || T.getState().pressure < before + 10) throw new Error('债券未在第 7 月正确结算');

T.setState(T.createInitialState());
oneTurn('raiseMobilization');
if (T.getActionAvailability('raiseMobilization').enabled) throw new Error('和平期错误解锁战争经济');

for (const value of Object.values(T.getState())) {
  if (typeof value === 'number' && (!Number.isFinite(value) || value < 0)) throw new Error('检测到负数或 NaN');
}
console.log(JSON.stringify({ assertions: 'PASS', maturityTurn, peaceMobilizationCap: 'PASS', finiteNonNegative: 'PASS' }));

T.setState(T.createInitialState());
T.getState().pressure = 99;
T.resolveAction('buildMilitary');
if (!T.checkImmediateCollapse() || T.getState().pressure !== 100) throw new Error('行动触及 100 时未立即判定崩溃');

T.setState(T.createInitialState());
oneTurn('rationing');
for (let turn = 2; turn <= 5; turn++) {
  if (T.getActionAvailability('rationing').enabled) throw new Error(`配给在第 ${turn} 月过早结束冷却`);
  oneTurn('recovery');
}
if (!T.getActionAvailability('rationing').enabled) throw new Error('配给在 4 个完整回合后仍未结束冷却');
if (T.getActionAvailability('occupation').enabled) throw new Error('和平期错误解锁占领区开发');

const reset = T.createInitialState();
if (reset.bonds.length || reset.history.length || reset.actionCounts.rationing !== 0 || reset.cooldownReadyTurn.rationing !== 1) throw new Error('重新开始未完整重置状态');
console.log(JSON.stringify({ immediateCollapse: 'PASS', rationingCooldown: 'PASS', occupationLock: 'PASS', fullReset: 'PASS' }));
