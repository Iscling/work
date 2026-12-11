/**
 * M11a · JS 语法基线门（ES2016）
 *
 * 为什么存在：Chromium 53 / WebView 55 遇到 `?.`、`??`、async 等新语法时，
 * 在**解析期**抛 SyntaxError，整个 <script> 一行都不执行，现场表现为整页无反应。
 * 桌面 Chrome 测不出来，只能静态拦（直接失败判据 #41）。
 *
 * 用法：node tools/gates/m11a-syntax.mjs <目录|文件> [...]
 * 退出码：0 PASS / 1 FAIL / 2 ENV_NOT_READY
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parse } from 'acorn';
import { collectJsFiles } from '../lib/js-files.mjs';
import { printIssues } from '../lib/report.mjs';

export const RULE_ID = 'M11a';

const ACORN_OPTIONS = {
  ecmaVersion: 2016,
  sourceType: 'script',
  allowHashBang: true,
  locations: true,
};

/**
 * @param {string} code
 * @param {string} filename
 * @returns {Array<object>} 问题列表，空数组即通过
 */
export function scanSource(code, filename) {
  try {
    parse(code, ACORN_OPTIONS);
    return [];
  } catch (error) {
    return [
      {
        ruleId: RULE_ID,
        code: 'RUNTIME_SYNTAX_TOO_NEW',
        file: filename,
        line: error.loc ? error.loc.line : null,
        column: error.loc ? error.loc.column + 1 : null,
        message: `ES2016 无法解析：${String(error.message).replace(/\s*\(\d+:\d+\)$/, '')}`,
        fix: '改写为 ES2016 语法：禁用 ?. ?? async/await 对象展开 类字段 逻辑赋值 等',
      },
    ];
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
  printIssues(`[${RULE_ID}] 语法基线（ES2016）`, files.length, issues);
  return issues.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
