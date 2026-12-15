"use strict";

// 所有首轮数值集中于此；修改后重开游戏即可生效。
const CONFIG = Object.freeze({
  totalTurns: 24,
  warStartTurn: 7,
  politicalGain: 10,
  equipmentTarget: 6200,
  initial: Object.freeze({
    civilianFactories: 24,
    militaryFactories: 22,
    dockyards: 6,
    pressure: 15,
    stability: 75,
    politicalPoints: 110,
    equipment: 0,
    mobilizationIndex: 0
  }),
  productionPerMilitaryFactory: 8,
  militaryLoadDockyardWeight: 0.5,
  mobilizationLevels: Object.freeze([
    Object.freeze({ name: "和平经济", productionMultiplier: 0.80, monthlyPressure: -2, monthlyStability: 0 }),
    Object.freeze({ name: "局部动员", productionMultiplier: 1.00, monthlyPressure: 0, monthlyStability: 0 }),
    Object.freeze({ name: "战争经济", productionMultiplier: 1.20, monthlyPressure: 1, monthlyStability: 0 }),
    Object.freeze({ name: "总动员", productionMultiplier: 1.45, monthlyPressure: 3, monthlyStability: -1 })
  ]),
  supportTiers: Object.freeze([
    Object.freeze({ min: 0.90, multiplier: 1.00, pressure: 0, label: "充分支撑" }),
    Object.freeze({ min: 0.75, multiplier: 0.94, pressure: 0.5, label: "轻度紧张" }),
    Object.freeze({ min: 0.60, multiplier: 0.86, pressure: 1.2, label: "支撑不足" }),
    Object.freeze({ min: 0, multiplier: 0.72, pressure: 2.5, label: "严重失衡" })
  ]),
  pressureTiers: Object.freeze([
    Object.freeze({ min: 75, multiplier: 0.78, stabilityLoss: 3, label: "崩溃边缘" }),
    Object.freeze({ min: 50, multiplier: 0.90, stabilityLoss: 1, label: "高压运转" }),
    Object.freeze({ min: 25, multiplier: 1.00, stabilityLoss: 0, label: "压力累积" }),
    Object.freeze({ min: 0, multiplier: 1.00, stabilityLoss: 0, label: "运转稳定" })
  ]),
  longWar: Object.freeze({ thresholdMonths: 10, monthlyPressure: 0.75 }),
  actions: Object.freeze({
    buildCivilian: Object.freeze({ cost: 30, civilianGain: 3, buildTurns: 2 }),
    buildMilitary: Object.freeze({ cost: 30, militaryGain: 3, buildTurns: 2, completionPressure: 1 }),
    convertFactories: Object.freeze({ cost: 20, civilianCost: 2, militaryGain: 3, pressure: 4 }),
    raiseMobilization: Object.freeze({ cost: 40 }),
    lowerMobilization: Object.freeze({ pressure: -6, stability: 1 }),
    warBonds: Object.freeze({ cost: 10, immediatePressure: -8, maturityTurns: 6, maturityPressure: 14, maxActive: 2 }),
    rationing: Object.freeze({ cost: 20, pressure: -8, stability: -6, cooldownTurns: 4 }),
    occupation: Object.freeze({ cost: 25, pressure: -10, stability: -5, cooldownTurns: 5, backlashTurns: 4, backlashPressure: 8 }),
    recovery: Object.freeze({ pressure: -5, stability: 3, productionMultiplier: 0.60, cooldownTurns: 2 }),
    endTurn: Object.freeze({ productionMultiplier: 1 })
  })
});

const ACTION_DEFINITIONS = Object.freeze([
  { id: "buildCivilian", title: "建设民用工业", effect: "2 个月后民用工厂 +3", risk: "提高支撑率，缓解扩军压力。" },
  { id: "buildMilitary", title: "扩建军事工业", effect: "2 个月后军用工厂 +3、压力 +1", risk: "保留现有民工，投产时增加负载。" },
  { id: "convertFactories", title: "民用工厂转军工", effect: "当月民工 -2、军工 +3、压力 +4", risk: "支撑率跌档时，月产量可能下降。" },
  { id: "raiseMobilization", title: "提高动员等级", effect: "动员提高一级", risk: "当月增产，后续每月承受更高压力。" },
  { id: "lowerMobilization", title: "降低动员等级", effect: "压力 -6，稳定度 +1", risk: "当月起按低一级动员倍率生产。" },
  { id: "warBonds", title: "发行战争债券", effect: "当前压力 -8，6 个月后 +14", risk: "最多同时保有两笔未到期债券。" },
  { id: "rationing", title: "配给与强制储蓄", effect: "压力 -8，稳定度 -6", risk: "冷却 4 个月，留意稳定度下限 30。" },
  { id: "occupation", title: "开发占领区", effect: "压力 -10，稳定度 -5", risk: "4 个月后压力 +8，冷却 5 个月。" },
  { id: "recovery", title: "经济恢复", effect: "压力 -5，稳定度 +3", risk: "本月产量仅 60%，冷却 2 个月。" }
]);

const END_TURN_DEFINITION = Object.freeze({
  id: "endTurn",
  title: "结束本回合"
});

const ALL_ACTION_DEFINITIONS = Object.freeze([...ACTION_DEFINITIONS, END_TURN_DEFINITION]);

