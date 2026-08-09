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
  { id: "buildCivilian", title: "建设民用工业", cost: "30 政治点", effect: "2 个月后民用工厂 +3", risk: "投产较慢，但能长期提高军工承载能力。" },
  { id: "buildMilitary", title: "扩建军事工业", cost: "30 政治点", effect: "2 个月后军用工厂 +3、压力 +1", risk: "保留民用基础，适合长期扩张。" },
  { id: "convertFactories", title: "民用工厂转军工", cost: "20 政治点", effect: "当月民工 -2、军工 +3、压力 +4", risk: "立即增产，但会削弱民用支撑。" },
  { id: "raiseMobilization", title: "提高动员等级", cost: "40 政治点", effect: "动员提高一级", risk: "产量更高，持续压力也更大。" },
  { id: "lowerMobilization", title: "降低动员等级", cost: "无消耗", effect: "压力 -6，稳定度 +1", risk: "缓解社会负担，但当月起降低产量。" },
  { id: "warBonds", title: "发行战争债券", cost: "10 政治点", effect: "当前压力 -8；6 个月后 +14", risk: "最多同时存在两笔未到期债券。" },
  { id: "rationing", title: "配给与强制储蓄", cost: "20 政治点", effect: "压力 -8，稳定度 -6", risk: "冷却 4 回合；用民众承受力换取短期空间。" },
  { id: "occupation", title: "开发占领区", cost: "25 政治点", effect: "压力 -10，稳定度 -5", risk: "4 个月后治理反噬 +8 压力；冷却 5 回合。" },
  { id: "recovery", title: "经济恢复", cost: "无政治点", effect: "压力 -5，稳定度 +3", risk: "本月产量仅 60%；完整冷却 2 个月。" }
]);

const END_TURN_DEFINITION = Object.freeze({
  id: "endTurn",
  title: "结束本回合",
  cost: "无消耗",
  effect: "不执行额外政策",
  risk: "保留资源并按当前状态完成月末结算。"
});

const ALL_ACTION_DEFINITIONS = Object.freeze([...ACTION_DEFINITIONS, END_TURN_DEFINITION]);

let state;
let actionLocked = false;

const $ = id => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const formatNumber = value => Math.round(value).toLocaleString("zh-CN");
const formatDecimal = value => Number(value.toFixed(1)).toString();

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
    logs: [],
    actionCounts: counts,
    highestPressure: CONFIG.initial.pressure,
    pressureExposure: 0,
    gameOver: false,
    result: null,
    lastPressureTier: getPressureTier(CONFIG.initial.pressure).label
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

function resolveAction(actionId) {
  const availability = getActionAvailability(actionId);
  if (!availability.enabled) return null;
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
      changePressure(A.convertFactories.pressure);
      detail = `转换完成：民工 ${state.civilianFactories}，军工 ${state.militaryFactories}，即时压力 +${A.convertFactories.pressure}。`;
      break;
    case "raiseMobilization":
      state.politicalPoints -= A.raiseMobilization.cost;
      state.mobilizationIndex += 1;
      detail = `动员提升至${CONFIG.mobilizationLevels[state.mobilizationIndex].name}。`;
      break;
    case "lowerMobilization":
      state.mobilizationIndex -= 1;
      changePressure(A.lowerMobilization.pressure);
      changeStability(A.lowerMobilization.stability);
      detail = `动员降至${CONFIG.mobilizationLevels[state.mobilizationIndex].name}，压力 -6，稳定度 +1。`;
      break;
    case "warBonds": {
      state.politicalPoints -= A.warBonds.cost;
      changePressure(A.warBonds.immediatePressure);
      const bond = { id: `${state.turn}-${state.bonds.length + 1}`, issuedTurn: state.turn, maturityTurn: state.turn + A.warBonds.maturityTurns };
      state.bonds.push(bond);
      detail = `债券发行，压力 -8；将在第 ${bond.maturityTurn} 月到期并增加 14 压力。`;
      break;
    }
    case "rationing":
      state.politicalPoints -= A.rationing.cost;
      changePressure(A.rationing.pressure);
      changeStability(A.rationing.stability);
      state.cooldownReadyTurn.rationing = state.turn + A.rationing.cooldownTurns + 1;
      detail = "实施配给：压力 -8，稳定度 -6；此后完整冷却 4 个月。";
      break;
    case "occupation":
      state.politicalPoints -= A.occupation.cost;
      changePressure(A.occupation.pressure);
      changeStability(A.occupation.stability);
      state.cooldownReadyTurn.occupation = state.turn + A.occupation.cooldownTurns + 1;
      state.occupationRisks.push({ triggerTurn: state.turn + A.occupation.backlashTurns, pressure: A.occupation.backlashPressure });
      detail = `开发占领区：压力 -10，稳定度 -5；第 ${state.turn + A.occupation.backlashTurns} 月治理反噬 +${A.occupation.backlashPressure} 压力。`;
      break;
    case "recovery":
      changePressure(A.recovery.pressure);
      changeStability(A.recovery.stability);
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
  addLog(`命令：${ALL_ACTION_DEFINITIONS.find(a => a.id === actionId).title}。${detail}`);
  return detail;
}

