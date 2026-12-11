/**
 * 外部资源体检：拿一份已在用的 HTML 资源，按 M11 a/b/c 三条基线扫一遍，
 * 输出"上学习机会坏在哪"的清单。用于存量资源迁移评估，不参与构建。
 *
 * 用法：node tools/audit-resource.mjs <资源.html>
 * 退出码：0 无问题 / 1 有问题 / 2 ENV_NOT_READY
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanSource as scanSyntax } from './gates/m11a-syntax.mjs';
import { scanSource as scanRuntimeApi } from './gates/m11b-runtime-api.mjs';
import { scanSource as scanCss } from './gates/m11c-css.mjs';

const STYLE_BLOCK = /<style[^>]*>([\s\S]*?)<\/style>/gi;
const SCRIPT_BLOCK = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;

export function auditHtml(html) {
  const report = { blocks: { styles: 0, scripts: 0 }, issues: [] };

  const styles = matchAll(html, STYLE_BLOCK);
  report.blocks.styles = styles.length;
  styles.forEach((block, index) => {
    const file = `style#${index + 1}`;
    for (const item of scanCss(block.body, file)) report.issues.push(shiftLine(item, block.line));
  });

  const scripts = matchAll(html, SCRIPT_BLOCK);
  report.blocks.scripts = scripts.length;
  scripts.forEach((block, index) => {
    const file = `script#${index + 1}`;
    for (const item of scanSyntax(block.body, file)) report.issues.push(shiftLine(item, block.line));
    for (const item of scanRuntimeApi(block.body, file)) report.issues.push(shiftLine(item, block.line));
  });

  return report;
}

export function summarize(issues) {
  const byCode = {};
  for (const item of issues) {
    if (!byCode[item.code]) byCode[item.code] = { count: 0, sample: item };
    byCode[item.code].count += 1;
  }
  return Object.keys(byCode)
    .map((code) => ({ code, count: byCode[code].count, sample: byCode[code].sample }))
    .sort((a, b) => b.count - a.count);
}

/** 返回每个块的正文字符串，以及正文首行在整份 HTML 中的行号 */
function matchAll(text, pattern) {
  const out = [];
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const line = text.slice(0, match.index).split('\n').length
      + (match[0].slice(0, match[0].indexOf('>') + 1).match(/\n/g) || []).length;
    out.push({ body: match[1], line });
  }
  return out;
}

/** 扫描器报的是块内行号，换算成整份 HTML 的行号 */
function shiftLine(item, offset) {
  return Object.assign({}, item, { line: item.line == null ? null : item.line + offset - 1 });
}

export function main(args) {
  const file = args[0] ? resolve(args[0]) : '';
  if (!file || !existsSync(file)) {
    console.error(`[audit] 找不到文件：${file || '(未提供)'}（ENV_NOT_READY）`);
    return 2;
  }

  const report = auditHtml(readFileSync(file, 'utf8'));
  console.log(`[audit] ${file}`);
  console.log(`  内联样式块 ${report.blocks.styles} 个 · 内联脚本块 ${report.blocks.scripts} 个`);

  if (report.issues.length === 0) {
    console.log('RESULT=PASS');
    return 0;
  }

  for (const row of summarize(report.issues)) {
    console.log(`  ✗ ${row.code} × ${row.count}`);
    console.log(`    ${row.sample.file}:${row.sample.line}  ${row.sample.message}`);
    console.log(`    修复：${row.sample.fix}`);
  }
  console.log(`RESULT=FAIL（${report.issues.length} 处）`);
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
