"use strict";

// 所有首轮数值集中于此；修改后重开游戏即可生效。
const CONFIG = Object.freeze({
  totalTurns: 24,
  warStartTurn: 7,
  politicalGain: 12,
  equipmentTarget: 5200,
  initial: Object.freeze({
    civilianFactories: 35,
    militaryFactories: 20,
    dockyards: 6,
    pressure: 10,
    stability: 75,
    politicalPoints: 120,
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
    Object.freeze({ min: 0.80, multiplier: 1.00, pressure: 0, label: "充分支撑" }),
    Object.freeze({ min: 0.60, multiplier: 0.95, pressure: 0.5, label: "轻度紧张" }),
    Object.freeze({ min: 0.40, multiplier: 0.90, pressure: 1, label: "支撑不足" }),
    Object.freeze({ min: 0, multiplier: 0.80, pressure: 2, label: "严重失衡" })
  ]),
  pressureTiers: Object.freeze([
    Object.freeze({ min: 75, multiplier: 0.80, stabilityLoss: 2, label: "崩溃边缘" }),
    Object.freeze({ min: 50, multiplier: 0.90, stabilityLoss: 0, label: "高压运转" }),
    Object.freeze({ min: 25, multiplier: 1.00, stabilityLoss: 0, label: "压力累积" }),
    Object.freeze({ min: 0, multiplier: 1.00, stabilityLoss: 0, label: "运转稳定" })
  ]),
  longWar: Object.freeze({ thresholdMonths: 13, monthlyPressure: 0.5 }),
  actions: Object.freeze({
    buildCivilian: Object.freeze({ cost: 30, civilianGain: 3 }),
    buildMilitary: Object.freeze({ cost: 30, militaryGain: 3, pressure: 2 }),
    convertFactories: Object.freeze({ cost: 20, civilianCost: 2, militaryGain: 3, pressure: 4 }),
    raiseMobilization: Object.freeze({ cost: 40 }),
    lowerMobilization: Object.freeze({ pressure: -8, stability: 2 }),
    warBonds: Object.freeze({ cost: 10, immediatePressure: -8, maturityTurns: 6, maturityPressure: 14, maxActive: 2 }),
    rationing: Object.freeze({ cost: 20, pressure: -6, stability: -5, cooldownTurns: 4 }),
    occupation: Object.freeze({ cost: 25, pressure: -10, stability: -4, cooldownTurns: 5 }),
    recovery: Object.freeze({ pressure: -4, stability: 3 })
  })
});

const ACTION_DEFINITIONS = Object.freeze([
  { id: "buildCivilian", title: "建设民用工业", cost: "30 政治点", effect: "民用工厂 +3", risk: "长期改善军工支撑能力。" },
  { id: "buildMilitary", title: "扩建军事工业", cost: "30 政治点", effect: "军用工厂 +3，压力立即 +2", risk: "快速增产，但提高工业负载。" },
  { id: "convertFactories", title: "民用工厂转军工", cost: "20 政治点", effect: "民工 -2，军工 +3，压力 +4", risk: "短期扩张会削弱支撑率。" },
  { id: "raiseMobilization", title: "提高动员等级", cost: "40 政治点", effect: "动员提高一级", risk: "产量更高，持续压力也更大。" },
  { id: "lowerMobilization", title: "降低动员等级", cost: "无消耗", effect: "压力 -8，稳定度 +2", risk: "缓解社会负担，但降低产量。" },
  { id: "warBonds", title: "发行战争债券", cost: "10 政治点", effect: "当前压力 -8；6 个月后 +14", risk: "最多同时存在两笔未到期债券。" },
  { id: "rationing", title: "配给与强制储蓄", cost: "20 政治点", effect: "压力 -6，稳定度 -5", risk: "冷却 4 回合；以民众承受力换取空间。" },
  { id: "occupation", title: "开发占领区", cost: "25 政治点", effect: "压力 -10，稳定度 -4", risk: "冷却 5 回合；破坏占领区并提高治理风险。" },
  { id: "recovery", title: "经济恢复", cost: "无消耗", effect: "压力 -4，稳定度 +3", risk: "仅和平经济或局部动员可用。" }
]);

let state;
let actionLocked = false;

const $ = id => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const formatNumber = value => Math.round(value).toLocaleString("zh-CN");
const formatDecimal = value => Number(value.toFixed(1)).toString();

