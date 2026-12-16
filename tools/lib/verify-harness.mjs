import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { loadPlaywright, toFileUrl } from './common.mjs';

const SUBJECT_CODE_MAP = {
  biology: '13',
  'primary-science': '19'
};

const REQUIRED_HOST_FIELDS = [
  'i_user_id', 'd_uc_phase_code', 'd_uc_grade_code', 'd_uc_area_code',
  'i_experiment_id', 'i_experiment_name', 'd_subject',
  'i_tab_type', 'i_chapter_type', 'i_chapter_tab',
  'd_version_code', 'd_book_code', 'd_book_name', 'i_gradecode', 'i_phasecode'
];

function inferMetaFromHtml(htmlPath) {
  try {
    const raw = readFileSync(htmlPath, 'utf8');
    const m = raw.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!m) return { subjectCode: '13', title: '实验复核', taskCount: 0 };
    const parsed = JSON.parse(m[1]);
    const subj = parsed.meta && SUBJECT_CODE_MAP[parsed.meta.subject] ? SUBJECT_CODE_MAP[parsed.meta.subject] : '13';
    return {
      subjectCode: subj,
      title: (parsed.meta && parsed.meta.title) || '实验复核',
      taskCount: Array.isArray(parsed.tasks) ? parsed.tasks.length : 0
    };
  } catch (e) {
    return { subjectCode: '13', title: '实验复核', taskCount: 0 };
  }
}

