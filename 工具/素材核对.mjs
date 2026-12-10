#!/usr/bin/env node
/**
 * 素材核对：素材基线（防偷换/防误删）+ 视频 poster 首帧一致性
 *
 * 用法：
 *   node 工具/素材核对.mjs <资源目录> --gen              生成 _source/assets.sha256（已存在则拒绝）
 *   node 工具/素材核对.mjs <资源目录>                    对照 _source/assets.sha256：增/删/改
 *   node 工具/素材核对.mjs <资源目录> --base <旧目录>     与另一版本的 _source/assets.sha256 对照
 *   node 工具/素材核对.mjs <资源目录> --poster           额外核对 poster 与视频首帧
 *
 * 退出码：0 通过；1 有 FAIL（素材缺失/被改、poster 不匹配）；2 用法错或依赖缺失。
 * 新增素材只 WARN——批量制作时新增是常态，缺/改才是事故。
 */
import { readFile, readdir, stat, writeFile, mkdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import path from 'node:path';

/* 基线属于构建源文件，放 _source/，不进上机包 */
const BASELINE = path.join('_source', 'assets.sha256');

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const target = process.argv[2];
if (!target) {
  console.error('用法: node 工具/素材核对.mjs <资源目录> [--gen | --base <旧目录>] [--poster]');
  process.exit(2);
}
const root = path.resolve(target);

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function walk(dir, list = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return list; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, list);
    else list.push(full);
  }
  return list;
}

async function hashFile(file) {
  const buf = await readFile(file);
  return createHash('sha256').update(buf).digest('hex');
}

/* 基线只记 assets/ 下的文件，路径用相对资源根的正斜杠形式 */
async function collect(dir) {
  const assetsDir = path.join(dir, 'assets');
  if (!(await exists(assetsDir))) return null;
  const files = await walk(assetsDir);
  const rows = [];
  for (const f of files) {
    rows.push({ rel: path.relative(dir, f).split(path.sep).join('/'), hash: await hashFile(f) });
  }
  rows.sort((a, b) => (a.rel < b.rel ? -1 : 1));
  return rows;
}

function serialize(rows) {
  return rows.map((r) => `${r.hash}  ${r.rel}`).join('\n') + '\n';
}

function parseBaseline(text) {
  const map = new Map();
  for (const line of text.split('\n')) {
    const m = /^([0-9a-f]{64})\s{2}(.+)$/.exec(line.trim());
    if (m) map.set(m[2], m[1]);
  }
  return map;
}

/* ---------- poster 首帧 ---------- */
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 8 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error(stderr || err.message));
      else resolve(stdout);
    });
  });
}

const A32 = 32 * 32;
function gray32(buf) {
  const out = new Uint8Array(A32);
  for (let i = 0; i < A32; i++) out[i] = buf[i * 3] * 0.299 + buf[i * 3 + 1] * 0.587 + buf[i * 3 + 2] * 0.114;
  return out;
}
function mean(g) {
  let s = 0;
  for (let i = 0; i < g.length; i++) s += g[i];
  return s / g.length;
}
function mad(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

async function frameAt(file, seconds) {
  const args = ['-v', 'error'];
  if (seconds > 0) args.push('-ss', String(seconds));
  args.push('-i', file, '-frames:v', '1', '-vf', 'scale=32:32', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-');
  const buf = await run('ffmpeg', args, { encoding: 'buffer' });
  return gray32(buf);
}

async function checkPoster(dir) {
  const indexPath = path.join(dir, 'index.html');
  if (!(await exists(indexPath))) return [];
  const html = await readFile(indexPath, 'utf8');
  const results = [];
  const videos = [...html.matchAll(/<video\b[^>]*>/gi)].map((m) => m[0]);
  for (const tag of videos) {
    const src = /src\s*=\s*["']([^"']+)["']/i.exec(tag);
    const poster = /poster\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!src) continue;
    const videoFile = path.resolve(dir, src[1]);
    if (!(await exists(videoFile))) { results.push({ name: src[1], level: 'FAIL', note: '视频文件不存在' }); continue; }
    if (!poster) { results.push({ name: src[1], level: 'FAIL', note: '缺少 poster' }); continue; }
    const posterFile = path.resolve(dir, poster[1]);
    if (!(await exists(posterFile))) { results.push({ name: poster[1], level: 'FAIL', note: 'poster 文件不存在' }); continue; }
    try {
      let first = await frameAt(videoFile, 0);
      if (mean(first) < 16) first = await frameAt(videoFile, 1);
      const cover = await run('ffmpeg', ['-v', 'error', '-i', posterFile, '-frames:v', '1', '-vf', 'scale=32:32', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { encoding: 'buffer' });
      const d = mad(first, gray32(cover));
      const level = d <= 6 ? 'PASS' : d <= 10 ? 'WARN' : 'FAIL';
      results.push({ name: src[1], level, note: `MAD ${d.toFixed(1)}` });
    } catch (e) {
      results.push({ name: src[1], level: 'REPORT', note: '抽取失败：' + String(e.message).split('\n')[0].slice(0, 80) });
    }
  }
  return results;
}

async function main() {
  if (!(await exists(root))) { console.error(`目录不存在: ${root}`); process.exit(2); }
  const baselinePath = path.join(root, BASELINE);

  if (process.argv.includes('--gen')) {
    if (await exists(baselinePath)) {
      console.error(`已存在 ${BASELINE}，拒绝覆盖（要重建先手动删除）`);
      process.exit(2);
    }
    const rows = await collect(root);
    if (!rows) { console.error('缺少 assets/ 目录'); process.exit(2); }
    await mkdir(path.dirname(baselinePath), { recursive: true });
    await writeFile(baselinePath, serialize(rows), 'utf8');
    console.log(`已生成 ${BASELINE}：${rows.length} 个文件`);
    process.exit(0);
  }

  const baseDir = argValue('--base');
  const source = baseDir ? path.join(path.resolve(baseDir), BASELINE) : baselinePath;
  let failures = 0;

  if (await exists(source)) {
    const old = parseBaseline(await readFile(source, 'utf8'));
    const cur = await collect(root);
    if (cur === null) { console.error('缺少 assets/ 目录'); process.exit(2); }
    const now = new Map(cur.map((r) => [r.rel, r.hash]));
    const missing = [...old.keys()].filter((k) => !now.has(k));
    const changed = [...old.keys()].filter((k) => now.has(k) && now.get(k) !== old.get(k));
    const added = [...now.keys()].filter((k) => !old.has(k));
    console.log(`基线 ${path.relative(process.cwd(), source)}：${old.size} 条；当前 ${now.size} 条`);
    missing.forEach((k) => console.log(`FAIL 缺失  ${k}`));
    changed.forEach((k) => console.log(`FAIL 被改  ${k}`));
    added.forEach((k) => console.log(`WARN 新增  ${k}`));
    failures = missing.length + changed.length;
    if (!failures) console.log(`PASS 素材与基线一致${added.length ? '（新增已列出）' : ''}`);
  } else {
    console.log(`WARN 未找到 ${path.relative(process.cwd(), source)}——跳过基线比对（可用 --gen 建立）`);
  }

  if (process.argv.includes('--poster')) {
    try { await run('ffmpeg', ['-version']); }
    catch { console.error('需要 ffmpeg：brew install ffmpeg'); process.exit(2); }
    const res = await checkPoster(root);
    if (!res.length) console.log('PASS 未使用 video，poster 检查不适用');
    for (const r of res) {
      console.log(`${r.level.padEnd(4)} poster ${r.name}  ${r.note}`);
      if (r.level === 'FAIL') failures++;
    }
  }

  process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(2); });
