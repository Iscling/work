#!/usr/bin/env node
import { mkdirSync } from 'fs';
import { join } from 'path';
import { loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_onion-epidermis-slide.mjs <dist/index.html>');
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

async function dragFromTo(fromSel, toSel, rx = 0.5, ry = 0.5) {
  const f = await page.locator(fromSel).boundingBox();
  const t = await page.locator(toSel).boundingBox();
  if (!f || !t) throw new Error(`找不到拖拽元素: ${fromSel} -> ${toSel}`);
  await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width * rx, t.y + t.height * ry, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(360);
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });

  // 任务 1：误点洋葱外侧紫皮 → 红 Toast 纠偏；拖清水瓶滴 2 滴（触发后续滴水过多溢水试错）；点凹面内侧取材 → 下一步
  await page.click('#oeOnionOuter');
  const outerWarn = await page.textContent('#toast');
  if (!outerWarn || !outerWarn.includes('内侧')) {
    throw new Error(`任务1 点洋葱外侧紫皮应触发内侧取材纠偏 Toast，实测: ${outerWarn}`);
  }
  await dragFromTo('#oeWaterBottle', '#oeSlideZone');
  await dragFromTo('#oeWaterBottle', '#oeSlideZone');
  const t1Panel = await page.textContent('#taskList .task-card.is-current');
  if (!t1Panel || !t1Panel.includes('偏多')) {
    throw new Error(`任务1 滴加 2 滴清水应提示偏多状态，实测: ${t1Panel}`);
  }
  await page.click('#oeOnionInner');
  await page.waitForTimeout(120);
  await page.click('#btnFlow');

  // 任务 2：拖盖玻片 → 先试错选“水平直接平扣”出气泡 Toast → 改选 45° 缓放 → 触发“滴水过多溢水”试错 → 拖吸水纸吸除 → 误先拖吸水纸未滴碘液纠偏 → 拖棕色碘液瓶 → 拖吸水纸吸引染色 → 下一步
  await dragFromTo('#oeCoverslip', '#oeSlideZone');
  await page.click('[data-action-id="cover-flat"]');
  const bubbleWarn = await page.textContent('#toast');
  if (!bubbleWarn || !bubbleWarn.includes('气泡')) {
    throw new Error(`任务2 水平平扣盖片应触发气泡试错 Toast，实测: ${bubbleWarn}`);
  }
  await snap('step2-bubbles-trial.png');
  await page.click('[data-action-id="cover-45"]');
  await page.waitForTimeout(680);
  const overflowWarn = await page.textContent('#toast');
  if (!overflowWarn || !overflowWarn.includes('溢水')) {
    throw new Error(`任务2 滴水过多 45° 盖片后应触发溢水试错并提示吸除，实测: ${overflowWarn}`);
  }
  // 拖吸水纸吸除溢水
  await dragFromTo('#oeAbsorbentPaper', '#oeSlideZone');
  // 误操作：未滴碘液先拖吸水纸
  await dragFromTo('#oeAbsorbentPaper', '#oeSlideZone');
  const noIodineWarn = await page.textContent('#toast');
  if (!noIodineWarn || !noIodineWarn.includes('碘液')) {
    throw new Error(`任务2 未滴碘液拖吸水纸应提示先滴加碘液，实测: ${noIodineWarn}`);
  }
  // 拖棕色碘液滴瓶 → 拖吸水纸吸引扩散
  await dragFromTo('#oeIodineBottle', '#oeSlideZone');
  await dragFromTo('#oeAbsorbentPaper', '#oeSlideZone');
  await page.waitForTimeout(760);
  await page.click('#btnFlow');

  // 任务 3：未居中直接切 40× → 触发目标移出视野教学试错 → 切回 10× → 粗调焦 → 按倒立成像向右下移装片居中 → 切 40× → 细调焦 → 下一步
  await page.click('#oeLens40');
  const lostWarn = await page.textContent('#toast');
  if (!lostWarn || !lostWarn.includes('移出')) {
    throw new Error(`任务3 边缘目标直接换 40× 应触发脱靶移出视野提示，实测: ${lostWarn}`);
  }
  await page.click('#oeLens10');
  // 粗准焦螺旋调至 72
  await page.locator('#oeFocusRange').fill('72');
  await page.locator('#oeFocusRange').dispatchEvent('input');
  // 倒立成像移片：目标在右下 (+56, +42)，装片向右移 4 次、向下移 3 次即可移至视野中央
  for (let i = 0; i < 4; i++) await page.click('[data-dir="right"]');
  for (let i = 0; i < 3; i++) await page.click('[data-dir="down"]');
  await page.waitForTimeout(120);
  await snap('step3-microscope-10x.png');
  // 切 40× 高倍并微调细准焦螺旋至 64
  await page.click('#oeLens40');
  await page.locator('#oeFocusRange').fill('64');
  await page.locator('#oeFocusRange').dispatchEvent('input');
  await page.waitForTimeout(120);
  const t3Table = await page.textContent('#taskList .task-card.is-current .task-table-block');
  if (!t3Table || !t3Table.includes('较大') || !t3Table.includes('较少')) {
    throw new Error(`任务3 左侧对比表未正确写入 10×/40× 视野结果，实测: ${t3Table}`);
  }
  await page.click('#btnFlow');

  // 任务 4：验证自主识别前无右上角参考标注开关（严防答案前置）→ 误先点细胞核 → 依次点细胞壁、细胞核 → 解锁并开启参考标注 → 误选 A → 选对 B → 完成 → 验证 4 卡实验报告单
  const premLabelToggle = await page.$('[data-toggle-id="sw-labels"]');
  if (premLabelToggle) {
    throw new Error('任务4 自主识别结构前不得提前暴露参考标注开关（违反防答案前置红线）');
  }
  await page.click('#oeSpotNucleus');
  const wrongPartWarn = await page.textContent('#toast');
  if (!wrongPartWarn || !wrongPartWarn.includes('细胞壁')) {
    throw new Error(`任务4 未识别细胞壁先点细胞核应给出引导提示，实测: ${wrongPartWarn}`);
  }
  await page.click('#oeSpotWall');
  await page.click('#oeSpotNucleus');
  await page.waitForTimeout(100);
  await page.click('[data-toggle-id="sw-labels"]');
  await snap('step4-40x-labeled.png');
  await page.click('[data-action-id="opt-ul"]');
  const wrongQaWarn = await page.textContent('#toast');
  if (!wrongQaWarn || !wrongQaWarn.includes('倒立')) {
    throw new Error(`任务4 误选 A 项应触发倒立成像纠偏 Toast，实测: ${wrongQaWarn}`);
  }
  await page.click('[data-action-id="opt-dr"]');
  await page.waitForTimeout(100);
  await page.click('#btnFlow');
  await page.waitForTimeout(120);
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
    doneCheck.summaryCards !== 4 ||
    doneCheck.reportKeys.join(',') !== 'purpose,phenomenon,conclusion,cautions' ||
    doneCheck.reportTitles.join(',') !== '实验目的,实验现象,实验结论,注意事项'
  ) {
    throw new Error('完成态折叠卡片或教研标准 4 卡实验报告单不符合契约: ' + JSON.stringify(doneCheck));
  }

  // 验证整实验二次确认重置并回到干净初始态
  await page.click('#btnSummaryRestart');
  const activeId = await page.evaluate(() => document.activeElement && document.activeElement.id);
  if (activeId !== 'btnCancelReset') {
    throw new Error(`二次确认弹窗默认焦点应为 btnCancelReset，实测: ${activeId}`);
  }
  await page.click('#btnConfirmReset');
  await page.waitForTimeout(120);
  const resetState = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (resetState.currentTaskIndex !== 0 || resetState.expDirty || resetState.toast.visible) {
    throw new Error('整实验重置后未彻底恢复任务 1 干净初始态');
  }

  if (errors.length) {
    throw new Error('运行期间出现控制台/页面报错: ' + errors.join('; '));
  }

  console.log('PASS verify_onion-epidermis-slide: 4任务8子步+外皮纠偏+滴水溢水+平扣气泡+40x脱靶试错+倒立成像+防答案前置+4卡实验报告单+整实验重置全通关');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_onion-epidermis-slide:', err.message);
  try {
    const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
    console.error('STATE:', JSON.stringify(st));
  } catch (e) {}
  await browser.close();
  process.exit(1);
}