const ROUTES = [
  { id: "A", name: "民工先行混合基建流", actions: [
    "endTurn", "buildCivilian", "buildCivilian", "convertFactories", "endTurn", "endTurn",
    "raiseMobilization", "raiseMobilization", "buildMilitary", "endTurn", "warBonds", "rationing",
    "endTurn", "endTurn", "buildMilitary", "warBonds", "endTurn", "endTurn",
    "recovery", "buildCivilian", "endTurn", "rationing", "endTurn", "lowerMobilization"
  ] },
  { id: "B", name: "战时转换双债券流", actions: [
    "endTurn", "buildCivilian", "convertFactories", "buildCivilian", "endTurn", "endTurn",
    "raiseMobilization", "raiseMobilization", "convertFactories", "endTurn", "warBonds", "rationing",
    "endTurn", "endTurn", "buildMilitary", "warBonds", "endTurn", "endTurn",
    "recovery", "buildCivilian", "endTurn", "rationing", "endTurn", "lowerMobilization"
  ] },
  { id: "C", name: "以战养战占领透支流", actions: [
    "endTurn", "buildCivilian", "buildCivilian", "convertFactories", "endTurn", "endTurn",
    "raiseMobilization", "raiseMobilization", "buildMilitary", "endTurn", "endTurn", "occupation",
    "endTurn", "rationing", "endTurn", "convertFactories", "endTurn", "occupation",
    "recovery", "endTurn", "buildCivilian", "recovery", "endTurn", "lowerMobilization"
  ] },
  { id: "D", name: "无视民用盲目连转崩盘", actions: [
    ...Array(3).fill("convertFactories"), ...Array(3).fill("endTurn"),
    "raiseMobilization", "raiseMobilization", ...Array(16).fill("endTurn")
  ] }
];

const undoStack = [];
let state;
let trendView = "pressure";
let simMetric = "equipment";
let simulations;

const $ = id => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const formatNumber = value => Math.round(value).toLocaleString("zh-CN");
const formatDecimal = value => Number(value.toFixed(2)).toString();
const percent = ratio => `${formatDecimal(ratio * 100)}%`;
const copyState = source => JSON.parse(JSON.stringify(source));

function createInitialState() {
  const counts = {};
  ALL_ACTION_DEFINITIONS.forEach(action => { counts[action.id] = 0; });
  return {
    turn: 1,
    civilianFactories: CONFIG.initial.civilianFactories,
    militaryFactories: CONFIG.initial.militaryFactories,
    dockyards: CONFIG.initial.dockyards,
    pressure: CONFIG.initial.pressure,
    stability: CONFIG.initial.stability,
    politicalPoints: CONFIG.initial.politicalPoints,
    equipment: CONFIG.initial.equipment,
    mobilizationIndex: CONFIG.initial.mobilizationIndex,
    bonds: [],
    projects: [],
    occupationRisks: [],
    cooldownReadyTurn: { rationing: 1, occupation: CONFIG.warStartTurn, recovery: 1 },
    history: [],
    logs: [{ turn: 1, text: "战前准备共 6 个月。第 7 月起，最低动员等级为局部动员。" }],
    actionCounts: counts,
    highestPressure: CONFIG.initial.pressure,
    pressureExposure: 0,
    gameOver: false,
    result: null
  };
}

// 军事工业负载：军工 + 0.5 × 船坞。
function calculateMilitaryLoad(source = state) {
  return Math.max(0, source.militaryFactories + CONFIG.militaryLoadDockyardWeight * source.dockyards);
}

function calculateSupportRatio(source = state) {
  const load = calculateMilitaryLoad(source);
  return load <= 0 ? 1 : Math.max(0, source.civilianFactories / load);
}

function getSupportTier(ratio) {
  return CONFIG.supportTiers.find(tier => ratio >= tier.min) || CONFIG.supportTiers.at(-1);
}

function getPressureTier(pressure) {
  return CONFIG.pressureTiers.find(tier => pressure >= tier.min) || CONFIG.pressureTiers.at(-1);
}

// 月产量使用行动后的工厂、动员与压力状态，内部结果取整为整数装备。
function calculateMonthlyProduction(source = state, actionId = null) {
  const mobilization = CONFIG.mobilizationLevels[source.mobilizationIndex];
  const support = getSupportTier(calculateSupportRatio(source));
  const pressureTier = getPressureTier(source.pressure);
  const actionMultiplier = CONFIG.actions[actionId]?.productionMultiplier ?? 1;
  return Math.max(0, Math.round(
    source.militaryFactories * CONFIG.productionPerMilitaryFactory *
    mobilization.productionMultiplier * support.multiplier * pressureTier.multiplier * actionMultiplier
  ));
}

function calculateWarMonth(turn = state.turn) {
  return turn < CONFIG.warStartTurn ? 0 : turn - CONFIG.warStartTurn + 1;
}

function calculatePressureDelta(source = state) {
  const mobilization = CONFIG.mobilizationLevels[source.mobilizationIndex];
  const support = getSupportTier(calculateSupportRatio(source));
  const warMonth = calculateWarMonth(source.turn);
  const longWar = warMonth >= CONFIG.longWar.thresholdMonths ? CONFIG.longWar.monthlyPressure : 0;
  const maturingBonds = source.bonds.filter(bond => bond.maturityTurn === source.turn);
  const bondPressure = maturingBonds.length * CONFIG.actions.warBonds.maturityPressure;
  const occupationPressure = source.occupationRisks
    .filter(risk => risk.triggerTurn === source.turn)
    .reduce((sum, risk) => sum + risk.pressure, 0);
  return {
    mobilization: mobilization.monthlyPressure,
    support: support.pressure,
    longWar,
    bonds: bondPressure,
    occupation: occupationPressure,
    total: mobilization.monthlyPressure + support.pressure + longWar + bondPressure + occupationPressure
  };
}

