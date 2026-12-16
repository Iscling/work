#!/usr/bin/env node
import { createVerifySession } from '../../tools/lib/verify-harness.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_stem-transport.mjs <dist/index.html>');
  process.exit(2);
}

const session = await createVerifySession(htmlPath);
const { page, snap, checkpoint, dragFromTo } = session;
let finished = false;

async function clickCanvasRelative(selector, relX, relY) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`找不到画布元素: ${selector}`);
  await page.mouse.click(box.x + box.width * relX, box.y + box.height * relY);
  await page.waitForTimeout(120);
}

try {
  await session.open();

  // === 步骤 1：配制红墨水（教学试错：未滴墨水先搅拌 -> 滴 1 滴搅拌偏淡 -> 补滴至 3 滴 -> 防呆拦截第 4 滴 -> 搅匀 -> 下一步） ===
  await dragFromTo('#stGlassRod', '#stBeaker', 0.5, 0.5, 280);
  await page.waitForTimeout(760);
  await checkpoint('step1-stir-clear-water');
  const clearWarn = await page.textContent('#toast');
  if (!clearWarn || !clearWarn.includes('清水')) {
    throw new Error(`步骤1 未滴红墨水先搅拌应触发教学试错提示，实测: ${clearWarn}`);
  }

  // 滴第 1 滴后尝试搅拌（颜色太淡教学试错）
  await dragFromTo('#stDropper', '#stBeaker', 0.5, 0.35, 260);
  await page.waitForTimeout(450);
  await dragFromTo('#stGlassRod', '#stBeaker', 0.5, 0.5, 260);
  await page.waitForTimeout(760);
  await checkpoint('step1-stir-too-light');
  const lightWarn = await page.textContent('#toast');
  if (!lightWarn || !lightWarn.includes('太淡')) {
    throw new Error(`步骤1 仅滴 1 滴搅拌应提示颜色太淡，实测: ${lightWarn}`);
  }

  // 再补滴第 2、3 滴
  await dragFromTo('#stDropper', '#stBeaker', 0.5, 0.35, 240);
  await page.waitForTimeout(450);
  await dragFromTo('#stDropper', '#stBeaker', 0.5, 0.35, 240);
  await page.waitForTimeout(450);

  // 越界防呆：满 3 滴后再点滴管应拦截提示
  await page.click('#stDropper');
  await page.waitForTimeout(100);
  await checkpoint('step1-drop-limit');
  const limitWarn = await page.textContent('#toast');
  if (!limitWarn || !limitWarn.includes('3 滴')) {
    throw new Error(`步骤1 满 3 滴继续滴加应触发拦截提示，实测: ${limitWarn}`);
  }

  // 满 3 滴后拖玻璃棒充分搅匀
  await dragFromTo('#stGlassRod', '#stBeaker', 0.5, 0.5, 260);
  await page.waitForTimeout(780);
  await snap('step-1-ink-ready.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(160);

  // === 步骤 2：猜想并浸泡（未先猜想拦截放芹菜 -> 选择猜想 -> 拖芹菜入烧杯 -> 静置 15 分钟 -> 开启前后对比 -> 下一步） ===
  await page.click('#stCelery');
  await page.waitForTimeout(100);
  await checkpoint('step2-block-before-predict');
  const noPredWarn = await page.textContent('#toast');
  if (!noPredWarn || !noPredWarn.includes('猜想')) {
    throw new Error(`步骤2 未先猜想点击芹菜应触发防呆拦截，实测: ${noPredWarn}`);
  }

  await page.click('[data-choice-id="veins-red"]');
  await page.waitForTimeout(140);
  await dragFromTo('#stCelery', '#stBeaker', 0.5, 0.45, 280);
  await page.waitForTimeout(160);
  await page.click('[data-action-id="btn-soak"]');
  await page.waitForTimeout(500);
  await checkpoint('step2-soaking');
  await page.waitForTimeout(2350);

  const timerText = await page.textContent('#stTimerPill');
  if (!timerText || !timerText.includes('15 分钟')) {
    throw new Error(`步骤2 静置完成后时间尺度胶囊应显示 15 分钟，实测: ${timerText}`);
  }

  // 开启右上角“前后对比”开关核查双栏对比布局
  await page.click('[data-toggle-id="sw-compare"]');
  await page.waitForTimeout(150);
  await snap('step-2-soak-compare.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(160);

  // === 步骤 3：切开看内部（横切 -> 纵切 -> 微距切面教学试错误点绿肉 -> 自主点标小红点与红细线 -> 解锁并开启参考标注） ===
  await dragFromTo('#stScalpel', '#stTray', 0.45, 0.5, 260);
  await page.waitForTimeout(420);
  await snap('step-3a-tray-cut.png');
  await dragFromTo('#stScalpel', '#stTray', 0.62, 0.5, 260);
  await page.waitForTimeout(820);

  // 确认解锁前右上角不含参考标注（防答案前置红线 07/08）
  const earlyAnnoCount = await page.locator('[data-toggle-id="sw-annotation"]').count();
  if (earlyAnnoCount !== 0) {
    throw new Error('步骤3 自主点标完成前严禁提前显示参考标注开关');
  }

  // 教学试错：在横切面点未染色的淡绿内侧茎肉（x=0.50, y=0.58）
  await clickCanvasRelative('#stCrossCanvas', 0.50, 0.58);
  await checkpoint('step3-cross-wrong-area');
  const crossWrong = await page.textContent('#toast');
  if (!crossWrong || !crossWrong.includes('淡绿')) {
    throw new Error(`步骤3 横切面误点淡绿茎肉应触发试错提示，实测: ${crossWrong}`);
  }

  // 正向点击横切面顶部正中真实小红点（box x=20..236, y=27..171; dot4 norm=(0.511, 0.191) -> canvas (130.4, 54.5) => rel (0.509, 0.287)）
  await clickCanvasRelative('#stCrossCanvas', 0.51, 0.29);
  await checkpoint('step3-cross-marked');

  // 教学试错：在纵切面点上下边缘未染色区域（y=0.14）
  await clickCanvasRelative('#stLongCanvas', 0.50, 0.14);
  await checkpoint('step3-long-wrong-area');
  const longWrong = await page.textContent('#toast');
  if (!longWrong || !longWrong.includes('红色细线')) {
    throw new Error(`步骤3 纵切面误点未染色区应触发试错提示，实测: ${longWrong}`);
  }

  // 正向点击纵切面中段红色细线（box y=68..134; line2 norm=0.444 -> y=97.3 => rel 0.51）
  await clickCanvasRelative('#stLongCanvas', 0.50, 0.51);
  await page.waitForTimeout(160);

  // 核对左侧观察记录表实时写入
  const tableText = await page.textContent('#taskList .task-card.is-current .task-table-block');
  if (!tableText || !tableText.includes('小红点') || !tableText.includes('红细线')) {
    throw new Error(`步骤3 左侧观察记录表未同步自主观察结果，实测: ${tableText}`);
  }

  // 自主标记完成后，解锁并开启右上角“参考标注”（触发原理标注埋点 FT64773410）
  await page.click('[data-toggle-id="sw-annotation"]');
  await page.waitForTimeout(150);
  await snap('step-3b-micro-observe.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(160);

  // === 步骤 4：归纳茎的作用（误选表皮沾红试错 -> 选对导管向上运水 -> 点击完成 -> 4 卡标准实验报告单） ===
  await page.click('[data-choice-id="opt-skin"]');
  await page.waitForTimeout(140);
  await checkpoint('step4-wrong-choice');
  const wrongQa = await page.textContent('#toast');
  if (!wrongQa || !wrongQa.includes('内部')) {
    throw new Error(`步骤4 选错结论应引导回看茎内部切面证据，实测: ${wrongQa}`);
  }

  await page.click('[data-choice-id="opt-transport"]');
  await page.waitForTimeout(160);
  await snap('step-4-conclude.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(150);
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
    doneCheck.summaryCards !== 4 ||
    doneCheck.reportKeys.join(',') !== 'purpose,phenomenon,conclusion,cautions' ||
    doneCheck.reportTitles.join(',') !== '实验目的,实验现象,实验结论,注意事项'
  ) {
    throw new Error('完成态或标准 4 卡实验报告单不符合契约: ' + JSON.stringify(doneCheck));
  }

  // 全流程协议复核：结果报告页关闭不误报 FT64773414 或伪造 FT64773413
  await session.auditReportClose();

  // 验证整实验二次确认重做与焦点复位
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
  console.log(`PASS verify_stem-transport: 4任务+配液浸泡切面自主取证+连续UX巡检(${audit.framesScanned}帧/抖动${audit.maxSafeJitterPx}px)+全流程埋点(${audit.bridge.trackTotal}条)全通关`);
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_stem-transport:', err.message);
  try {
    if (!finished) {
      const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
      console.error('STATE:', JSON.stringify(st));
    }
  } catch (e) {}
  if (!finished) await session.browser.close();
  process.exit(1);
}
