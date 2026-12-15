#!/usr/bin/env node
import { loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_bacteria-colony.mjs <dist/index.html>');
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

async function dragFromTo(fromSel, toSel, yOffsetRatio = 0.5) {
  const fromBox = await page.locator(fromSel).boundingBox();
  const toBox = await page.locator(toSel).boundingBox();
  if (!fromBox || !toBox) throw new Error(`找不到拖拽元素: ${fromSel} -> ${toSel}`);
  await page.mouse.move(fromBox.x + fromBox.width / 2, fromBox.y + fromBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(toBox.x + toBox.width / 2, toBox.y + toBox.height * yOffsetRatio, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(280);
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });

  // Step 1: 误操作点皿盖 → 触发红色纠偏 Toast，不推进；再点皿底 → 完成，且验证 resetMode=step 步骤重置图标显现并可用
  await page.click('#btnPetriLid');
  const errToast = await page.textContent('#toast');
  if (!errToast || !errToast.includes('皿盖')) throw new Error('Step1 误操作点皿盖未触发纠偏 Toast');
  await page.click('#btnPetriBottom');
  await page.waitForTimeout(60);

  // 验证 step 重置：点击重置图标仅重置 Step1 且无成功 Toast
  const stepResetVisible = await page.evaluate(() => !document.getElementById('btnResetStep').classList.contains('is-invisible'));
  if (!stepResetVisible) throw new Error('Step1 变化后步骤重置图标未显示');
  await page.click('#btnResetStep');
  await page.waitForTimeout(60);
  const flowHiddenAfterReset = await page.evaluate(() => document.getElementById('btnFlow').classList.contains('is-hidden'));
  if (!flowHiddenAfterReset) throw new Error('Step1 步骤重置后未复位到未完成态');

  // 重新点皿底进入 Step 2
  await page.click('#btnPetriBottom');
  await page.click('#btnFlow');

  // Step 2: 拖接种环到酒精灯外焰 → 点底部阻断冷却按钮 → 下一步
  await dragFromTo('#equipLoop', '#equipLamp', 0.22);
  await page.click('[data-action-id="cool-loop"]');
  await page.waitForTimeout(300);
  await page.click('#btnFlow');

  // Step 3: 点棉塞拔开 → 拖接种环蘸菌液 → 下一步
  await page.click('#btnTubePlug');
  await dragFromTo('#equipLoop', '#equipTube', 0.45);
  await page.click('#btnFlow');

  // Step 4: 在琼脂 Canvas 依次划一/二/三区 → 下一步
  const cBox = await page.locator('#streakCanvas').boundingBox();
  await page.mouse.click(cBox.x + cBox.width * 0.5, cBox.y + cBox.height * 0.35); // 一区
  await page.mouse.click(cBox.x + cBox.width * 0.72, cBox.y + cBox.height * 0.65); // 二区
  await page.mouse.click(cBox.x + cBox.width * 0.35, cBox.y + cBox.height * 0.78); // 三区
  await page.click('#btnFlow');

  // Step 5: 误操作未倒置直接拖入培养箱 → 红色 Toast；再开右上开关倒置后拖入 → 24h 完成 → 下一步
  await dragFromTo('#equipPetriDish', '#equipIncubator', 0.5);
  const invErr = await page.textContent('#toast');
  if (!invErr || !invErr.includes('正置')) throw new Error('Step5 正置放培养箱未触发误操作提示');
  await page.click('[data-toggle-id="invert-dish"]');
  await dragFromTo('#equipPetriDish', '#equipIncubator', 0.5);
  await page.waitForTimeout(350);
  await page.click('#btnFlow');

  // Step 6: 误选 A → 红色 Toast；选 B 正确 → 点完成 → 全 6 卡折叠为已完成 + 居中完成总结弹窗
  await page.click('[data-action-id="opt-a"]');
  const qaErr = await page.textContent('#toast');
  if (!qaErr || !qaErr.includes('水珠')) throw new Error('Step6 选错未触发纠偏提示');
  await page.click('[data-action-id="opt-b"]');
  await page.click('#btnFlow');
  await page.waitForTimeout(80);

  const doneCheck = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#taskList .task-card'));
    const allCollapsedDone = cards.length === 6 && cards.every(c => c.classList.contains('is-complete'));
    const summaryOpen = !document.getElementById('summaryModal').classList.contains('is-hidden');
    const finalDishVisible = !document.getElementById('equipPetriDish').classList.contains('is-hidden');
    return { allCollapsedDone, summaryOpen, finalDishVisible };
  });

  if (!doneCheck.allCollapsedDone) throw new Error('完成态未将全部 6 张步骤卡折叠为已完成');
  if (!doneCheck.summaryOpen) throw new Error('点击完成后未打开居中完成总结弹窗');
  if (!doneCheck.finalDishVisible) throw new Error('完成态未保留实验最终帧');
  if (errors.length) throw new Error('控制台存在报错: ' + errors.join('; '));

  console.log('PASS verify_bacteria-colony: 6步直操+3条误操作+步骤重置+三区划线+完成总结全通关');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_bacteria-colony:', err.message);
  await browser.close();
  process.exit(1);
}
