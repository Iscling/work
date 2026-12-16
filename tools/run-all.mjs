#!/usr/bin/env node
/**
 * 全仓批量构建与 9 门回归脚本（改动 template/ 或 tools/ 后一键守住全部实验零回归）
 * 用法：
 *   npm run build:all
 *   npm run verify:all
 *   node tools/run-all.mjs verify [--no-capture] [--inline]
 */
import { existsSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { spawnSync } from 'child_process';
import { ROOT_DIR, WORKFLOW_VERSION, assertMinNodeVersion } from './lib/common.mjs';
import { buildExperiment } from './build.mjs';

assertMinNodeVersion();

const mode = process.argv[2] || 'verify';
if (mode !== 'build' && mode !== 'verify') {
  console.error('用法: node tools/run-all.mjs <build|verify> [--no-capture] [--inline]');
  process.exit(2);
}

const extraFlags = process.argv.slice(3);
const externalAssets = !(extraFlags.includes('--inline') || extraFlags.includes('--inline-assets'));
const noCapture = extraFlags.includes('--no-capture');

const resourcesRoot = resolve(ROOT_DIR, 'resources');
const expIds = existsSync(resourcesRoot)
  ? readdirSync(resourcesRoot)
      .filter((name) => {
        if (name.startsWith('.')) return false;
        const dir = join(resourcesRoot, name);
        return statSync(dir).isDirectory() && existsSync(join(dir, 'content.json'));
      })
      .sort()
  : [];

if (expIds.length === 0) {
  console.error('未在 resources/ 下发现任何实验工程（需包含 content.json）');
  process.exit(2);
}

console.log('==================================================');
console.log(`  science-lab-workflow v${WORKFLOW_VERSION} 全仓批量${mode === 'build' ? '构建' : '构建 + 9 门回归'}（共 ${expIds.length} 个实验）`);
console.log('==================================================');

const summary = [];
let failedCount = 0;

for (const id of expIds) {
  console.log(`\n>>> [${id}] 开始构建...`);
  let buildRes;
  try {
    buildRes = buildExperiment(id, { externalAssets });
    console.log(
      `    构建完成: HTML ${(buildRes.bytes / 1024).toFixed(1)} KB + ZIP ${(buildRes.zipBytes / 1024).toFixed(1)} KB` +
        (buildRes.unusedAssets.length ? ` (冗余素材告警: ${buildRes.unusedAssets.join(', ')})` : '')
    );
  } catch (err) {
    console.error(`    ✗ [${id}] 构建失败: ${err.message}`);
    summary.push({ id, ok: false, result: 'BUILD_FAIL', detail: err.message });
    failedCount++;
    continue;
  }

  if (mode === 'build') {
    summary.push({
      id,
      ok: true,
      result: 'BUILT',
      detail: `HTML ${(buildRes.bytes / 1024).toFixed(1)}KB / ZIP ${(buildRes.zipBytes / 1024).toFixed(1)}KB`
    });
    continue;
  }

  const verifyArgs = [resolve(ROOT_DIR, 'tools', 'verify-all.mjs'), id];
  if (noCapture) verifyArgs.push('--no-capture');
  const run = spawnSync(process.execPath, verifyArgs, { encoding: 'utf8', env: process.env, timeout: 180000 });
  const combined = `${run.stdout || ''}\n${run.stderr || ''}`.trim();
  const anchorLine = combined.split('\n').reverse().find((l) => l.includes('RESULT=')) || '';
  const m = anchorLine.match(/RESULT=([A-Z_]+)/);
  const resultCode = m ? m[1] : (run.status === 0 ? 'PASS' : 'FAIL');
  const ok = run.status === 0 && (resultCode === 'PASS' || resultCode === 'PASS_WITH_REVIEW');

  if (ok) {
    console.log(`    ✓ [${id}] ${anchorLine.trim()}`);
  } else {
    console.error(`    ✗ [${id}] ${anchorLine.trim() || 'exit=' + run.status}`);
    if (run.stderr) console.error(run.stderr.trim());
    failedCount++;
  }
  summary.push({
    id,
    ok,
    result: resultCode,
    detail: `HTML ${(buildRes.bytes / 1024).toFixed(1)}KB / ZIP ${(buildRes.zipBytes / 1024).toFixed(1)}KB`
  });
}

console.log('\n==================================================');
console.log(`  全仓汇总（${summary.length - failedCount}/${summary.length} 通过）`);
console.log('==================================================');
for (const row of summary) {
  console.log(`  ${row.ok ? '✓' : '✗'} ${row.id.padEnd(26)} ${row.result.padEnd(18)} ${row.detail}`);
}

process.exit(failedCount === 0 ? 0 : 1);