function getActionAvailability(actionId, source = state) {
  if (source.gameOver) return { enabled: false, reason: "战役已经结束" };
  const war = source.turn >= CONFIG.warStartTurn;
  const pp = source.politicalPoints;
  const A = CONFIG.actions;
  const insufficient = cost => ({ enabled: false, reason: `政治点不足（需要 ${cost}）` });
  switch (actionId) {
    case "buildCivilian":
      if (source.turn + A.buildCivilian.buildTurns > CONFIG.totalTurns) return { enabled: false, reason: "战役结束前无法完工" };
      return pp < A.buildCivilian.cost ? insufficient(A.buildCivilian.cost) : { enabled: true, reason: `第 ${source.turn + A.buildCivilian.buildTurns} 月投产` };
    case "buildMilitary":
      if (source.turn + A.buildMilitary.buildTurns > CONFIG.totalTurns) return { enabled: false, reason: "战役结束前无法完工" };
      return pp < A.buildMilitary.cost ? insufficient(A.buildMilitary.cost) : { enabled: true, reason: `第 ${source.turn + A.buildMilitary.buildTurns} 月投产` };
    case "convertFactories":
      if (source.civilianFactories < A.convertFactories.civilianCost) return { enabled: false, reason: "民用工厂不足" };
      return pp < A.convertFactories.cost ? insufficient(A.convertFactories.cost) : { enabled: true, reason: "可执行" };
    case "raiseMobilization": {
      const maxLevel = war ? CONFIG.mobilizationLevels.length - 1 : 1;
      if (source.mobilizationIndex >= maxLevel) return { enabled: false, reason: war ? "已达最高动员等级" : "战争爆发前最高为局部动员" };
      return pp < A.raiseMobilization.cost ? insufficient(A.raiseMobilization.cost) : { enabled: true, reason: `可提升至${CONFIG.mobilizationLevels[source.mobilizationIndex + 1].name}` };
    }
    case "lowerMobilization": {
      const minimum = war ? 1 : 0;
      if (source.mobilizationIndex <= minimum) return { enabled: false, reason: war ? "战争期间最低为局部动员" : "已在和平经济" };
      return { enabled: true, reason: `可降至${CONFIG.mobilizationLevels[source.mobilizationIndex - 1].name}` };
    }
    case "warBonds":
      if (!war) return { enabled: false, reason: "战争爆发后解锁" };
      if (source.turn + A.warBonds.maturityTurns > CONFIG.totalTurns) return { enabled: false, reason: "剩余月份不足以完成偿付" };
      if (source.bonds.length >= A.warBonds.maxActive) return { enabled: false, reason: "已有两笔债券未到期" };
      return pp < A.warBonds.cost ? insufficient(A.warBonds.cost) : { enabled: true, reason: "可执行" };
    case "rationing": {
      const remaining = source.cooldownReadyTurn.rationing - source.turn;
      if (remaining > 0) return { enabled: false, reason: `冷却中：${remaining} 个月` };
      return pp < A.rationing.cost ? insufficient(A.rationing.cost) : { enabled: true, reason: "可执行" };
    }
    case "occupation": {
      if (!war) return { enabled: false, reason: "第 7 月战争爆发后解锁" };
      if (source.turn + A.occupation.backlashTurns > CONFIG.totalTurns) return { enabled: false, reason: "剩余月份不足以结算治理风险" };
      const remaining = source.cooldownReadyTurn.occupation - source.turn;
      if (remaining > 0) return { enabled: false, reason: `冷却中：${remaining} 个月` };
      return pp < A.occupation.cost ? insufficient(A.occupation.cost) : { enabled: true, reason: "可执行" };
    }
    case "recovery": {
      const remaining = source.cooldownReadyTurn.recovery - source.turn;
      if (remaining > 0) return { enabled: false, reason: `冷却中：${remaining} 个月` };
      return { enabled: true, reason: "以本月减产换取恢复" };
    }
    case "endTurn": return { enabled: true, reason: "直接进行月末结算" };
    default: return { enabled: false, reason: "未知行动" };
  }
}

function resolveAction(state, actionId) {
  const A = CONFIG.actions;
  let detail = "";
  switch (actionId) {
    case "buildCivilian":
      state.politicalPoints -= A.buildCivilian.cost;
      state.projects.push({ type: "civilian", completeTurn: state.turn + A.buildCivilian.buildTurns });
      detail = `民用工业项目开工，预计第 ${state.turn + A.buildCivilian.buildTurns} 月投产。`;
      break;
    case "buildMilitary":
      state.politicalPoints -= A.buildMilitary.cost;
      state.projects.push({ type: "military", completeTurn: state.turn + A.buildMilitary.buildTurns });
      detail = `军事工业项目开工，预计第 ${state.turn + A.buildMilitary.buildTurns} 月投产。`;
      break;
    case "convertFactories":
      state.politicalPoints -= A.convertFactories.cost;
      state.civilianFactories -= A.convertFactories.civilianCost;
      state.militaryFactories += A.convertFactories.militaryGain;
      changePressure(state, A.convertFactories.pressure);
      detail = `转换完成：民工 ${state.civilianFactories}，军工 ${state.militaryFactories}，即时压力 +${A.convertFactories.pressure}。`;
      break;
    case "raiseMobilization":
      state.politicalPoints -= A.raiseMobilization.cost;
      state.mobilizationIndex += 1;
      detail = `动员提升至${CONFIG.mobilizationLevels[state.mobilizationIndex].name}。`;
      break;
    case "lowerMobilization":
      state.mobilizationIndex -= 1;
      changePressure(state, A.lowerMobilization.pressure);
      changeStability(state, A.lowerMobilization.stability);
      detail = `动员降至${CONFIG.mobilizationLevels[state.mobilizationIndex].name}，压力 -6，稳定度 +1。`;
      break;
    case "warBonds": {
      state.politicalPoints -= A.warBonds.cost;
      changePressure(state, A.warBonds.immediatePressure);
      const bond = { id: `${state.turn}-${state.bonds.length + 1}`, issuedTurn: state.turn, maturityTurn: state.turn + A.warBonds.maturityTurns };
      state.bonds.push(bond);
      detail = `债券发行，压力 -8；将在第 ${bond.maturityTurn} 月到期并增加 14 压力。`;
      break;
    }
    case "rationing":
      state.politicalPoints -= A.rationing.cost;
      changePressure(state, A.rationing.pressure);
      changeStability(state, A.rationing.stability);
      state.cooldownReadyTurn.rationing = state.turn + A.rationing.cooldownTurns + 1;
      detail = "实施配给：压力 -8，稳定度 -6；此后完整冷却 4 个月。";
      break;
    case "occupation":
      state.politicalPoints -= A.occupation.cost;
      changePressure(state, A.occupation.pressure);
      changeStability(state, A.occupation.stability);
      state.cooldownReadyTurn.occupation = state.turn + A.occupation.cooldownTurns + 1;
      state.occupationRisks.push({ triggerTurn: state.turn + A.occupation.backlashTurns, pressure: A.occupation.backlashPressure });
      detail = `开发占领区：压力 -10，稳定度 -5；第 ${state.turn + A.occupation.backlashTurns} 月治理反噬 +${A.occupation.backlashPressure} 压力。`;
      break;
    case "recovery":
      changePressure(state, A.recovery.pressure);
      changeStability(state, A.recovery.stability);
      state.cooldownReadyTurn.recovery = state.turn + A.recovery.cooldownTurns + 1;
      detail = "实施经济恢复：压力 -5，稳定度 +3；本月产量降至 60%。";
      break;
    case "endTurn":
      detail = "本月不执行额外政策，保留政治资源。";
      break;
  }
  state.politicalPoints = Math.max(0, state.politicalPoints);
  state.civilianFactories = Math.max(0, state.civilianFactories);
  state.militaryFactories = Math.max(0, state.militaryFactories);
  state.actionCounts[actionId] += 1;
  addLog(state, `命令：${ALL_ACTION_DEFINITIONS.find(a => a.id === actionId).title}。${detail}`);
}

