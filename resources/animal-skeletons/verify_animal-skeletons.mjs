#!/usr/bin/env node
import { createVerifySession } from '../../tools/lib/verify-harness.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_animal-skeletons.mjs <dist/index.html>');
  process.exit(2);
}

const session = await createVerifySession(htmlPath);
const { page, snap, checkpoint, dragFromTo } = session;
let finished = false;

const SPINE_PATHS = {
  fish: [
    { x: 0.23, y: 0.43 }, { x: 0.33, y: 0.42 }, { x: 0.43, y: 0.43 },
    { x: 0.53, y: 0.46 }, { x: 0.62, y: 0.49 }, { x: 0.71, y: 0.50 }, { x: 0.78, y: 0.50 }
  ],
  chicken: [
    { x: 0.21, y: 0.20 }, { x: 0.20, y: 0.31 }, { x: 0.27, y: 0.36 },
    { x: 0.36, y: 0.33 }, { x: 0.48, y: 0.34 }, { x: 0.62, y: 0.37 }, { x: 0.76, y: 0.42 }
  ],
  rabbit: [
    { x: 0.28, y: 0.45 }, { x: 0.37, y: 0.47 }, { x: 0.47, y: 0.45 },
    { x: 0.59, y: 0.42 }, { x: 0.72, y: 0.47 }, { x: 0.80, y: 0.53 }, { x: 0.84, y: 0.61 }
  ]
};

async function tracePath(points) {
  const box = await page.locator('.tx-tracer-canvas').boundingBox();
  if (!box) throw new Error('找不到描画画布 .tx-tracer-canvas');
  const p0 = points[0];
  await page.mouse.move(box.x + box.width * p0.x, box.y + box.height * p0.y);
  await page.mouse.down();
  for (let i = 1; i < points.length; i++) {
    await page.mouse.move(box.x + box.width * points[i].x, box.y + box.height * points[i].y, { steps: 4 });
  }
  await page.mouse.up();
  await page.waitForTimeout(160);
}

async function completeAnimalStep(animalId, opts = {}) {
  // 1. X 光透视观察：依次观察头部、躯干、尾部
  for (const zoneId of ['head', 'trunk', 'tail']) {
    const btn = page.locator(`[data-zone-preset="${zoneId}"]`);
    if (await btn.count() > 0 && await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(90);
    }
  }
  if (opts.xrayShot) await snap(opts.xrayShot);
  else await checkpoint(`${animalId}-xray`);
  await page.click('[data-action-id="go-turntable"]');
  await page.waitForTimeout(160);

  // 2. 多角旋转与放大镜细看
  await page.click('[data-tt-action="rotate-right"]');
  await page.waitForTimeout(100);
  await page.click('[data-tt-action="rotate-right"]');
  await page.waitForTimeout(100);
  if (opts.useMagnifier) {
    await page.click('[data-toggle-id="sw-magnifier"]');
    await page.waitForTimeout(120);
  }
  await checkpoint(`${animalId}-turntable`);
  await page.click('[data-action-id="go-trace"]');
  await page.waitForTimeout(160);

  // 3. 描画背部骨骼（鱼阶段顺带测试偏离纠偏）
  if (opts.testOffPath) {
    await tracePath([{ x: 0.12, y: 0.88 }, { x: 0.32, y: 0.90 }, { x: 0.55, y: 0.90 }]);
    await checkpoint(`${animalId}-trace-offpath`);
    const offWarn = await page.textContent('#toast');
    if (!offWarn || !offWarn.includes('偏离')) {
      throw new Error(`描画偏离骨骼应触发纠偏 Toast，实测: ${offWarn}`);
    }
    await page.click('[data-action-id="clear-trace"]');
    await page.waitForTimeout(100);
  }
  await tracePath(SPINE_PATHS[animalId]);
  if (opts.spineShot) await snap(opts.spineShot);
  else await checkpoint(`${animalId}-traced`);
  await page.click('[data-action-id="go-segments"]');
  await page.waitForTimeout(160);

  // 4. 点选 5 处代表性骨节
  for (let i = 1; i <= 5; i++) {
    await page.click(`[data-seg-id="${animalId}-v${i}"]`);
    await page.waitForTimeout(80);
  }
  if (opts.doneShot) await snap(opts.doneShot);
  else await checkpoint(`${animalId}-segments-done`);
  await page.click('#btnFlow');
  await page.waitForTimeout(180);
}

