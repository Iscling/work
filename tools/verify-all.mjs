#!/usr/bin/env node
/**
 * 任务式互动实验一键验收总编排器（固定 10 道硬门 + R1 截图/孤字/教研待审线索）
 * 严格遵循：
 *  1) ①参数校验 → ②环境预检(ENV_NOT_READY) → ③执行
 *  2) 固定分母 TOTAL_GATES = 10，缺件绝不缩分母
 *  3) 结构化判定（不靠搜索 stdout 文本放行）
 *  4) 明细先打，最后一行永远是六态机器锚点（★仅限真通过，△表示缺件/未验完）
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { resolve, basename, dirname } from 'path';
import { ROOT_DIR, loadPlaywright, resolveDistHtml } from './lib/common.mjs';
import { runG1 } from './gates/g1-static-contract.mjs';
import { runG2 } from './gates/g2-cr94-baseline.mjs';
import { runG3 } from './gates/g3-viewport-layout.mjs';
import { runG4 } from './gates/g4-safe-area-toast.mjs';
import { runG5 } from './gates/g5-panel-collapse.mjs';
import { runG6 } from './gates/g6-interaction-drag-guide.mjs';
import { runG7 } from './gates/g7-reset-summary.mjs';
import { runG8 } from './gates/g8-resource-verify-budget.mjs';
import { runG9 } from './gates/g9-pedagogical-compliance.mjs';
import { runG10 } from './gates/g10-performance-budget.mjs';
import { runCaptureReview } from './capture-review.mjs';

const TOTAL_GATES = 10;

const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
const skipCapture = process.argv.includes('--no-capture');
const release = process.argv.includes('--release');

// ① 参数校验先行
if (!targetArg) {
  console.error('用法: node tools/verify-all.mjs <实验ID 或 dist/xxx/index.html> [--no-capture] [--release]');
  process.exit(2);
}

const htmlPath = resolveDistHtml(targetArg);
if (!htmlPath || !existsSync(htmlPath)) {
  console.error(`找不到待检产物 HTML（请先运行 node tools/build.mjs ${targetArg}）`);
  process.exit(2);
}

const expId = basename(dirname(htmlPath));

console.log('==================================================');
console.log(`  任务式互动实验 · 一键验收（v2.0${release ? ' · RELEASE' : ''}） · ${expId}`);
console.log('==================================================');

// ② 环境预检（缺 Playwright 立即中止，避免误诊资源坏了）
const pw = await loadPlaywright();
if (!pw) {
  console.log('');
  console.log('  [环境未就绪] 未检测到 Playwright，无法执行 G3–G10 真实浏览器门禁。');
  console.log('  请先安装依赖后重跑：');
  console.log('    npm i -D playwright && npx playwright install chromium');
  console.log('--------------------------------------------------');
  console.log(`✗ 一键验收未开跑：缺少 Playwright  RESULT=ENV_NOT_READY HARD=0/${TOTAL_GATES} UNVERIFIED=0 REVIEW=0 SKIPPED=${TOTAL_GATES}`);
  process.exit(2);
}

const results = [];
let browser = null;
let reviewNotes = { shots: [], orphans: [] };
let reviewFailed = false;

try {
  // 静态门 G1 / G2（Cr94 基线）
  results.push(runG1(htmlPath));
  results.push(runG2(htmlPath));

  // 浏览器门 G3–G10（复用单浏览器提速）
  browser = await pw.chromium.launch();
  results.push(await runG3(htmlPath, browser));
  results.push(await runG4(htmlPath, browser));
  results.push(await runG5(htmlPath, browser));
  results.push(await runG6(htmlPath, browser));
  results.push(await runG7(htmlPath, browser));
  results.push(await runG8(htmlPath, browser, expId));
  results.push(await runG9(htmlPath, browser, { release }));
  results.push(await runG10(htmlPath, browser));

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
const reviewItems = [];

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
  if (Array.isArray(r.advisories) && r.advisories.length) {
    for (const adv of r.advisories) {
      reviewItems.push(adv);
    }
  }
}

try {
  const rawHtmlForReview = readFileSync(htmlPath, 'utf8');
  const cm = rawHtmlForReview.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (cm) {
    const cfgObj = JSON.parse(cm[1]);
    if (cfgObj.meta && cfgObj.meta.visualMode === 'schematic-only') {
      reviewItems.push(`视觉模式为 schematic-only（理由：${cfgObj.meta.schematicReason || '未填'}）— 请人工确认是否应改用真实专业棚拍器材`);
    }
  }
} catch (e) {}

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
}

if (reviewItems.length) {
  for (const ri of reviewItems) console.log(`    ! ${ri}`);
}

// 始终输出真机必查盲区提醒
console.log('--------------------------------------------------');
console.log('  实机人工终核提醒（本地 Chromium 无法替代）：');
console.log('  1. 真机 HYZhengYuan 字体实测宽度（确认顶栏/Toast单行无溢出）');
console.log('  2. 学习机真机触控拖拽手感与边缘手势防误触');
console.log('  3. 学科科学性与前置 resetMode 真实询问核对（对照 specs/pedagogical-standards.md 十大红线）');
console.log('  4. 专业器材形制与视角一致性终核（上线前运行 --release 签署素材科学性复核）');
console.log('--------------------------------------------------');

// 保存结构化验收报告 JSON
const reportDir = resolve(ROOT_DIR, 'reports', expId);
mkdirSync(reportDir, { recursive: true });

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
  humanMsg = `交付物不全未跑满 ${TOTAL_GATES} 门（已跑 ${passCount}/${TOTAL_GATES} 通过，${skippedCount} 门缺失未执行）`;
} else if (unverifiedCount > 0) {
  resultCode = 'PENDING_REVIEW';
  symbol = '△';
  exitCode = 3;
  humanMsg = `存在未验证项（${unverifiedCount} 项），须补验后方可交付`;
} else if (reviewItems.length > 0) {
  resultCode = 'PASS_WITH_REVIEW';
  symbol = '★';
  exitCode = 0;
  humanMsg = `${TOTAL_GATES}/${TOTAL_GATES} 硬门全通过，有 ${reviewItems.length} 项人审线索待裁决`;
} else {
  resultCode = 'PASS';
  symbol = '★';
  exitCode = 0;
  humanMsg = `${TOTAL_GATES}/${TOTAL_GATES} 硬门全通过，无人审异常，可进入实机与学科终审`;
}

writeFileSync(
  resolve(reportDir, 'acceptance-report.json'),
  JSON.stringify({
    expId,
    htmlPath,
    release,
    result: resultCode,
    hardPassed: passCount,
    hardTotal: TOTAL_GATES,
    failed: failCount,
    skipped: skippedCount,
    unverified: unverifiedCount,
    reviewCount: reviewItems.length,
    gates: results,
    reviewItems,
    shots: reviewNotes.shots || []
  }, null, 2) + '\n',
  'utf8'
);

// 最后一行固定为稳定机器锚点
console.log(`${symbol} 一键验收：${humanMsg}  RESULT=${resultCode} HARD=${passCount}/${TOTAL_GATES} UNVERIFIED=${unverifiedCount} REVIEW=${reviewItems.length} SKIPPED=${skippedCount}`);
process.exit(exitCode);
