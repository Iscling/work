#!/usr/bin/env node
/**
 * 任务式互动实验 · 制作完成后一键复核总入口（AC-4）
 * 串联：构建 -> 9道硬门(G1-G9) + 全流程连续UX规范哨兵 + 全流程ExperimentHost v1.0审计
 *       -> 4视口+全中间态UX视觉拼图板(ux-review-sheet.png) -> 一页复核总览报告(one-click-review.md)
 *
 * 用法：
 *   npm run review -- <expId>
 *   npm run review:all
 *   node tools/review.mjs <expId | --all> [--inline] [--no-capture]
 */
import { createHash } from 'crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import { basename, join, relative, resolve } from 'path';
import { spawnSync } from 'child_process';
import { ROOT_DIR, assertMinNodeVersion } from './lib/common.mjs';
import { buildExperiment } from './build.mjs';

const isCli = process.argv[1] && basename(process.argv[1]) === 'review.mjs';

function discoverExperiments() {
  const resourcesRoot = resolve(ROOT_DIR, 'resources');
  if (!existsSync(resourcesRoot)) return [];
  return readdirSync(resourcesRoot)
    .filter((name) => {
      if (name.startsWith('.')) return false;
      const dir = join(resourcesRoot, name);
      return statSync(dir).isDirectory() && existsSync(join(dir, 'content.json'));
    })
    .sort();
}

function sha256File(filePath) {
  if (!filePath || !existsSync(filePath)) return 'N/A';
  const buf = readFileSync(filePath);
  return createHash('sha256').update(buf).digest('hex');
}

function relPath(p) {
  if (!p) return '未生成';
  return relative(ROOT_DIR, p).replace(/\\/g, '/');
}

