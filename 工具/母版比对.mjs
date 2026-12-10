#!/usr/bin/env node
/**
 * 母版比对：资源 CSS 与 壳/shell.css 的共有选择器，逐条声明比对。
 *
 * 只比双方都定义的选择器（含 @media 上下文）；资源自有类不管。
 * CSS 变量先解析再比；几何 / 字号 / 颜色 / 阴影等任何差异都记 FAIL。
 *
 * 用法：
 *   node 工具/母版比对.mjs <资源目录> [--entry index.html] [--master 壳/shell.css]
 *                          [--out <报告.json>]
 *   node 工具/母版比对.mjs <批量父目录>          # 逐个子目录找入口
 *
 * 退出码：0 无差异；1 有差异；2 用法错或读不到文件。
 */
import { readFile, readdir, mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const target = process.argv[2];
if (!target || target.startsWith('--')) {
  console.error('用法: node 工具/母版比对.mjs <资源目录|父目录> [--entry index.html] [--master 壳/shell.css] [--out <报告.json>]');
  process.exit(2);
}

const root = path.resolve(target);
const entry = argValue('--entry') || 'index.html';
const masterPath = path.resolve(REPO, argValue('--master') || '壳/shell.css');

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

/* ---------- CSS 解析 ---------- */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function parseRules(css, context) {
  const rules = [];
  let buf = '';
  let i = 0;
  while (i < css.length) {
    const ch = css[i];
    if (ch === '{') {
      const prelude = buf.trim();
      buf = '';
      let depth = 1;
      let j = i + 1;
      while (j < css.length && depth > 0) {
        if (css[j] === '{') depth += 1;
        else if (css[j] === '}') depth -= 1;
        j += 1;
      }
      const body = css.slice(i + 1, j - 1);
      if (prelude.startsWith('@')) {
        if (/^@(media|supports|layer)\b/.test(prelude)) {
          const next = context ? context + ' && ' + prelude : prelude;
          rules.push(...parseRules(body, next));
        }
      } else if (prelude) {
        rules.push({ context, selector: prelude.replace(/\s+/g, ' '), body });
      }
      i = j;
      continue;
    }
    if (ch === '}') { buf = ''; i += 1; continue; }
    buf += ch;
    i += 1;
  }
  return rules;
}

function parseDecls(body) {
  const decls = new Map();
  for (const part of body.split(';')) {
    const idx = part.indexOf(':');
    if (idx < 0) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const value = part.slice(idx + 1).trim().replace(/\s+/g, ' ');
    if (prop && value) decls.set(prop, value);
  }
  return decls;
}

function collectVars(rules) {
  const vars = new Map();
  for (const rule of rules) {
    if (!/(^|,\s*)(:root|html)(\s*,|$)/.test(rule.selector)) continue;
    for (const [prop, value] of parseDecls(rule.body)) {
      if (prop.startsWith('--')) vars.set(prop, value);
    }
  }
  return vars;
}

function resolveVars(value, vars) {
  let out = value;
  for (let n = 0; n < 8; n += 1) {
    const next = out.replace(/var\(\s*(--[\w-]+)\s*(?:,\s*([^)]*))?\)/g, (m, name, fallback) => {
      if (vars.has(name)) return vars.get(name);
      return fallback !== undefined ? fallback.trim() : m;
    });
    if (next === out) break;
    out = next;
  }
  return out;
}

function indexRules(css) {
  const rules = parseRules(stripComments(css), '');
  const vars = collectVars(rules);
  const map = new Map();
  for (const rule of rules) {
    const key = (rule.context ? rule.context + ' | ' : '') + rule.selector;
    if (!map.has(key)) map.set(key, new Map());
    const target = map.get(key);
    for (const [prop, value] of parseDecls(rule.body)) {
      target.set(prop, resolveVars(value, vars));
    }
  }
  return map;
}

/* ---------- 资源 CSS 提取 ---------- */
async function readResourceCss(resourceRoot) {
  const entryPath = path.join(resourceRoot, entry);
  if (!(await exists(entryPath))) return null;
  let html = await readFile(entryPath, 'utf8');
  html = html.replace(/<!--[\s\S]*?-->/g, '');
  const chunks = [];
  for (const m of html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) chunks.push(m[1]);
  for (const m of html.matchAll(/<link\b[^>]*href=["']([^"']+\.css)["'][^>]*>/gi)) {
    const href = m[1];
    if (/^(https?:)?\/\//.test(href)) continue;
    const file = path.resolve(path.dirname(entryPath), href);
    if (file.startsWith(resourceRoot) && await exists(file)) chunks.push(await readFile(file, 'utf8'));
  }
  return chunks.join('\n');
}

async function compare(resourceRoot, masterIndex) {
  const css = await readResourceCss(resourceRoot);
  if (css === null) return { resource: path.basename(resourceRoot), skipped: `缺 ${entry}` };
  const own = indexRules(css);
  const differences = [];
  for (const [key, masterDecls] of masterIndex) {
    const ownDecls = own.get(key);
    if (!ownDecls) continue; // 只比双方都定义的选择器
    for (const [prop, expected] of masterDecls) {
      const actual = ownDecls.has(prop) ? ownDecls.get(prop) : '（缺失）';
      if (actual !== expected) differences.push({ selector: key, prop, master: expected, resource: actual });
    }
    for (const [prop, actual] of ownDecls) {
      if (!masterDecls.has(prop)) differences.push({ selector: key, prop, master: '（母版未定义）', resource: actual });
    }
  }
  return { resource: path.basename(resourceRoot), shared: differences.length ? undefined : '无差异', differences };
}

async function main() {
  if (!(await exists(root))) { console.error(`目录不存在: ${root}`); process.exit(2); }
  if (!(await exists(masterPath))) { console.error(`母版不存在: ${masterPath}`); process.exit(2); }
  const masterIndex = indexRules(await readFile(masterPath, 'utf8'));

  const single = await exists(path.join(root, entry));
  const dirs = single ? [root] : (await readdir(root, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => path.join(root, d.name))
    .filter((d) => !d.includes(`${path.sep}reports`) && !d.includes(`${path.sep}shots`));

  const results = [];
  for (const dir of dirs) results.push(await compare(dir, masterIndex));

  const outPath = path.resolve(argValue('--out') || (single
    ? path.join(path.dirname(root), path.basename(root) + '_验收', 'reports', 'master-diff.json')
    : path.join(root, 'master-diff.json')));
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify({ master: masterPath, results }, null, 2), 'utf8');

  let fail = 0;
  for (const r of results) {
    if (r.skipped) { console.log(`SKIP ${r.resource} — ${r.skipped}`); continue; }
    if (!r.differences.length) { console.log(`PASS ${r.resource} — 共有选择器无差异`); continue; }
    fail += 1;
    console.log(`FAIL ${r.resource} — ${r.differences.length} 处差异`);
    for (const d of r.differences) {
      console.log(`  ${d.selector} { ${d.prop}: ${d.master} → ${d.resource} }`);
    }
  }
  console.log(`\n报告：${outPath}`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