function resolveProjects() {
  const completed = state.projects.filter(project => project.completeTurn === state.turn);
  completed.forEach(project => {
    if (project.type === "civilian") {
      state.civilianFactories += CONFIG.actions.buildCivilian.civilianGain;
      addLog(`项目投产：民用工厂 +${CONFIG.actions.buildCivilian.civilianGain}。`);
    } else {
      state.militaryFactories += CONFIG.actions.buildMilitary.militaryGain;
      changePressure(CONFIG.actions.buildMilitary.completionPressure);
      addLog(`项目投产：军用工厂 +${CONFIG.actions.buildMilitary.militaryGain}，压力 +${CONFIG.actions.buildMilitary.completionPressure}。`);
    }
  });
  state.projects = state.projects.filter(project => project.completeTurn > state.turn);
  return completed.length;
}

function resolveBonds() {
  const matured = state.bonds.filter(bond => bond.maturityTurn === state.turn);
  if (matured.length > 0) {
    const increase = matured.length * CONFIG.actions.warBonds.maturityPressure;
    changePressure(increase);
    addLog(`${matured.length} 笔战争债券到期，集中偿付使压力 +${increase}。`);
  }
  state.bonds = state.bonds.filter(bond => bond.maturityTurn > state.turn);
  return matured.length;
}

function resolveOccupationRisks() {
  const triggered = state.occupationRisks.filter(risk => risk.triggerTurn === state.turn);
  if (triggered.length > 0) {
    const increase = triggered.reduce((sum, risk) => sum + risk.pressure, 0);
    changePressure(increase);
    addLog(`占领区治理反噬集中显现，压力 +${increase}。`);
  }
  state.occupationRisks = state.occupationRisks.filter(risk => risk.triggerTurn > state.turn);
  return triggered.length;
}

function changePressure(delta) {
  state.pressure = clamp(Number((state.pressure + delta).toFixed(2)), 0, 100);
  state.highestPressure = Math.max(state.highestPressure, state.pressure);
}

function changeStability(delta) {
  state.stability = clamp(Number((state.stability + delta).toFixed(2)), 0, 100);
}

