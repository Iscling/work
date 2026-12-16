#!/usr/bin/env node
import { createVerifySession } from '../../tools/lib/verify-harness.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_earthworm-light.mjs <dist/index.html>');
  process.exit(2);
}

const session = await createVerifySession(htmlPath);
const { page, snap, checkpoint, dragFromTo } = session;
let finished = false;

async function setCounts(counts) {
  for (const key of ['light', 'mid', 'dark']) {
    const n = counts[key] || 0;
    for (let i = 0; i < n; i++) {
      await page.click(`[data-zone-inc="${key}"]`);
    }
  }
  await page.waitForTimeout(100);
}

try {
  await session.open();

  // 步骤 1：误操作（未放蚯蚓先点黑纸盒盖 → 红色纠偏 Toast）→ 拖培养皿放蚯蚓 → 拖黑纸盖 → 拖透明盖 → 误开“右侧改干土”多变量纠偏 → 恢复湿土 → 下一步
  await page.click('#ewDarkCover');
  await checkpoint('step1-wrong-cover');
  const earlyCoverWarn = await page.textContent('#toast');
  if (!earlyCoverWarn || !earlyCoverWarn.includes('蚯蚓')) {
    throw new Error(`步骤1 未放蚯蚓先点盒盖应触发纠偏 Toast，实测: ${earlyCoverWarn}`);
  }
  await dragFromTo('#ewDish', '#ewBox', 0.5, 0.5, 340);
  await dragFromTo('#ewDarkCover', '#ewBox', 0.72, 0.5, 340);
  await dragFromTo('#ewClearCover', '#ewBox', 0.28, 0.5, 340);
  await page.click('[data-toggle-id="sw-dry-soil"]');
  await page.waitForTimeout(120);
  await checkpoint('step1-multi-var-warn');
  const multiVarWarn = await page.textContent('#toast');
  if (!multiVarWarn || !multiVarWarn.includes('多个条件')) {
    throw new Error(`步骤1 开启右侧改干土应触发单一变量纠偏 Toast，实测: ${multiVarWarn}`);
  }
  await page.click('[data-toggle-id="sw-dry-soil"]');
  await page.waitForTimeout(120);
  await snap('step-1-setup.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(150);

  // 步骤 2：猜想 → 3 次计时、揭盖、逐区计数与记录（含未满 10 条纠偏、超过 10 条上限拦截、对调明暗验证）
  await page.click('[data-choice-id="dark"]');
  await page.waitForTimeout(120);
  await snap('step-2-predict-timer.png');

  // 第 1 次（1 / 1 / 8）
  await page.click('[data-action-id="btn-timer"]');
  await page.waitForTimeout(160);
  await checkpoint('step2-timer-running');
  await page.waitForTimeout(1120);
  await page.click('[data-action-id="btn-uncover"]');
  await page.waitForTimeout(150);

  // 误操作：未数满 10 条直接点击记录
  await page.click('[data-action-id="btn-record-trial"]');
  await checkpoint('step2-under-10-warn');
  const underTenWarn = await page.textContent('#toast');
  if (!underTenWarn || !underTenWarn.includes('10 条')) {
    throw new Error(`步骤2 未数清 10 条点击记录应触发纠偏 Toast，实测: ${underTenWarn}`);
  }

  await setCounts({ light: 1, mid: 1, dark: 8 });

  // 误操作：总数已达 10 条再点加号 → 拦截提示
  await page.click('[data-zone-inc="dark"]');
  const maxTenWarn = await page.textContent('#toast');
  if (!maxTenWarn || !maxTenWarn.includes('10 条')) {
    throw new Error(`步骤2 计数超过 10 条应触发上限拦截 Toast，实测: ${maxTenWarn}`);
  }
  await snap('error-max-10.png');
  await page.click('[data-action-id="btn-record-trial"]');
  await page.waitForTimeout(150);

  // 第 2 次（对调明暗位置后 1 / 0 / 9）
  await page.click('[data-toggle-id="sw-swap-sides"]');
  await page.waitForTimeout(150);
  await checkpoint('step2-swapped-sides');
  await page.click('[data-action-id="btn-timer"]');
  await page.waitForTimeout(1280);
  await page.click('[data-action-id="btn-uncover"]');
  await page.waitForTimeout(150);
  await setCounts({ light: 1, mid: 0, dark: 9 });
  await page.click('[data-action-id="btn-record-trial"]');
  await page.waitForTimeout(150);

  // 第 3 次（2 / 1 / 7）
  await page.click('[data-action-id="btn-timer"]');
  await page.waitForTimeout(1280);
  await page.click('[data-action-id="btn-uncover"]');
  await page.waitForTimeout(150);
  await setCounts({ light: 2, mid: 1, dark: 7 });
  await page.click('[data-action-id="btn-record-trial"]');
  await page.waitForTimeout(180);
  await snap('step-2-count-trials.png');

  const tableText = await page.textContent('#taskList .task-card.is-current .task-table-block');
  if (!tableText || !tableText.includes('8条') || !tableText.includes('9条') || !tableText.includes('7条')) {
    throw new Error(`步骤2 左侧记录表未写入 3 次计数数据，实测: ${tableText}`);
  }
  await page.click('#btnFlow');
  await page.waitForTimeout(150);

  // 步骤 3：误选明亮结论触发纠偏 → 选对黑暗结论 → 下一步
  await page.click('[data-choice-id="opt-light"]');
  await checkpoint('step3-wrong-conclusion');
  const wrongConclusion = await page.textContent('#toast');
  if (!wrongConclusion || !wrongConclusion.includes('黑暗')) {
    throw new Error(`步骤3 误选明亮端应触发纠偏 Toast，实测: ${wrongConclusion}`);
  }
  await page.click('[data-choice-id="opt-dark"]');
  await page.waitForTimeout(150);
  await snap('step-3-conclude.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(150);

  // 步骤 4：拖实验盒至右侧湿润土壤放归 → 点击完成 → 核对 3 卡标准实验报告单
  await dragFromTo('#ewBox', '#ewHabitat', 0.5, 0.5, 340);
  await snap('step-4-release.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(120);
  await snap('summary-report.png');

  const doneCheck = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#taskList .task-card'));
    const reportItems = Array.from(document.querySelectorAll('#summaryCards .summary-item'));
    return {
      allDone: cards.length === 4 && cards.every(c => c.classList.contains('is-complete')),
      summaryOpen: !document.getElementById('summaryModal').classList.contains('is-hidden'),
      summaryCards: reportItems.length,
      reportKeys: reportItems.map(el => el.getAttribute('data-report-key')),
      reportTitles: reportItems.map(el => (el.querySelector('.summary-item-title') || {}).textContent || '')
    };
  });
  if (
    !doneCheck.allDone ||
    !doneCheck.summaryOpen ||
    doneCheck.summaryCards !== 3 ||
    doneCheck.reportKeys.join(',') !== 'phenomenon,conclusion,cautions' ||
    doneCheck.reportTitles.join(',') !== '实验现象,实验结论,注意事项'
  ) {
    throw new Error('完成态或标准 3 卡实验报告单不符合契约: ' + JSON.stringify(doneCheck));
  }

  // 全流程协议复核：结果报告页触发宿主 onBeforeClose 不得误报 FT64773414 或伪造 FT64773413
  await session.auditReportClose();

  // 验证从总结弹窗触发全实验二次确认重做并彻底复位
  await page.click('#btnSummaryRestart');
  const activeId = await page.evaluate(() => document.activeElement && document.activeElement.id);
  if (activeId !== 'btnCancelReset') {
    throw new Error(`二次确认重置弹窗默认焦点应为 btnCancelReset，实测: ${activeId}`);
  }
  await page.click('#btnConfirmReset');
  await page.waitForTimeout(120);
  const resetState = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (resetState.currentTaskIndex !== 0 || resetState.expDirty || resetState.toast.visible) {
    throw new Error('整实验重置后未回到步骤 1 干净初始态: ' + JSON.stringify(resetState));
  }

  finished = true;
  const audit = await session.finish();
  console.log(`PASS verify_earthworm-light: 4任务+3次明暗对照计数+连续UX巡检(${audit.framesScanned}帧/抖动${audit.maxSafeJitterPx}px)+全流程埋点(${audit.bridge.trackTotal}条)全通关`);
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_earthworm-light:', err.message);
  try {
    if (!finished) {
      const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
      console.error('STATE:', JSON.stringify(st));
    }
  } catch (e) {}
  if (!finished) await session.browser.close();
  process.exit(1);
}
