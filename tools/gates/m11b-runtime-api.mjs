/**
 * M11b · 运行时 API 基线门（ES2017+）
 *
 * 为什么存在：这些 API 在 Chromium 53 上**能解析、但运行时不存在**，
 * acorn 解析门（M11a）完全放行，实机报 `TypeError: xxx is not a function`。
 * 必须走 AST 判定——正则会被字符串/注释误伤。
 *
 * 用法：node tools/gates/m11b-runtime-api.mjs <目录|文件> [...]
 * 退出码：0 PASS / 1 FAIL / 2 ENV_NOT_READY
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parse } from 'acorn';
import { collectJsFiles } from '../lib/js-files.mjs';
import { printIssues } from '../lib/report.mjs';

export const RULE_ID = 'M11b';

const ACORN_OPTIONS = {
  ecmaVersion: 2016,
  sourceType: 'script',
  allowHashBang: true,
  locations: true,
};

/** `对象.属性` 精确匹配 */
const MEMBER_RULES = [
  { object: 'Object', property: 'entries', since: 'Chromium 54', fix: '改用 Object.keys() + for 循环' },
  { object: 'Object', property: 'values', since: 'Chromium 54', fix: '改用 Object.keys() + 取值' },
  { object: 'Object', property: 'fromEntries', since: 'Chromium 73', fix: '手写 for 循环构建对象' },
  { object: 'Promise', property: 'allSettled', since: 'Chromium 76', fix: '改用 Promise.all + catch 包裹' },
];

/** 任意对象上的方法名 */
const METHOD_RULES = [
  { property: 'padStart', since: 'Chromium 57', fix: '手写补位函数' },
  { property: 'padEnd', since: 'Chromium 57', fix: '手写补位函数' },
  { property: 'flat', since: 'Chromium 69', fix: '手写递归 concat' },
  { property: 'flatMap', since: 'Chromium 69', fix: '改用 map + 展开' },
  { property: 'matchAll', since: 'Chromium 73', fix: '改用 while + RegExp.exec' },
  { property: 'finally', since: 'Chromium 63', fix: '改用 then(a, b) 双回调，或给自定义方法改名' },
];

/** 全局标识符 */
const IDENTIFIER_RULES = [
  { name: 'globalThis', since: 'Chromium 71', fix: '改用 window' },
  { name: 'ResizeObserver', since: 'Chromium 64', fix: '改用 window.resize 监听' },
  { name: 'visualViewport', since: 'Chromium 61', fix: '改用 window.innerHeight 读取' },
];

/**
 * @param {string} code
 * @param {string} filename
 * @returns {Array<object>} 问题列表，空数组即通过
 */
export function scanSource(code, filename) {
  let ast;
  try {
    ast = parse(code, ACORN_OPTIONS);
  } catch {
    // 语法错误归 M11a，这里不重复报
    return [];
  }

  const issues = [];
  walk(ast, (node) => {
    if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
      const property = node.property.name;
      const objectName = node.object.type === 'Identifier' ? node.object.name : null;

      const exact = MEMBER_RULES.find((r) => r.object === objectName && r.property === property);
      if (exact) {
        issues.push(buildIssue(filename, node, exact, `${exact.object}.${exact.property}`));
        return;
      }

      const method = METHOD_RULES.find((r) => r.property === property);
      if (method) {
        issues.push(buildIssue(filename, node.property, method, `.${property}`));
      }
      return;
    }

    if (node.type === 'Identifier') {
      const rule = IDENTIFIER_RULES.find((r) => r.name === node.name);
      if (rule) issues.push(buildIssue(filename, node, rule, rule.name));
    }
  });

  return issues;
}

function buildIssue(filename, node, rule, label) {
  return {
    ruleId: RULE_ID,
    code: 'RUNTIME_API_TOO_NEW',
    file: filename,
    line: node.loc ? node.loc.start.line : null,
    column: node.loc ? node.loc.start.column + 1 : null,
    message: `${label} 需要 ${rule.since}+，目标内核不支持`,
    fix: rule.fix,
  };
}

/** 只遍历 AST 节点，跳过 loc/start/end 等非节点字段 */
function walk(node, visit) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (typeof node.type !== 'string') return;

  visit(node);
  for (const key in node) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const value = node[key];
    if (value && typeof value === 'object') walk(value, visit);
  }
}

export function main(args) {
  const files = collectJsFiles(args);
  if (files.length === 0) {
    console.error(`[${RULE_ID}] 未找到任何 .js 文件，无法判定（ENV_NOT_READY）`);
    return 2;
  }

  const issues = [];
  for (const file of files) {
    issues.push(...scanSource(readFileSync(file, 'utf8'), file));
  }
  printIssues(`[${RULE_ID}] 运行时 API 基线`, files.length, issues);
  return issues.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