function installAuditInitScript(cfg) {
  // 1. 标准 ExperimentHost v1.0 模拟宿主（记录全流程埋点与生命周期）
  window.__TX_AUDIT_HOST__ = {
    calls: [],
    beforeCloseCbs: [],
    contextResolved: false,
    reportCloseTested: false,
    reportClosePass: true,
    reportCloseDetail: ''
  };
  const t0 = performance.now();
  function rec(api, payload) {
    window.__TX_AUDIT_HOST__.calls.push({ api, payload, at: Math.round(performance.now() - t0) });
  }
  window.ExperimentHost = {
    apiVersion: 1,
    getContext(options) {
      rec('getContext', { options: options || {} });
      return new Promise((resolve) => {
        setTimeout(() => {
          window.__TX_AUDIT_HOST__.contextResolved = true;
          rec('contextResult', { ok: true });
          resolve({
            ok: true,
            data: {
              user: { userId: 'audit-user', phaseCode: '04', gradeCode: '07', areaCode: '340000' },
              experiment: { id: 'audit-exp', name: cfg.title || '一键复核实验', subjectCode: cfg.subjectCode || '13' },
              entry: { tabType: '1', chapterType: '1', chapterTab: 'audit-ch' },
              textbook: {
                subjectCode: cfg.subjectCode || '13',
                bookCode: 'audit-book',
                bookName: '复核测试教材',
                versionCode: 'v1',
                gradeCode: '07',
                phaseCode: '04',
                source: 'entry'
              }
            }
          });
        }, 10);
      });
    },
    trackEvent(opCode, fields) {
      const snap = {};
      for (const k of Object.keys(fields)) snap[k] = fields[k];
      rec('trackEvent', { opCode, fields: snap });
      return Promise.resolve({ ok: true, data: { accepted: true } });
    },
    notifyReady() {
      rec('notifyReady', {});
      return Promise.resolve({ ok: true, data: { accepted: true } });
    },
    notifyError(code) {
      rec('notifyError', { code });
      return Promise.resolve({ ok: true, data: { accepted: true } });
    },
    requestClose() {
      rec('requestClose', {});
      return Promise.resolve({ ok: true, data: { accepted: true } });
    },
    onBeforeClose(cb) {
      rec('onBeforeClose', {});
      window.__TX_AUDIT_HOST__.beforeCloseCbs.push(cb);
      return () => {
        const i = window.__TX_AUDIT_HOST__.beforeCloseCbs.indexOf(cb);
        if (i >= 0) window.__TX_AUDIT_HOST__.beforeCloseCbs.splice(i, 1);
      };
    }
  };

  // 2. 全流程连续 UX & task-experiment-design 规范哨兵（覆盖所有中间态，防抖动/重叠/裁切/热区/面板纯净）
  const auditState = {
    framesScanned: 0,
    maxSafeJitterPx: 0,
    maxBotJitterPx: 0,
    initSafeH: null,
    initBotH: null,
    violations: [],
    seenKeys: Object.create(null),
    checkpoints: []
  };

  function addViolation(code, taskId, label, field, message) {
    const key = code + '|' + taskId + '|' + field;
    if (auditState.seenKeys[key]) return;
    auditState.seenKeys[key] = true;
    auditState.violations.push({ code, taskId, label, field, message });
  }

  function isVisibleBox(el) {
    if (!el) return null;
    const st = window.getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return null;
    const r = el.getBoundingClientRect();
    if (r.width <= 2 || r.height <= 2) return null;
    return r;
  }

  function scan(label) {
    const shell = window.__EXPERIMENT_SHELL__;
    if (!shell || typeof shell.getState !== 'function') return;
    const st = shell.getState();
    const taskId = st.currentTaskId || ('task-' + st.currentTaskIndex);
    const stageCard = document.getElementById('stageCard');
    const topBar = document.getElementById('stageTopBar');
    const safeEl = document.getElementById('safeStage');
    const botBar = document.getElementById('stageBottomBar');
    const panel = document.getElementById('taskPanel');
    if (!stageCard || !topBar || !safeEl || !botBar || !panel) return;

    auditState.framesScanned++;

    // 面板纯净性与单活动卡校验（specs/task-experiment-design/references/task-panel-and-content.md §2）
    const illegalBtns = Array.from(panel.querySelectorAll('button')).filter(b => b.id !== 'btnResetStep');
    if (illegalBtns.length > 0) {
      addViolation('UX_PANEL_ILLEGAL_BTN', taskId, label, '#taskPanel', `任务板块内发现 ${illegalBtns.length} 个非法按钮`);
    }
    if (panel.querySelector('.toast')) {
      addViolation('UX_PANEL_TOAST', taskId, label, '#taskPanel', '任务板块内禁止放置 Toast');
    }
    if (!st.allCompleted) {
      const activeCards = panel.querySelectorAll('.task-card.is-current').length;
      if (activeCards > 1) {
        addViolation('UX_MULTI_ACTIVE_CARD', taskId, label, '#taskList', `同时展开了 ${activeCards} 张进行中卡片（规范要求仅当前项展开）`);
      }
    }

    // 拖拽进行中或模态弹窗覆盖态跳过舞台瞬时几何巡检
    if (st.modalCount > 0 || (st.drag && st.drag.draggingId)) return;

    const stageRect = stageCard.getBoundingClientRect();
    const topRect = topBar.getBoundingClientRect();
    const safeRect = safeEl.getBoundingClientRect();
    const botRect = botBar.getBoundingClientRect();

    if (auditState.initSafeH === null && safeRect.height > 100) {
      auditState.initSafeH = safeRect.height;
      auditState.initBotH = botRect.height;
    }

    if (auditState.initSafeH !== null) {
      const dSafe = Math.abs(safeRect.height - auditState.initSafeH);
      const dBot = Math.abs(botRect.height - auditState.initBotH);
      if (dSafe > auditState.maxSafeJitterPx) auditState.maxSafeJitterPx = Number(dSafe.toFixed(2));
      if (dBot > auditState.maxBotJitterPx) auditState.maxBotJitterPx = Number(dBot.toFixed(2));
      if (dSafe > 1.5 || dBot > 1.5) {
        addViolation(
          'UX_SAFE_JITTER',
          taskId,
          label,
          '#safeStage',
          `中间态发生垂直抖动（safeH: ${auditState.initSafeH.toFixed(1)}->${safeRect.height.toFixed(1)}, botH: ${auditState.initBotH.toFixed(1)}->${botRect.height.toFixed(1)}）`
        );
      }
    }

    // 三区零入侵（specs/task-experiment-design/references/layout-and-safe-area.md §4）
    if (topRect.bottom > safeRect.top + 1.5) {
      addViolation('UX_TOP_INTRUDE_SAFE', taskId, label, '#stageTopBar', '上方信息区侵入中间操作安全区');
    }
    if (botRect.top < safeRect.bottom - 1.5) {
      addViolation('UX_BOT_INTRUDE_SAFE', taskId, label, '#stageBottomBar', '下方信息区侵入中间操作安全区');
    }

    // 安全区内所有可见胶囊/标签/光照条/观察标注两两零重叠（specs/task-experiment-design §0.3）
    const labelNodes = Array.from(safeEl.querySelectorAll(
      '.observer-label, [class*="pill"], [class*="banner"], [class*="badge"], [class*="light-beam"], [class*="stage-hint"], [class*="zone-label"], .wl-prop-tag, .ew-prop-tag'
    )).filter(el => !!isVisibleBox(el));

    for (let i = 0; i < labelNodes.length; i++) {
      for (let j = i + 1; j < labelNodes.length; j++) {
        const a = labelNodes[i];
        const b = labelNodes[j];
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (ix > 2 && iy > 2) {
          addViolation(
            'UX_PILL_OVERLAP',
            taskId,
            label,
            `${a.id || a.className} x ${b.id || b.className}`,
            `中间态[${label}]安全区标签/胶囊重叠 (${ix.toFixed(0)}x${iy.toFixed(0)}px): "${a.textContent.trim().slice(0, 14)}" 与 "${b.textContent.trim().slice(0, 14)}"`
          );
        }
      }
    }

    // 上方信息区（#contextChip × #topToggles）防碰撞与越界校验
    const chipEl = document.getElementById('contextChip');
    const togglesEl = document.getElementById('topToggles');
    const chipBox = chipEl && !chipEl.classList.contains('is-hidden') ? isVisibleBox(chipEl) : null;
    const togglesBox = togglesEl && togglesEl.children.length > 0 ? isVisibleBox(togglesEl) : null;
    if (chipBox && togglesBox) {
      const tix = Math.min(chipBox.right, togglesBox.right) - Math.max(chipBox.left, togglesBox.left);
      const tiy = Math.min(chipBox.bottom, togglesBox.bottom) - Math.max(chipBox.top, togglesBox.top);
      if (tix > 2 && tiy > 2) {
        addViolation('UX_TOPBAR_OVERLAP', taskId, label, '#contextChip x #topToggles', `上方信息区左文案与右上角开关发生重叠 (${tix.toFixed(0)}x${tiy.toFixed(0)}px)`);
      }
    }
    if (togglesBox && togglesBox.right > stageRect.right + 2) {
      addViolation('UX_TOPBAR_OVERFLOW', taskId, label, '#topToggles', `右上角开关组溢出舞台右边界 (${Math.round(togglesBox.right)} > ${Math.round(stageRect.right)})`);
    }

    // 主体对象、实验器材与观察标签不得裁切超出安全区
    const boundedNodes = Array.from(safeEl.querySelectorAll('[data-tx-subject], [data-tx-equip], .observer-label'));
    for (let i = 0; i < boundedNodes.length; i++) {
      const el = boundedNodes[i];
      if (el.classList.contains('is-dragging')) continue;
      const r = isVisibleBox(el);
      if (!r) continue;
      if (r.top < safeRect.top - 2 || r.bottom > safeRect.bottom + 2 || r.left < safeRect.left - 2 || r.right > safeRect.right + 2) {
        addViolation(
          'UX_SAFE_CLIP',
          taskId,
          label,
          el.id || el.className,
          `中间态[${label}]元素超出中间安全区边界 (x:${Math.round(r.left)}..${Math.round(r.right)} vs safe:${Math.round(safeRect.left)}..${Math.round(safeRect.right)}, y:${Math.round(r.top)}..${Math.round(r.bottom)} vs safe:${Math.round(safeRect.top)}..${Math.round(safeRect.bottom)})`
        );
      }
    }

    // 底部控件与 Toast 避让/居中/单行校验（specs/task-experiment-design/references/controls-and-toast.md §2-3）
    const stageCenter = stageRect.left + stageRect.width / 2;
    const centerEl = document.getElementById('centerControls');
    const flowEl = document.getElementById('btnFlow');
    const toastEl = document.getElementById('toast');
    const centerVisible = centerEl && centerEl.children.length > 0 ? isVisibleBox(centerEl) : null;
    const flowVisible = flowEl && !flowEl.classList.contains('is-hidden') ? isVisibleBox(flowEl) : null;
    const toastVisible = toastEl && !toastEl.classList.contains('is-hidden') ? isVisibleBox(toastEl) : null;

    if (centerVisible) {
      const cCenter = centerVisible.left + centerVisible.width / 2;
      if (Math.abs(cCenter - stageCenter) > 2.5) {
        addViolation('UX_BTN_CENTER', taskId, label, '#centerControls', `底部操作组偏离右栏中轴 ${Math.abs(cCenter - stageCenter).toFixed(1)}px`);
      }
      if (stageRect.bottom - centerVisible.bottom < 23) {
        addViolation('UX_BTN_BOTTOM_MARGIN', taskId, label, '#centerControls', `底部操作组距底不足 24px (${(stageRect.bottom - centerVisible.bottom).toFixed(1)}px)`);
      }
      if (flowVisible) {
        const ix = Math.min(centerVisible.right, flowVisible.right) - Math.max(centerVisible.left, flowVisible.left);
        const iy = Math.min(centerVisible.bottom, flowVisible.bottom) - Math.max(centerVisible.top, flowVisible.top);
        if (ix > 2 && iy > 2) {
          addViolation('UX_BTN_FLOW_OVERLAP', taskId, label, '#centerControls x #btnFlow', '底部操作组与右下角流程按钮发生重叠');
        }
      }
    }

    if (toastVisible) {
      const tCenter = toastVisible.left + toastVisible.width / 2;
      if (Math.abs(tCenter - stageCenter) > 2.5) {
        addViolation('UX_TOAST_CENTER', taskId, label, '#toast', `Toast 偏离右栏中轴 ${Math.abs(tCenter - stageCenter).toFixed(1)}px`);
      }
      if (toastEl.scrollWidth > toastEl.clientWidth + 1.5) {
        addViolation('UX_TOAST_OVERFLOW', taskId, label, '#toast', `Toast 文字溢出 (${toastEl.scrollWidth}>${toastEl.clientWidth}): "${toastEl.textContent.trim()}"`);
      }
      if (toastVisible.height > 42) {
        addViolation('UX_TOAST_WRAP', taskId, label, '#toast', `Toast 高度 ${toastVisible.height.toFixed(1)}px 疑似折行`);
      }
      if (toastVisible.top < safeRect.bottom - 1.5) {
        addViolation('UX_TOAST_INTRUDE_SAFE', taskId, label, '#toast', `Toast 跨入中间操作安全区 (toastTop:${Math.round(toastVisible.top)} < safeBot:${Math.round(safeRect.bottom)})`);
      }
      if (centerVisible && (centerVisible.top - toastVisible.bottom) < 11) {
        addViolation('UX_TOAST_BTN_GAP', taskId, label, '#toast', `Toast 与底部操作组间距不足 12px (${(centerVisible.top - toastVisible.bottom).toFixed(1)}px)`);
      }
    }

    // 全步骤交互热区底线 >= 44x44（specs/task-experiment-design §2）
    const interactive = stageCard.querySelectorAll('button:not(.is-hidden), [data-tx-draggable]');
    for (let i = 0; i < interactive.length; i++) {
      const el = interactive[i];
      if (el.id === 'btnFlow') continue;
      const r = isVisibleBox(el);
      if (!r) continue;
      if (r.width < 43.5 || r.height < 43.5) {
        addViolation('UX_HIT_TARGET', taskId, label, el.id || el.className, `中间态[${label}]交互热区小于 44x44 (${r.width.toFixed(1)}x${r.height.toFixed(1)})`);
      }
    }
  }

  let rafPending = false;
  function scheduleScan() {
    if (rafPending) return;
    rafPending = true;
    window.requestAnimationFrame(() => {
      rafPending = false;
      scan('auto-mutation');
    });
  }

  window.addEventListener('DOMContentLoaded', () => {
    const target = document.getElementById('stageCard') || document.body;
    if (target && typeof MutationObserver === 'function') {
      const mo = new MutationObserver(scheduleScan);
      mo.observe(target, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'disabled'] });
    }
    window.setTimeout(() => scan('boot'), 60);
  });

  window.__TX_UX_AUDIT__ = {
    scan(label) {
      scan(label || 'checkpoint');
      if (label && label !== 'auto-mutation' && label !== 'boot') {
        auditState.checkpoints.push(label);
      }
    },
    getReport() {
      return {
        framesScanned: auditState.framesScanned,
        maxSafeJitterPx: auditState.maxSafeJitterPx,
        maxBotJitterPx: auditState.maxBotJitterPx,
        checkpoints: auditState.checkpoints.slice(),
        violations: auditState.violations.slice()
      };
    }
  };
}

