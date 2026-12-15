#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs';
import {
  stripCssComments,
  stripJsComments,
  extractInlineBlocks,
  makeIssue,
  printGateResult,
  resolveDistHtml
} from '../lib/common.mjs';

let acorn;
try {
  acorn = await import('acorn');
} catch (e) {
  console.error('[环境未就绪] 缺少必需依赖 "acorn"（G2 Chromium 94 语法/API 扫描引擎）。');
  console.error('请先在仓库根目录执行安装命令：\n  npm install\n（也可运行 npm run doctor 检查全部环境依赖）');
  process.exit(2);
}

// Chromium 94（学习机 WebView 确认最低内核）运行期缺失的高版本 API 黑名单（Cr97–Cr123+）
const BANNED_STATIC_METHODS = {
  Object: ['groupBy'], // Cr117+
  Map: ['groupBy'], // Cr117+
  Promise: ['withResolvers'], // Cr119+
  AbortSignal: ['timeout', 'any'] // Cr103+ / Cr116+
};

const BANNED_INSTANCE_METHODS = new Set([
  'findLast', // Cr97+
  'findLastIndex', // Cr97+
  'toSorted', // Cr110+
  'toReversed', // Cr110+
  'toSpliced', // Cr110+
  'with', // Array.prototype.with Cr110+
  'checkVisibility', // Cr105+
  'showPopover', // Cr114+
  'hidePopover', // Cr114+
  'togglePopover', // Cr114+
  'union', // Set methods Cr122+
  'intersection',
  'difference',
  'symmetricDifference',
  'isSubsetOf',
  'isSupersetOf',
  'isDisjointFrom'
]);

const BANNED_GLOBALS = new Set([
  'structuredClone' // Cr98+
]);