function resolveProjects(state) {
  const completed = state.projects.filter(project => project.completeTurn === state.turn);
  completed.forEach(project => {
    if (project.type === "civilian") {
      state.civilianFactories += CONFIG.actions.buildCivilian.civilianGain;
      addLog(state, `项目投产：民用工厂 +${CONFIG.actions.buildCivilian.civilianGain}。`);
    } else {
      state.militaryFactories += CONFIG.actions.buildMilitary.militaryGain;
      changePressure(state, CONFIG.actions.buildMilitary.completionPressure);
      addLog(state, `项目投产：军用工厂 +${CONFIG.actions.buildMilitary.militaryGain}，压力 +${CONFIG.actions.buildMilitary.completionPressure}。`);
    }
  });
  state.projects = state.projects.filter(project => project.completeTurn > state.turn);
}

function resolveBonds(state, increase) {
  if (!increase) return;
  changePressure(state, increase);
  addLog(state, `战争债券到期，偿付压力 +${increase}。`);
  state.bonds = state.bonds.filter(bond => bond.maturityTurn > state.turn);
}

function resolveOccupationRisks(state, increase) {
  if (!increase) return;
  changePressure(state, increase);
  addLog(state, `占领区治理反噬，压力 +${increase}。`);
  state.occupationRisks = state.occupationRisks.filter(risk => risk.triggerTurn > state.turn);
}

function changePressure(state, delta) {
  state.pressure = clamp(Number((state.pressure + delta).toFixed(2)), 0, 100);
  state.highestPressure = Math.max(state.highestPressure, state.pressure);
}

function changeStability(state, delta) {
  state.stability = clamp(Number((state.stability + delta).toFixed(2)), 0, 100);
}

// 输入为已通过可用性检查的行动。实玩、预览、仿真只在各自的状态上结算。
function advanceTurn(state, actionId) {
  const startPressure = state.pressure;
  const startTier = getPressureTier(startPressure).label;
  resolveAction(state, actionId);
  const afterAction = state.pressure;
  let collapse = checkImmediateCollapse(state);
  if (!collapse) {
    resolveProjects(state);
    collapse = checkImmediateCollapse(state);
  }
  const afterProjects = state.pressure;
  let production = 0;
  let delta = null;

  if (!collapse) {
    production = calculateMonthlyProduction(state, actionId);
    state.equipment += production;
    state.politicalPoints += CONFIG.politicalGain;

    // 每项压力单独保留两位小数并限幅，记录月内峰值。
    delta = calculatePressureDelta(state);
    changePressure(state, delta.mobilization);
    changePressure(state, delta.support);
    changePressure(state, delta.longWar);
    resolveBonds(state, delta.bonds);
    resolveOccupationRisks(state, delta.occupation);

    changeStability(state, CONFIG.mobilizationLevels[state.mobilizationIndex].monthlyStability);
    const endTier = getPressureTier(state.pressure);
    if (endTier.stabilityLoss) changeStability(state, -endTier.stabilityLoss);
    addLog(state, `产出 ${production} 装备，政治点 +${CONFIG.politicalGain}，月末压力 ${formatDecimal(state.pressure)}（${signed(state.pressure - startPressure)}），稳定度 ${state.stability}。`);
    if (endTier.label !== startTier) addLog(state, `压力阶段变化：${startTier} → ${endTier.label}。`);
  }

  const record = {
    turn: state.turn, action: actionId, production, equipment: state.equipment,
    pressure: state.pressure, stability: state.stability, supportRatio: calculateSupportRatio(state),
    bill: {
      delta, action: afterAction - startPressure, projects: afterProjects - afterAction,
      net: Number((state.pressure - startPressure).toFixed(2))
    }
  };
  state.pressureExposure += state.pressure;
  state.history.push(record);
  state.result = collapse || checkGameResult(state);
  state.gameOver = Boolean(state.result);
  if (!state.gameOver) {
    state.turn += 1;
    if (state.turn === CONFIG.warStartTurn) beginWar(state);
  }
  return record;
}

function settleTurn(actionId) {
  if (!getActionAvailability(actionId).enabled) return;
  undoStack.push(copyState(state));
  advanceTurn(state, actionId);
  render();
  if (state.gameOver) showResult(state.result);
  else if (state.turn === CONFIG.warStartTurn) {
    showMessage("战争爆发", "战争经济和总动员已解锁。战时最低为局部动员，战争债券与占领区开发现已开放。");
  }
}