try {
  await session.open();

  // 步骤 1–3：依次观察鱼、鸡、兔骨骼（含透视、多角旋转、放大镜、偏离纠偏、描画脊柱与点选骨节）
  await completeAnimalStep('fish', {
    xrayShot: 'step-1-fish-xray.png',
    spineShot: 'step-1-fish-spine.png',
    useMagnifier: true,
    testOffPath: true
  });
  await completeAnimalStep('chicken', { doneShot: 'step-2-chicken.png' });
  await completeAnimalStep('rabbit', { doneShot: 'step-3-rabbit.png' });

  // 步骤 4：综合比较与认识脊柱（先误选干扰项触发纠偏 → 再选对共同特征 → 下一步）
  await page.click('[data-choice-id="opt-limbs"]');
  await page.waitForTimeout(120);
  await checkpoint('step4-wrong-choice');
  const cmpWarn = await page.textContent('#toast');
  if (!cmpWarn || !cmpWarn.includes('再对比')) {
    throw new Error(`步骤4 误选干扰项应触发纠偏 Toast，实测: ${cmpWarn}`);
  }
  await page.click('[data-choice-id="opt-spine"]');
  await page.waitForTimeout(150);
  await snap('step-4-compare.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(180);

  // 步骤 5：动物分类归箱（先将蜗牛误拖入脊椎动物箱触发纠偏 → 完成 6 种动物归类 → 自动弹出标准实验报告单）
  await dragFromTo('[data-tx-equip="specimen-snail"]', '[data-bin-id="vertebrate"]', 0.5, 0.5, 260);
  const wrongBinWarn = await page.textContent('#toast');
  if (!wrongBinWarn || !wrongBinWarn.includes('无脊椎动物箱')) {
    throw new Error(`步骤5 蜗牛误拖入脊椎动物箱应触发纠偏 Toast，实测: ${wrongBinWarn}`);
  }
  await snap('error-wrong-bin.png');

  await dragFromTo('[data-tx-equip="specimen-fish"]', '[data-bin-id="vertebrate"]', 0.5, 0.5, 260);
  await dragFromTo('[data-tx-equip="specimen-chicken"]', '[data-bin-id="vertebrate"]', 0.5, 0.5, 260);
  await dragFromTo('[data-tx-equip="specimen-rabbit"]', '[data-bin-id="vertebrate"]', 0.5, 0.5, 260);
  await dragFromTo('[data-tx-equip="specimen-earthworm"]', '[data-bin-id="invertebrate"]', 0.5, 0.5, 260);
  await dragFromTo('[data-tx-equip="specimen-butterfly"]', '[data-bin-id="invertebrate"]', 0.5, 0.5, 260);
  await snap('step-5-classify.png');
  await dragFromTo('[data-tx-equip="specimen-snail"]', '[data-bin-id="invertebrate"]', 0.5, 0.5, 260);
  await page.waitForTimeout(560);
  await snap('summary-report.png');

  const doneCheck = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#taskList .task-card'));
    const reportItems = Array.from(document.querySelectorAll('#summaryCards .summary-item'));
    return {
      allDone: cards.length === 5 && cards.every(c => c.classList.contains('is-complete')),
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
    throw new Error('完成态或标准 4 卡实验报告单不符合契约: ' + JSON.stringify(doneCheck));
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
  await page.waitForTimeout(140);
  const resetState = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (resetState.currentTaskIndex !== 0 || resetState.expDirty || resetState.toast.visible) {
    throw new Error('整实验重置后未回到步骤 1 干净初始态: ' + JSON.stringify(resetState));
  }

  finished = true;
  const audit = await session.finish();
  console.log(`PASS verify_animal-skeletons: 鱼鸡兔全流程+连续UX巡检(${audit.framesScanned}帧/抖动${audit.maxSafeJitterPx}px)+全流程埋点(${audit.bridge.trackTotal}条)全通关`);
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_animal-skeletons:', err.message);
  try {
    if (!finished) {
      const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
      console.error('STATE:', JSON.stringify(st));
    }
  } catch (e) {}
  if (!finished) await session.browser.close();
  process.exit(1);
}