// 10 项 Chromium 94 静默失效的高版本 CSS 特性黑名单（Cr99–Cr123+）
const CSS_94_RULES = [
  { id: 'CSS_HAS', re: /:has\s*\(/i, msg: 'Chromium 94 不支持 :has() 选择器（Cr105+）', fix: '改用 JS 切 class 或显式父子选择器' },
  { id: 'CSS_DVH', re: /\b\d+(?:\.\d+)?(?:dvh|svh|lvh|dvw|svw|lvw)\b/i, msg: 'Chromium 94 不支持 dvh/svh/lvh 单位（Cr108+）', fix: '改用 100% 或 vh/vw' },
  { id: 'CSS_COLOR_MIX', re: /\bcolor-mix\s*\(/i, msg: 'Chromium 94 不支持 color-mix()（Cr111+）', fix: '改用 rgba() 或静态 :root 色值变量' },
  { id: 'CSS_COLOR_MODERN', re: /\b(?:oklch|oklab|lch|lab|light-dark)\s*\(/i, msg: 'Chromium 94 不支持 oklch/oklab/light-dark()（Cr111+/Cr123+）', fix: '改用 hex 或 rgba() 色值' },
  { id: 'CSS_CONTAINER', re: /@container\b|(?:^|[;{\s])container-(?:type|name)\s*:|\b\d+(?:\.\d+)?cq[whib]\b/i, msg: 'Chromium 94 不支持 CSS Container Queries（Cr105+）', fix: '改用 @media 或 JS 视口回调' },
  { id: 'CSS_LAYER', re: /@layer\b/i, msg: 'Chromium 94 不支持 @layer 级联层（Cr99+）', fix: '直接按样式顺序控制优先级' },
  { id: 'CSS_SUBGRID', re: /\bsubgrid\b/i, msg: 'Chromium 94 不支持 CSS subgrid（Cr117+）', fix: '改用显式 Grid 轨道或 Flexbox' },
  { id: 'CSS_NESTING', re: /(?:^|[;{\s])&(?:\s|[:.#\[>~+])/m, msg: 'Chromium 94 不支持原生 CSS 嵌套 & 语法（Cr112+/Cr120+）', fix: '展开为扁平标准 CSS 选择器' },
  { id: 'CSS_TEXT_WRAP', re: /\btext-wrap\s*:\s*(?:balance|pretty)\b/i, msg: 'Chromium 94 不支持 text-wrap: balance/pretty（Cr114+）', fix: '改用常规换行或手动控制宽度' },
  { id: 'CSS_SCOPE_POPOVER', re: /@scope\b|:popover-open\b/i, msg: 'Chromium 94 不支持 @scope / :popover-open（Cr114+/Cr118+）', fix: '使用显式类名控制作用域与弹窗状态' }
];

function walkAst(node, visitor, parent) {
  if (!node || typeof node !== 'object') return;
  visitor(node, parent);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item.type === 'string') walkAst(item, visitor, node);
      }
    } else if (val && typeof val.type === 'string') {
      walkAst(val, visitor, node);
    }
  }
}

export function runG2(htmlPath) {
  const issues = [];
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G2-Chromium94产物直扫',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G2_NO_HTML', 'G2', 'html', `文件不存在: ${htmlPath}`, '先执行 build.mjs')]
    };
  }

  const rawHtml = readFileSync(htmlPath, 'utf8');
  const blocks = extractInlineBlocks(rawHtml);

  // 1. CSS 94 产物直扫（覆盖壳 + 舞台全部 <style>）
  let allCleanCss = '';
  for (const s of blocks.styles) {
    const cleanCss = stripCssComments(s.content);
    allCleanCss += '\n' + cleanCss;
    const lines = cleanCss.split('\n');
    for (const rule of CSS_94_RULES) {
      for (let i = 0; i < lines.length; i++) {
        if (rule.re.test(lines[i])) {
          issues.push(makeIssue(
            rule.id,
            'G2-CSS94',
            `${s.id}:L${s.startLine + i}`,
            `${rule.msg}（片段: ${lines[i].trim().slice(0, 80)}）`,
            rule.fix
          ));
          break; // 同块同规则报首个精准行号避免刷屏
        }
      }
    }
  }

  // 2. 平板去网页感守卫校验（CSS 五件 + JS 拦截三件）
  const requiredGuardCss = [
    ['-webkit-tap-highlight-color', /-webkit-tap-highlight-color\s*:\s*transparent/i],
    ['user-select:none', /user-select\s*:\s*none/i],
    ['-webkit-touch-callout', /-webkit-touch-callout\s*:\s*none/i],
    ['overscroll-behavior', /overscroll-behavior\s*:\s*none/i],
    ['touch-action', /touch-action\s*:/i]
  ];
  for (const [name, re] of requiredGuardCss) {
    if (!re.test(allCleanCss)) {
      issues.push(makeIssue('G2_TABLET_CSS', 'G2-GUARD', 'styles', `缺少平板去网页感 CSS 守卫: ${name}`, '保留 template/styles/tablet-guard.css'));
    }
  }

  // 3. JS 产物直扫（acorn ES2021 解析 + AST 高版本 API 黑名单 + 触屏拖拽与动态样式封堵）
  let allCleanJs = '';
  let hasDragUsage = false;
  for (const sc of blocks.scripts) {
    const cleanJs = stripJsComments(sc.content);
    allCleanJs += '\n' + cleanJs;

    // 3a. 禁止 HTML5 DnD（安卓 WebView 触屏不可用）
    if (/\bdataTransfer\b|draggable\s*=\s*\\?["']true\\?["']|\.draggable\s*=\s*true|setAttribute\s*\(\s*['"]draggable['"]/i.test(cleanJs)) {
      issues.push(makeIssue('G2_HTML5_DND', 'G2-TOUCH', sc.id, '禁止使用 HTML5 拖放 API（安卓平板触屏不可靠）', '使用 ShellAPI.registerDraggable'));
    }

    // 3b. 禁止舞台代码动态注入 <style> 绕过 CSS94 扫描
    if (sc.id === 'tx-stage-script' && /createElement\s*\(\s*['"]style['"]\s*\)/i.test(cleanJs)) {
      issues.push(makeIssue('G2_DYNAMIC_STYLE', 'G2-CSS94', sc.id, '舞台脚本禁止动态创建 <style> 标签绕过静态扫描', '将样式统一写入 stage.css'));
    }

    if (/registerDraggable|touchstart|pointerdown/.test(cleanJs)) {
      hasDragUsage = true;
    }

    // 3c. Acorn ES2022 经典脚本严格解析（精准匹配 Chromium 94：放行 async/await、{...obj}、?.、??、类字段，拦死 ES2024 RegExp /v、顶层 await 等超前语法）
    let ast;
    try {
      ast = acorn.parse(sc.content, { ecmaVersion: 2022, sourceType: 'script', locations: true });
    } catch (err) {
      const absLine = sc.startLine + ((err.loc && err.loc.line) ? err.loc.line - 1 : 0);
      issues.push(makeIssue(
        'G2_JS_SYNTAX',
        'G2-JS94',
        `${sc.id}:L${absLine}`,
        `JS 语法超出 Chromium 94 / ES2022 经典脚本基线（会导致学习机解析白屏）: ${err.message}`,
        '改写为 Chromium 94 兼容语法（如避免 RegExp /v 标志、顶层 await / ESM import）'
      ));
      continue;
    }

    // 3d. AST 运行时高版本 API 黑名单扫描（不误伤字符串与注释）
    const reportedInBlock = new Set();
    walkAst(ast, (node, parent) => {
      const line = node.loc ? sc.startLine + node.loc.start.line - 1 : sc.startLine;

      // 禁止 .inert 赋值（Cr102+）
      if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' &&
          !node.left.computed && node.left.property.name === 'inert') {
        const key = 'inert';
        if (!reportedInBlock.has(key)) {
          reportedInBlock.add(key);
          issues.push(makeIssue('G2_API_INERT', 'G2-JS94', `${sc.id}:L${line}`, 'Chromium 94 不支持 element.inert（Cr102+）', '改用 aria-hidden + 焦点陷阱'));
        }
      }

      // 禁止高版本全局 API
      if (node.type === 'Identifier' && BANNED_GLOBALS.has(node.name)) {
        const isPropKey = parent && (
          (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) ||
          (parent.type === 'Property' && parent.key === node && !parent.computed)
        );
        if (!isPropKey && !reportedInBlock.has(node.name)) {
          reportedInBlock.add(node.name);
          issues.push(makeIssue('G2_API_GLOBAL', 'G2-JS94', `${sc.id}:L${line}`, `Chromium 94 不支持全局 API: ${node.name}`, '改用 JSON 深拷贝或 Cr94 兼容写法'));
        }
      }

      // 禁止高版本静态/实例方法调用
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed) {
        const obj = node.callee.object;
        const prop = node.callee.property.name;

        if (obj.type === 'Identifier' && BANNED_STATIC_METHODS[obj.name] && BANNED_STATIC_METHODS[obj.name].indexOf(prop) !== -1) {
          const key = `${obj.name}.${prop}`;
          if (!reportedInBlock.has(key)) {
            reportedInBlock.add(key);
            issues.push(makeIssue('G2_API_STATIC', 'G2-JS94', `${sc.id}:L${line}`, `Chromium 94 不支持 ${key}()`, '使用 ES2021 兼容实现替代'));
          }
        }

        if (BANNED_INSTANCE_METHODS.has(prop)) {
          const key = `.${prop}`;
          if (!reportedInBlock.has(key)) {
            reportedInBlock.add(key);
            issues.push(makeIssue('G2_API_METHOD', 'G2-JS94', `${sc.id}:L${line}`, `Chromium 94 不支持 .${prop}()`, '改用 slice().sort() / 逆向循环 / 标准 DOM 方法等 Cr94 写法'));
          }
        }
      }
    });
  }

  // 检查平板 JS 三件拦截
  for (const evt of ['contextmenu', 'dragstart', 'gesturestart']) {
    if (!new RegExp(`['"]${evt}['"]`).test(allCleanJs)) {
      issues.push(makeIssue('G2_TABLET_JS', 'G2-GUARD', 'scripts', `缺少平板事件防误触拦截: ${evt}`, '保留 tx-shell.js 平板守卫'));
    }
  }

  if (hasDragUsage && !/touch-action\s*:\s*none|touchAction\s*=\s*['"]none['"]/.test(allCleanCss + '\n' + allCleanJs)) {
    issues.push(makeIssue('G2_TOUCH_ACTION', 'G2-TOUCH', 'styles/scripts', '存在拖拽/触控交互但未设置 touch-action: none', '为可拖拽元素设置 touch-action: none'));
  }

  return {
    gate: 'G2-Chromium94产物直扫',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? 'JS(ES2022/Cr94)、CSS94(10项高版本拦截)与平板触控守卫全部通过' : `发现 ${issues.length} 项 Chromium 94 内核/触控基线风险`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g2-cr94-baseline.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g2-cr94-baseline.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = runG2(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : 1);
}