function runRoute(route, months = CONFIG.totalTurns, snapshots) {
  const run = createInitialState();
  for (const action of route.actions.slice(0, months)) {
    const availability = getActionAvailability(action, run);
    if (!availability.enabled) throw new Error(`路线 ${route.id} 第 ${run.turn} 月：${availability.reason}`);
    if (snapshots) snapshots.push(copyState(run));
    advanceTurn(run, action);
    if (run.gameOver) break;
  }
  return run;
}

function loadRoute(route) {
  closeDialogs();
  undoStack.length = 0;
  state = runRoute(route, 15, undoStack);
  render();
}

function undoTurn() {
  if (!undoStack.length) return;
  closeDialogs();
  state = undoStack.pop();
  render();
}

function checkGameResult(state) {
  const collapse = checkImmediateCollapse(state);
  if (collapse) return collapse;
  if (state.turn >= CONFIG.totalTurns) {
    if (state.equipment < CONFIG.equipmentTarget) return { victory: false, reason: `第 24 月结束时装备缺口为 ${formatNumber(CONFIG.equipmentTarget - state.equipment)}。` };
    if (state.pressure >= 75) return { victory: false, reason: "装备目标已经完成，但经济仍处于崩溃边缘。" };
    if (state.stability < 30) return { victory: false, reason: "装备目标已经完成，但社会稳定度不足 30。" };
    if (state.bonds.length > 0 || state.occupationRisks.length > 0) return { victory: false, reason: "战役结束时仍有未结算的延期代价。" };
    return { victory: true, reason: "装备目标按期完成，且经济与社会状态保持可持续。" };
  }
  return null;
}

function checkImmediateCollapse(state) {
  if (state.pressure >= 100) return { victory: false, reason: "战争经济压力达到 100，国家经济体系崩溃。" };
  if (state.stability <= 0) return { victory: false, reason: "稳定度降至 0，动员体系失去社会基础。" };
  return null;
}

function beginWar(state) {
  addLog(state, "战争爆发，战争经济与总动员解锁。");
  if (state.mobilizationIndex === 0) {
    state.mobilizationIndex = 1;
    addLog(state, "战时体制自动切换：和平经济 → 局部动员。");
  }
}

function addLog(state, text) {
  state.logs.push({ turn: state.turn, text });
  if (state.logs.length > 60) state.logs.shift();
}

function signed(value) {
  return `${value > 0 ? "+" : ""}${formatDecimal(value)}`;
}

function getPhase() {
  if (state.turn < CONFIG.warStartTurn) return { name: "和平准备期", detail: `距战争 ${CONFIG.warStartTurn - state.turn} 个月` };
  return { name: "长期战争", detail: `战争第 ${calculateWarMonth()} 个月` };
}

function render() {
  $("undoButton").disabled = undoStack.length === 0;
  renderCampaignTrack();
  renderTopStats();
  const forecast = state.gameOver ? null : previewAction("endTurn");
  renderEconomy(forecast);
  renderActions(forecast);
  renderChart();
  renderLog();
}

function renderCampaignTrack() {
  const phase = getPhase();
  $("phaseBadge").textContent = state.gameOver ? "战役结束" : phase.name;
  $("monthLabel").textContent = `第 ${state.turn} 月 / ${CONFIG.totalTurns}`;
  $("phaseDetail").textContent = state.gameOver ? state.result.victory ? "战役胜利" : "战役失败" : phase.detail;
  const track = $("campaignTrack");
  track.setAttribute("aria-label", `当前第 ${state.turn} 月，第 ${CONFIG.warStartTurn} 月开战`);
  track.innerHTML = Array.from({ length: CONFIG.totalTurns }, (_, index) => {
    const month = index + 1;
    const classes = ["campaign-tick"];
    if (month < state.turn) classes.push("is-past");
    if (month === state.turn) classes.push("is-current");
    if (month === CONFIG.warStartTurn) classes.push("is-war");
    return `<span class="${classes.join(" ")}" aria-hidden="true"><i></i><b>${month}</b></span>`;
  }).join("");
}

function renderTopStats() {
  const mob = CONFIG.mobilizationLevels[state.mobilizationIndex];
  const stats = [
    ["民用工厂", state.civilianFactories], ["军用工厂", state.militaryFactories], ["船坞", state.dockyards],
    ["民用支撑率", percent(calculateSupportRatio())], ["动员等级", mob.name],
    ["经济压力", formatDecimal(state.pressure), state.pressure >= 50],
    ["稳定度", formatDecimal(state.stability), state.stability < 30],
    ["政治点", formatNumber(state.politicalPoints)], ["累计装备", formatNumber(state.equipment)]
  ];
  $("topStats").innerHTML = stats.map(([label, value, warning]) =>
    `<div class="stat"><span>${label}</span><strong class="${warning ? "warning" : ""}">${value}</strong></div>`
  ).join("");
}

