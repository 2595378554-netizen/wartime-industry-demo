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

for (const file of ['index.html','styles.css','game.js','README.md','DESIGN.md']) {
  if (!fs.existsSync(path.join(root, file))) throw new Error(`缺少文件: ${file}`);
}
if (/https?:\/\//i.test(html + css + js)) throw new Error('运行文件不应依赖外部网络资源');
if (!/grid-template-columns:\s*repeat\(3/.test(css)) throw new Error('行动区缺少桌面三列布局');
if (!/@media \(max-width: 760px\)/.test(css) || !/@media \(max-width: 430px\)/.test(css)) throw new Error('缺少窄窗口响应式断点');
if (!/<svg[^>]+trendChart/.test(html)) throw new Error('缺少内置 SVG 趋势图');
if ((js.match(/id: "(?:buildCivilian|buildMilitary|convertFactories|raiseMobilization|lowerMobilization|warBonds|rationing|occupation|recovery)"/g) || []).length !== 9) throw new Error('行动定义不完整');

console.log(JSON.stringify({
  staticChecks: 'PASS',
  htmlIds: ids.length,
  jsElementReferences: new Set(referencedIds).size,
  externalRuntimeResources: 0,
  responsiveBreakpoints: [1180,760,430],
  requiredFiles: 5
}));
