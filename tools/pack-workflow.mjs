#!/usr/bin/env node
/**
 * 对外发布工作流压缩包确定性打包器（P2）
 * 基于白名单递归收集源码/规范/模板/工具/标杆实验，自动剔除 .DS_Store / node_modules / dist / reports / 缓存，
 * 复用意有的零依赖 PKZIP 打包器（tools/lib/zip-pack.mjs），跨 macOS/Windows/Linux 一致输出。
 *
 * 用法：
 *   npm run pack:workflow
 *   node tools/pack-workflow.mjs [--out <path.zip>] [--date <YYYYMMDD>]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { basename, dirname, join, posix, resolve } from 'path';
import { ROOT_DIR, WORKFLOW_VERSION, assertMinNodeVersion, sha256File } from './lib/common.mjs';
import { createZipBuffer } from './lib/zip-pack.mjs';

const ROOT_FILES = [
  'package.json',
  'package-lock.json',
  'SKILL.md',
  'README.md',
  '使用指南.md',
  '.gitignore'
];

const ROOT_DIRS = [
  'specs',
  'template',
  'tools',
  'resources'
];

const EXCLUDED_NAMES = new Set([
  '.DS_Store',
  'Thumbs.db',
  'node_modules',
  '__pycache__',
  'dist',
  'reports',
  '.git',
  'raw'
]);

function isExcludedName(name) {
  if (EXCLUDED_NAMES.has(name)) return true;
  if (name.endsWith('.pyc') || name.endsWith('.log')) return true;
  return false;
}

function collectDirEntries(absDir, relPrefix, out) {
  const names = readdirSync(absDir).sort();
  for (const name of names) {
    if (isExcludedName(name)) continue;
    const full = join(absDir, name);
    const st = statSync(full);
    const rel = posix.join(relPrefix, name);
    if (st.isDirectory()) {
      collectDirEntries(full, rel, out);
    } else if (st.isFile()) {
      out.push({ name: rel, data: readFileSync(full) });
    }
  }
}

function defaultDateStamp() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

export function packWorkflowRelease(opts = {}) {
  const version = opts.version || WORKFLOW_VERSION;
  const dateStamp = opts.dateStamp || defaultDateStamp();
  const folderPrefix = opts.folderPrefix !== undefined ? opts.folderPrefix : `science-lab-workflow-v${version}`;
  const defaultOut = resolve(ROOT_DIR, 'dist', `science-lab-workflow-v${version}-${dateStamp}.zip`);
  const outPath = resolve(opts.outPath || defaultOut);

  const entries = [];
  for (const rf of ROOT_FILES) {
    const abs = resolve(ROOT_DIR, rf);
    if (!existsSync(abs)) continue;
    const zipName = folderPrefix ? posix.join(folderPrefix, rf) : rf;
    entries.push({ name: zipName, data: readFileSync(abs) });
  }
  for (const rd of ROOT_DIRS) {
    const abs = resolve(ROOT_DIR, rd);
    if (!existsSync(abs)) continue;
    const relPrefix = folderPrefix ? posix.join(folderPrefix, rd) : rd;
    collectDirEntries(abs, relPrefix, entries);
  }

  mkdirSync(dirname(outPath), { recursive: true });
  const zipBuf = createZipBuffer(entries);
  writeFileSync(outPath, zipBuf);

  return {
    outPath,
    version,
    dateStamp,
    fileCount: entries.length,
    bytes: zipBuf.length,
    sha256: sha256File(outPath),
    entryNames: entries.map(e => e.name)
  };
}

const isCli = process.argv[1] && basename(process.argv[1]) === 'pack-workflow.mjs';
if (isCli) {
  assertMinNodeVersion();
  const argv = process.argv.slice(2);
  let outPath = '';
  let dateStamp = '';
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && argv[i + 1]) outPath = argv[++i];
    else if (argv[i].startsWith('--out=')) outPath = argv[i].slice('--out='.length);
    else if (argv[i] === '--date' && argv[i + 1]) dateStamp = argv[++i];
    else if (argv[i].startsWith('--date=')) dateStamp = argv[i].slice('--date='.length);
  }
  const res = packWorkflowRelease({ outPath: outPath || undefined, dateStamp: dateStamp || undefined });
  console.log(`工作流发布包已生成: ${res.outPath}`);
  console.log(`  版本: v${res.version}  |  文件数: ${res.fileCount}  |  体积: ${(res.bytes / 1024).toFixed(1)} KB (${(res.bytes / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`  SHA-256: ${res.sha256}`);
}