function renderEconomy(forecast) {
  const ratio = calculateSupportRatio();
  const support = getSupportTier(ratio);
  const pressureTier = getPressureTier(state.pressure);
  const mob = CONFIG.mobilizationLevels[state.mobilizationIndex];
  const headroom = Math.floor(state.civilianFactories / CONFIG.supportTiers[0].min - calculateMilitaryLoad());
  $("pressureText").textContent = `${formatDecimal(state.pressure)} / 100`;
  $("pressureBar").style.width = `${state.pressure}%`;
  $("productionText").textContent = `${formatNumber(state.equipment)} / ${formatNumber(CONFIG.equipmentTarget)}`;
  $("productionBar").style.width = `${Math.min(100, state.equipment / CONFIG.equipmentTarget * 100)}%`;
  $("riskLabel").textContent = pressureTier.label;
  $("riskLabel").className = state.pressure >= 75 ? "danger" : state.pressure >= 50 ? "warning" : "risk-label";
  const facts = [
    [support.label, `×${support.multiplier.toFixed(2)}`, headroom >= 0 ? `可再支撑 ${headroom} 军工` : "支撑率低于 90%"],
    [mob.name, `×${mob.productionMultiplier.toFixed(2)}`, `压力系数 ×${pressureTier.multiplier.toFixed(2)}`],
    [forecast ? "预计月产" : "末月产出", `${formatNumber((forecast || state.history.at(-1)).production)} 件`,
      state.equipment >= CONFIG.equipmentTarget ? "目标已达成" : `还差 ${formatNumber(CONFIG.equipmentTarget - state.equipment)} 件`]
  ];
  $("economyFacts").innerHTML = facts.map(([label, value, note]) =>
    `<div><span>${label}</span><strong>${value}</strong><small>${note}</small></div>`
  ).join("");
  renderPressureBill(forecast || state.history.at(-1));
  const events = [
    ...state.projects.map(p => `第 ${p.completeTurn} 月${p.type === "civilian" ? "民工" : "军工"}投产`),
    ...state.occupationRisks.map(r => `第 ${r.triggerTurn} 月治理反噬 +${r.pressure}`)
  ];
  $("projectStrip").textContent = events.join(" · ");
  $("bondStrip").textContent = state.bonds.map(b =>
    `第 ${b.maturityTurn} 月债券偿付 +${CONFIG.actions.warBonds.maturityPressure}`
  ).join(" · ");
}

function pressureOutlook(record) {
  if (state.gameOver) return "战役已结束，账单为末月实绩。";
  if (record.pressure >= 100) return "直接结束本回合将触及 100，经济崩溃。";
  if (state.pressure >= 75) return "压力已达 75，战役结束前须降至 75 以下。";
  if (record.bill.net <= 0) return "";
  const next = state.pressure < 50 ? 50 : 75;
  // 逐月推演，避免把投产和到期偿付当成每月都会发生的增量。
  const projection = copyState(state);
  while (!projection.gameOver && projection.pressure < next) advanceTurn(projection, "endTurn");
  if (projection.pressure < next) {
    const remaining = CONFIG.totalTurns - state.turn + 1;
    return `预计剩余 ${remaining} 个月内不会达到 ${next}。`;
  }
  const month = projection.history.at(-1).turn;
  return `维持当前政策，预计 ${month - state.turn + 1} 个月内达到 ${next}（第 ${month} 月）。`;
}

function renderPressureBill(record) {
  const { delta, action, projects, net } = record.bill;
  const parts = [];
  if (action) parts.push(["即时行动", action]);
  if (projects) parts.push(["军工投产", projects]);
  if (delta) {
    parts.push(["动员", delta.mobilization], ["支撑不足", delta.support],
      ["长期战争", delta.longWar], ["到期风险", delta.bonds + delta.occupation]);
    const adjustment = Number((net - action - projects - delta.total).toFixed(2));
    if (adjustment) parts.push(["上下限修正", adjustment]);
  }
  const outlook = pressureOutlook(record);
  $("pressureBill").innerHTML = `<div class="bill-heading">
    <strong>月末压力${state.gameOver ? "实绩" : "预估"}</strong>
    <span>${state.gameOver ? "实际" : "直接结束"}　${formatDecimal(record.pressure)}（${signed(net)}）</span>
    </div><div class="bill-parts">${parts.map(([label, value]) =>
      `<span>${label} <b>${value === 0 ? "+0" : signed(value)}</b></span>`
    ).join("")}</div>${outlook ? `<p>${outlook}</p>` : ""}`;
}

function previewAction(actionId) {
  return advanceTurn(copyState(state), actionId);
}

function getActionPreview(actionId, record = previewAction(actionId)) {
  if (!record.bill.delta) return "立即崩溃，本月停产";
  return `产量 ${formatNumber(record.production)} · 支撑 ${percent(record.supportRatio)} · 月末压力 ${formatDecimal(record.pressure)}`;
}

function renderActions(forecast) {
  $("turnDirective").textContent = state.gameOver ? "战役已结束" : `第 ${state.turn} 月 · 每月限选一项，点击即结算`;
  $("actionGrid").innerHTML = ACTION_DEFINITIONS.map(action => {
    const { enabled, reason } = getActionAvailability(action.id);
    const preview = enabled ? previewAction(action.id) : null;
    const danger = preview && (preview.pressure >= 100 || preview.stability <= 0);
    return `<button class="action-card" type="button" data-action="${action.id}" ${enabled ? "" : "disabled"}>
      <span class="action-heading"><strong>${action.title}</strong><span class="action-cost">${CONFIG.actions[action.id].cost ?? 0} 政治点</span></span>
      <span class="action-effect">${action.effect}</span>
      <span class="action-risk">${action.risk}</span>
      ${enabled ? `<span class="action-preview">${getActionPreview(action.id, preview)}</span>` : ""}
      <span class="action-status ${danger ? "danger" : ""}">${danger ? "本月将崩溃" : reason}</span>
    </button>`;
  }).join("");
  $("endTurnButton").disabled = state.gameOver;
  $("endTurnStatus").textContent = state.gameOver ? "战役结束" : "不追加政策，保留政治点";
  $("endTurnPreview").textContent = forecast ? getActionPreview("endTurn", forecast) : state.result.reason;
}

const METRICS = {
  pressure: "战争经济压力", equipment: "累计装备", supportRatio: "民用支撑率", stability: "稳定度"
};

function metricValue(record, key) {
  return key === "supportRatio" ? record.supportRatio * 100 : record[key];
}

function metricLabel(record, key) {
  if (key === "supportRatio") return percent(record.supportRatio);
  return key === "equipment" ? formatNumber(record[key]) : formatDecimal(record[key]);
}

function chartSeries(source, key, style) {
  const initial = { ...CONFIG.initial, turn: 0, supportRatio: calculateSupportRatio(CONFIG.initial) };
  const data = [initial, ...source.history].map(row => ({ month: row.turn, value: metricValue(row, key) }));
  return { key, style, data };
}