function settleTurn(actionId) {
  if (actionLocked || state.gameOver) return;
  const availability = getActionAvailability(actionId);
  if (!availability.enabled) return;
  actionLocked = true;
  renderActions();
  const startTier = getPressureTier(state.pressure).label;
  resolveAction(actionId);

  // 即时行动若把国家推到崩溃线，不允许靠随后月度减压“穿过”100。
  const immediateCollapse = checkImmediateCollapse();
  if (immediateCollapse) {
    state.history.push({ turn: state.turn, pressure: state.pressure, equipment: state.equipment, stability: state.stability, production: 0, action: actionId });
    state.pressureExposure += state.pressure;
    state.gameOver = true;
    state.result = immediateCollapse;
    render();
    showResult(immediateCollapse);
    return;
  }

  resolveProjects();
  const completionCollapse = checkImmediateCollapse();
  if (completionCollapse) {
    state.history.push({ turn: state.turn, pressure: state.pressure, equipment: state.equipment, stability: state.stability, production: 0, action: actionId });
    state.pressureExposure += state.pressure;
    state.gameOver = true;
    state.result = completionCollapse;
    render();
    showResult(completionCollapse);
    return;
  }

  const production = calculateMonthlyProduction(state, actionId);
  state.equipment += production;
  state.politicalPoints += CONFIG.politicalGain;

  const mobilization = CONFIG.mobilizationLevels[state.mobilizationIndex];
  const support = getSupportTier(calculateSupportRatio());
  const warMonth = calculateWarMonth();
  const longWarPressure = warMonth >= CONFIG.longWar.thresholdMonths ? CONFIG.longWar.monthlyPressure : 0;
  changePressure(mobilization.monthlyPressure);
  changePressure(support.pressure);
  changePressure(longWarPressure);
  resolveBonds();
  resolveOccupationRisks();

  changeStability(mobilization.monthlyStability);
  const pressureTier = getPressureTier(state.pressure);
  if (pressureTier.stabilityLoss > 0) changeStability(-pressureTier.stabilityLoss);

  const pressureParts = [];
  if (mobilization.monthlyPressure !== 0) pressureParts.push(`动员 ${signed(mobilization.monthlyPressure)}`);
  if (support.pressure > 0) pressureParts.push(`支撑不足 +${formatDecimal(support.pressure)}`);
  if (longWarPressure > 0) pressureParts.push(`长期战争 +${formatDecimal(longWarPressure)}`);
  const pressureText = pressureParts.length ? pressureParts.join("，") : "常规压力无变化";
  addLog(`结算：生产 ${production} 装备；${pressureText}；政治点 +${CONFIG.politicalGain}。`);

  const endTier = getPressureTier(state.pressure).label;
  if (endTier !== startTier) addLog(`压力阶段变化：${startTier} → ${endTier}。`);

  state.highestPressure = Math.max(state.highestPressure, state.pressure);
  state.pressureExposure += state.pressure;
  state.history.push({
    turn: state.turn,
    pressure: state.pressure,
    equipment: state.equipment,
    stability: state.stability,
    production,
    action: actionId
  });

  const result = checkGameResult();
  if (result) {
    state.gameOver = true;
    state.result = result;
    render();
    showResult(result);
    return;
  }

  state.turn += 1;
  if (state.turn === CONFIG.warStartTurn) beginWar();
  actionLocked = false;
  render();
}

