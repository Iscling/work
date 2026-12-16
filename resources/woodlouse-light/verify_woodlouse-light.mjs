#!/usr/bin/env node
import { createVerifySession } from '../../tools/lib/verify-harness.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_woodlouse-light.mjs <dist/index.html>');
  process.exit(2);
}

const session = await createVerifySession(htmlPath);
const { page, snap, checkpoint, dragFromTo } = session;
let finished = false;

try {
  await session.open();

  // 任务 1：误操作（未铺湿土直接点黑纸板 → 红 Toast 纠偏）→ 拖湿土 → 拖黑纸板至右半侧 → 点玻璃板 → 下一步
  await page.click('#wlBlackBoard');
  await checkpoint('step1-wrong-soil');
  const soilWarn = await page.textContent('#toast');
  if (!soilWarn || !soilWarn.includes('湿土')) {
    throw new Error(`任务1 未铺湿土点黑纸板应触发红 Toast 纠偏，实测: ${soilWarn}`);
  }
  await dragFromTo('#wlSoilBag', '#wlTray', 0.5, 0.5, 380);
  await dragFromTo('#wlBlackBoard', '#wlTray', 0.75, 0.5, 380);
  await page.click('#wlGlassPlate');
  await checkpoint('step1-ready-next');
  await page.click('#btnFlow');

  // 任务 2：拖 10 只鼠妇培养皿至盒中央 → 点静置适应 2 分钟（抓拍关键中间态）→ 等待完成 → 下一步
  await dragFromTo('#wlDish', '#wlTray', 0.5, 0.5, 380);
  await page.click('[data-action-id="btn-acclimate"]');
  await page.waitForTimeout(120);
  await snap('step2-acclimating.png');
  await page.waitForTimeout(750);
  await checkpoint('step2-acclimated');
  await page.click('#btnFlow');

  // 任务 3：未开“透视暗侧”直接点记录 → 红 Toast 纠偏 → 开启“透视暗侧” → 依次记录 3 次并核对左侧黄底表格数据 → 下一步
  await page.click('[data-action-id="btn-record"]');
  await checkpoint('step3-wrong-xray');
  const xrayWarn = await page.textContent('#toast');
  if (!xrayWarn || !xrayWarn.includes('透视暗侧')) {
    throw new Error(`任务3 未开透视点击记录应触发纠偏 Toast，实测: ${xrayWarn}`);
  }
  await page.click('[data-toggle-id="sw-xray"]');
  await page.waitForTimeout(180);
  for (let i = 0; i < 3; i++) {
    await page.click('[data-action-id="btn-record"]');
    await page.waitForTimeout(160);
  }
  await snap('step3-record-table.png');
  const tableText = await page.textContent('#taskList .task-card.is-current .task-table-block');
  if (!tableText || !tableText.includes('9条') || !tableText.includes('7条')) {
    throw new Error(`任务3 左侧黄底表格未实时写入 3 次计数数据，实测: ${tableText}`);
  }
  await page.click('#btnFlow');

  // 任务 4：先误选 A 项触发纠偏 Toast → 选对 B 项 → 拖实验盒至潮湿花坛落叶堆放归自然 → 点完成 → 验证完成态与总结弹窗
  await page.click('[data-action-id="opt-a"]');
  await checkpoint('step4-wrong-opt');
  const qaWarn = await page.textContent('#toast');
  if (!qaWarn || !qaWarn.includes('偶然误差')) {
    throw new Error(`任务4 误选 A 项未触发科学纠偏 Toast，实测: ${qaWarn}`);
  }
  await page.click('[data-action-id="opt-b"]');
  await page.waitForTimeout(150);
  await dragFromTo('#wlTray', '#wlNatureBed', 0.5, 0.5, 380);
  await page.click('#btnFlow');
  await page.waitForTimeout(100);
  await snap('step5-report-modal.png');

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
    throw new Error('完成态折叠卡片或教研标准 3 卡实验报告单不符合契约: ' + JSON.stringify(doneCheck));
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
  await page.waitForTimeout(100);
  const resetState = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (resetState.currentTaskIndex !== 0 || resetState.expDirty || resetState.toast.visible) {
    throw new Error('整实验重置后未回到任务 1 干净初始态');
  }

  finished = true;
  const audit = await session.finish();
  console.log(`PASS verify_woodlouse-light: 4任务8子步+3处误操作纠偏+连续UX巡检(${audit.framesScanned}帧/抖动${audit.maxSafeJitterPx}px)+全流程埋点(${audit.bridge.trackTotal}条)全通关`);
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_woodlouse-light:', err.message);
  try {
    if (!finished) {
      const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
      console.error('STATE:', JSON.stringify(st));
    }
  } catch (e) {}
  if (!finished) await session.browser.close();
  process.exit(1);
}
