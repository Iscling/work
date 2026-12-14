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

// Chromium 95+ 运行期高危静态方法黑名单（Cr94 不支持）
const BANNED_STATIC_METHODS = {
  Object: ['groupBy'],     // Cr117+
  Map: ['groupBy'],        // Cr117+
  Promise: ['withResolvers'] // Cr119+
};

// Chromium 95+ 实例方法黑名单（Cr97–114+）
const BANNED_INSTANCE_METHODS = new Set([
  'toSorted',       // Cr110+
  'toReversed',     // Cr110+
  'toSpliced',      // Cr110+
  'findLast',       // Cr97+
  'findLastIndex',  // Cr97+
  'showPopover',    // Cr114+
  'hidePopover',    // Cr114+
  'togglePopover'   // Cr114+
]);

// Chromium 95+ 全局构造器/函数黑名单（Cr98–111+）
const BANNED_GLOBALS = new Set([
  'structuredClone', // Cr98+
  'Navigation',      // Cr102+
  'ViewTransition'   // Cr111+
]);

// Chromium 95+ 静默失效 CSS 特性黑名单（Cr99–114+）
// 注：display:grid、gap、clamp()、inset、aspect-ratio、backdrop-filter、position:sticky、
// :is/:where/:focus-visible、8位 hex、逻辑边距属性在 Chromium 94 中均已完整可用。
const CSS_95_RULES = [
  { id: 'CSS_HAS', re: /:has\s*\(/i, msg: 'Chromium 94 不支持 :has() 关系伪类（Cr105+）', fix: '改用 JS 切换状态类名或显式后代选择器' },
  { id: 'CSS_DVH', re: /\b\d+(?:\.\d+)?(?:dvh|svh|lvh|dvw|svw|lvw)\b/i, msg: 'Chromium 94 不支持 dvh/svh/lvh/dvw/svw/lvw 动态视口单位（Cr108+）', fix: '改用 100% / vh / vw' },
  { id: 'CSS_COLOR_MIX', re: /\bcolor-mix\s*\(/i, msg: 'Chromium 94 不支持 color-mix() 色彩混合函数（Cr111+）', fix: '改用静态 rgba() 或 CSS 变量色值' },
  { id: 'CSS_CONTAINER', re: /@container\b|\bcontainer-type\s*:/i, msg: 'Chromium 94 不支持 CSS 容器查询 @container / container-type（Cr105+）', fix: '改用 @media 或 ResizeObserver 切换类名' },
  { id: 'CSS_AT_LAYER', re: /@layer\b/i, msg: 'Chromium 94 不支持 @layer 级联层（Cr99+）', fix: '移除 @layer，使用普通选择器权重组织样式' },
  { id: 'CSS_TEXT_WRAP_BALANCE', re: /text-wrap\s*:\s*(?:balance|pretty)\b/i, msg: 'Chromium 94 不支持 text-wrap: balance/pretty（Cr114+）', fix: '移除 text-wrap: balance/pretty，使用标准换行控制' }
];

/**
 * 剥离单行 CSS 中的引号字符串与 url(...) 内容，避免 & 字符在文案/URL 中造成 CSS Nesting 误报
 */
function stripCssStringsAndUrls(line) {
  return line
    .replace(/url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)/gi, 'url()')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

function hasCssNestingSelector(line) {
  const scrubbed = stripCssStringsAndUrls(line);
  if (/^\s*@/.test(scrubbed)) return false;
  return /(?:^|[;{])\s*&(?:[\s.:#\[>+~{]|$)/.test(scrubbed);
}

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

  // 1. CSS Cr95+ 产物直扫（覆盖壳 + 舞台全部 <style>）
  let allCleanCss = '';
  for (const s of blocks.styles) {
    const cleanCss = stripCssComments(s.content);
    allCleanCss += '\n' + cleanCss;
    const lines = cleanCss.split('\n');

    for (const rule of CSS_95_RULES) {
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

    // CSS Nesting (& 选择器，Cr112+)
    for (let i = 0; i < lines.length; i++) {
      if (hasCssNestingSelector(lines[i])) {
        issues.push(makeIssue(
          'CSS_NESTING',
          'G2-CSS94',
          `${s.id}:L${s.startLine + i}`,
          `Chromium 94 不支持原生 CSS Nesting 嵌套选择器 &（Cr112+）（片段: ${lines[i].trim().slice(0, 80)}）`,
          '展开为标准扁平 CSS 选择器'
        ));
        break;
      }
    }
  }

  // 2. 平板去网页感守卫校验（CSS 五件）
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

  // 3. JS 产物直扫（acorn ES2021 解析 + AST Cr95+ API 黑名单 + 触屏拖拽与动态样式封堵）
  let allCleanJs = '';
  let hasDragUsage = false;
  for (const sc of blocks.scripts) {
    const cleanJs = stripJsComments(sc.content);
    allCleanJs += '\n' + cleanJs;

    // 3a. 禁止 HTML5 DnD（触屏全灭）
    if (/\bdataTransfer\b|draggable\s*=\s*\\?["']true\\?["']|\.draggable\s*=\s*true|setAttribute\s*\(\s*['"]draggable['"]/i.test(cleanJs)) {
      issues.push(makeIssue('G2_HTML5_DND', 'G2-TOUCH', sc.id, '禁止使用 HTML5 拖放 API（安卓平板全平台不派发）', '使用 ShellAPI.registerDraggable 或 Pointer/Touch 拖拽'));
    }

    // 3b. 禁止舞台代码动态注入 <style> 绕过 CSS 扫描
    if (sc.id === 'tx-stage-script' && /createElement\s*\(\s*['"]style['"]\s*\)/i.test(cleanJs)) {
      issues.push(makeIssue('G2_DYNAMIC_STYLE', 'G2-CSS94', sc.id, '舞台脚本禁止动态创建 <style> 标签绕过静态扫描', '将样式统一写入 stage.css'));
    }

    if (/registerDraggable|touchstart|pointerdown/.test(cleanJs)) {
      hasDragUsage = true;
    }

    // 3c. Acorn ES2021 严格解析（允许 ?. / ?? / async/await / {...obj}，拦截 ES2022+ 语法）
    let ast;
    try {
      ast = acorn.parse(sc.content, { ecmaVersion: 2021, sourceType: 'script', locations: true });
    } catch (err) {
      const absLine = sc.startLine + ((err.loc && err.loc.line) ? err.loc.line - 1 : 0);
      issues.push(makeIssue(
        'G2_JS_SYNTAX',
        'G2-JS94',
        `${sc.id}:L${absLine}`,
        `JS 语法超出 Chromium 94 / ES2021 基线（会导致解析期整页白屏）: ${err.message}`,
        '改写为 ES2021 兼容语法（禁止 ES2022+ 类静态块、私有字段或 ES Module 语法）'
      ));
      continue;
    }

    // 3d. AST 运行时 Cr95+ API 黑名单扫描（不误伤字符串与注释）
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

      // 禁止 Cr95+ 全局构造器/函数
      if (node.type === 'Identifier' && BANNED_GLOBALS.has(node.name)) {
        const isPropKey = parent && (
          (parent.type === 'MemberExpression' && parent.property === node && !parent.computed) ||
          (parent.type === 'Property' && parent.key === node && !parent.computed)
        );
        if (!isPropKey && !reportedInBlock.has(node.name)) {
          reportedInBlock.add(node.name);
          issues.push(makeIssue('G2_API_GLOBAL', 'G2-JS94', `${sc.id}:L${line}`, `Chromium 94 不支持全局 API: ${node.name}`, '使用 Cr94 兼容方案替代（如手写深拷贝替代 structuredClone）'));
        }
      }

      // 禁止 Cr95+ 静态/实例方法调用
      if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' && !node.callee.computed) {
        const obj = node.callee.object;
        const prop = node.callee.property.name;

        if (obj.type === 'Identifier' && BANNED_STATIC_METHODS[obj.name] && BANNED_STATIC_METHODS[obj.name].indexOf(prop) !== -1) {
          const key = `${obj.name}.${prop}`;
          if (!reportedInBlock.has(key)) {
            reportedInBlock.add(key);
            issues.push(makeIssue('G2_API_STATIC', 'G2-JS94', `${sc.id}:L${line}`, `Chromium 94 不支持 ${key}()`, '改用常规循环 / Promise 构造器替代'));
          }
        }

        if (BANNED_INSTANCE_METHODS.has(prop)) {
          const key = `.${prop}`;
          if (!reportedInBlock.has(key)) {
            reportedInBlock.add(key);
            issues.push(makeIssue('G2_API_METHOD', 'G2-JS94', `${sc.id}:L${line}`, `Chromium 94 不支持 .${prop}()`, '改用 slice().sort() / 倒序遍历 / 自定义浮层等 Cr94 兼容写法'));
          }
        }
      }
    });
  }

  // 4. 检查平板 JS 三件拦截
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
    summary: issues.length === 0 ? 'JS(ES2021/Cr95+AST黑名单)、CSS94(7项Cr95+禁区)与平板触控守卫全部通过' : `发现 ${issues.length} 项内核/触控基线风险`,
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