function axisMax(lines, key) {
  const high = Math.max(...lines.flatMap(line => line.data.map(point => point.value)));
  if (key === "equipment") return Math.ceil(Math.max(high, CONFIG.equipmentTarget) / 1000) * 1000;
  if (key === "supportRatio") return Math.ceil(Math.max(high, 100) / 20) * 20;
  return 100;
}

function drawChart(svg, lines, title, description, selectedMonth) {
  // 坐标直接用 CSS 像素，窄屏只压缩绘图区，不缩小文字。
  const W = svg.clientWidth, H = svg.clientHeight;
  const dual = lines[0].key !== lines[1].key;
  const left = lines[0].key === "equipment" ? 46 : 42;
  const right = W - (dual ? 50 : 17);
  const top = 23, bottom = H - 26;
  const x = month => left + month / CONFIG.totalTurns * (right - left);
  const y = (value, max) => bottom - value / max * (bottom - top);
  const axis = (x, y, text, anchor = "middle") =>
    `<text class="chart-axis" x="${x}" y="${y}" text-anchor="${anchor}">${text}</text>`;
  const mainKey = lines[0].key;
  const max = axisMax(dual ? [lines[0]] : lines, mainKey);
  const secondMax = dual ? axisMax([lines[1]], lines[1].key) : max;
  const prefix = dual ? "chart" : "simChart";
  let content = `<title id="${prefix}Title">${title}</title><desc id="${prefix}Desc">${description}</desc>`;
  for (let i = 0; i <= 4; i++) {
    const value = i * max / 4;
    const py = y(value, max);
    const threshold = mainKey === "pressure" && (value === 50 || value === 75);
    content += `<line class="${threshold ? "chart-threshold" : "chart-grid"}" x1="${left}" x2="${right}" y1="${py}" y2="${py}"/>`;
    content += axis(left - 7, py + 4, formatNumber(value) + (mainKey === "supportRatio" ? "%" : ""), "end");
    if (dual) content += axis(right + 7, py + 4, formatNumber(i * secondMax / 4), "start");
  }
  for (const month of [0, 6, 12, 18, 24]) content += axis(x(month), H - 6, month === 0 ? "初始" : month + "月");
  const war = x(CONFIG.warStartTurn);
  content += `<line class="chart-war" x1="${war}" x2="${war}" y1="${top}" y2="${bottom}"/>`;
  content += axis(war, top - 7, "开战");
  if (selectedMonth) content += `<line class="chart-cursor" x1="${x(selectedMonth)}" x2="${x(selectedMonth)}" y1="${top}" y2="${bottom}"/>`;
  lines.forEach(({ style, data }, i) => {
    const scale = dual && i === 1 ? secondMax : max;
    const path = data.map(({ month, value }, index) =>
      `${index ? "L" : "M"}${x(month).toFixed(2)},${y(value, scale).toFixed(2)}`
    ).join(" ");
    const point = data[Math.min(selectedMonth ?? CONFIG.totalTurns, data.length - 1)];
    content += `<g class="series ${style}"><path d="${path}"/><circle cx="${x(point.month)}" cy="${y(point.value, scale)}" r="3.5"/></g>`;
  });
  svg.innerHTML = content;
}

function renderChart() {
  const keys = trendView === "pressure" ? ["pressure", "equipment"] : ["supportRatio", "stability"];
  const lines = keys.map((key, i) => chartSeries(state, key, i ? "secondary" : "primary"));
  const names = keys.map(key => METRICS[key]);
  const description = `已结算 ${state.history.length} 个月。左轴实线为${names[0]}，右轴虚线为${names[1]}。`;
  $("trendLegend").innerHTML = lines.map(({ key, style }, i) =>
    `<span class="${style}"><i></i>${i ? "右" : "左"}轴 · ${METRICS[key]}${key === "supportRatio" ? " (%)" : ""}</span>`
  ).join("");
  drawChart($("trendChart"), lines, names.join("与"), description);
}

function renderSimChart() {
  const month = Number($("simMonth").value);
  $("simMonthLabel").textContent = `第 ${month} 月`;
  const lines = simulations.map(({ id, run }) => chartSeries(run, simMetric, `route-${id}`));
  const readings = simulations.map(({ id, run }) => {
    const record = run.history[month - 1];
    return `${id}　${record ? metricLabel(record, simMetric) : "已崩溃"}`;
  });
  $("simLegend").innerHTML = readings.map((reading, i) =>
    `<span class="${lines[i].style}"><i></i>${reading}</span>`
  ).join("");
  drawChart($("simChart"), lines, METRICS[simMetric], `第 ${month} 月，${readings.join("，")}`, month);
}

function openSimulator() {
  simulations = ROUTES.map(route => ({ ...route, run: runRoute(route) }));
  $("simResults").innerHTML = simulations.map(({ id, name, run }) => {
    const score = calculateScore(run);
    const outcome = run.result.victory ? "胜利" : "崩溃";
    const stats = [["装备", formatNumber(run.equipment)], ["压力", formatDecimal(run.pressure)],
      ["峰值", formatDecimal(run.highestPressure)], ["稳定", run.stability], ["评分", `${score} ${scoreGrade(score)}`]];
    return `<section class="sim-row">
      <div><h4 class="route-${id}"><b>${id}</b>${name}</h4>
      <span class="${run.result.victory ? "risk-label" : "danger"}">第 ${run.turn} 月${outcome}</span></div>
      <dl>${stats.map(([metric, value]) => `<div><dt>${metric}</dt><dd>${value}</dd></div>`).join("")}</dl>
      <button type="button" data-load="${id}" aria-label="路线 ${id} 载入至第 16 月亲手收官">载入至第 16 月亲手收官</button>
    </section>`;
  }).join("");
  $("simDialog").showModal();
  renderSimChart();
}

