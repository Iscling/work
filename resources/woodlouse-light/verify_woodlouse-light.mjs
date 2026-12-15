#!/usr/bin/env node
import { mkdirSync } from 'fs';
import { join } from 'path';
import { loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_woodlouse-light.mjs <dist/index.html>');
  process.exit(2);
}

const shotsDir = process.env.TX_SHOTS_DIR || '';
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

const pw = await loadPlaywright();
if (!pw) {
  console.error('缺少 Playwright');
  process.exit(2);
}

const browser = await pw.chromium.launch();
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

async function snap(filename) {
  if (shotsDir) {
    await page.screenshot({ path: join(shotsDir, filename) });
  }
}

async function dragFromTo(fromSel, toSel, offsetRatioX = 0.5, offsetRatioY = 0.5) {
  const f = await page.locator(fromSel).boundingBox();
  const t = await page.locator(toSel).boundingBox();
  if (!f || !t) throw new Error(`找不到拖拽元素: ${fromSel} -> ${toSel}`);
  await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width * offsetRatioX, t.y + t.height * offsetRatioY, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(380);
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });

  // 任务 1：误操作（未铺湿土直接点黑纸板 → 红 Toast 纠偏）→ 拖湿土 → 拖黑纸板至右半侧 → 点玻璃板 → 下一步
  await page.click('#wlBlackBoard');
  const soilWarn = await page.textContent('#toast');
  if (!soilWarn || !soilWarn.includes('湿土')) {
    throw new Error(`任务1 未铺湿土点黑纸板应触发红 Toast 纠偏，实测: ${soilWarn}`);
  }
  await dragFromTo('#wlSoilBag', '#wlTray', 0.5, 0.5);
  await dragFromTo('#wlBlackBoard', '#wlTray', 0.75, 0.5);
  await page.click('#wlGlassPlate');
  await page.click('#btnFlow');

  // 任务 2：拖 10 只鼠妇培养皿至盒中央 → 点静置适应 2 分钟 → 等待完成 → 下一步
  await dragFromTo('#wlDish', '#wlTray', 0.5, 0.5);
  await page.click('[data-action-id="btn-acclimate"]');
  await page.waitForTimeout(850);
  await page.click('#btnFlow');

  // 任务 3：未开“透视暗侧”直接点记录 → 红 Toast 纠偏 → 开启“透视暗侧” → 依次记录 3 次并核对左侧黄底表格数据 → 下一步
  await page.click('[data-action-id="btn-record"]');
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
  const qaWarn = await page.textContent('#toast');
  if (!qaWarn || !qaWarn.includes('偶然误差')) {
    throw new Error(`任务4 误选 A 项未触发科学纠偏 Toast，实测: ${qaWarn}`);
  }
  await page.click('[data-action-id="opt-b"]');
  await page.waitForTimeout(150);
  await dragFromTo('#wlTray', '#wlNatureBed', 0.5, 0.5);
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

  if (errors.length) {
    throw new Error('运行期间出现控制台/页面错误: ' + errors.join('; '));
  }

  console.log('PASS verify_woodlouse-light: 4任务8子步+3处误操作纠偏+黄底实时表格+鼠妇迁移+放归自然+嵌套重做弹窗全通关');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_woodlouse-light:', err.message);
  try {
    const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
    console.error('STATE:', JSON.stringify(st));
  } catch (e) {}
  await browser.close();
  process.exit(1);
}
