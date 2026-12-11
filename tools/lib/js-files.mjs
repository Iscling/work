import { readdirSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'reports',
  '_bmad',
  '_bmad-output',
]);

/**
 * 递归收集指定扩展名的文件。
 * 入参可以是文件或目录；不存在的路径静默跳过（由调用方用"0 个文件"判定 ENV_NOT_READY）。
 * @param {string[]} inputs
 * @param {string} ext 含点，如 '.js'
 * @returns {string[]} 排序后的文件路径
 */
export function collectFiles(inputs, ext) {
  const out = [];
  for (const input of inputs) {
    let stat;
    try {
      stat = statSync(input);
    } catch {
      continue;
    }
    if (stat.isFile()) {
      if (extname(input) === ext) out.push(input);
      continue;
    }
    walk(input, ext, out);
  }
  return out.sort();
}

/**
 * @param {string[]} inputs
 * @returns {string[]}
 */
export function collectJsFiles(inputs) {
  return collectFiles(inputs, '.js');
}

function walk(dir, ext, out) {
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || SKIP_DIRS.has(name)) continue;
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, ext, out);
    else if (extname(path) === ext) out.push(path);
  }
}