function checkGameResult() {
  const collapse = checkImmediateCollapse();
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

function checkImmediateCollapse() {
  if (state.pressure >= 100) return { victory: false, reason: "战争经济压力达到 100，国家经济体系崩溃。" };
  if (state.stability <= 0) return { victory: false, reason: "稳定度降至 0，动员体系失去社会基础。" };
  return null;
}

function beginWar() {
  addLog("战争爆发：国家正式进入长期战争阶段。战争经济与总动员现已解锁。", state.turn);
  let extra = "";
  if (state.mobilizationIndex === 0) {
    state.mobilizationIndex = 1;
    extra = " 战时最低动员为局部动员，国家已自动完成切换。";
    addLog("战时体制自动切换：和平经济 → 局部动员。", state.turn);
  }
  showMessage("战争爆发", `国家正式进入长期战争阶段，战争经济与总动员现已解锁。${extra}`);
}

function addLog(text, turn = state.turn) {
  state.logs.push({ turn, text });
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
  renderCampaignTrack();
  renderTopStats();
  renderEconomy();
  renderActions();
  renderChart();
  renderLog();
}

function renderCampaignTrack() {
  const track = $("campaignTrack");
  if (track.setAttribute) {
    track.setAttribute("aria-label", `24个月战役进度，当前第 ${state.turn} 月，第 ${CONFIG.warStartTurn} 月进入战争`);
  }
  track.innerHTML = Array.from({ length: CONFIG.totalTurns }, (_, index) => {
    const month = index + 1;
    const classes = ["campaign-tick"];
    if (month < state.turn) classes.push("is-past");
    if (month === state.turn) classes.push("is-current");
    if (month === CONFIG.warStartTurn) classes.push("is-war");
    return `<span class="${classes.join(" ")}" aria-hidden="true"><i></i><b>${String(month).padStart(2, "0")}</b></span>`;
  }).join("");
}

function renderTopStats() {
  const phase = getPhase();
  const support = calculateSupportRatio();
  const fullSupportHeadroom = Math.floor(state.civilianFactories / CONFIG.supportTiers[0].min - calculateMilitaryLoad());
  const mob = CONFIG.mobilizationLevels[state.mobilizationIndex];
  const stats = [
    ["回合 / 阶段", `${state.turn} / ${CONFIG.totalTurns}`, phase.name],
    ["民用工厂", state.civilianFactories, ""],
    ["军用工厂", state.militaryFactories, ""],
    ["船坞", state.dockyards, ""],
    ["民用支撑率", `${(support * 100).toFixed(0)}%`, fullSupportHeadroom >= 0 ? `可再充分支撑 ${fullSupportHeadroom} 军工` : getSupportTier(support).label],
    ["战争经济压力", formatDecimal(state.pressure), getPressureTier(state.pressure).label],
    ["稳定度", formatDecimal(state.stability), ""],
    ["政治点数", formatNumber(state.politicalPoints), `每月 +${CONFIG.politicalGain}`],
    ["累计装备", formatNumber(state.equipment), `目标 ${CONFIG.equipmentTarget}`],
    ["动员等级", mob.name, `产能 ×${mob.productionMultiplier.toFixed(2)}`]
  ];
  $("topStats").innerHTML = stats.map(([label,value,sub], index) => {
    const danger = (index === 5 && state.pressure >= 75) || (index === 6 && state.stability <= 20);
    const warning = (index === 5 && state.pressure >= 50 && state.pressure < 75) || (index === 4 && support < .75);
    const priority = index === 5 || index === 8 ? "stat-priority" : "";
    return `<div class="stat stat-${index + 1} ${priority}"><span class="stat-label">${label}${sub ? ` · ${sub}` : ""}</span><strong class="stat-value ${danger ? "danger" : warning ? "warning" : ""}">${value}</strong></div>`;
  }).join("");
  $("phaseBadge").textContent = phase.name;
  $("phaseBadge").style.borderColor = state.turn >= CONFIG.warStartTurn ? "var(--red-bright)" : "var(--amber)";
}

function renderEconomy() {
  const ratio = calculateSupportRatio();
  const support = getSupportTier(ratio);
  const mob = CONFIG.mobilizationLevels[state.mobilizationIndex];
  const pressureTier = getPressureTier(state.pressure);
  const pressureDelta = calculatePressureDelta();
  const production = calculateMonthlyProduction(state, "endTurn");
  $("pressureText").textContent = `${formatDecimal(state.pressure)} / 100`;
  $("pressureBar").style.width = `${state.pressure}%`;
  $("pressureBar").style.backgroundColor = state.pressure >= 75 ? "var(--danger)" : state.pressure >= 50 ? "var(--amber)" : "var(--red-bright)";
  $("productionText").textContent = `${formatNumber(state.equipment)} / ${formatNumber(CONFIG.equipmentTarget)}`;
  $("productionBar").style.width = `${Math.min(100, state.equipment / CONFIG.equipmentTarget * 100)}%`;
  const risk = $("riskLabel");
  risk.textContent = `${state.pressure >= 75 ? "▲" : state.pressure >= 50 ? "◆" : "●"} ${pressureTier.label}`;
  risk.className = `risk-label ${state.pressure >= 75 ? "danger" : state.pressure >= 50 ? "warning" : ""}`;
  $("economyFacts").innerHTML = [
    ["民用支撑", `${(ratio * 100).toFixed(0)}% · ${support.label}`, `产量 ×${support.multiplier.toFixed(2)}`],
    ["当前动员", mob.name, `产量 ×${mob.productionMultiplier.toFixed(2)} / 压力 ${signed(mob.monthlyPressure)}`],
    ["预计月产", `${formatNumber(production)} 装备`, `压力阶段 ×${pressureTier.multiplier.toFixed(2)}`],
    ["预计月末压力", signed(pressureDelta.total), pressureDelta.bonds + pressureDelta.occupation > 0 ? `含延期代价 +${pressureDelta.bonds + pressureDelta.occupation}` : "以直接结束回合计算"]
  ].map(([label,value,small]) => `<div class="fact"><span>${label}</span><strong>${value}</strong><small>${small}</small></div>`).join("");
  if (state.projects.length === 0 && state.occupationRisks.length === 0) {
    $("projectStrip").innerHTML = "项目与风险：无待投产项目或占领区反噬";
  } else {
    const projects = state.projects.map(project => `<span class="bond-chip">${project.type === "civilian" ? "民用" : "军工"}项目 · 第 ${project.completeTurn} 月投产</span>`);
    const risks = state.occupationRisks.map(risk => `<span class="bond-chip warning-chip">治理反噬 · 第 ${risk.triggerTurn} 月 +${risk.pressure}</span>`);
    $("projectStrip").innerHTML = `项目与风险：${[...projects, ...risks].join("")}`;
  }
  if (state.bonds.length === 0) {
    $("bondStrip").innerHTML = "债券账册：无未到期战争债券";
  } else {
    $("bondStrip").innerHTML = `债券账册：${state.bonds.map((bond,index) => `<span class="bond-chip">第 ${index + 1} 笔 · ${Math.max(0,bond.maturityTurn - state.turn)} 个月后到期</span>`).join("")}`;
  }
}

function getActionPreview(actionId) {
  const preview = JSON.parse(JSON.stringify(state));
  const A = CONFIG.actions;
  let timing = "";
  switch (actionId) {
    case "buildCivilian": timing = `第 ${state.turn + A.buildCivilian.buildTurns} 月投产`; break;
    case "buildMilitary": timing = `第 ${state.turn + A.buildMilitary.buildTurns} 月投产`; break;
    case "convertFactories":
      preview.civilianFactories = Math.max(0, preview.civilianFactories - A.convertFactories.civilianCost);
      preview.militaryFactories += A.convertFactories.militaryGain;
      preview.pressure = clamp(preview.pressure + A.convertFactories.pressure, 0, 100);
      break;
    case "raiseMobilization": preview.mobilizationIndex = Math.min(CONFIG.mobilizationLevels.length - 1, preview.mobilizationIndex + 1); break;
    case "lowerMobilization":
      preview.mobilizationIndex = Math.max(0, preview.mobilizationIndex - 1);
      preview.pressure = clamp(preview.pressure + A.lowerMobilization.pressure, 0, 100);
      break;
    case "warBonds": preview.pressure = clamp(preview.pressure + A.warBonds.immediatePressure, 0, 100); break;
    case "rationing": preview.pressure = clamp(preview.pressure + A.rationing.pressure, 0, 100); break;
    case "occupation": preview.pressure = clamp(preview.pressure + A.occupation.pressure, 0, 100); break;
    case "recovery": preview.pressure = clamp(preview.pressure + A.recovery.pressure, 0, 100); break;
  }
  preview.projects.filter(project => project.completeTurn === preview.turn).forEach(project => {
    if (project.type === "civilian") preview.civilianFactories += A.buildCivilian.civilianGain;
    else {
      preview.militaryFactories += A.buildMilitary.militaryGain;
      preview.pressure = clamp(preview.pressure + A.buildMilitary.completionPressure, 0, 100);
    }
  });
  const production = calculateMonthlyProduction(preview, actionId);
  const support = calculateSupportRatio(preview);
  const pressureDelta = calculatePressureDelta(preview).total;
  const endPressure = clamp(preview.pressure + pressureDelta, 0, 100);
  return `${timing ? `${timing}；` : ""}预计本月 ${formatNumber(production)} 装备 · 支撑 ${(support * 100).toFixed(0)}% · 月末压力 ${formatDecimal(endPressure)}`;
}

function renderActions() {
  $("turnDirective").textContent = state.gameOver ? "战役已结束" : `第 ${state.turn} 月命令待下达`;
  $("actionGrid").innerHTML = ACTION_DEFINITIONS.map((action,index) => {
    const availability = getActionAvailability(action.id);
    const disabled = !availability.enabled || actionLocked;
    return `<button class="action-card" type="button" data-action="${action.id}" ${disabled ? "disabled" : ""} aria-describedby="status-${action.id}">
      <span class="action-number">${String(index + 1).padStart(2, "0")}</span>
      <span class="action-title">${action.title}</span>
      <span class="action-cost">消耗：${action.cost}</span>
      <span class="action-effect">${action.effect}<br>${action.risk}</span>
      <span class="action-preview">${getActionPreview(action.id)}</span>
      <span id="status-${action.id}" class="action-status">${actionLocked && availability.enabled ? "正在结算…" : availability.reason}</span>
    </button>`;
  }).join("");
  $("actionGrid").querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", () => settleTurn(button.dataset.action), { once: true });
  });

  const endTurnAvailability = getActionAvailability(END_TURN_DEFINITION.id);
  const endTurnDisabled = !endTurnAvailability.enabled || actionLocked;
  const endTurnButton = $("endTurnButton");
  endTurnButton.disabled = endTurnDisabled;
  endTurnButton.textContent = actionLocked && endTurnAvailability.enabled ? "正在结算…" : END_TURN_DEFINITION.title;
  $("endTurnPreview").textContent = getActionPreview(END_TURN_DEFINITION.id);
  $("endTurnStatus").textContent = actionLocked && endTurnAvailability.enabled ? "命令已下达" : endTurnAvailability.reason;
}