function renderLog() {
  const logs = state.logs.slice(-10).reverse();
  $("eventLog").innerHTML = logs.map(entry => `<li><span class="log-turn">M${String(entry.turn).padStart(2,"0")}</span><span>${entry.text}</span></li>`).join("");
}

function determineRoute(source = state) {
  const { buildCivilian, buildMilitary, convertFactories, warBonds, occupation } = source.actionCounts;
  if (occupation > 0 && occupation >= warBonds) return "以战养战路线";
  if (warBonds > 0 && convertFactories > buildMilitary) return "债务转换路线";
  if (buildCivilian > 0 && buildMilitary > 0 && buildMilitary >= convertFactories) return "均衡基建路线";
  return "综合统筹路线";
}

function averagePressure(source) {
  return source.pressureExposure / Math.max(1, source.history.length);
}

function calculateScore(source = state) {
  if (!source.result?.victory) {
    return clamp(Math.round(59 * source.equipment / CONFIG.equipmentTarget), 0, 59);
  }
  // 胜利保底 65 分。五个维度单独封顶，最后一次取整。
  const points = (value, range, weight) => weight * clamp(value / range, 0, 1);
  return Math.round(65
    + points(source.equipment - CONFIG.equipmentTarget, 350, 7)
    + points(source.stability - 30, 30, 8)
    + points(75 - source.pressure, 35, 8)
    + points(45 - averagePressure(source), 25, 6)
    + points(85 - source.highestPressure, 40, 6));
}

function scoreGrade(score) {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
  if (score >= 75) return "B+";
  if (score >= 70) return "B";
  if (score >= 60) return "C";
  return "D";
}

function showMessage(title, body) {
  $("messageTitle").textContent = title;
  $("messageBody").textContent = body;
  if (!$("messageDialog").open) $("messageDialog").showModal();
}

function showResult(result) {
  const dialog = $("resultDialog");
  const score = calculateScore();
  dialog.className = `modal result-modal ${result.victory ? "victory" : "defeat"}`;
  $("resultTitle").textContent = `第 ${state.turn} 月 · ${result.victory ? "动员目标完成" : "国家动员失败"}`;
  $("resultReason").textContent = result.victory
    ? `交付 ${formatNumber(state.equipment)} 件装备，压力与稳定度达标，延期风险已结清。`
    : result.reason;
  const stats = [
    ["最终装备", formatNumber(state.equipment)],
    ["最终压力", formatDecimal(state.pressure)],
    ["最终稳定度", formatDecimal(state.stability)],
    ["最高压力", formatDecimal(state.highestPressure)],
    ["平均压力", formatDecimal(averagePressure(state))],
    ["综合评分", `${score} · ${scoreGrade(score)}`]
  ];
  $("resultStats").innerHTML = stats.map(([label, value]) =>
    `<div><span>${label}</span><strong>${value}</strong></div>`
  ).join("");
  const summary = ALL_ACTION_DEFINITIONS.filter(a => state.actionCounts[a.id])
    .map(a => `${a.title} × ${state.actionCounts[a.id]}`).join("、");
  $("resultAnalysis").innerHTML = `<strong>${determineRoute()}</strong><p>${summary}</p>`;
  dialog.showModal();
}

function closeDialogs() {
  for (const id of ["messageDialog", "rulesDialog", "resultDialog", "simDialog"]) {
    if ($(id).open) $(id).close();
  }
}

function restartGame() {
  closeDialogs();
  undoStack.length = 0;
  state = createInitialState();
  render();
}

function bindSwitch(group, select) {
  const buttons = group.querySelectorAll("button");
  buttons.forEach(button => button.addEventListener("click", () => {
    buttons.forEach(item => item.setAttribute("aria-pressed", String(item === button)));
    select(button.dataset);
  }));
}

function bindStaticEvents() {
  $("actionGrid").addEventListener("click", event => {
    const button = event.target.closest("button[data-action]");
    if (button) settleTurn(button.dataset.action);
  });
  $("endTurnButton").addEventListener("click", () => settleTurn(END_TURN_DEFINITION.id));
  $("rulesButton").addEventListener("click", () => $("rulesDialog").showModal());
  $("rulesClose").addEventListener("click", () => $("rulesDialog").close());
  $("rulesDone").addEventListener("click", () => $("rulesDialog").close());
  $("messageClose").addEventListener("click", () => $("messageDialog").close());
  $("resultClose").addEventListener("click", () => $("resultDialog").close());
  $("restartButton").addEventListener("click", restartGame);
  $("restartTopButton").addEventListener("click", restartGame);
  $("undoButton").addEventListener("click", undoTurn);
  $("resultUndo").addEventListener("click", undoTurn);
  $("simButton").addEventListener("click", openSimulator);
  $("simClose").addEventListener("click", () => $("simDialog").close());
  $("simResults").addEventListener("click", event => {
    const button = event.target.closest("button[data-load]");
    if (button) loadRoute(ROUTES.find(route => route.id === button.dataset.load));
  });
  $("simMonth").addEventListener("input", renderSimChart);
  bindSwitch($("trendTabs"), ({ view }) => {
    trendView = view;
    renderChart();
  });
  bindSwitch($("simTabs"), ({ metric }) => {
    simMetric = metric;
    renderSimChart();
  });
  const charts = new ResizeObserver(() => {
    renderChart();
    if ($("simDialog").open) renderSimChart();
  });
  charts.observe($("trendChart"));
  charts.observe($("simChart"));
}

document.addEventListener("DOMContentLoaded", () => {
  bindStaticEvents();
  restartGame();
});

// 只读测试入口，便于无依赖浏览器验收，不参与正常玩法。
window.WarIndustryGame = Object.freeze({
  CONFIG,
  calculateMilitaryLoad: () => calculateMilitaryLoad(),
  calculateSupportRatio: () => calculateSupportRatio(),
  calculateMonthlyProduction: () => calculateMonthlyProduction(),
  calculatePressureDelta: () => calculatePressureDelta(),
  getState: () => copyState(state)
});
