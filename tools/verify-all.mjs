#!/usr/bin/env node
/**
 * 任务式互动实验一键验收总编排器（固定 8 道硬门 + R1 截图/孤字人审 + 教研核验交付包）
 * 严格遵循：
 *  1) ①参数校验 → ②环境预检(ENV_NOT_READY) → ③执行
 *  2) 固定分母 TOTAL_GATES = 8，缺件绝不缩分母
 *  3) 结构化判定（不靠搜索 stdout 文本放行）
 *  4) 自动生成 AI 素材科学复核拼图板 (assets-review-sheet.png) 与教研审核自查单 (pedagogy-review.md)
 *  5) 明细先打，最后一行永远是六态机器锚点（★仅限真通过，△表示缺件/未验完）
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve, basename, dirname } from 'path';
import { spawnSync } from 'child_process';
import { ROOT_DIR, loadPlaywright, resolveDistHtml } from './lib/common.mjs';
import { runG1 } from './gates/g1-static-contract.mjs';
import { runG2 } from './gates/g2-cr94-baseline.mjs';
import { runG3 } from './gates/g3-viewport-layout.mjs';
import { runG4 } from './gates/g4-safe-area-toast.mjs';
import { runG5 } from './gates/g5-panel-collapse.mjs';
import { runG6 } from './gates/g6-interaction-drag-guide.mjs';
import { runG7 } from './gates/g7-reset-summary.mjs';
import { runG8 } from './gates/g8-resource-verify-budget.mjs';
import { runCaptureReview } from './capture-review.mjs';
import { generatePedagogyReview } from './lib/pedagogy-review.mjs';

const TOTAL_GATES = 8;

const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
const skipCapture = process.argv.includes('--no-capture');

// ① 参数校验先行
if (!targetArg) {
  console.error('用法: node tools/verify-all.mjs <实验ID 或 dist/xxx/index.html> [--no-capture]');
  process.exit(2);
}

const htmlPath = resolveDistHtml(targetArg);
if (!htmlPath || !existsSync(htmlPath)) {
  console.error(`找不到待检产物 HTML（请先运行 node tools/build.mjs ${targetArg}）`);
  process.exit(2);
}

const expId = basename(dirname(htmlPath));

console.log('==================================================');
console.log(`  任务式互动实验 · 一键验收（v1.2 · 教研融合） · ${expId}`);
console.log('==================================================');

// ② 环境预检（缺 Playwright 立即中止，避免误诊资源坏了）
const pw = await loadPlaywright();
if (!pw) {
  console.log('');
  console.log('  [环境未就绪] 未检测到 Playwright，无法执行 G3–G8 真实浏览器门禁。');
  console.log('  请先安装依赖后重跑：');
  console.log('    npm i -D playwright && npx playwright install chromium');
  console.log('--------------------------------------------------');
  console.log('✗ 一键验收未开跑：缺少 Playwright  RESULT=ENV_NOT_READY HARD=0/8 UNVERIFIED=0 REVIEW=0 SKIPPED=8');
  process.exit(2);
}

const results = [];
let browser = null;
let reviewNotes = { shots: [], orphans: [] };
let reviewFailed = false;

try {
  // 静态门 G1 / G2
  results.push(runG1(htmlPath));
  results.push(runG2(htmlPath));

  // 浏览器门 G3–G8（复用单浏览器提速）
  browser = await pw.chromium.launch();
  results.push(await runG3(htmlPath, browser));
  results.push(await runG4(htmlPath, browser));
  results.push(await runG5(htmlPath, browser));
  results.push(await runG6(htmlPath, browser));
  results.push(await runG7(htmlPath, browser));
  results.push(await runG8(htmlPath, browser, expId));

  if (!skipCapture) {
    try {
      reviewNotes = await runCaptureReview(htmlPath, browser, expId);
    } catch (e) {
      reviewFailed = true;
      reviewNotes = { error: e.message, shots: [], orphans: [] };
    }
  }
} finally {
  if (browser) await browser.close();
}

// 逐门打印明细
let passCount = 0;
let failCount = 0;
let skippedCount = 0;
let unverifiedCount = 0;

for (const r of results) {
  if (r.status === 'PASS') passCount++;
  else if (r.status === 'SKIPPED') skippedCount++;
  else if (r.status === 'UNVERIFIED') unverifiedCount++;
  else failCount++;

  console.log(`[${r.gate}] ${r.status} - ${r.summary}`);
  if (Array.isArray(r.issues) && r.issues.length) {
    for (const iss of r.issues) {
      console.log(`    ✗ [${iss.code}] (${iss.field}) ${iss.message}${iss.fix ? ' -> ' + iss.fix : ''}`);
    }
  }
}

const reportDir = resolve(ROOT_DIR, 'reports', expId);
mkdirSync(reportDir, { recursive: true });

// 解析内嵌 content.json，并生成 AI 素材核验拼图板 + 教研审核自查单
const reviewItems = [];
let cfgObj = null;
let assetSheetPath = null;
let pedagogyReviewPath = null;
let pedagogyWarnings = [];

try {
  const rawHtmlForReview = readFileSync(htmlPath, 'utf8');
  const cm = rawHtmlForReview.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (cm) {
    cfgObj = JSON.parse(cm[1]);
    if (cfgObj.meta && cfgObj.meta.visualMode === 'schematic-only') {
      reviewItems.push(`视觉模式为 schematic-only（理由：${cfgObj.meta.schematicReason || '未填'}）— 请人工确认是否应改用真实专业棚拍器材`);
    }
  }
} catch (e) {}

// 自动生成 AI 素材科学复核拼图板（红线 10，方案 2A）
const assetSheetScript = resolve(ROOT_DIR, 'tools', 'make-asset-review-sheet.py');
const resContentPath = resolve(ROOT_DIR, 'resources', expId, 'content.json');
if (cfgObj && cfgObj.meta && cfgObj.meta.visualMode !== 'schematic-only' && existsSync(assetSheetScript) && existsSync(resContentPath)) {
  const candidateOut = resolve(reportDir, 'assets-review-sheet.png');
  const pyRun = spawnSync('python3', [assetSheetScript, expId, '--out', candidateOut], { encoding: 'utf8', timeout: 30000 });
  if (pyRun.status === 0 && existsSync(candidateOut)) {
    assetSheetPath = candidateOut;
  } else if (pyRun.status !== 0) {
    reviewItems.push(`素材科学复核拼图板生成提示: ${(pyRun.stderr || pyRun.stdout || '').trim()}`);
  }
}

// 自动生成教研一页审核自查单 reports/<expId>/pedagogy-review.md
const g8Result = results.find(r => r.gate.startsWith('G8'));
if (cfgObj) {
  const pr = generatePedagogyReview({
    expId,
    content: cfgObj,
    stageJsPath: resolve(ROOT_DIR, 'resources', expId, 'stage.js'),
    assetSheetPath,
    g8Metrics: g8Result ? g8Result.metrics : null,
    hardPassed: passCount,
    hardTotal: TOTAL_GATES
  });
  pedagogyReviewPath = pr.outPath;
  pedagogyWarnings = pr.warnings || [];
  console.log(`[R2-教研审核交付包] REPORT - 自查单 reports/${expId}/pedagogy-review.md（教研语义提醒 ${pedagogyWarnings.length} 项）${assetSheetPath ? `，素材核验板 reports/${expId}/assets-review-sheet.png` : ''}`);
  for (const pwItem of pedagogyWarnings) {
    console.log(`    ! [${pwItem.code}] (${pwItem.field}) ${pwItem.message}`);
  }
}

if (reviewFailed) {
  unverifiedCount++;
  reviewItems.push(`截图人审脚本失败: ${reviewNotes.error}`);
} else if (!skipCapture) {
  if (reviewNotes.orphans && reviewNotes.orphans.length > 0) {
    for (const o of reviewNotes.orphans) {
      reviewItems.push(`孤字换行嫌疑: "${o.text}" (末行 ${o.lastLinePx}px @ ${o.fontSize}px)`);
    }
  }
  console.log(`[R1-人审截图与孤字扫查] REPORT - 输出 ${reviewNotes.shots.length} 张截图，孤字嫌疑 ${reviewNotes.orphans.length} 处`);
  if (reviewItems.length) {
    for (const ri of reviewItems) console.log(`    ! ${ri}`);
  }
}

// 始终输出真机与教研必查盲区提醒
console.log('--------------------------------------------------');
console.log('  教研与实机人工终核提醒（本地 Chromium 无法替代）：');
console.log('  1. 真机 HYZhengYuan 字体实测宽度（确认顶栏/Toast单行无溢出）与触控手感');
console.log('  2. 教研 P0 红线终核：科学概念/条件限定/防答案前置/模拟不冒充实测（见 pedagogy-review.md）');
console.log('  3. AI 器材素材科学复核（红线 10）：逐件核查 assets-review-sheet.png 试剂色/液位/取材部位/比例/零伪影');
console.log('--------------------------------------------------');

let resultCode;
let symbol;
let exitCode;
let humanMsg;

if (failCount > 0) {
  resultCode = 'FAIL';
  symbol = '✗';
  exitCode = 1;
  humanMsg = `硬门未通过（${passCount}/${TOTAL_GATES} 通过，${failCount} 失败）`;
} else if (skippedCount > 0) {
  resultCode = 'INCOMPLETE';
  symbol = '△';
  exitCode = 1;
  humanMsg = `交付物不全未跑满 8 门（已跑 ${passCount}/${TOTAL_GATES} 通过，${skippedCount} 门缺失未执行）`;
} else if (unverifiedCount > 0) {
  resultCode = 'PENDING_REVIEW';
  symbol = '△';
  exitCode = 3;
  humanMsg = `存在未验证项（${unverifiedCount} 项），须补验后方可交付`;
} else if (reviewItems.length > 0) {
  resultCode = 'PASS_WITH_REVIEW';
  symbol = '★';
  exitCode = 0;
  humanMsg = `8/8 硬门全通过，有 ${reviewItems.length} 项人审线索待裁决`;
} else {
  resultCode = 'PASS';
  symbol = '★';
  exitCode = 0;
  humanMsg = '8/8 硬门全通过，无人审异常，可进入教研与实机终审';
}

writeFileSync(
  resolve(reportDir, 'acceptance-report.json'),
  JSON.stringify({
    expId,
    htmlPath,
    result: resultCode,
    hardPassed: passCount,
    hardTotal: TOTAL_GATES,
    failed: failCount,
    skipped: skippedCount,
    unverified: unverifiedCount,
    reviewCount: reviewItems.length,
    pedagogyWarningCount: pedagogyWarnings.length,
    pedagogyReviewPath,
    assetSheetPath,
    gates: results,
    reviewItems,
    pedagogyWarnings,
    shots: reviewNotes.shots || []
  }, null, 2) + '\n',
  'utf8'
);

// 最后一行固定为稳定机器锚点
console.log(`${symbol} 一键验收：${humanMsg}  RESULT=${resultCode} HARD=${passCount}/${TOTAL_GATES} UNVERIFIED=${unverifiedCount} REVIEW=${reviewItems.length} SKIPPED=${skippedCount}`);
process.exit(exitCode);