function renderChart() {
  const svg = $("trendChart");
  const W = 620, H = 190, left = 34, right = 54, top = 16, bottom = 26;
  const plotW = W - left - right, plotH = H - top - bottom;
  const x = turn => left + (turn - 1) / (CONFIG.totalTurns - 1) * plotW;
  const yPressure = value => top + (1 - value / 100) * plotH;
  const chartMaxEquipment = Math.max(CONFIG.equipmentTarget, Math.ceil(state.equipment / 1000) * 1000 || CONFIG.equipmentTarget);
  const yEquipment = value => top + (1 - value / chartMaxEquipment) * plotH;
  const records = [{ turn: 1, pressure: CONFIG.initial.pressure, equipment: 0 }, ...state.history];
  const pressurePath = records.map((d,i) => `${i ? "L" : "M"}${x(d.turn).toFixed(1)},${yPressure(d.pressure).toFixed(1)}`).join(" ");
  const productionPath = records.map((d,i) => `${i ? "L" : "M"}${x(d.turn).toFixed(1)},${yEquipment(d.equipment).toFixed(1)}`).join(" ");
  let content = "";
  [0,25,50,75,100].forEach(value => {
    const y = yPressure(value);
    content += `<line class="chart-grid" x1="${left}" y1="${y}" x2="${W-right}" y2="${y}"></line><text class="chart-axis" x="${left-6}" y="${y+3}" text-anchor="end">${value}</text>`;
  });
  [1,6,12,18,24].forEach(turn => content += `<text class="chart-axis" x="${x(turn)}" y="${H-7}" text-anchor="middle">${turn}</text>`);
  content += `<text class="chart-axis" x="3" y="10">压力</text><text class="chart-axis" x="${W-2}" y="10" text-anchor="end">装备 ${formatNumber(chartMaxEquipment)}</text>`;
  content += `<line class="chart-war" x1="${x(CONFIG.warStartTurn)}" y1="${top}" x2="${x(CONFIG.warStartTurn)}" y2="${H-bottom}"></line><text class="chart-axis" x="${x(CONFIG.warStartTurn)+4}" y="${top+9}">战争</text>`;
  content += `<path class="chart-pressure" d="${pressurePath}"></path><path class="chart-production" d="${productionPath}"></path>`;
  if (records.length > 1) {
    const last = records.at(-1);
    content += `<circle class="chart-point-pressure" cx="${x(last.turn)}" cy="${yPressure(last.pressure)}" r="3.5"></circle>`;
    content += `<rect class="chart-point-production" x="${x(last.turn)-3}" y="${yEquipment(last.equipment)-3}" width="6" height="6"></rect>`;
  }
  svg.innerHTML = `<title id="chartTitle">战争经济压力与累计装备产量趋势</title><desc id="chartDesc">已记录 ${state.history.length} 个回合。实线为压力，虚线为累计装备。</desc>${content}`;
}

