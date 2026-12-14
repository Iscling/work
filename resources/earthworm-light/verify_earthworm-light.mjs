#!/usr/bin/env node
import { mkdirSync } from 'fs';
import { resolve, join } from 'path';
import { ROOT_DIR, loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const EXP_ID = 'earthworm-light';

async function captureShot(page, expId, filename) {
  const dir = resolve(ROOT_DIR, 'reports', expId, 'shots');
  mkdirSync(dir, { recursive: true });
  const filePath = join(dir, filename);
  await page.screenshot({ path: filePath });
  return filePath;
}

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_earthworm-light.mjs <dist/earthworm-light/index.html>');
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

async function dragFromTo(fromSel, toSel, offsetRatioX = 0.5, offsetRatioY = 0.5) {
  const f = await page.locator(fromSel).boundingBox();
  const t = await page.locator(toSel).boundingBox();
  if (!f || !t) throw new Error(`找不到拖拽元素: ${fromSel} -> ${toSel}`);
  await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
  await page.mouse.down();
  await page.mouse.move(t.x + t.width * offsetRatioX, t.y + t.height * offsetRatioY, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(340);
}

async function clickZonePlus(zone, times) {
  for (let i = 0; i < times; i++) {
    await page.click(`[data-zone-inc="${zone}"]`);
  }
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
  await page.waitForTimeout(120);

  // 1. 首屏反答案前置校验（严禁泄露 spoilerKeywords）
  const initCheck = await page.evaluate(() => {
    const content = JSON.parse(document.getElementById('tx-content-data').textContent);
    const kws = (content.meta && content.meta.spoilerKeywords) || [];
    const root = document.getElementById('appShell');
    const txt = root ? root.innerText : '';
    const leaked = kws.filter(k => txt.includes(k));
    const bannedFeatures = ['放大镜', '微光探照', '自由探索', '实测数据', '静置计时'].filter(w => txt.includes(w));
    return { leaked, bannedFeatures };
  });
  if (initCheck.leaked.length) {
    throw new Error('首屏泄露答案剧透词: ' + initCheck.leaked.join(', '));
  }
  if (initCheck.bannedFeatures.length) {
    throw new Error('首屏出现教研禁用词/多余玩法: ' + initCheck.bannedFeatures.join(', '));
  }

  // 2. 步骤 1 纠偏测试 A：未放蚯蚓直接点黑纸盖 → 触发红色纠偏 Toast
  await page.click('#ewDarkCover');
  const orderWarn = await page.textContent('#toast');
  if (!orderWarn || !orderWarn.includes('10 条蚯蚓')) {
    throw new Error(`步骤1 未放蚯蚓先盖盒盖应触发纠偏 Toast，实际: ${orderWarn}`);
  }

  // 步骤 1 纠偏测试 B：同时改变湿度与光照双变量 → 触发引擎单一变量控制守卫 Toast
  await page.click('[data-toggle-id="sw-dry-soil"]');
  await page.waitForTimeout(80);
  const dualVarWarn = await page.textContent('#toast');
  if (!dualVarWarn || !dualVarWarn.includes('同时改变了多个条件')) {
    throw new Error(`步骤1 双变量控制守卫未触发预期 Toast，实际: ${dualVarWarn}`);
  }
  // 恢复湿润相同
  await page.click('[data-toggle-id="sw-dry-soil"]');
  await page.waitForTimeout(80);

  // 步骤 1 正向操作：拖 10 条蚯蚓培养皿至盒中央 → 盖黑纸盖 + 玻璃盖
  await dragFromTo('#ewDish', '#ewBox', 0.5, 0.5);
  await page.click('#ewDarkCover');
  await page.waitForTimeout(100);
  await page.click('#ewClearCover');
  await page.waitForTimeout(120);
  await captureShot(page, EXP_ID, 'step-1-setup.png');
  await page.click('#btnFlow');
  await page.waitForTimeout(120);

  // 3. 步骤 2：猜想 → 「计时」（非“静置计时”）→ 揭盖 → 10 条上限拦截 → 记录 3 次 + 明暗对调把手不动
  const predictExists = await page.locator('[data-inquiry-kind="predict"]').isVisible();
  if (!predictExists) {
    throw new Error('步骤2 未呈现 api.inquiry.renderPredict 猜想控件');
  }
  await page.click('[data-inquiry-kind="predict"] [data-choice-id="dark"]');
  await page.waitForTimeout(100);

  const timerBtnText = (await page.textContent('[data-action-id="btn-timer"]')).trim();
  if (timerBtnText !== '计时') {
    throw new Error(`步骤2 计时按钮文案必须严格为「计时」，实际: "${timerBtnText}"`);
  }
  await captureShot(page, EXP_ID, 'step-2-predict-timer.png');

  // 第 1 次计时（<= 3s 快速完成并呈现显式时间点 "5 分钟"）
  const t0 = Date.now();
  await page.click('[data-action-id="btn-timer"]');
  await page.waitForSelector('[data-action-id="btn-uncover"]', { timeout: 3000 });
  const elapsed = Date.now() - t0;
  if (elapsed > 3000) {
    throw new Error(`计时动画耗时 ${elapsed}ms 超出 3000ms 上限`);
  }
  const timepointText = (await page.textContent('#ewTimerBadge')).trim();
  if (timepointText !== '5 分钟') {
    throw new Error(`计时结束后显式时间点应为 "5 分钟"，实际: "${timepointText}"`);
  }

  // 揭盖并测试上限守卫（> 10 条必须拦截并弹出危险 Toast）
  await page.click('[data-action-id="btn-uncover"]');
  await page.waitForTimeout(100);

  // 回归断言 A1：核查所有蚯蚓中心均严格远离 33.3% / 66.7% 虚线分界，避免跨线歧义
  async function assertWormsClearOfDividers(roundLabel) {
    const tel = await page.evaluate(() => window.__EW_STAGE_TELEMETRY__ && window.__EW_STAGE_TELEMETRY__());
    if (!tel || !Array.isArray(tel.worms) || tel.worms.length !== 10) {
      throw new Error(`${roundLabel} 缺少 10 条蚯蚓落位遥测数据`);
    }
    const { leftX, rightX } = tel.dividers;
    const { x: sx, w: sw } = tel.soilRect;
    for (let i = 0; i < tel.worms.length; i++) {
      const w = tel.worms[i];
      const pct = (w.x - sx) / sw;
      const distL = Math.abs(w.x - leftX);
      const distR = Math.abs(w.x - rightX);
      if (distL < 20 || distR < 20) {
        throw new Error(`${roundLabel} 蚯蚓#${i + 1} (x=${w.x}, pct=${(pct * 100).toFixed(1)}%) 过近分界虚线 (${leftX}/${rightX})`);
      }
    }
  }
  await assertWormsClearOfDividers('第1次');

  await clickZonePlus('light', 1);
  await clickZonePlus('mid', 1);
  await clickZonePlus('dark', 8);
  // 尝试标记第 11 条 → 必须被拦截
  await page.click('[data-zone-inc="dark"]');
  await page.waitForTimeout(80);
  const maxWarn = await page.textContent('#toast');
  if (!maxWarn || !maxWarn.includes('不能超过 10 条')) {
    throw new Error(`超出 10 条上限时未触发拦截 Toast，实际: ${maxWarn}`);
  }
  const darkCountAfterBlock = (await page.textContent('[data-zone-count="dark"]')).trim();
  if (darkCountAfterBlock !== '8 条') {
    throw new Error(`超限拦截后黑暗端计数应保持 8 条，实际: ${darkCountAfterBlock}`);
  }
  await captureShot(page, EXP_ID, 'error-max-10.png');

  // 记录第 1 次实验
  await page.click('[data-action-id="btn-record-trial"]');
  await page.waitForTimeout(120);

  // 第 2 次实验前：验证「对调明暗位置」时物理实验盒与把手坐标严格保持不变！
  const beforeSwap = await page.evaluate(() => {
    const b = document.getElementById('ewBox').getBoundingClientRect();
    const h = document.getElementById('ewBoxHandle').getBoundingClientRect();
    const l = document.getElementById('ewLightBeam').getBoundingClientRect();
    return {
      box: { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) },
      handle: { x: Math.round(h.left), y: Math.round(h.top), w: Math.round(h.width), h: Math.round(h.height) },
      lightX: Math.round(l.left)
    };
  });

  await page.click('[data-toggle-id="sw-swap-sides"]');
  await page.waitForTimeout(100);

  const afterSwap = await page.evaluate(() => {
    const b = document.getElementById('ewBox').getBoundingClientRect();
    const h = document.getElementById('ewBoxHandle').getBoundingClientRect();
    const l = document.getElementById('ewLightBeam').getBoundingClientRect();
    return {
      box: { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) },
      handle: { x: Math.round(h.left), y: Math.round(h.top), w: Math.round(h.width), h: Math.round(h.height) },
      lightX: Math.round(l.left)
    };
  });

  if (Math.abs(beforeSwap.handle.x - afterSwap.handle.x) > 0 ||
      Math.abs(beforeSwap.handle.y - afterSwap.handle.y) > 0 ||
      Math.abs(beforeSwap.box.x - afterSwap.box.x) > 0) {
    throw new Error('对调明暗位置后实验盒把手发生了位移/翻转: ' + JSON.stringify({ beforeSwap, afterSwap }));
  }
  if (Math.abs(beforeSwap.lightX - afterSwap.lightX) < 80) {
    throw new Error('对调明暗位置后明亮光束未切换到另一侧: ' + JSON.stringify({ beforeSwap, afterSwap }));
  }

  // 完成第 2 次实验（明亮 1，中间 0，黑暗 9）
  await page.click('[data-action-id="btn-timer"]');
  await page.waitForSelector('[data-action-id="btn-uncover"]', { timeout: 3000 });
  await page.click('[data-action-id="btn-uncover"]');
  await page.waitForTimeout(80);
  await assertWormsClearOfDividers('第2次(对调后)');
  await clickZonePlus('light', 1);
  await clickZonePlus('dark', 9);
  await captureShot(page, EXP_ID, 'step-2-count-trials.png');
  await page.click('[data-action-id="btn-record-trial"]');
  await page.waitForTimeout(120);

  // 完成第 3 次实验（明亮 2，中间 1，黑暗 7）
  await page.click('[data-action-id="btn-timer"]');
  await page.waitForSelector('[data-action-id="btn-uncover"]', { timeout: 3000 });
  await page.click('[data-action-id="btn-uncover"]');
  await page.waitForTimeout(80);
  await assertWormsClearOfDividers('第3次');
  await clickZonePlus('light', 2);
  await clickZonePlus('mid', 1);
  await clickZonePlus('dark', 7);
  await page.click('[data-action-id="btn-record-trial"]');
  await page.waitForTimeout(120);

  const trialState = await page.evaluate(() => {
    const st = window.__EXPERIMENT_SHELL__.getState();
    const tbl = document.querySelector('#taskList .task-card.is-current .task-table-block');
    return {
      trialCount: st.trialCount,
      tableText: tbl ? tbl.textContent : ''
    };
  });
  if (trialState.trialCount !== 3 || !trialState.tableText.includes('8条') || !trialState.tableText.includes('9条') || !trialState.tableText.includes('7条')) {
    throw new Error('步骤2 未完成 3 次实验记录或左侧表格未同步: ' + JSON.stringify(trialState));
  }

  await page.click('#btnFlow');
  await page.waitForTimeout(120);

  // 4. 步骤 3：根据实验记录表得出结论（必须用“根据”而非“对照”，反馈含“有选择性”而非“有明显选择”）
  // 回归断言 B：步骤 3 盒体保留 3 区标签（黑暗一端/盒子中间/明亮一端）与 2 条分界虚线
  const step3Zones = await page.evaluate(() => {
    const bar = document.getElementById('ewZoneBar');
    if (!bar || bar.classList.contains('is-hidden')) return [];
    return Array.from(bar.querySelectorAll('.ew-zone-pill')).map(el => el.textContent.trim());
  });
  if (step3Zones.length !== 3 || !step3Zones.includes('黑暗一端') || !step3Zones.includes('盒子中间') || !step3Zones.includes('明亮一端')) {
    throw new Error('步骤3 实验盒未呈现完整三区朝向标签: ' + JSON.stringify(step3Zones));
  }
  const step3Desc = await page.textContent('#taskList .task-card.is-current .task-card-desc');
  if (!step3Desc || !step3Desc.includes('根据实验记录表中的 3 次数据') || step3Desc.includes('对照实验记录表')) {
    throw new Error(`步骤3 题干文案不符合教研意见: "${step3Desc}"`);
  }
  await page.click('[data-inquiry-kind="evidence-choice"] [data-choice-id="opt-light"]');
  await page.waitForTimeout(80);
  await page.click('[data-inquiry-kind="evidence-choice"] [data-choice-id="opt-dark"]');
  await page.waitForTimeout(100);
  const conclFeedback = await page.textContent('#toast');
  if (!conclFeedback || !conclFeedback.includes('有选择性') || conclFeedback.includes('有明显选择')) {
    throw new Error(`步骤3 正确反馈文案不符合教研意见: "${conclFeedback}"`);
  }
  await captureShot(page, EXP_ID, 'step-3-conclude.png');

  await page.click('#btnFlow');
  await page.waitForTimeout(120);

  // 5. 步骤 4：拖实验盒放回湿润土壤 → 核对去“实验后”文案 → 点击完成打开四段式实验报告单
  await dragFromTo('#ewBox', '#ewHabitat', 0.5, 0.5);
  const releaseMsg = await page.textContent('#toast');
  if (!releaseMsg || !releaseMsg.includes('10 条蚯蚓已钻回湿润土壤中，要爱护小动物！') || releaseMsg.includes('实验后')) {
    throw new Error(`步骤4 放回完成提示不符合教研意见: "${releaseMsg}"`);
  }
  await captureShot(page, EXP_ID, 'step-4-release.png');

  await page.click('#btnFlow');
  await page.waitForTimeout(150);

  const reportAudit = await page.evaluate(() => {
    const modal = document.getElementById('summaryModal');
    const report = document.getElementById('summaryReport');
    const body = modal ? modal.querySelector('.modal-body') : null;
    const table = report ? report.querySelector('.report-table') : null;
    const concl = report ? report.querySelector('.report-section.is-conclusion') : null;
    const notes = report ? report.querySelector('.report-section.is-notes') : null;
    const predict = report ? report.querySelector('.report-predict-compare') : null;
    const predictBadge = report ? report.querySelector('.report-predict-badge') : null;
    const tableRows = table ? table.querySelectorAll('tbody tr').length : 0;
    const text = report ? report.textContent : '';
    const tRect = table ? table.getBoundingClientRect() : null;
    const cRect = concl ? concl.getBoundingClientRect() : null;
    const nRect = notes ? notes.getBoundingClientRect() : null;
    const bRect = body ? body.getBoundingClientRect() : null;
    return {
      modalVisible: modal && !modal.classList.contains('is-hidden'),
      reportVisible: report && !report.classList.contains('is-hidden'),
      hasTable: !!table,
      tableRows,
      hasPredict: !!predict,
      predictBadgeText: predictBadge ? predictBadge.textContent.trim() : '',
      conclusionBelowTable: !!(tRect && cRect && cRect.top >= tRect.bottom - 1),
      conclusionVisibleNoScroll: !!(bRect && cRect && cRect.bottom <= bRect.bottom + 2),
      notesVisibleNoScroll: !!(bRect && nRect && nRect.bottom <= bRect.bottom + 2),
      bodyOverflowPx: body ? (body.scrollHeight - body.clientHeight) : 0,
      hasConclusionText: text.includes('在土壤湿润等其他条件相同且适宜时，蚯蚓喜欢生活在黑暗的环境中。'),
      hasForbiddenSimText: text.includes('实测数据') || text.includes('实测结果')
    };
  });

  if (!reportAudit.modalVisible || !reportAudit.reportVisible || !reportAudit.hasTable ||
      reportAudit.tableRows !== 3 || !reportAudit.hasPredict ||
      !reportAudit.predictBadgeText.includes('与实验观察结果一致') ||
      !reportAudit.conclusionBelowTable || !reportAudit.hasConclusionText || reportAudit.hasForbiddenSimText) {
    throw new Error('四段式实验报告单校验失败: ' + JSON.stringify(reportAudit));
  }
  await captureShot(page, EXP_ID, 'summary-report.png');

  // 6. 验证实验重做与完整复位
  await page.click('#btnSummaryRestart');
  await page.waitForTimeout(80);
  await page.click('#btnConfirmReset');
  await page.waitForTimeout(120);
  const resetSt = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (resetSt.currentTaskIndex !== 0 || resetSt.trialCount !== 0 || resetSt.expDirty) {
    throw new Error('整实验重做后未干净复位: ' + JSON.stringify(resetSt));
  }

  if (errors.length) {
    throw new Error('运行期间出现控制台/页面错误: ' + errors.join('; '));
  }

  console.log('PASS verify_earthworm-light: 反剧透+双变量守卫+先放蚯蚓后盖盖+计时+10条上限守卫+明暗对调把手不动+3次实验记录+证据辨析+爱护小动物放归+四段式报告单全通关');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_earthworm-light:', err.message);
  try {
    const st = await page.evaluate(() => window.__EXPERIMENT_SHELL__ && window.__EXPERIMENT_SHELL__.getState());
    console.error('STATE:', JSON.stringify(st));
  } catch (e) {}
  await browser.close();
  process.exit(1);
}
