#!/usr/bin/env node
import { mkdirSync } from 'fs';
import { resolve, join } from 'path';
import { ROOT_DIR, loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const EXP_ID = 'onion-epidermis';
const SHOTS_DIR = resolve(ROOT_DIR, 'reports', EXP_ID, 'shots');

async function saveShot(page, filename) {
  mkdirSync(SHOTS_DIR, { recursive: true });
  const filePath = join(SHOTS_DIR, filename);
  await page.screenshot({ path: filePath });
  return filePath;
}

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_onion-epidermis.mjs <dist/onion-epidermis/index.html>');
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

async function dragFromTo(fromSel, toSel, rx = 0.5, ry = 0.5) {
  const f = await page.locator(fromSel).boundingBox();
  const t = await page.locator(toSel).boundingBox();
  if (!f || !t) throw new Error(`找不到拖拽元素: ${fromSel} -> ${toSel}`);
  await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width * rx, t.y + t.height * ry, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(300);
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
  await page.waitForTimeout(100);

  // 0. 校验初始态（零剧透 + resetMode=experiment + multi-step）
  const initShell = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (initShell.taskCount !== 4 || initShell.hierarchyMode !== 'multi-step' || initShell.resetMode !== 'experiment') {
    throw new Error('壳初始态契约异常: ' + JSON.stringify(initShell));
  }

  // === 任务 1：滴清水与取材（覆盖滴水过多溢水试错 + 外侧表皮误取试错 + 正向完成） ===
  // 1a. 先测试拖清水滴瓶 3 次触发“滴水过多溢水”故障
  await dragFromTo('#oeWaterDropper', '#oeSlideFrame', 0.5, 0.5);
  await dragFromTo('#oeWaterDropper', '#oeSlideFrame', 0.5, 0.5);
  await dragFromTo('#oeWaterDropper', '#oeSlideFrame', 0.5, 0.5);

  const overflowState = await page.evaluate(() => {
    const firstSub = document.querySelector('#taskList .task-card.is-current .substep-item');
    return {
      stage: window.__ONION_STAGE__.getState(),
      toast: document.getElementById('toast').textContent.trim(),
      attr: document.getElementById('oeSlideFrame').getAttribute('data-water-overflow'),
      sub1Done: !!(firstSub && firstSub.classList.contains('is-done'))
    };
  });
  if (!overflowState.stage.waterOverflow || overflowState.attr !== 'true' || !overflowState.toast.includes('溢水') || overflowState.sub1Done) {
    throw new Error('任务1 滴水>2滴溢水态不符合预期（须触发溢水告警且子步1不可标绿完成）: ' + JSON.stringify(overflowState));
  }
  await saveShot(page, 'error-water-overflow.png');

  // 点击“用吸水纸吸去多余水分”恢复正常 1 滴，并验证子步 1 此时才完成标绿
  await page.click('[data-action-id="btn-blot-water"]');
  await page.waitForTimeout(160);
  const afterBlot = await page.evaluate(() => {
    const firstSub = document.querySelector('#taskList .task-card.is-current .substep-item');
    return {
      stage: window.__ONION_STAGE__.getState(),
      sub1Done: !!(firstSub && firstSub.classList.contains('is-done'))
    };
  });
  if (afterBlot.stage.waterOverflow || afterBlot.stage.waterDrops !== 1 || !afterBlot.sub1Done) {
    throw new Error('吸去多余水分后未恢复 1 滴适量或子步1未完成: ' + JSON.stringify(afterBlot));
  }

  // 1b. 测试取材部位误操作：点击/拖向外侧表皮应触发红 Toast 纠偏
  await page.click('#oeOnionOuterZone');
  await page.waitForTimeout(120);
  const wrongSideCheck = await page.evaluate(() => ({
    stage: window.__ONION_STAGE__.getState(),
    toast: document.getElementById('toast').textContent.trim()
  }));
  if (wrongSideCheck.stage.wrongSideCount < 1 || !wrongSideCheck.toast.includes('内侧')) {
    throw new Error('任务1 误取外侧表皮未触发内侧取材纠偏 Toast: ' + JSON.stringify(wrongSideCheck));
  }

  // 1c. 正向拖镊子至洋葱鳞片叶内侧完成取材
  await dragFromTo('#oeForceps', '#oeOnionInnerZone', 0.5, 0.5);
  await page.waitForTimeout(180);
  const task1Done = await page.evaluate(() => window.__ONION_STAGE__.getState());
  if (!task1Done.peeled) {
    throw new Error('任务1 拖镊子至内侧后未完成内表皮取材');
  }
  await saveShot(page, 'step-1-prepare.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(180);

  // === 任务 2：盖片与染色（覆盖未盖片先滴碘液纠偏 + 45°盖片 + 棕色瓶碘液 + 对侧吸水纸） ===
  // 2a. 误操作：未盖盖玻片先拖棕色碘液滴瓶 → 拦截并纠偏
  await dragFromTo('#oeIodineDropper', '#oeSlideFrame', 0.35, 0.5);
  const earlyIodineToast = (await page.textContent('#toast')) || '';
  if (!earlyIodineToast.includes('盖玻片')) {
    throw new Error(`任务2 未盖片先滴碘液未触发纠偏 Toast，实测: ${earlyIodineToast}`);
  }

  // 2b. 正向：45°角拖盖玻片至载玻片
  await dragFromTo('#oeCoverslip', '#oeSlideFrame', 0.5, 0.5);
  await page.waitForTimeout(420);

  // 2c. 拖棕色稀碘液滴瓶至盖玻片左侧
  await dragFromTo('#oeIodineDropper', '#oeSlideFrame', 0.32, 0.5);
  await page.waitForTimeout(150);

  // 2d. 拖吸水纸至盖玻片右侧对边吸引染色
  await dragFromTo('#oeAbsorbentPaper', '#oeSlideFrame', 0.72, 0.5);
  await page.waitForTimeout(450);

  const task2State = await page.evaluate(() => window.__ONION_STAGE__.getState());
  if (!task2State.coverslipPlaced || !task2State.iodineDropped || !task2State.stained) {
    throw new Error('任务2 盖片与染色状态不完整: ' + JSON.stringify(task2State));
  }
  await saveShot(page, 'step-2-stain.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(220);

  // === 任务 3：低倍寻靶与换高倍（严格断言：直接掰物镜报错 + 边缘换高倍目标丢失 + 倒像移片反向矢量 + 高倍粗调压碎玻片 + 细调清晰） ===
  // 3a. 断言初始处于 10× 低倍镜，目标位于视野边缘 (distance > highMagRadius)
  const scopeInit = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (scopeInit.objective !== 'low' || scopeInit.totalMag !== 100 || scopeInit.targetCentered || !scopeInit.targetInView) {
    throw new Error('任务3 显微镜初始光学态不符合边缘低倍契约: ' + JSON.stringify(scopeInit));
  }

  // 3b. 红线 02：点击物镜筒试图直接掰物镜换倍 → 红 Toast 纠偏
  await page.click('[data-scope-control="objective-barrel"]');
  await page.waitForTimeout(120);
  const barrelToast = (await page.textContent('#toast')) || '';
  if (!barrelToast.includes('转换器')) {
    throw new Error(`任务3 直接点物镜筒未触发转动转换器纠偏 Toast，实测: ${barrelToast}`);
  }

  // 3c. 核心光学验证 1：在目标仍在边缘时直接转动转换器切 40× 高倍镜 → 目标必须真实移出视野！
  await page.click('[data-scope-control="nosepiece"]');
  await page.waitForTimeout(160);
  const edgeHighState = await page.evaluate(() => ({
    opt: window.__TX_MICROSCOPE__.getOpticalState(),
    toast: document.getElementById('toast').textContent.trim()
  }));
  if (edgeHighState.opt.objective !== 'high' || edgeHighState.opt.targetInView !== false || !edgeHighState.toast.includes('移出高倍视野')) {
    throw new Error('边缘目标直接换高倍镜未真实移出视野或未提示切回低倍: ' + JSON.stringify(edgeHighState));
  }
  await saveShot(page, 'error-edge-highmag.png');

  // 切回 10× 低倍镜：回归断言过期的高倍失靶告警必须被立即清除，并切换为清晰低倍移片引导
  await page.click('[data-scope-control="nosepiece"]');
  await page.waitForTimeout(140);
  const backToLowCheck = await page.evaluate(() => ({
    opt: window.__TX_MICROSCOPE__.getOpticalState(),
    toast: document.getElementById('toast').textContent.trim(),
    infoText: (document.querySelector('#taskList .task-card.is-current .task-info-block') || {}).textContent || ''
  }));
  if (backToLowCheck.opt.objective !== 'low' || backToLowCheck.toast.includes('移出高倍视野') || !backToLowCheck.toast.includes('10×')) {
    throw new Error('切回 10× 低倍镜未立即清除过期 40× 失靶警告: ' + JSON.stringify(backToLowCheck));
  }
  if (/距中心\s*\d/.test(backToLowCheck.infoText)) {
    throw new Error('左侧信息卡泄露了无量纲像素浮点“距中心”: ' + backToLowCheck.infoText);
  }

  // 3d. 低倍调焦至清晰（coarse-inc 3 次：26 -> 36 -> 46 -> 56）
  for (let i = 0; i < 3; i++) {
    await page.click('[data-scope-focus="coarse-inc"]');
    await page.waitForTimeout(60);
  }
  const lowSharp = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (!lowSharp.isSharp || lowSharp.blurPx > 2) {
    throw new Error('低倍调焦后未达到清晰态: ' + JSON.stringify(lowSharp));
  }
  await saveShot(page, 'step-3-microscope-low.png');

  // 3e. 核心光学验证 2：严格倒像移片断言（右移装片 -> 目标左移 targetX 严格减小；上移装片 -> 目标下移 targetY 严格增大！）
  const beforeRight = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  await page.click('[data-scope-move="right"]');
  await page.waitForTimeout(70);
  const afterRight = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (!(afterRight.slideX > beforeRight.slideX && afterRight.targetX < beforeRight.targetX)) {
    throw new Error(`倒像光学违规（右移装片应使视野目标左移）: before=${JSON.stringify(beforeRight)} after=${JSON.stringify(afterRight)}`);
  }

  const beforeUp = afterRight;
  await page.click('[data-scope-move="up"]');
  await page.waitForTimeout(70);
  const afterUp = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (!(afterUp.slideY < beforeUp.slideY && afterUp.targetY > beforeUp.targetY)) {
    throw new Error(`倒像光学违规（上移装片应使视野目标下移）: before=${JSON.stringify(beforeUp)} after=${JSON.stringify(afterUp)}`);
  }

  // 继续右移 3 次、上移 2 次将目标精确移至视野中央（偏右上 -> 往右上移装片）
  for (let i = 0; i < 3; i++) {
    await page.click('[data-scope-move="right"]');
    await page.waitForTimeout(50);
  }
  for (let i = 0; i < 2; i++) {
    await page.click('[data-scope-move="up"]');
    await page.waitForTimeout(50);
  }
  const centeredState = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (!centeredState.targetCentered || centeredState.targetDistance > centeredState.highMagRadius) {
    throw new Error('倒像移片后目标仍未居中: ' + JSON.stringify(centeredState));
  }

  // 3f. 居中后再转动转换器切 40× 高倍镜 → 同一目标必须清晰落入高倍视野内 (targetInView === true)！
  await page.click('[data-scope-control="nosepiece"]');
  await page.waitForTimeout(160);
  const highHitState = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (highHitState.objective !== 'high' || highHitState.totalMag !== 400 || highHitState.targetInView !== true) {
    throw new Error('低倍居中后换高倍镜目标未命中视野: ' + JSON.stringify(highHitState));
  }

  // 3g. 核心光学验证 3：高倍镜下误用粗准焦螺旋下压 → 触发压碎玻片裂纹与危险告警，再点击安全复位
  await page.click('[data-scope-focus="coarse-inc"]');
  await page.waitForTimeout(140);
  const crushCheck = await page.evaluate(() => ({
    opt: window.__TX_MICROSCOPE__.getOpticalState(),
    crackVisible: !document.querySelector('.tx-scope-crack-layer').classList.contains('is-hidden'),
    toast: document.getElementById('toast').textContent.trim()
  }));
  if (!crushCheck.opt.slideCrushed || !crushCheck.crackVisible || !crushCheck.toast.includes('细准焦螺旋')) {
    throw new Error('高倍镜粗调下压未触发压碎玻片裂纹与告警: ' + JSON.stringify(crushCheck));
  }
  await saveShot(page, 'error-slide-crush.png');

  await page.click('[data-scope-control="recover-crush"]');
  await page.waitForTimeout(120);

  // 3h. 使用细准焦螺旋微调至清晰（56 -> 58 -> 60 -> 62）
  for (let i = 0; i < 3; i++) {
    await page.click('[data-scope-focus="fine-inc"]');
    await page.waitForTimeout(60);
  }
  const highSharp = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (!highSharp.isSharp || highSharp.slideCrushed || !highSharp.targetInView) {
    throw new Error('高倍细准焦微调后未达到清晰态: ' + JSON.stringify(highSharp));
  }
  await saveShot(page, 'step-3-microscope-high.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(180);

  // === 任务 4：自主观察与结构标注（反剧透：初始无预置标签，点击细胞壁/细胞核/液泡后再揭示名称） ===
  const preMarkCount = await page.locator('.tx-scope-mark-pin').count();
  if (preMarkCount !== 0) {
    throw new Error(`任务4 进入标注前不应提前泄露结构标注点，实测: ${preMarkCount}`);
  }

  // 在圆形高倍视野上真实鼠标点击 3 处结构（动态对齐当前像位坐标）
  const fovBox = await page.locator('.tx-scope-mark-layer').boundingBox();
  if (!fovBox) throw new Error('任务4 未显示视野标注层 .tx-scope-mark-layer');

  const liveCoords = await page.evaluate(() => window.__TX_MICROSCOPE__.getStructureCoords());
  for (const id of ['cell-wall', 'nucleus', 'vacuole']) {
    const pt = liveCoords[id];
    if (!pt) throw new Error('缺少结构坐标: ' + id);
    await page.mouse.click(fovBox.x + fovBox.width * pt.nx, fovBox.y + fovBox.height * pt.ny);
    await page.waitForTimeout(140);
  }

  const afterMark = await page.evaluate(() => window.__TX_MICROSCOPE__.getOpticalState());
  if (afterMark.markedIds.length !== 3 || !afterMark.labelsRevealed) {
    throw new Error('任务4 点击标注 3 处结构后未全部识别揭示: ' + JSON.stringify(afterMark));
  }
  await saveShot(page, 'step-4-mark-cells.png');

  // 点击“记录观察结果”并完成实验打开四段式实验报告单
  await page.click('[data-action-id="btn-save-observation"]');
  await page.waitForTimeout(140);
  await page.click('#btnFlow');
  await page.waitForTimeout(180);

  const reportCheck = await page.evaluate(() => {
    const cards = Array.from(document.querySelectorAll('#taskList .task-card'));
    const reportEl = document.getElementById('summaryReport');
    const modalBody = document.querySelector('#summaryModal .modal-body');
    const conclEl = reportEl ? reportEl.querySelector('.report-section.is-conclusion') : null;
    const notesEl = reportEl ? reportEl.querySelector('.report-section.is-notes') : null;
    const reportText = reportEl ? reportEl.textContent.trim() : '';
    const tableRows = reportEl ? reportEl.querySelectorAll('tbody tr').length : 0;
    const bodyRect = modalBody ? modalBody.getBoundingClientRect() : null;
    const conclRect = conclEl ? conclEl.getBoundingClientRect() : null;
    const notesRect = notesEl ? notesEl.getBoundingClientRect() : null;
    const conclusionVisible = !!(bodyRect && conclRect && conclRect.bottom <= bodyRect.bottom + 2);
    const notesVisible = !!(bodyRect && notesRect && notesRect.bottom <= bodyRect.bottom + 2);
    return {
      allDone: cards.length === 4 && cards.every(c => c.classList.contains('is-complete')),
      summaryOpen: !document.getElementById('summaryModal').classList.contains('is-hidden'),
      reportVisible: reportEl && !reportEl.classList.contains('is-hidden'),
      hasFourSections: reportText.includes('实验名称') && reportText.includes('实验现象') && reportText.includes('实验过程与记录') && reportText.includes('实验结论') && reportText.includes('注意事项'),
      hasStudentRecord: reportText.includes('滴液取材') && reportText.includes('细胞壁、细胞核与液泡'),
      hasRealDataLeak: reportText.includes('实测数据'),
      tableRows,
      conclusionVisible,
      notesVisible
    };
  });
  if (!reportCheck.allDone || !reportCheck.summaryOpen || !reportCheck.reportVisible || !reportCheck.hasFourSections || !reportCheck.hasStudentRecord || reportCheck.hasRealDataLeak || reportCheck.tableRows < 4 || !reportCheck.conclusionVisible || !reportCheck.notesVisible) {
    throw new Error('四段式实验报告单契约与首屏可见性验收失败: ' + JSON.stringify(reportCheck));
  }
  await saveShot(page, 'summary-report.png');

  // 校验整实验重置（从报告单触发二次确认弹窗，默认焦点取消，确认后回到任务 1 干净态）
  await page.click('#btnSummaryRestart');
  await page.waitForTimeout(80);
  const focusId = await page.evaluate(() => document.activeElement && document.activeElement.id);
  if (focusId !== 'btnCancelReset') {
    throw new Error(`重置确认弹窗默认焦点应为 btnCancelReset，实测: ${focusId}`);
  }
  await page.click('#btnConfirmReset');
  await page.waitForTimeout(140);
  const resetShell = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (resetShell.currentTaskIndex !== 0 || resetShell.expDirty || resetShell.trialCount !== 0) {
    throw new Error('整实验重置后未回到干净初始态: ' + JSON.stringify(resetShell));
  }

  if (errors.length) {
    throw new Error('运行期间出现控制台/页面错误: ' + errors.join('; '));
  }

  console.log('PASS verify_onion-epidermis: 4任务8子步 + 滴水溢水/外侧误取/未盖片滴碘/掰物镜/边缘换高倍失靶/倒像移片/高倍粗调压碎玻片 + 防剧透标注 + 四段式报告单与重置全通关');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_onion-epidermis:', err.message);
  try {
    const st = await page.evaluate(() => ({
      shell: window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState(),
      onion: window.__ONION_STAGE__ && window.__ONION_STAGE__.getState(),
      scope: window.__TX_MICROSCOPE__ && window.__TX_MICROSCOPE__.getOpticalState()
    }));
    console.error('STATE:', JSON.stringify(st));
  } catch (e) {}
  await browser.close();
  process.exit(1);
}