function createInitialState() {
  const counts = {};
  ACTION_DEFINITIONS.forEach(action => { counts[action.id] = 0; });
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
    cooldownReadyTurn: { rationing: 1, occupation: CONFIG.warStartTurn },
    history: [],
    logs: [],
    actionCounts: counts,
    highestPressure: CONFIG.initial.pressure,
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
function calculateMonthlyProduction(source = state) {
  const mobilization = CONFIG.mobilizationLevels[source.mobilizationIndex];
  const support = getSupportTier(calculateSupportRatio(source));
  const pressureTier = getPressureTier(source.pressure);
  return Math.max(0, Math.round(
    source.militaryFactories * CONFIG.productionPerMilitaryFactory *
    mobilization.productionMultiplier * support.multiplier * pressureTier.multiplier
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
  return {
    mobilization: mobilization.monthlyPressure,
    support: support.pressure,
    longWar,
    bonds: bondPressure,
    total: mobilization.monthlyPressure + support.pressure + longWar + bondPressure
  };
}

function getActionAvailability(actionId, source = state) {
  if (source.gameOver) return { enabled: false, reason: "战役已经结束" };
  const war = source.turn >= CONFIG.warStartTurn;
  const pp = source.politicalPoints;
  const A = CONFIG.actions;
  const insufficient = cost => ({ enabled: false, reason: `政治点不足（需要 ${cost}）` });
  switch (actionId) {
    case "buildCivilian": return pp < A.buildCivilian.cost ? insufficient(A.buildCivilian.cost) : { enabled: true, reason: "可执行" };
    case "buildMilitary": return pp < A.buildMilitary.cost ? insufficient(A.buildMilitary.cost) : { enabled: true, reason: "可执行" };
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
      if (source.bonds.length >= A.warBonds.maxActive) return { enabled: false, reason: "已有两笔债券未到期" };
      return pp < A.warBonds.cost ? insufficient(A.warBonds.cost) : { enabled: true, reason: "可执行" };
    case "rationing": {
      const remaining = source.cooldownReadyTurn.rationing - source.turn;
      if (remaining > 0) return { enabled: false, reason: `冷却中：${remaining} 个月` };
      return pp < A.rationing.cost ? insufficient(A.rationing.cost) : { enabled: true, reason: "可执行" };
    }
    case "occupation": {
      if (!war) return { enabled: false, reason: "第 7 月战争爆发后解锁" };
      const remaining = source.cooldownReadyTurn.occupation - source.turn;
      if (remaining > 0) return { enabled: false, reason: `冷却中：${remaining} 个月` };
      return pp < A.occupation.cost ? insufficient(A.occupation.cost) : { enabled: true, reason: "可执行" };
    }
    case "recovery":
      return source.mobilizationIndex <= 1 ? { enabled: true, reason: "可执行" } : { enabled: false, reason: "高动员状态下无法恢复" };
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
      state.civilianFactories += A.buildCivilian.civilianGain;
      detail = `建设完成，民用工厂增至 ${state.civilianFactories}。`;
      break;
    case "buildMilitary":
      state.politicalPoints -= A.buildMilitary.cost;
      state.militaryFactories += A.buildMilitary.militaryGain;
      changePressure(A.buildMilitary.pressure);
      detail = `军工扩建至 ${state.militaryFactories}，即时压力 +${A.buildMilitary.pressure}。`;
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
      detail = `动员降至${CONFIG.mobilizationLevels[state.mobilizationIndex].name}，压力 -8，稳定度 +2。`;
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
      detail = "实施配给：压力 -6，稳定度 -5；此后完整冷却 4 个月。";
      break;
    case "occupation":
      state.politicalPoints -= A.occupation.cost;
      changePressure(A.occupation.pressure);
      changeStability(A.occupation.stability);
      state.cooldownReadyTurn.occupation = state.turn + A.occupation.cooldownTurns + 1;
      detail = "开发占领区：压力 -10，稳定度 -4；治理风险正在累积。";
      break;
    case "recovery":
      changePressure(A.recovery.pressure);
      changeStability(A.recovery.stability);
      detail = "实施经济恢复：压力 -4，稳定度 +3。";
      break;
  }
  state.politicalPoints = Math.max(0, state.politicalPoints);
  state.civilianFactories = Math.max(0, state.civilianFactories);
  state.militaryFactories = Math.max(0, state.militaryFactories);
  state.actionCounts[actionId] += 1;
  addLog(`命令：${ACTION_DEFINITIONS.find(a => a.id === actionId).title}。${detail}`);
  return detail;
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
    state.gameOver = true;
    state.result = immediateCollapse;
    render();
    showResult(immediateCollapse);
    return;
  }

  const production = calculateMonthlyProduction();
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
    if (state.equipment >= CONFIG.equipmentTarget) return { victory: true, reason: "装备目标按期完成，经济体系维持运转。" };
    return { victory: false, reason: `第 24 月结束时装备缺口为 ${formatNumber(CONFIG.equipmentTarget - state.equipment)}。` };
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
  renderTopStats();
  renderEconomy();
  renderActions();
  renderChart();
  renderLog();
}

function renderTopStats() {
  const phase = getPhase();
  const support = calculateSupportRatio();
  const mob = CONFIG.mobilizationLevels[state.mobilizationIndex];
  const stats = [
    ["回合 / 阶段", `${state.turn} / ${CONFIG.totalTurns}`, phase.name],
    ["民用工厂", state.civilianFactories, ""],
    ["军用工厂", state.militaryFactories, ""],
    ["船坞", state.dockyards, ""],
    ["民用支撑率", `${(support * 100).toFixed(0)}%`, getSupportTier(support).label],
    ["战争经济压力", formatDecimal(state.pressure), getPressureTier(state.pressure).label],
    ["稳定度", formatDecimal(state.stability), ""],
    ["政治点数", formatNumber(state.politicalPoints), `每月 +${CONFIG.politicalGain}`],
    ["累计装备", formatNumber(state.equipment), `目标 ${CONFIG.equipmentTarget}`],
    ["动员等级", mob.name, `产能 ×${mob.productionMultiplier.toFixed(2)}`]
  ];
  $("topStats").innerHTML = stats.map(([label,value,sub], index) => {
    const danger = (index === 5 && state.pressure >= 75) || (index === 6 && state.stability <= 20);
    const warning = (index === 5 && state.pressure >= 50 && state.pressure < 75) || (index === 4 && support < .6);
    return `<div class="stat"><span class="stat-label">${label}${sub ? ` · ${sub}` : ""}</span><strong class="stat-value ${danger ? "danger" : warning ? "warning" : ""}">${value}</strong></div>`;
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
  const production = calculateMonthlyProduction();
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
    ["预计月末压力", signed(pressureDelta.total), pressureDelta.bonds > 0 ? `含债券到期 +${pressureDelta.bonds}` : "不含所选行动即时效果"]
  ].map(([label,value,small]) => `<div class="fact"><span>${label}</span><strong>${value}</strong><small>${small}</small></div>`).join("");
  if (state.bonds.length === 0) {
    $("bondStrip").innerHTML = "债券账册：无未到期战争债券";
  } else {
    $("bondStrip").innerHTML = `债券账册：${state.bonds.map((bond,index) => `<span class="bond-chip">第 ${index + 1} 笔 · ${Math.max(0,bond.maturityTurn - state.turn)} 个月后到期</span>`).join("")}`;
  }
}

function renderActions() {
  $("turnDirective").textContent = state.gameOver ? "战役已结束" : `第 ${state.turn} 月命令待下达`;
  $("actionGrid").innerHTML = ACTION_DEFINITIONS.map((action,index) => {
    const availability = getActionAvailability(action.id);
    const disabled = !availability.enabled || actionLocked;
    return `<button class="action-card" type="button" data-action="${action.id}" ${disabled ? "disabled" : ""} aria-describedby="status-${action.id}">
      <span class="action-number">0${index + 1}</span>
      <span class="action-title">${action.title}</span>
      <span class="action-cost">消耗：${action.cost}</span>
      <span class="action-effect">${action.effect}<br>${action.risk}</span>
      <span id="status-${action.id}" class="action-status">${actionLocked && availability.enabled ? "正在结算…" : availability.reason}</span>
    </button>`;
  }).join("");
  $("actionGrid").querySelectorAll("[data-action]").forEach(button => {
    button.addEventListener("click", () => settleTurn(button.dataset.action), { once: true });
  });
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
  const targetScore = state.equipment >= CONFIG.equipmentTarget ? 40 : Math.max(0, 40 * state.equipment / CONFIG.equipmentTarget);
  const stabilityScore = state.stability / 5;
  const pressureScore = (100 - state.pressure) / 5;
  const overproductionScore = Math.min(10, Math.max(0, state.equipment - CONFIG.equipmentTarget) / 100);
  const politicalScore = Math.min(10, state.politicalPoints / 20);
  return clamp(Math.round(targetScore + stabilityScore + pressureScore + overproductionScore + politicalScore), 0, 100);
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
  dialog.className = `modal result-modal ${result.victory ? "victory" : "defeat"}`;
  $("resultKicker").textContent = result.victory ? "CAMPAIGN VICTORY" : "SYSTEM COLLAPSE";
  $("resultTitle").textContent = result.victory ? "动员目标完成" : "国家动员失败";
  $("resultReason").textContent = result.reason;
  const stats = [
    ["最终装备", formatNumber(state.equipment)],
    ["最终压力", formatDecimal(state.pressure)],
    ["最终稳定度", formatDecimal(state.stability)],
    ["最高压力", formatDecimal(state.highestPressure)],
    ["综合评分", `${score} · ${scoreGrade(score)}`]
  ];
  $("resultStats").innerHTML = stats.map(([label,value]) => `<div class="result-stat"><span>${label}</span><strong>${value}</strong></div>`).join("");
  const actionSummary = ACTION_DEFINITIONS.map(action => `${action.title}×${state.actionCounts[action.id]}`).join("、");
  $("resultAnalysis").innerHTML = `<p><strong>主要发展路线：</strong>${route}</p><p><strong>行动统计：</strong>${actionSummary}</p>`;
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