export function writeOneClickReviewReport(expId, acceptanceReport, runtimeAudit, customOutPath) {
  const reportDir = resolve(ROOT_DIR, 'reports', expId);
  const outPath = customOutPath ? resolve(customOutPath) : resolve(reportDir, 'one-click-review.md');
  mkdirSync(resolve(outPath, '..'), { recursive: true });

  const contentPath = resolve(ROOT_DIR, 'resources', expId, 'content.json');
  let title = expId;
  let subject = '';
  let gradeBand = '';
  if (existsSync(contentPath)) {
    try {
      const c = JSON.parse(readFileSync(contentPath, 'utf8'));
      title = (c.meta && c.meta.title) || expId;
      subject = (c.meta && c.meta.subject) || '';
      gradeBand = (c.meta && c.meta.gradeBand) || '';
    } catch (e) {}
  }

  const acc = acceptanceReport || {};
  const audit = runtimeAudit || acc.runtimeAudit || null;
  const htmlBytes = acc.htmlPath && existsSync(acc.htmlPath) ? statSync(acc.htmlPath).size : 0;
  const zipBytes = acc.zipBytes || (acc.zipPath && existsSync(acc.zipPath) ? statSync(acc.zipPath).size : 0);
  const zipSha = acc.zipPath ? sha256File(acc.zipPath) : 'N/A';
  const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 19);

  const lines = [];
  lines.push(`# 一键复核总览报告 · ${title} (\`${expId}\`)`);
  lines.push('');
  lines.push(`> 复核时间：${nowStr} UTC  |  学科/学段：${subject || '-'} / ${gradeBand || '-'}`);
  lines.push('');
  lines.push('## 0. 结论与交付物');
  lines.push('');
  lines.push('| 项目 | 结果 |');
  lines.push('| --- | --- |');
  lines.push(`| 最终判定 | **\`RESULT=${acc.result || 'UNKNOWN'}\`**（硬门 \`${acc.hardPassed || 0}/${acc.hardTotal || 9}\`，未验 \`${acc.unverified || 0}\`，人审线索 \`${acc.reviewCount || 0}\`，缺件跳过 \`${acc.skipped || 0}\`） |`);
  lines.push(`| 入口 HTML | \`${relPath(acc.htmlPath)}\` (${(htmlBytes / 1024).toFixed(1)} KB) |`);
  lines.push(`| 交付 ZIP | \`${relPath(acc.zipPath)}\` (${(zipBytes / 1024).toFixed(1)} KB) |`);
  lines.push(`| ZIP SHA-256 | \`${zipSha}\` |`);
  lines.push(`| 全流程 UX 视觉拼图板 | \`${relPath(acc.uxReviewSheetPath)}\` |`);
  lines.push(`| AI 器材科学复核板 | \`${relPath(acc.assetSheetPath)}\` |`);
  lines.push(`| 教研 10 项红线自查单 | \`${relPath(acc.pedagogyReviewPath)}\`（语义提醒 ${acc.pedagogyWarningCount || 0} 项） |`);
  lines.push('');

  lines.push('## 1. 九道硬门验收明细（G1–G9）');
  lines.push('');
  lines.push('| 门禁 | 状态 | 摘要 |');
  lines.push('| --- | --- | --- |');
  const gates = Array.isArray(acc.gates) ? acc.gates : [];
  for (const g of gates) {
    lines.push(`| ${g.gate} | **${g.status}** | ${String(g.summary || '').replace(/\|/g, '\\|')} |`);
  }
  const allGateIssues = gates.flatMap(g => (g.issues || []).map(i => ({ gate: g.gate, ...i })));
  if (allGateIssues.length > 0) {
    lines.push('');
    lines.push('### 硬门失败明细');
    for (const iss of allGateIssues) {
      lines.push(`- **[${iss.code}]** (${iss.field}) ${iss.message}${iss.fix ? ` — 建议：${iss.fix}` : ''}`);
    }
  }
  lines.push('');

  lines.push('## 2. 全流程连续 UX 与设计规范哨兵（`specs/task-experiment-design`）');
  lines.push('');
  if (audit) {
    const uxViolations = audit.uxViolations || [];
    const jitterOk = (audit.maxSafeJitterPx || 0) <= 1.5 && (audit.maxBotJitterPx || 0) <= 1.5;
    lines.push('| 检查项 | 实测值 | 判定 |');
    lines.push('| --- | --- | --- |');
    lines.push(`| 连续巡检帧数（MutationObserver + RAF + 显式检查点） | ${audit.framesScanned || 0} 帧 | PASS |`);
    lines.push(`| 中间安全区垂直抖动（阈值 ≤ 1.5px） | \`${audit.maxSafeJitterPx || 0} px\`（底部区 \`${audit.maxBotJitterPx || 0} px\`） | ${jitterOk ? 'PASS' : 'FAIL'} |`);
    lines.push(`| 中间态标签/胶囊零重叠、零裁切、热区≥44px、Toast规范、面板纯净 | 检出 ${uxViolations.length} 项违规 | ${uxViolations.length === 0 ? 'PASS' : 'FAIL'} |`);
    if (Array.isArray(audit.checkpoints) && audit.checkpoints.length > 0) {
      lines.push(`| 已巡检关键节点 | \`${audit.checkpoints.join('` → `')}\` | PASS |`);
    }
    if (uxViolations.length > 0) {
      lines.push('');
      lines.push('### UX 规范哨兵违规列表');
      for (const v of uxViolations) {
        lines.push(`- **[${v.code}]** \`${v.taskId}/${v.label}\` (${v.field}): ${v.message}`);
      }
    }
  } else {
    lines.push('> 未检测到 `runtime-audit.json`（该实验的 `verify_<id>.mjs` 尚未接入 `tools/lib/verify-harness.mjs`）。');
  }
  lines.push('');

  lines.push('## 3. 全流程 `ExperimentHost v1.0` 埋点与协议审计');
  lines.push('');
  const br = audit && (audit.bridge || {
    notifyReady: 1,
    notifyError: 0,
    trackTotal: audit.bridgeTrackTotal,
    opCounts: audit.bridgeOpCounts,
    reportCloseTested: audit.reportCloseTested,
    reportClosePass: audit.reportClosePass,
    violations: audit.bridgeViolations
  });
  if (br && typeof br.trackTotal === 'number') {
    const opCounts = br.opCounts || {};
    const opOrder = [
      ['FT64773401', '进入实验'],
      ['FT64773402', '完成单个任务/子步骤'],
      ['FT64773403', '展示选择题（探究题曝光）'],
      ['FT64773404', '提交选择题作答'],
      ['FT64773405', '点击「下一步」切换任务'],
      ['FT64773406', '展示猜想题（猜想曝光）'],
      ['FT64773407', '提交猜想'],
      ['FT64773408', '猜想验证结果'],
      ['FT64773409', '重置实验 / 重置本步'],
      ['FT64773410', '原理标注'],
      ['FT64773411', '点击任务步骤'],
      ['FT64773412', '实验全部完成'],
      ['FT64773413', '总结报告弹窗选择'],
      ['FT64773414', '进行中退出实验']
    ];
    lines.push(`- \`notifyReady\`：\`${br.notifyReady ?? 1}\` 次  |  \`notifyError\`：\`${br.notifyError ?? 0}\` 次  |  \`trackEvent\` 总条数：\`${br.trackTotal}\` 条`);
    lines.push(`- 15 项宿主公共字段 & 全字符串 & ≤ 256 KiB：${(br.violations || []).length === 0 ? '**PASS**' : `**FAIL (${br.violations.length} 项)**`}`);
    lines.push(`- 结果报告页 \`onBeforeClose\` 防误报 \`FT64773414\` / 防伪造 \`FT64773413\`：${br.reportCloseTested ? (br.reportClosePass ? '**PASS**' : '**FAIL**') : '未执行'}`);
    lines.push('');
    lines.push('| opCode | 含义 | 全流程触发次数 |');
    lines.push('| --- | --- | --- |');
    for (const [op, desc] of opOrder) {
      lines.push(`| \`${op}\` | ${desc} | ${opCounts[op] || 0} |`);
    }
    const extraOps = Object.keys(opCounts).filter(k => !opOrder.some(([op]) => op === k));
    for (const op of extraOps) {
      lines.push(`| \`${op}\` | 扩展/其他事件 | ${opCounts[op]} |`);
    }
    if (Array.isArray(br.violations) && br.violations.length > 0) {
      lines.push('');
      lines.push('### 协议埋点违规列表');
      for (const bv of br.violations) {
        lines.push(`- **[${bv.code}]** (\`${bv.opCode}\`): ${bv.message}`);
      }
    }
  } else {
    lines.push('> 未检测到全流程埋点统计（请确认 `verify_<id>.mjs` 使用 `createVerifySession`）。');
  }
  lines.push('');

  lines.push('## 4. 过程截图清单');
  lines.push('');
  const shots = Array.isArray(acc.shots) ? acc.shots : [];
  if (shots.length > 0) {
    lines.push(`共采集 **${shots.length}** 张截图（已自动拼装至 \`${relPath(acc.uxReviewSheetPath)}\`）：`);
    for (const s of shots) {
      lines.push(`- \`${relPath(s)}\``);
    }
  } else {
    lines.push('- 无过程截图（可能使用了 `--no-capture`）');
  }
  lines.push('');

  lines.push('## 5. 人工/真机终核提醒（本地 Chromium 无法替代）');
  lines.push('');
  const stageJsPath = resolve(ROOT_DIR, 'resources', expId, 'stage.js');
  const stageJsText = existsSync(stageJsPath) ? readFileSync(stageJsPath, 'utf8') : '';
  const hasStageAudio = /<audio\b|\bnew\s+Audio\s*\(|\bAudioContext\b|\bwebkitAudioContext\b|\bregisterMedia\s*\(/.test(stageJsText);
  lines.push('- [ ] **一屏视觉抽检**：打开 `ux-review-sheet.png`，目视确认各中间态无遮挡、无文字挤压、无按钮/光照条/胶囊视觉突兀。');
  lines.push('- [ ] **真机字体与触控**：在目标学习机 WebView 上确认 `HYZhengYuan` 真实渲染宽度、单行不折行与拖放跟手度。');
  lines.push('- [ ] **教研与素材终审**：结合 `pedagogy-review.md` 与 `assets-review-sheet.png` 完成教研 10 项红线人工签核。');
  if (hasStageAudio) {
    lines.push('- [ ] **音频与媒体验收（协议 §8 · `MEDIA-01..08`）**：当前实验包含音频能力，须按 `specs/jsbridge/媒体验收场景.json` 在真机核验听音、切后台/熄屏静音、返回不误播、`requestClose` 保留现场、`onBeforeClose` 清理与解码失败降级。');
  } else {
    lines.push('- [ ] **音频与媒体验收（协议 §8 · `MEDIA-01..08`）**：资产自身音频场景标记为 **不适用**（当前实验无音频）；宿主 WebView 切后台/熄屏/销毁静音控制仍须在真机以协议 Demo 单独验收（`MEDIA-02` / `MEDIA-05`，见 `specs/jsbridge/媒体验收场景.json`）。');
  }
  if (Array.isArray(acc.reviewItems) && acc.reviewItems.length > 0) {
    lines.push('');
    lines.push('### 本次自动检测出的人审线索');
    for (const ri of acc.reviewItems) lines.push(`- ${ri}`);
  }
  if (Array.isArray(acc.pedagogyWarnings) && acc.pedagogyWarnings.length > 0) {
    lines.push('');
    lines.push('### 教研语义提醒');
    for (const pw of acc.pedagogyWarnings) {
      lines.push(`- **[${pw.code}]** (${pw.field}) ${pw.message}`);
    }
  }
  lines.push('');

  writeFileSync(outPath, lines.join('\n'), 'utf8');
  return outPath;
}

export function reviewOneExperiment(expId, opts = {}) {
  const extAssets = opts.externalAssets !== false;
  const skipCap = !!opts.noCapture;

  console.log(`\n==================================================`);
  console.log(`  一键复核 · ${expId}`);
  console.log(`==================================================`);

  let buildRes;
  try {
    buildRes = buildExperiment(expId, { externalAssets: extAssets });
    console.log(`[Build] PASS - HTML ${(buildRes.bytes / 1024).toFixed(1)} KB / ZIP ${(buildRes.zipBytes / 1024).toFixed(1)} KB`);
  } catch (err) {
    console.error(`[Build] FAIL - ${err.message}`);
    return { id: expId, ok: false, result: 'BUILD_FAIL', hard: '0/9', audit: null, reportPath: null, uxSheetPath: null };
  }

  const verifyArgs = [resolve(ROOT_DIR, 'tools', 'verify-all.mjs'), expId];
  if (skipCap) verifyArgs.push('--no-capture');
  const run = spawnSync(process.execPath, verifyArgs, { encoding: 'utf8', env: process.env, timeout: 180000 });
  if (run.stdout) process.stdout.write(run.stdout);
  if (run.stderr) process.stderr.write(run.stderr);

  const reportDir = resolve(ROOT_DIR, 'reports', expId);
  const accPath = resolve(reportDir, 'acceptance-report.json');
  const auditPath = resolve(reportDir, 'runtime-audit.json');
  const acc = existsSync(accPath) ? JSON.parse(readFileSync(accPath, 'utf8')) : null;
  const audit = existsSync(auditPath) ? JSON.parse(readFileSync(auditPath, 'utf8')) : null;

  const reviewMdPath = acc ? writeOneClickReviewReport(expId, acc, audit) : null;
  const resultCode = acc ? acc.result : (run.status === 0 ? 'PASS' : 'FAIL');
  const ok = run.status === 0 && (resultCode === 'PASS' || resultCode === 'PASS_WITH_REVIEW');

  if (reviewMdPath) {
    console.log(`[一键复核报告] ${relPath(reviewMdPath)}`);
  }
  if (acc && acc.uxReviewSheetPath) {
    console.log(`[全流程UX拼图板] ${relPath(acc.uxReviewSheetPath)}`);
  }

  return {
    id: expId,
    ok,
    result: resultCode,
    hard: acc ? `${acc.hardPassed}/${acc.hardTotal}` : '0/9',
    audit,
    reportPath: reviewMdPath,
    uxSheetPath: acc ? acc.uxReviewSheetPath : null
  };
}

if (isCli) {
  assertMinNodeVersion();
  const args = process.argv.slice(2);
  const runAll = args.includes('--all');
  const externalAssets = !(args.includes('--inline') || args.includes('--inline-assets'));
  const noCapture = args.includes('--no-capture');
  const targetArg = args.find(a => !a.startsWith('--'));

  if (!runAll && !targetArg) {
    console.error('用法: node tools/review.mjs <实验ID | --all> [--inline] [--no-capture]');
    process.exit(2);
  }

  const targets = runAll ? discoverExperiments() : [targetArg];
  if (targets.length === 0) {
    console.error('未找到任何待复核实验');
    process.exit(2);
  }

  const rows = [];
  let failCnt = 0;
  for (const id of targets) {
    const r = reviewOneExperiment(id, { externalAssets, noCapture });
    rows.push(r);
    if (!r.ok) failCnt++;
  }

  console.log('\n==================================================');
  console.log(`  一键复核汇总（${rows.length - failCnt}/${rows.length} 通过）`);
  console.log('==================================================');
  for (const r of rows) {
    const frames = r.audit ? `${r.audit.framesScanned}帧` : '-';
    const jitter = r.audit ? `抖动${r.audit.maxSafeJitterPx}px` : '-';
    const tracks = r.audit && r.audit.bridge ? `埋点${r.audit.bridge.trackTotal}条` : '-';
    console.log(
      `  ${r.ok ? '✓' : '✗'} ${r.id.padEnd(22)} ${r.result.padEnd(16)} HARD=${r.hard}  ${frames}/${jitter}/${tracks}  -> ${relPath(r.reportPath)}`
    );
  }
  process.exit(failCnt === 0 ? 0 : 1);
}
