#!/usr/bin/env node
import { loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_plant-water-transport.mjs <dist/index.html>');
  process.exit(2);
}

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

async function dragFromTo(fromSel, toSel) {
  const f = await page.locator(fromSel).boundingBox();
  const t = await page.locator(toSel).boundingBox();
  if (!f || !t) throw new Error(`找不到拖拽元素: ${fromSel} -> ${toSel}`);
  await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width / 2, t.y + t.height / 2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(280);
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });

  // 任务 1：开瓶 → 拖滴管 → 拖玻璃棒 → 拖芹菜 → 测一次重做确认弹窗(默认聚焦取消 + Esc关闭归位) → 点开始实验 → 下一步
  await page.click('#pwtDye');
  await dragFromTo('#pwtPipette', '#pwtBeaker');
  await dragFromTo('#pwtRod', '#pwtBeaker');
  await dragFromTo('#pwtCelery', '#pwtBeaker');

  // 实测 resetMode=experiment 二次确认弹窗默认焦点为“取消”，Esc 关闭焦回“重做实验”
  await page.click('#btnResetExp');
  const activeId = await page.evaluate(() => document.activeElement && document.activeElement.id);
  if (activeId !== 'btnCancelReset') throw new Error(`重置确认弹窗默认焦点应为 btnCancelReset，实测 ${activeId}`);
  await page.keyboard.press('Escape');
  const backFocusId = await page.evaluate(() => document.activeElement && document.activeElement.id);
  if (backFocusId !== 'btnResetExp') throw new Error(`Esc 关闭弹窗后焦点未回到 btnResetExp，实测 ${backFocusId}`);

  await page.click('[data-action-id="start-exp"]');
  await page.click('#btnFlow');

  // 任务 2：拖时间滑块至 120 分钟 → 开启右上角“前后对比” → 下一步
  await page.evaluate(() => {
    const sl = document.getElementById('timeSlider');
    sl.value = '120';
    sl.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('[data-toggle-id="sw-compare"]');
  await page.click('#btnFlow');

  // 任务 3：拖解剖刀横切 → 误点非红点区域(160,128)触发红 Toast → 点红点(160,68)标记 → 下一步
  await dragFromTo('#pwtKnife', '#pwtCelery');
  const cBox = await page.locator('#pwtSectionCanvas').boundingBox();
  await page.mouse.click(cBox.x + 160, cBox.y + 128);
  const missToast = await page.textContent('#toast');
  if (!missToast || !missToast.includes('未被染红')) throw new Error('任务3 误点薄壁组织未触发纠偏 Toast');
  await page.mouse.click(cBox.x + 160, cBox.y + 68);
  await page.click('#btnFlow');

  // 任务 4：拖解剖刀纵切 → 开启局部放大 → 点描绘路径 → 点完成 → 全 4 任务折叠 + 居中总结弹窗 + 确认真复位
  await dragFromTo('#pwtKnife', '#pwtCelery');
  await page.click('[data-toggle-id="sw-zoom"]');
  await page.click('[data-action-id="trace-path"]');
  await page.waitForTimeout(350);
  await page.click('#btnFlow');
  await page.waitForTimeout(80);

  const doneCheck = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#taskList .task-card'));
    const allCollapsedDone = cards.length === 4 && cards.every(c => c.classList.contains('is-complete'));
    const summaryOpen = !document.getElementById('summaryModal').classList.contains('is-hidden');
    return { allCollapsedDone, summaryOpen };
  });
  if (!doneCheck.allCollapsedDone) throw new Error('完成态未将全部 4 张任务卡折叠为已完成');
  if (!doneCheck.summaryOpen) throw new Error('完成态未打开居中完成总结弹窗');

  // 点击总结弹窗“重新实验” → 确认重置 → 回到任务 1 初始态且无成功 Toast
  await page.click('#btnSummaryRestart');
  await page.click('#btnConfirmReset');
  await page.waitForTimeout(80);
  const resetBack = await page.evaluate(() => {
    const st = window.__EXPERIMENT_SHELL__.getState();
    return { idx: st.currentTaskIndex, dirty: st.expDirty, toastVis: st.toast.visible };
  });
  if (resetBack.idx !== 0 || resetBack.dirty || resetBack.toastVis) {
    throw new Error('全实验重置后未回到任务 1 干净态或出现了非法成功 Toast');
  }
  if (errors.length) throw new Error('控制台存在报错: ' + errors.join('; '));

  console.log('PASS verify_plant-water-transport: 4任务10子步多步骤模式+拖拽吸附+开关对比+确认弹窗焦点+全复位全通关');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_plant-water-transport:', err.message);
  await browser.close();
  process.exit(1);
}