export async function createVerifySession(htmlPath, opts = {}) {
  if (!htmlPath || !existsSync(htmlPath)) {
    throw new Error(`找不到待验证 HTML: ${htmlPath}`);
  }
  const shotsDir = opts.shotsDir !== undefined ? opts.shotsDir : (process.env.TX_SHOTS_DIR || '');
  const auditJsonPath = opts.auditJsonPath !== undefined ? opts.auditJsonPath : (process.env.TX_AUDIT_JSON || '');
  if (shotsDir) mkdirSync(shotsDir, { recursive: true });

  const pw = await loadPlaywright();
  if (!pw) throw new Error('缺少 Playwright');

  const meta = inferMetaFromHtml(htmlPath);
  const browser = await pw.chromium.launch();
  const viewport = opts.viewport || { width: 960, height: 600 };
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(opts.timeout || 5000);

  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

  await page.addInitScript(installAuditInitScript, {
    subjectCode: opts.subjectCode || meta.subjectCode,
    title: meta.title
  });

  async function open() {
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    await page.waitForFunction(() => window.__TX_AUDIT_HOST__ && window.__TX_AUDIT_HOST__.contextResolved, null, { timeout: 4000 });
    await page.waitForTimeout(60);
    await checkpoint('initial');
  }

  async function checkpoint(label, shotFilename) {
    await page.evaluate((lbl) => {
      if (window.__TX_UX_AUDIT__) window.__TX_UX_AUDIT__.scan(lbl);
    }, label || 'checkpoint');
    if (shotFilename && shotsDir) {
      await page.screenshot({ path: join(shotsDir, shotFilename) });
    }
  }

  async function snap(filename) {
    await checkpoint(filename.replace(/\.png$/i, ''), filename);
  }

  async function dragFromTo(fromSel, toSel, offsetRatioX = 0.5, offsetRatioY = 0.5, waitMs = 320) {
    const f = await page.locator(fromSel).boundingBox();
    const t = await page.locator(toSel).boundingBox();
    if (!f || !t) throw new Error(`找不到拖拽元素: ${fromSel} -> ${toSel}`);
    await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + t.width * offsetRatioX, t.y + t.height * offsetRatioY, { steps: 6 });
    await page.mouse.up();
    await page.waitForTimeout(waitMs);
    await checkpoint(`after-drag:${fromSel}->${toSel}`);
  }

  async function auditReportClose() {
    const res = await page.evaluate(() => {
      const st = window.__EXPERIMENT_SHELL__.getState();
      const host = window.__TX_AUDIT_HOST__;
      const modalOpen = !document.getElementById('summaryModal').classList.contains('is-hidden');
      const before414 = host.calls.filter(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773414').length;
      const before413 = host.calls.filter(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773413').length;
      host.beforeCloseCbs.slice().forEach(cb => cb());
      const after414 = host.calls.filter(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773414').length;
      const after413 = host.calls.filter(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773413').length;
      const ok = st.allCompleted === true && modalOpen && after414 === before414 && after413 === before413;
      host.reportCloseTested = true;
      host.reportClosePass = ok;
      host.reportCloseDetail = `allCompleted=${st.allCompleted}, modalOpen=${modalOpen}, delta414=${after414 - before414}, delta413=${after413 - before413}`;
      return { ok, detail: host.reportCloseDetail };
    });
    if (!res.ok) {
      throw new Error(`结果报告页 onBeforeClose 违规（不得误报 414 或伪造 413）: ${res.detail}`);
    }
  }

  async function finish(finishOpts = {}) {
    const expectCompleted = finishOpts.expectCompleted !== false;
    try {
      await checkpoint('final');
      const snapshot = await page.evaluate(() => ({
        ux: window.__TX_UX_AUDIT__ ? window.__TX_UX_AUDIT__.getReport() : { framesScanned: 0, maxSafeJitterPx: 0, maxBotJitterPx: 0, checkpoints: [], violations: [] },
        host: {
          calls: window.__TX_AUDIT_HOST__ ? window.__TX_AUDIT_HOST__.calls.slice() : [],
          reportCloseTested: !!(window.__TX_AUDIT_HOST__ && window.__TX_AUDIT_HOST__.reportCloseTested),
          reportClosePass: !!(window.__TX_AUDIT_HOST__ && window.__TX_AUDIT_HOST__.reportClosePass),
          reportCloseDetail: (window.__TX_AUDIT_HOST__ && window.__TX_AUDIT_HOST__.reportCloseDetail) || ''
        }
      }));

      // 审计全流程 ExperimentHost v1.0 埋点与生命周期
      const bridgeViolations = [];
      const calls = snapshot.host.calls;
      const readyCnt = calls.filter(c => c.api === 'notifyReady').length;
      const errCalls = calls.filter(c => c.api === 'notifyError');
      const tracks = calls.filter(c => c.api === 'trackEvent');
      const opCounts = {};
      for (const tr of tracks) {
        const op = tr.payload.opCode;
        opCounts[op] = (opCounts[op] || 0) + 1;
        const fields = tr.payload.fields || {};
        const bytes = Buffer.byteLength(JSON.stringify({ opCode: op, fields }), 'utf8');
        if (bytes > 262144) {
          bridgeViolations.push({ code: 'BRIDGE_OVER_256K', opCode: op, message: `${op} 超出 256 KiB (${bytes}B)` });
        }
        const missingHost = REQUIRED_HOST_FIELDS.filter(k => typeof fields[k] !== 'string' || fields[k].length === 0);
        if (missingHost.length > 0) {
          bridgeViolations.push({ code: 'BRIDGE_MISSING_HOST_FIELDS', opCode: op, message: `${op} 缺少公共字段: ${missingHost.join(',')}` });
        }
        for (const [k, v] of Object.entries(fields)) {
          if (typeof v !== 'string') {
            bridgeViolations.push({ code: 'BRIDGE_NON_STRING', opCode: op, message: `${op}.${k} 非字符串` });
            break;
          }
        }
      }
      if (readyCnt !== 1) bridgeViolations.push({ code: 'BRIDGE_READY_COUNT', opCode: 'notifyReady', message: `notifyReady 次数异常: ${readyCnt}` });
      if (errCalls.length > 0) bridgeViolations.push({ code: 'BRIDGE_UNEXPECTED_ERROR', opCode: 'notifyError', message: `全流程意外上报 notifyError: ${errCalls.map(e => e.payload.code).join(',')}` });
      if ((opCounts.FT64773401 || 0) !== 1) bridgeViolations.push({ code: 'BRIDGE_401_COUNT', opCode: 'FT64773401', message: `FT64773401 应为 1 次，实测 ${opCounts.FT64773401 || 0}` });
      if ((opCounts.FT64773402 || 0) < 1) bridgeViolations.push({ code: 'BRIDGE_402_MISSING', opCode: 'FT64773402', message: '全流程未上报 FT64773402（完成任务/子步骤）' });
      if (expectCompleted && (opCounts.FT64773412 || 0) < 1) {
        bridgeViolations.push({ code: 'BRIDGE_412_MISSING', opCode: 'FT64773412', message: '完成态未上报 FT64773412（实验完成）' });
      }
      if (snapshot.host.reportCloseTested && !snapshot.host.reportClosePass) {
        bridgeViolations.push({ code: 'BRIDGE_REPORT_CLOSE', opCode: 'FT64773414', message: `报告页关闭检测失败: ${snapshot.host.reportCloseDetail}` });
      }

      const auditSummary = {
        framesScanned: snapshot.ux.framesScanned,
        maxSafeJitterPx: snapshot.ux.maxSafeJitterPx,
        maxBotJitterPx: snapshot.ux.maxBotJitterPx,
        checkpoints: snapshot.ux.checkpoints,
        uxViolations: snapshot.ux.violations,
        bridge: {
          notifyReady: readyCnt,
          notifyError: errCalls.length,
          trackTotal: tracks.length,
          opCounts,
          reportCloseTested: snapshot.host.reportCloseTested,
          reportClosePass: snapshot.host.reportClosePass,
          violations: bridgeViolations
        },
        errors: errors.slice()
      };

      if (auditJsonPath) {
        mkdirSync(dirname(auditJsonPath), { recursive: true });
        writeFileSync(auditJsonPath, JSON.stringify(auditSummary, null, 2) + '\n', 'utf8');
      }

      if (errors.length > 0) {
        throw new Error('页面出现控制台或运行错误: ' + errors.join(' | '));
      }
      if (snapshot.ux.violations.length > 0) {
        const list = snapshot.ux.violations.slice(0, 5).map(v => `[${v.code}] (${v.taskId}/${v.label}) ${v.message}`).join(' ; ');
        throw new Error(`全流程连续UX哨兵检出 ${snapshot.ux.violations.length} 项违规: ${list}`);
      }
      if (bridgeViolations.length > 0) {
        const list = bridgeViolations.slice(0, 5).map(v => `[${v.code}] ${v.message}`).join(' ; ');
        throw new Error(`全流程 ExperimentHost 埋点审计检出 ${bridgeViolations.length} 项违规: ${list}`);
      }

      return auditSummary;
    } finally {
      await browser.close();
    }
  }

  return {
    browser,
    page,
    errors,
    open,
    checkpoint,
    snap,
    dragFromTo,
    auditReportClose,
    finish
  };
}
