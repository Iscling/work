#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs';
import * as acorn from 'acorn';
import {
  stripCssComments,
  stripJsComments,
  extractInlineBlocks,
  makeIssue,
  printGateResult,
  resolveDistHtml
} from '../lib/common.mjs';

// 18 项 Chromium 53 / Android WebView 55 运行期高危 API 黑名单
const BANNED_STATIC_METHODS = {
  Object: ['values', 'entries', 'fromEntries', 'hasOwn'],
  Promise: ['allSettled', 'any']
};

const BANNED_INSTANCE_METHODS = new Set([
  'append',
  'prepend',
  'replaceChildren',
  'flat',
  'flatMap',
  'at',
  'padStart',
  'padEnd',
  'matchAll',
  'finally',
  'animate',
  'getAnimations'
]);

const BANNED_GLOBALS = new Set([
  'ResizeObserver',
  'AbortController',
  'DOMRect',
  'globalThis',
  'visualViewport'
]);

// 13 项 Chromium 53 静默失效 CSS 特性黑名单
const CSS_53_RULES = [
  { id: 'CSS_GRID', re: /\bdisplay\s*:\s*(?:inline-)?grid\b/i, msg: 'Chromium 53 不支持 CSS Grid（Cr57+）', fix: '改用 Flexbox' },
  { id: 'CSS_GAP', re: /(?:^|[;{\s])(?:row-|column-)?gap\s*:/i, msg: 'Chromium 53 不支持 Flex gap（Cr84+）', fix: '改用子元素 margin' },
  { id: 'CSS_CLAMP', re: /\b(?:clamp|min|max)\s*\(/i, msg: 'Chromium 53 不支持 clamp()/min()/max()（Cr79+）', fix: '改用 width + min-width/max-width + @media' },
  { id: 'CSS_STICKY', re: /\bposition\s*:\s*sticky\b/i, msg: 'Chromium 53 不支持 position:sticky（Cr56+）', fix: '改用 flex 列布局 + 独立滚动区' },
  { id: 'CSS_INSET', re: /(?:^|[;{\s])inset(?:-block|-inline)?\s*:/i, msg: 'Chromium 53 不支持 inset 简写（Cr87+）', fix: '改用显式 top/right/bottom/left' },
  { id: 'CSS_ASPECT', re: /(?:^|[;{\s])aspect-ratio\s*:/i, msg: 'Chromium 53 不支持 aspect-ratio（Cr88+）', fix: '改用显式宽高或 padding 比例' },
  { id: 'CSS_BACKDROP', re: /\b(?:-webkit-)?backdrop-filter\s*:/i, msg: 'Chromium 53 不支持 backdrop-filter（Cr76+）', fix: '改用纯 rgba 半透明底色' },
  { id: 'CSS_PSEUDO_NEW', re: /:(?:is|where|has|focus-visible)\b/i, msg: 'Chromium 53 不支持 :is/:where/:has/:focus-visible（Cr86+）', fix: '拆写显式选择器或 body.using-keyboard :focus' },
  { id: 'CSS_DVH', re: /\b\d+(?:\.\d+)?(?:dvh|svh|lvh|dvw)\b/i, msg: 'Chromium 53 不支持 dvh/svh 单位（Cr108+）', fix: '改用 100% 或 vh' },
  { id: 'CSS_HEX8', re: /#[0-9a-fA-F]{8}\b/, msg: 'Chromium 53 不支持 8 位十六进制色值（Cr62+）', fix: '改用 rgba(r,g,b,a)' },
  { id: 'CSS_SPACE_RGB', re: /\brgba?\(\s*\d+\s+\d+\s+\d+/i, msg: 'Chromium 53 不支持空格分隔 rgb() 语法（Cr65+）', fix: '改用逗号分隔 rgba(r, g, b, a)' },
  { id: 'CSS_LOGICAL', re: /(?:^|[;{\s])(?:padding|margin)-(?:inline|block)\b/i, msg: 'Chromium 53 不支持逻辑边距属性（Cr69+）', fix: '改用物理方向 padding/margin' },
  { id: 'CSS_AT_PROPERTY', re: /@property\b|\bcolor-mix\s*\(/i, msg: 'Chromium 53 不支持 @property / color-mix()', fix: '使用静态 :root 变量' }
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
      gate: 'G2-Chromium53产物直扫',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G2_NO_HTML', 'G2', 'html', `文件不存在: ${htmlPath}`, '先执行 build.mjs')]
    };
  }

  const rawHtml = readFileSync(htmlPath, 'utf8');
  const blocks = extractInlineBlocks(rawHtml);

  // 1. CSS 53 产物直扫（覆盖壳 + 舞台全部 <style>）
  let allCleanCss = '';
  for (const s of blocks.styles) {
    const cleanCss = stripCssComments(s.content);
    allCleanCss += '\n' + cleanCss;
    const lines = cleanCss.split('\n');
    for (const rule of CSS_53_RULES) {
      for (let i = 0; i < lines.length; i++) {
        if (rule.re.test(lines[i])) {
          issues.push(makeIssue(
            rule.id,
            'G2-CSS53',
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

  // 3. JS 产物直扫（acorn ES2016 解析 + AST 18 项 API 黑名单 + 触屏拖拽与动态样式封堵）
  let allCleanJs = '';
  let hasDragUsage = false;
  for (const sc of blocks.scripts) {
    const cleanJs = stripJsComments(sc.content);
    allCleanJs += '\n' + cleanJs;

    // 3a. 禁止 HTML5 DnD（触屏全灭）
    if (/\bdataTransfer\b|draggable\s*=\s*\\?["']true\\?["']|\.draggable\s*=\s*true|setAttribute\s*\(\s*['"]draggable['"]/i.test(cleanJs)) {
      issues.push(makeIssue('G2_HTML5_DND', 'G2-TOUCH', sc.id, '禁止使用 HTML5 拖放 API（安卓平板全平台不派发）', '使用 ShellAPI.registerDraggable'));
    }

    // 3b. 禁止舞台代码动态注入 <style> 绕过 CSS53 扫描
    if (sc.id === 'tx-stage-script' && /createElement\s*\(\s*['"]style['"]\s*\)/i.test(cleanJs)) {
      issues.push(makeIssue('G2_DYNAMIC_STYLE', 'G2-CSS53', sc.id, '舞台脚本禁止动态创建 <style> 标签绕过静态扫描', '将样式统一写入 stage.css'));
    }

    // 3c. 舞台代码不得绕过 tx-drag 自写裸 pointerdown（Cr53 无 PointerEvent）
    if (sc.id === 'tx-stage-script' && /['"]pointerdown['"]/.test(cleanJs) && !/['"]touchstart['"]/.test(cleanJs)) {
      issues.push(makeIssue('G2_RAW_POINTER', 'G2-TOUCH', sc.id, '舞台代码直接使用 pointerdown 但无 touchstart 双通道回退', '统一通过 api.registerDraggable 或自行补全 touchstart/touchmove/touchend/touchcancel'));
    }
    if (/registerDraggable|touchstart|pointerdown/.test(cleanJs)) {
      hasDragUsage = true;
    }

    // 3d. Acorn ES2016 严格解析（天然拦死 async/await, {...obj}, ?., ??, class fields）
    let ast;
    try {
      ast = acorn.parse(sc.content, { ecmaVersion: 2016, sourceType: 'script', locations: true });
    } catch (err) {
      const absLine = sc.startLine + ((err.loc && err.loc.line) ? err.loc.line - 1 : 0);
      issues.push(makeIssue(
        'G2_JS_SYNTAX',
        'G2-JS53',
        `${sc.id}:L${absLine}`,
        `JS 语法超出 Chromium 53 / ES2016 基线（会导致老内核解析期整页白屏）: ${err.message}`,
        '改写为 ES2015/ES2016 兼容语法（禁止 ?.、??、async/await、对象展开 {...x}）'
      ));
      continue;
    }

    // 3e. AST 运行时 API 黑名单扫描（不误伤字符串与注释）
    const reportedInBlock = new Set();
    walkAst(ast, (node, parent) => {
      const line = node.loc ? sc.startLine + node.loc.start.line - 1 : sc.startLine;

      // 禁止 .inert 赋值（Cr102+）
      if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' &&
          !node.left.computed && node.left.property.name === 'inert') {
        const key = 'inert';
        if (!reportedInBlock.has(key)) {
          reportedInBlock.add(key);
          issues.push(makeIssue('G2_API_INERT', 'G2-JS53', `${sc.id}:L${line}`, 'Chromium 53 不支持 element.inert（Cr102+）', '改用 aria-hidden + 焦点陷阱'));
        }
      }

      // 禁止全局构造器/对象
      if (node.type === 'Identifier' && BANNED_GLOBALS.has(node.name)) {
        const isPropKey = parent && (
          (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) ||
          (parent.type === 'Property' && parent.key === node && !parent.computed)
        );
        if (!isPropKey && !reportedInBlock.has(node.name)) {
          reportedInBlock.add(node.name);
          issues.push(makeIssue('G2_API_GLOBAL', 'G2-JS53', `${sc.id}:L${line}`, `Chromium 53 不支持全局 API: ${node.name}`, '使用 Cr53 兼容方案替代'));
        }
      }

      // 禁止静态/实例方法调用
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed) {
        const obj = node.callee.object;
        const prop = node.callee.property.name;

        if (obj.type === 'Identifier' && BANNED_STATIC_METHODS[obj.name] && BANNED_STATIC_METHODS[obj.name].indexOf(prop) !== -1) {
          const key = `${obj.name}.${prop}`;
          if (!reportedInBlock.has(key)) {
            reportedInBlock.add(key);
            issues.push(makeIssue('G2_API_STATIC', 'G2-JS53', `${sc.id}:L${line}`, `Chromium 53 不支持 ${key}()`, '改用 Object.keys() / ES2015 循环'));
          }
        }

        if (BANNED_INSTANCE_METHODS.has(prop)) {
          const key = `.${prop}`;
          if (!reportedInBlock.has(key)) {
            reportedInBlock.add(key);
            issues.push(makeIssue('G2_API_METHOD', 'G2-JS53', `${sc.id}:L${line}`, `Chromium 53 不支持 .${prop}()`, '改用 appendChild / index / rAF 等 ES2015 写法'));
          }
        }

        // scrollIntoView({ ... }) 对象参数在 Cr53 会被强转 true
        if (prop === 'scrollIntoView' && node.arguments.length > 0 && node.arguments[0].type === 'ObjectExpression') {
          const key = 'scrollIntoView_obj';
          if (!reportedInBlock.has(key)) {
            reportedInBlock.add(key);
            issues.push(makeIssue('G2_SCROLL_OPTS', 'G2-JS53', `${sc.id}:L${line}`, 'Chromium 53 不支持 scrollIntoView(options对象)', '直接设置容器 scrollTop'));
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
    gate: 'G2-Chromium53产物直扫',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? 'JS(ES2016/AST18项)、CSS53(13项)与平板触控守卫全部通过' : `发现 ${issues.length} 项内核/触控基线风险`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g2-cr53-baseline.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g2-cr53-baseline.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = runG2(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : 1);
}
