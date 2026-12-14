#!/usr/bin/env node
import { mkdirSync } from 'fs';
import { resolve, join } from 'path';
import { ROOT_DIR, loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const EXP_ID = 'animal-skeletons';

async function captureFrame(page, filename) {
  const dir = resolve(ROOT_DIR, 'reports', EXP_ID, 'shots');
  mkdirSync(dir, { recursive: true });
  const filePath = join(dir, filename);
  await page.screenshot({ path: filePath });
  return filePath;
}

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_animal-skeletons.mjs <dist/animal-skeletons/index.html>');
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

async function dragLensAcross(pointsNorm) {
  const ws = await page.locator('.tx-tt-viewport').boundingBox();
  const ring = await page.locator('[data-tx-lens-handle="true"]').boundingBox();
  if (!ws || !ring) throw new Error('找不到透视镜或标本视口');
  await page.mouse.move(ring.x + ring.width / 2, ring.y + ring.height / 2);
  await page.mouse.down();
  for (const pt of pointsNorm) {
    await page.mouse.move(ws.x + ws.width * pt[0], ws.y + ws.height * pt[1], { steps: 6 });
    await page.waitForTimeout(45);
  }
  await page.mouse.up();
  await page.waitForTimeout(120);
}

async function tracePolyline(pointsNorm, imgDims) {
  const ws = await page.locator('.tx-tracer-wrap').boundingBox();
  if (!ws) throw new Error('找不到脊柱描画画布');
  const pad = 0.05;
  const availW = ws.width * (1 - pad * 2);
  const availH = ws.height * (1 - pad * 2);
  const nw = imgDims ? imgDims[0] : ws.width;
  const nh = imgDims ? imgDims[1] : ws.height;
  const scale = Math.min(availW / nw, availH / nh);
  const rw = nw * scale;
  const rh = nh * scale;
  const bx = (ws.width - rw) / 2;
  const by = (ws.height - rh) / 2;

  function toPage(pt) {
    if (!imgDims) return { x: ws.x + ws.width * pt[0], y: ws.y + ws.height * pt[1] };
    return { x: ws.x + bx + rw * pt[0], y: ws.y + by + rh * pt[1] };
  }

  const first = toPage(pointsNorm[0]);
  await page.mouse.move(first.x, first.y);
  await page.mouse.down();
  for (let i = 1; i < pointsNorm.length; i++) {
    const p = toPage(pointsNorm[i]);
    await page.mouse.move(p.x, p.y, { steps: 6 });
    await page.waitForTimeout(25);
  }
  await page.mouse.up();
  await page.waitForTimeout(140);
}

async function dragCardToBin(itemId, binId) {
  const card = await page.locator(`[data-item-id="${itemId}"]`).boundingBox();
  const bin = await page.locator(`[data-bin-id="${binId}"]`).boundingBox();
  if (!card || !bin) throw new Error(`找不到分类卡片或标本箱: ${itemId} -> ${binId}`);
  await page.mouse.move(card.x + card.width / 2, card.y + card.height / 2);
  await page.mouse.down();
  await page.mouse.move(bin.x + bin.width / 2, bin.y + bin.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(160);
}

async function runAnimalInspection(cfg) {
  // 1) X 光透视镜拖动依次扫过头 -> 躯干 -> 尾部
  await dragLensAcross(cfg.xrayPath);
  if (cfg.xrayShot) {
    // 停留在躯干上方拍摄清晰透视帧（先回到躯干位置再抓帧）
    await page.locator('[data-phase-id="xray"]').click();
    await page.waitForTimeout(120);
    await dragLensAcross([[cfg.xrayShotPos[0], cfg.xrayShotPos[1]]]);
    await page.waitForTimeout(100);
    await captureFrame(page, cfg.xrayShot);
  }

  // 2) 切换多角度旋转 + 旋转角度 + 开启放大镜
  await page.locator('[data-phase-id="turntable"]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-tt-action="rotate-right"]').click();
  await page.waitForTimeout(140);
  await page.locator('[data-toggle-id="sw-magnifier"]').click();
  await page.waitForTimeout(140);
  if (cfg.turntableShot) {
    await captureFrame(page, cfg.turntableShot);
  }
  await page.locator('[data-toggle-id="sw-magnifier"]').click();
  await page.waitForTimeout(80);

  // 3) 切换脊柱描画，按背部检查点描画完成
  await page.locator('[data-phase-id="trace"]').click();
  await page.waitForTimeout(140);
  if (cfg.testOffPath) {
    // 刻意偏离背部骨骼顶部空白处描画，验证纠偏 Toast
    await tracePolyline([[0.15, 0.08], [0.42, 0.08], [0.72, 0.08]], null);
    const warnTxt = await page.textContent('#toast');
    if (!warnTxt || !warnTxt.includes('背部骨骼')) {
      throw new Error(`描画偏离背部骨骼时应给出引导 Toast，实测: ${warnTxt}`);
    }
  }
  await tracePolyline(cfg.tracePath, cfg.imgDims);
  if (cfg.spineShot) {
    await captureFrame(page, cfg.spineShot);
  }

  // 4) 切换放大背部骨骼，逐节点选全部 5 处代表性骨节，并断言全部 5 节点保持完成绿态
  await page.locator('[data-phase-id="segments"]').click();
  await page.waitForTimeout(160);
  const segCount = await page.locator('.tx-seg-node').count();
  if (segCount !== 5) {
    throw new Error(`${cfg.name} 代表性骨节热区数量应为 5，实测: ${segCount}`);
  }
  for (let i = 0; i < segCount; i++) {
    await page.locator('.tx-seg-node').nth(i).click();
    await page.waitForTimeout(70);
  }
  const segColors = await page.evaluate(() => {
    return Array.from(document.querySelectorAll('.tx-seg-node')).map(n => {
      const dot = n.querySelector('.tx-seg-dot');
      return {
        checked: n.classList.contains('is-checked'),
        bg: dot ? window.getComputedStyle(dot).backgroundColor : ''
      };
    });
  });
  for (const s of segColors) {
    if (!s.checked || s.bg !== 'rgb(12, 204, 140)') {
      throw new Error(`${cfg.name} 骨节点击后应全部保持绿色完成态 (rgb(12, 204, 140))，实测: ${JSON.stringify(segColors)}`);
    }
  }
  if (cfg.segmentsShot) {
    await captureFrame(page, cfg.segmentsShot);
  }

  // 点击右下角“下一步”
  const flowEnabled = await page.evaluate(() => {
    const b = document.getElementById('btnFlow');
    return b && !b.classList.contains('is-hidden') && !b.disabled;
  });
  if (!flowEnabled) {
    throw new Error(`${cfg.name} 全部观察完成后，下一步按钮未解锁`);
  }
  await page.click('#btnFlow');
  await page.waitForTimeout(180);
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
  await page.waitForTimeout(160);

  // 0. 断言初始首屏严禁剧透 spoilerKeywords（脊椎动物 / 无脊椎动物）
  const initialVisible = await page.evaluate(() => {
    const root = document.getElementById('appShell');
    return root ? root.innerText : '';
  });
  for (const kw of ['脊椎动物', '无脊椎动物']) {
    if (initialVisible.includes(kw)) {
      throw new Error(`初始首屏泄露剧透关键词 "${kw}"`);
    }
  }

  // 步骤 1：观察鱼的骨骼（含透视镜拖拽、多角度旋转+放大镜、跑偏纠偏+准确描画、5处代表性骨节点选）
  await runAnimalInspection({
    name: '鱼',
    imgDims: [480, 260],
    xrayPath: [[0.21, 0.48], [0.49, 0.47], [0.78, 0.50]],
    xrayShot: 'step-1-fish-xray.png',
    xrayShotPos: [0.49, 0.47],
    testOffPath: true,
    tracePath: [[0.23, 0.43], [0.33, 0.42], [0.43, 0.43], [0.53, 0.46], [0.62, 0.49], [0.71, 0.50], [0.78, 0.50]],
    spineShot: 'step-1-fish-spine.png'
  });

  // 步骤 2：观察鸡的骨骼（验证顶部仅唯一放大镜开关，底部无重复按钮）
  await runAnimalInspection({
    name: '鸡',
    imgDims: [480, 480],
    xrayPath: [[0.34, 0.20], [0.48, 0.45], [0.64, 0.40]],
    turntableShot: 'step-2-chicken.png',
    tracePath: [[0.21, 0.16], [0.21, 0.23], [0.19, 0.30], [0.23, 0.37], [0.36, 0.34], [0.48, 0.34], [0.62, 0.38], [0.75, 0.42], [0.80, 0.39]]
  });

  // 步骤 3：观察兔的骨骼
  await runAnimalInspection({
    name: '兔',
    imgDims: [480, 396],
    xrayPath: [[0.32, 0.43], [0.53, 0.48], [0.70, 0.66]],
    tracePath: [[0.28, 0.42], [0.31, 0.51], [0.37, 0.51], [0.46, 0.46], [0.57, 0.42], [0.68, 0.45], [0.78, 0.51], [0.87, 0.61], [0.91, 0.73]],
    segmentsShot: 'step-3-rabbit.png'
  });

  // 步骤 4：综合比较与认识脊柱
  // (a) 断言步骤 4 作答前可见 DOM 不得提前泄露 "分节脊柱" 答案词
  const step4BeforeText = await page.evaluate(() => {
    const panel = document.getElementById('taskPanel');
    const stage = document.getElementById('safeStage');
    return ((panel ? panel.innerText : '') + ' ' + (stage ? stage.innerText : ''));
  });
  if (step4BeforeText.includes('分节脊柱')) {
    throw new Error('步骤4 作答前左栏或对比卡提前泄露“分节脊柱”结论词');
  }
  await page.locator('[data-compare-id="rabbit"]').click();
  await page.waitForTimeout(80);
  await page.locator('[data-choice-id="opt-limbs"]').click();
  await page.waitForTimeout(100);
  const wrongCompareToast = await page.textContent('#toast');
  if (!wrongCompareToast || !wrongCompareToast.includes('背部')) {
    throw new Error(`步骤4 错选共同特征应给出纠偏提示，实测: ${wrongCompareToast}`);
  }
  await page.locator('[data-choice-id="opt-spine"]').click();
  await page.waitForTimeout(160);
  await captureFrame(page, 'step-4-compare.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(180);

  // 步骤 5：动物分类与验证认识
  // 先演示典型误操作：把蚯蚓拖入“脊椎动物”箱 -> 断言 danger 红字纠偏 Toast 并截图 error-wrong-bin.png
  await dragCardToBin('earthworm', 'vertebrate');
  const wrongBinCheck = await page.evaluate(() => {
    const t = document.getElementById('toast');
    return {
      visible: t && !t.classList.contains('is-hidden'),
      isDanger: t && t.classList.contains('tone-danger'),
      text: t ? t.textContent.trim() : ''
    };
  });
  if (!wrongBinCheck.visible || !wrongBinCheck.isDanger || !wrongBinCheck.text.includes('没有脊柱')) {
    throw new Error('步骤5 错将蚯蚓放入脊椎动物箱未触发红字 danger 纠偏 Toast: ' + JSON.stringify(wrongBinCheck));
  }
  await captureFrame(page, 'error-wrong-bin.png');

  // 依次将 6 种动物拖入正确标本箱，并在中途抓拍 step-5-classify.png
  await dragCardToBin('fish', 'vertebrate');
  await dragCardToBin('chicken', 'vertebrate');
  await dragCardToBin('earthworm', 'invertebrate');
  await captureFrame(page, 'step-5-classify.png');

  await dragCardToBin('rabbit', 'vertebrate');
  await dragCardToBin('butterfly', 'invertebrate');
  await dragCardToBin('snail', 'invertebrate');

  // 等待自动弹出教研四段式实验报告单 #summaryReport
  await page.waitForTimeout(650);
  const reportCheck = await page.evaluate(() => {
    const modal = document.getElementById('summaryModal');
    const report = document.getElementById('summaryReport');
    const text = report ? report.textContent : '';
    const cards = Array.from(document.querySelectorAll('#taskList .task-card'));
    const notesSec = report ? report.querySelector('.report-section.is-notes') : null;
    const bodyEl = modal ? modal.querySelector('.modal-body') : null;
    const notesVisible = notesSec && bodyEl
      ? notesSec.getBoundingClientRect().bottom <= bodyEl.getBoundingClientRect().bottom + 4
      : false;
    return {
      modalOpen: modal && !modal.classList.contains('is-hidden'),
      reportVisible: report && !report.classList.contains('is-hidden'),
      sectionCount: report ? report.querySelectorAll('.report-section').length : 0,
      hasConclusion: text.includes('鱼、鸡、兔的身体里都有脊柱') && text.includes('无脊椎动物'),
      hasClassifyRecord: text.includes('脊椎动物箱：鱼、鸡、兔') && text.includes('无脊椎动物箱：蚯蚓、蝴蝶、蜗牛'),
      hasNotes: text.includes('注意事项') && text.includes('体内是否具有脊柱'),
      notesVisible,
      tableRows: report ? report.querySelectorAll('.report-table tbody tr').length : 0,
      allTasksDone: cards.length === 5 && cards.every(c => c.classList.contains('is-complete'))
    };
  });
  if (!reportCheck.modalOpen || !reportCheck.reportVisible || reportCheck.sectionCount < 5 || !reportCheck.hasConclusion || !reportCheck.hasClassifyRecord || !reportCheck.hasNotes || !reportCheck.notesVisible || reportCheck.tableRows < 2 || !reportCheck.allTasksDone) {
    throw new Error('四段式实验报告单验收未达标: ' + JSON.stringify(reportCheck));
  }
  await captureFrame(page, 'summary-report.png');

  // 校验重做实验二次确认弹窗与彻底复位
  await page.click('#btnSummaryRestart');
  await page.waitForTimeout(80);
  const focusId = await page.evaluate(() => document.activeElement && document.activeElement.id);
  if (focusId !== 'btnCancelReset') {
    throw new Error(`重做实验弹窗默认焦点应为 btnCancelReset，实测: ${focusId}`);
  }
  await page.click('#btnConfirmReset');
  await page.waitForTimeout(140);
  const resetState = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (resetState.currentTaskIndex !== 0 || resetState.expDirty || resetState.allCompleted || resetState.toast.visible) {
    throw new Error('整实验重置后未彻底恢复步骤 1 干净初始态: ' + JSON.stringify(resetState));
  }

  if (errors.length) {
    throw new Error('运行期出现控制台/页面错误: ' + errors.join('; '));
  }

  console.log('PASS verify_animal-skeletons: 5步全流程+反剧透+透视镜+多角旋转+放大镜+脊柱描画+脊椎骨点选+错箱纠偏+四段式实验报告单+整实验重置全通过');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_animal-skeletons:', err.message);
  try {
    const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
    console.error('STATE:', JSON.stringify(st));
  } catch (e) {}
  await browser.close();
  process.exit(1);
}