function renderLog() {
  const logs = state.logs.slice(-10).reverse();
  $("eventLog").innerHTML = logs.map(entry => `<li><span class="log-turn">M${String(entry.turn).padStart(2,"0")}</span><span>${entry.text}</span></li>`).join("");
}

function determineRoute() {
  const balanced = state.actionCounts.buildCivilian;
  const military = state.actionCounts.buildMilitary + state.actionCounts.convertFactories + state.actionCounts.raiseMobilization;
  const crisis = state.actionCounts.warBonds + state.actionCounts.rationing + state.actionCounts.occupation;
  const values = [balanced,military,crisis];
  const max = Math.max(...values);
  const sorted = [...values].sort((a,b) => b-a);
  if (max === 0 || sorted[0] - sorted[1] <= 1) return "混合路线";
  if (max === balanced) return "均衡发展";
  if (max === military) return "军备扩张";
  return "危机维持";
}

function calculateScore() {
  const completedTurns = Math.max(1, state.history.length);
  const averagePressure = state.pressureExposure / completedTurns;
  const targetScore = state.equipment >= CONFIG.equipmentTarget ? 40 : Math.max(0, 40 * state.equipment / CONFIG.equipmentTarget);
  const stabilityScore = state.stability / 100 * 15;
  const finalPressureScore = (100 - state.pressure) / 100 * 15;
  const averagePressureScore = (100 - averagePressure) / 100 * 10;
  const peakPressureScore = (100 - state.highestPressure) / 100 * 10;
  const overproductionScore = Math.min(5, Math.max(0, state.equipment - CONFIG.equipmentTarget) / 200);
  const politicalScore = Math.min(5, state.politicalPoints / 40);
  const liabilityPenalty = state.bonds.length * 5 + state.occupationRisks.length * 5;
  return clamp(Math.round(targetScore + stabilityScore + finalPressureScore + averagePressureScore + peakPressureScore + overproductionScore + politicalScore - liabilityPenalty), 0, 100);
}

