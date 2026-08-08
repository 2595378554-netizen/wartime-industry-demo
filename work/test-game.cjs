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
  calculatePressureDelta, getActionAvailability, calculateScore, determineRoute,
  settleTurn, restartGame, getActionPreview,
  getState() { return state; }
};`, context);
const T = context.TEST;

function reset() {
  T.restartGame();
  return T.getState();
}

function oneTurn(action) {
  const before = T.getState();
  const availability = T.getActionAvailability(action, before);
  if (!availability.enabled) throw new Error(`M${before.turn} ${action}: ${availability.reason}`);
  T.settleTurn(action);
  for (const key of ['turn','civilianFactories','militaryFactories','pressure','stability','politicalPoints','equipment','pressureExposure']) {
    const value = T.getState()[key];
    if (!Number.isFinite(value) || value < 0) throw new Error(`${action} 后 ${key} 出现非法值：${value}`);
  }
  return T.getState().result;
}

function run(name, actions) {
  reset();
  for (const action of actions) {
    oneTurn(action);
    if (T.getState().gameOver) break;
  }
  const s = T.getState();
  const output = {
    name,
    turns: s.history.length,
    victory: Boolean(s.result && s.result.victory),
    reason: s.result && s.result.reason,
    equipment: s.equipment,
    pressure: s.pressure,
    averagePressure: Number((s.pressureExposure / Math.max(1, s.history.length)).toFixed(1)),
    peakPressure: s.highestPressure,
    stability: s.stability,
    pp: s.politicalPoints,
    civ: s.civilianFactories,
    mil: s.militaryFactories,
    route: T.determineRoute(),
    score: T.calculateScore(),
    bonds: s.bonds.length,
    risks: s.occupationRisks.length,
    pendingProjects: s.projects.length,
    actions: actions.slice(0, s.history.length).join(',')
  };
  console.log(JSON.stringify(output));
  return output;
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

// 基础流程断言：始终可结束回合，建设延迟投产，恢复牺牲产量。
reset();
T.getState().politicalPoints = 0;
assert(T.getActionAvailability('endTurn').enabled, '政治点为 0 时必须仍可结束回合');
const normalProduction = T.calculateMonthlyProduction(T.getState(), 'endTurn');
const recoveryProduction = T.calculateMonthlyProduction(T.getState(), 'recovery');
assert(recoveryProduction < normalProduction, '经济恢复没有降低本月产量');
oneTurn('recovery');
assert(!T.getActionAvailability('recovery').enabled, '经济恢复没有进入冷却');

reset();
const initialMil = T.getState().militaryFactories;
oneTurn('buildMilitary');
assert(T.getState().militaryFactories === initialMil, '新建军工在开工当月提前投产');
oneTurn('endTurn');
assert(T.getState().militaryFactories === initialMil, '新建军工在等待期提前投产');
oneTurn('endTurn');
assert(T.getState().militaryFactories === initialMil + T.CONFIG.actions.buildMilitary.militaryGain, '新建军工未在第 3 月投产');

// 债券只能在战争期、且必须能在第 24 月前完成偿付。
reset();
assert(!T.getActionAvailability('warBonds').enabled, '和平期错误开放战争债券');
for (let i = 0; i < 6; i++) oneTurn('endTurn');
assert(T.getState().turn === T.CONFIG.warStartTurn, '战争开始月份错误');
assert(T.getActionAvailability('warBonds').enabled, '战争开始后债券未解锁');
for (let i = 0; i < 12; i++) oneTurn('endTurn');
assert(T.getState().turn === 19, '末期债券测试没有到达第 19 月');
assert(!T.getActionAvailability('warBonds').enabled, '无法在战役内偿付的债券仍可发行');

// 占领区收益必须产生可见的延期反噬，不能只有一次性文案成本。
reset();
for (let i = 0; i < 6; i++) oneTurn('endTurn');
oneTurn('occupation');
assert(T.getState().occupationRisks.length === 1, '开发占领区没有登记延期治理风险');
for (let i = 0; i < 3; i++) oneTurn('endTurn');
const pressureBeforeBacklash = T.getState().pressure;
oneTurn('endTurn');
assert(T.getState().occupationRisks.length === 0, '占领区治理风险到期后没有结算');
assert(T.getState().pressure > pressureBeforeBacklash, '占领区治理反噬没有推高压力');

reset();
T.getState().pressure = 99;
oneTurn('convertFactories');
assert(T.getState().gameOver && !T.getState().result.victory, '行动触及压力 100 后没有立即失败');

// 旧版三次扩张后等待即可获胜；新版必须让该路线失败。
const trivial = run('旧版漏洞回归', [
  'convertFactories', 'convertFactories', 'convertFactories',
  ...Array(21).fill('endTurn')
]);
assert(!trivial.victory, '三次转换后等待仍可直接通关');

// 代表性人工路线；用于回归核心动作、延期项目和胜负结算。
const balanced = run('混合经营', [
  'endTurn', 'buildCivilian', 'buildCivilian', 'convertFactories', 'endTurn', 'endTurn',
  'raiseMobilization', 'raiseMobilization', 'buildMilitary', 'endTurn', 'warBonds', 'rationing',
  'endTurn', 'endTurn', 'buildMilitary', 'warBonds', 'endTurn', 'endTurn',
  'recovery', 'buildCivilian', 'endTurn', 'rationing', 'endTurn', 'lowerMobilization'
]);

const emergency = run('应急转换', [
  'endTurn', 'buildCivilian', 'convertFactories', 'buildCivilian', 'endTurn', 'endTurn',
  'raiseMobilization', 'raiseMobilization', 'convertFactories', 'endTurn', 'warBonds', 'rationing',
  'endTurn', 'endTurn', 'buildMilitary', 'warBonds', 'endTurn', 'endTurn',
  'recovery', 'buildCivilian', 'endTurn', 'rationing', 'endTurn', 'lowerMobilization'
]);

const occupation = run('占领区透支', [
  'endTurn', 'buildCivilian', 'buildCivilian', 'convertFactories', 'endTurn', 'endTurn',
  'raiseMobilization', 'raiseMobilization', 'buildMilitary', 'endTurn', 'endTurn', 'occupation',
  'endTurn', 'rationing', 'endTurn', 'convertFactories', 'endTurn', 'occupation',
  'recovery', 'endTurn', 'buildCivilian', 'recovery', 'endTurn', 'lowerMobilization'
]);

assert(balanced.turns === 24 && emergency.turns === 24 && occupation.turns === 24, '代表路线未完整结算 24 回合');
assert([balanced, emergency, occupation].filter(result => result.victory).length >= 2, '当前参数下可行路线不足两条');

console.log(JSON.stringify({
  assertions: 'PASS',
  endTurnAtZeroPP: 'PASS',
  delayedConstruction: 'PASS',
  recoveryOpportunityCost: 'PASS',
  bondHorizonLock: 'PASS',
  occupationBacklash: 'PASS',
  immediateCollapse: 'PASS',
  trivialRouteBlocked: 'PASS'
}));
