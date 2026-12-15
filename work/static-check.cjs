const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');
const js = fs.readFileSync(path.join(root, 'game.js'), 'utf8');

const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
const duplicates = ids.filter((id, index) => ids.indexOf(id) !== index);
if (duplicates.length) throw new Error(`HTML 存在重复 id: ${duplicates.join(', ')}`);

const referencedIds = [...js.matchAll(/\$\("([^"]+)"\)/g)].map(match => match[1]);
const missing = [...new Set(referencedIds)].filter(id => !ids.includes(id));
if (missing.length) throw new Error(`game.js 引用了不存在的元素: ${missing.join(', ')}`);

const requiredFiles = ['index.html','styles.css','game.js','README.md','DESIGN.md'];
for (const file of requiredFiles) {
  if (!fs.existsSync(path.join(root, file))) throw new Error(`缺少文件: ${file}`);
}
if (/https?:\/\//i.test(html + css + js)) throw new Error('运行文件不应依赖外部网络资源');
if (!/\.action-grid\s*\{[^}]*grid-template-columns:\s*repeat\(3/.test(css)) throw new Error('行动区缺少桌面三列布局');
const responsiveBreakpoints = [1440, 1180, 760, 430, 390];
for (const width of responsiveBreakpoints) {
  if (!css.includes('@media (max-width: ' + width + 'px)')) throw new Error('缺少布局断点 ' + width);
}
if (!css.includes('--small: .75rem') || !css.includes('--label: .8125rem')) throw new Error('辅助字号应为 12 或 13px');
if (!/<svg[^>]+trendChart/.test(html)) throw new Error('缺少内置 SVG 趋势图');
const policyBlock = js.match(/const ACTION_DEFINITIONS = Object\.freeze\(\[([\s\S]*?)\]\);/)?.[1] || '';
if ((policyBlock.match(/\{ id:/g) || []).length !== 9) throw new Error('政策卡应为 9 项');
if (!/const END_TURN_DEFINITION[\s\S]*?id: "endTurn"/.test(js)) throw new Error('缺少独立结束回合定义');
for (const id of ['endTurnButton','endTurnPreview','endTurnStatus','undoButton','restartTopButton','simButton',
  'simDialog','simChart','simResults','simMonth','pressureBill','trendTabs','resultUndo']) {
  if (!ids.includes(id)) throw new Error(`缺少交互元素: ${id}`);
}
if ((html.match(/data-metric=/g) || []).length !== 4 || (html.match(/data-view=/g) || []).length !== 2) throw new Error('趋势图视图数量不正确');
const endTurnBindings = (js.match(/\$\("endTurnButton"\)\.addEventListener\("click"/g) || []).length;
if (endTurnBindings !== 1) throw new Error(`结束回合按钮必须且只能绑定一次点击事件，当前为 ${endTurnBindings} 次`);

console.log(JSON.stringify({
  staticChecks: 'PASS',
  htmlIds: ids.length,
  jsElementReferences: new Set(referencedIds).size,
  externalRuntimeResources: 0,
  responsiveBreakpoints,
  endTurnClickBindings: endTurnBindings,
  requiredFiles: requiredFiles.length
}));