function scoreGrade(score) {
  if (score >= 90) return "S";
  if (score >= 80) return "A";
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
  const route = determineRoute();
  const averagePressure = state.pressureExposure / Math.max(1, state.history.length);
  dialog.className = `modal result-modal ${result.victory ? "victory" : "defeat"}`;
  $("resultKicker").textContent = result.victory ? "CAMPAIGN VICTORY" : "SYSTEM COLLAPSE";
  $("resultTitle").textContent = result.victory ? "动员目标完成" : "国家动员失败";
  $("resultReason").textContent = result.reason;
  const stats = [
    ["最终装备", formatNumber(state.equipment)],
    ["最终压力", formatDecimal(state.pressure)],
    ["最终稳定度", formatDecimal(state.stability)],
    ["最高压力", formatDecimal(state.highestPressure)],
    ["平均压力", formatDecimal(averagePressure)],
    ["综合评分", `${score} · ${scoreGrade(score)}`]
  ];
  $("resultStats").innerHTML = stats.map(([label,value]) => `<div class="result-stat"><span>${label}</span><strong>${value}</strong></div>`).join("");
  const actionSummary = ALL_ACTION_DEFINITIONS.map(action => `${action.title}×${state.actionCounts[action.id]}`).join("、");
  const maintenanceTurns = state.actionCounts.recovery + state.actionCounts.endTurn + state.actionCounts.lowerMobilization;
  $("resultAnalysis").innerHTML = `<p><strong>主要发展路线：</strong>${route}</p><p><strong>恢复/等待回合：</strong>${maintenanceTurns} / ${state.history.length}</p><p><strong>行动统计：</strong>${actionSummary}</p>`;
  if (!dialog.open) dialog.showModal();
}

function restartGame() {
  ["messageDialog","rulesDialog","resultDialog"].forEach(id => { if ($(id).open) $(id).close(); });
  state = createInitialState();
  actionLocked = false;
  addLog("国家经济委员会成立。你有 6 个月完成战前准备。", 1);
  render();
}

function bindStaticEvents() {
  // 结束回合按钮是固定 DOM 节点，只在初始化时绑定一次。
  // 若在 renderActions 中重复绑定，渲染数次后一次点击会连续结算多个回合。
  $("endTurnButton").addEventListener("click", () => settleTurn(END_TURN_DEFINITION.id));
  $("rulesButton").addEventListener("click", () => $("rulesDialog").showModal());
  $("rulesClose").addEventListener("click", () => $("rulesDialog").close());
  $("rulesDone").addEventListener("click", () => $("rulesDialog").close());
  $("messageClose").addEventListener("click", () => $("messageDialog").close());
  $("restartButton").addEventListener("click", restartGame);
  ["rulesDialog","messageDialog"].forEach(id => {
    $(id).addEventListener("click", event => { if (event.target === $(id)) $(id).close(); });
  });
}

document.addEventListener("DOMContentLoaded", () => {
  const dashboard = document.querySelector(".dashboard");
  dashboard.insertBefore($("actions"), dashboard.firstElementChild);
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
  getState: () => JSON.parse(JSON.stringify(state))
});
