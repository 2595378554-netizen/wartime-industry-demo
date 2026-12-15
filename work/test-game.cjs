const fs = require('fs');
const vm = require('vm');
const path = require('path');

const element = () => ({
  open: false,
  style: {},
  clientWidth: 480,
  clientHeight: 190,
  value: "16",
  setAttribute() {},
  className: '',
  innerHTML: '',
  textContent: '',
  addEventListener(type, handler) { this[type] = handler; },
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
  ResizeObserver: class { observe() {} },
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
  settleTurn, restartGame, getActionPreview, previewAction, pressureOutlook,
  bindStaticEvents, undoTurn, runRoute, loadRoute, ROUTES, scoreGrade,
  undoDepth() { return undoStack.length; },
  chart(metric) { simMetric = metric; renderSimChart(); },
  trend(view) { trendView = view; renderChart(); },
  getState() { return state; }
};`, context);
const T = context.TEST;
T.bindStaticEvents();
const el = id => elements.get(id);
const snapshot = () => JSON.stringify(T.getState());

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

const collapse = run('无视民用盲目连转', [
  ...Array(3).fill('convertFactories'), ...Array(3).fill('endTurn'),
  'raiseMobilization', 'raiseMobilization', ...Array(16).fill('endTurn')
]);
const samples = [
  [balanced, 6460, 53.75, 58, 48, '均衡基建路线', 85, 92, 'A'],
  [emergency, 6311, 63.25, 67, 47, '债务转换路线', 78, 83, 'A'],
  [occupation, 6342, 45.75, 49.5, 50, '以战养战路线', 85, 92, 'S'],
  [collapse, 4099, 100, 100, 42, '综合统筹路线', 0, 59, 'D']
];
for (const [index, sample] of samples.entries()) {
  const [out, equipment, pressure, peak, stability, route, low, high, grade] = sample;
  const preset = T.ROUTES[index];
  const expectedTurns = preset.id === 'D' ? 20 : 24;
  assert(out.turns === expectedTurns && out.victory === (expectedTurns === 24), out.name + ' 胜负或月份错误');
  assert(out.equipment === equipment && out.pressure === pressure && out.peakPressure === peak && out.stability === stability,
    out.name + ' 终局资源发生漂移');
  assert(out.route === route, out.name + ' 归类错误');
  assert(out.score >= low && out.score <= high && T.scoreGrade(out.score) === grade, out.name + ' 评分分级错误');
  assert(preset.actions.slice(0, expectedTurns).join(',') === out.actions, out.name + ' 仿真指令与测试序列不一致');
  const result = T.runRoute(preset);
  assert(T.calculateScore(result) === out.score && T.determineRoute(result) === route, out.name + ' 仿真与实玩不一致');
  T.loadRoute(preset);
  assert(T.getState().turn === 16 && T.undoDepth() === 15 && !el('resultDialog').open, '接管时点错误');
  assert(snapshot() === JSON.stringify(T.runRoute(preset, 15)), '接管漏掉了在建项目或延期风险');
  for (const action of preset.actions.slice(15, expectedTurns)) {
    const preview = T.previewAction(action);
    oneTurn(action);
    assert(JSON.stringify(preview) === JSON.stringify(T.getState().history.at(-1)), '行动预览不符');
  }
  assert(snapshot() === JSON.stringify(result), out.name + ' 接管后终局发生变化');
  el('resultUndo').click();
  assert(!el('resultDialog').open && !T.getState().gameOver, '结算弹窗撤回失败');
  for (let month = expectedTurns - 1; month >= 0; month--) {
    assert(snapshot() === JSON.stringify(T.runRoute(preset, month)), out.name + ' 撤回到第 ' + (month + 1) + ' 月不一致');
    assert(T.undoDepth() === month && el('undoButton').disabled === (month === 0), '撤回栈深度或按钮状态错误');
    if (month > 0) el('undoButton').click();
  }
}

// 只替换 A 的两项决策，验证实际可达的险胜分段。
const closeActions = [...T.ROUTES[0].actions];
closeActions[2] = 'convertFactories';
closeActions[16] = 'rationing';
const closeWin = run('险胜', closeActions);
assert(closeWin.victory && closeWin.equipment === 6205 && closeWin.score >= 65 && closeWin.score <= 74, '险胜评分超出区间');
assert(['C', 'B'].includes(T.scoreGrade(closeWin.score)), '险胜评级错误');
for (const [score, grade] of [[59,'D'], [60,'C'], [69,'C'], [70,'B'], [74,'B'], [75,'B+'], [79,'B+'], [80,'A'], [89,'A'], [90,'S'], [100,'S']]) {
  assert(T.scoreGrade(score) === grade, score + ' 分评级边界错误');
}
const failed = T.runRoute(T.ROUTES[3]);
failed.equipment = 9000;
assert(T.calculateScore(failed) === 59, '失败局超额完成装备目标也应封顶 59 分');
const counts = T.createInitialState().actionCounts;
counts.raiseMobilization = 3;
assert(T.determineRoute({actionCounts: counts}) === '综合统筹路线', '动员不应改变路线归类');

// M17 军工投产与第一笔债券同时结算，预计到 M22 触及 50。
T.loadRoute(T.ROUTES[0]);
oneTurn('warBonds');
const live = snapshot();
const forecast = T.previewAction('endTurn');
assert(forecast.bill.projects === 1 && forecast.bill.delta.bonds === 14 && forecast.bill.delta.longWar === 0.75 &&
  forecast.bill.delta.support === 0.5 && forecast.bill.net === 19.25 && forecast.pressure === 32.5, '投产月账单不符');
assert(T.pressureOutlook(forecast).includes('第 22 月'), '一次性到期压力被错误外推');
el('simButton').click();
for (const metric of ['pressure', 'equipment', 'stability', 'supportRatio']) {
  T.chart(metric);
  assert((el('simChart').innerHTML.match(/<path /g) || []).length === 4, '对比图缺线');
  assert(!/NaN|Infinity/.test(el('simChart').innerHTML), '对比图坐标异常');
}
el('simMonth').value = '21';
el('simMonth').input();
assert(el('simLegend').innerHTML.includes('已崩溃'), '反例崩溃后不应补算');
el('simClose').click();
T.trend('support');
assert(el('trendChart').innerHTML.includes('民用支撑率') && !el('trendChart').innerHTML.includes('chart-threshold'), '支撑率视图错误');
T.trend('pressure');
assert(!/NaN|Infinity/.test(el('trendChart').innerHTML), '压力或装备坐标异常');
assert((el('trendChart').innerHTML.match(/chart-threshold/g) || []).length === 2, '压力图缺少阈值线');
assert(snapshot() === live && T.undoDepth() === 16, '仿真或预览污染了当前战役');
el('endTurnButton').click();
assert(T.getState().turn === 18 && T.getState().pressure === 32.5, '单击结束回合结算不正确');
T.undoTurn();
assert(snapshot() === live, '撤回未还原待投产和待偿付项目');
oneTurn('lowerMobilization');
assert(T.getState().pressure !== 32.5, '撤回后无法改走新路线');
el('restartTopButton').click();
T.settleTurn('warBonds');
assert(snapshot() === JSON.stringify(T.createInitialState()) && T.undoDepth() === 0 && el('undoButton').disabled, '重开或无效行动污染初始状态');
T.loadRoute(T.ROUTES[3]);
assert(T.pressureOutlook(T.previewAction('endTurn')).includes('达到 75'), '高压预警遗漏');
reset();
T.getState().pressure = 99;
const beforeCollapse = snapshot();
oneTurn('convertFactories');
T.undoTurn();
assert(snapshot() === beforeCollapse && !el('resultDialog').open, '立即崩溃不可撤回');

console.log(JSON.stringify({
  assertions: 'PASS',
  undoAndReplay: 'PASS',
  simulationIsolation: 'PASS',
  pressureBillAndForecast: 'PASS',
  routeAndGrade: 'PASS',
  endTurnAtZeroPP: 'PASS',
  delayedConstruction: 'PASS',
  recoveryOpportunityCost: 'PASS',
  bondHorizonLock: 'PASS',
  occupationBacklash: 'PASS',
  immediateCollapse: 'PASS',
  trivialRouteBlocked: 'PASS'
}));
