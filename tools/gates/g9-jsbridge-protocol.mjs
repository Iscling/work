#!/usr/bin/env node
/**
 * G9 硬门：ExperimentHost API v1.0 协议契约与运行期故障边界门禁（实验无关、全离线可跑）
 * 对任意实验产物（优先直接解压交付 ZIP 包，否则读取 dist/<id>/）执行 8 类端上同构协议验收：
 *  1) 静态协议边界（不替换 window.ExperimentHost、无旧桥、无裸 getContext/new Image/requestAnimationFrame）
 *  2) 早到宿主：Ready 不等 getContext、学科对齐、15 公共字段组装、返回键 requestClose 保留现场、实验中关闭去重报 414
 *  3) 慢上下文（slowContext）：早到动作进 FIFO 队列、上下文返回后按 401 -> 早到动作 顺序且全带 15 公共字段
 *  4) 上下文未回提前关闭（earlyClose）：同步按 401 -> 早到动作 -> 414 交出，绝不伪造身份
 *  5) 晚到宿主（experimentHostReady）、apiVersion!==1 零调用、TIMEOUT 降级、跨学科教材过滤与 §5 256KiB/__proto__ 边界
 *  6) 初始化错误：unsupported_environment 与（含 Canvas 实验的）init_failed 绝不误发 Ready 或 401
 *  7) 异步素材回调持续绘制失败（async-render-failure）：延迟 assets，Ready 后破坏 getContext，零用户操作即报 runtime_fatal 且零未捕获异常
 *  8) 普通图片下载失败（imagesFailed）：局部降级继续可玩，绝不误报 runtime_fatal（协议 §6）
 */
import { existsSync, readFileSync } from 'fs';
import { dirname, basename, resolve, join } from 'path';
import {
  extractInlineBlocks,
  stripJsComments,
  loadPlaywright,
  makeIssue,
  printGateResult,
  resolveDistHtml
} from '../lib/common.mjs';
import { readZipBuffer } from '../lib/zip-pack.mjs';

const SUBJECT_CODE_MAP = {
  biology: '13',
  'primary-science': '19'
};

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

function buildVirtualBundle(htmlPath, expId) {
  const distDir = dirname(htmlPath);
  const zipPath = join(distDir, `${expId}.zip`);
  const files = new Map();
  let source = 'dir';

  if (existsSync(zipPath)) {
    try {
      const entries = readZipBuffer(readFileSync(zipPath));
      for (const [name, entry] of entries) {
        files.set(name, entry.data);
      }
      source = 'zip';
    } catch (e) {
      // ZIP 解析异常交由 G1 报具体损坏细节，此处降级读目录避免阻塞后续协议检查
    }
  }

  if (!files.has('index.html')) {
    files.set('index.html', readFileSync(htmlPath));
  }

  const hasExternalAssets = [...files.keys()].some(k => k.startsWith('assets/')) ||
    existsSync(join(distDir, 'assets'));

  function readFile(relPath) {
    if (files.has(relPath)) return files.get(relPath);
    const diskPath = resolve(distDir, relPath);
    if (diskPath.startsWith(resolve(distDir)) && existsSync(diskPath)) {
      return readFileSync(diskPath);
    }
    return null;
  }

  return { source, hasExternalAssets, readFile };
}

async function mountVirtualOrigin(page, bundle, opts = {}) {
  await page.route('http://tx-gate.local/**', async (route) => {
    const u = new URL(route.request().url());
    const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname.replace(/^\/+/, ''));
    const isAsset = rel.startsWith('assets/');
    if (isAsset && opts.abortAssets) {
      await route.abort('failed');
      return;
    }
    if (isAsset && opts.assetDelayMs) {
      await new Promise(r => setTimeout(r, opts.assetDelayMs));
    }
    const buf = bundle.readFile(rel);
    if (!buf) {
      await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
      return;
    }
    const dot = rel.lastIndexOf('.');
    const ext = dot >= 0 ? rel.slice(dot).toLowerCase() : '';
    await route.fulfill({
      status: 200,
      contentType: MIME_MAP[ext] || 'application/octet-stream',
      body: buf
    });
  });
}

function mockHostInitScript(cfg) {
  window.__G9__ = { calls: [], beforeCloseCbs: [] };
  const t0 = performance.now();
  function rec(api, payload) {
    window.__G9__.calls.push({ api, payload, at: Math.round(performance.now() - t0) });
  }
  function makeHost() {
    const subj = cfg.subjectCode || '13';
    return {
      apiVersion: cfg.apiVersion !== undefined ? cfg.apiVersion : 1,
      getContext(options) {
        rec('getContext', { options: options || {} });
        return new Promise((resolve) => {
          setTimeout(() => {
            rec('contextResult', { mode: cfg.contextMode || 'ok' });
            if (cfg.contextMode === 'timeout') {
              resolve({ ok: false, error: { code: 'TIMEOUT' } });
              return;
            }
            if (cfg.contextMode === 'unavailable') {
              resolve({ ok: false, error: { code: 'CONTEXT_UNAVAILABLE' } });
              return;
            }
            const tbSubj = cfg.textbookSubjectCode !== undefined ? cfg.textbookSubjectCode : subj;
            resolve({
              ok: true,
              data: {
                user: { userId: 'g9-user', phaseCode: '04', gradeCode: '07', areaCode: '340000' },
                experiment: { id: 'g9-exp-id', name: cfg.expName || '门禁验收实验', subjectCode: subj },
                entry: { tabType: '1', chapterType: '1', chapterTab: 'g9-ch' },
                textbook: {
                  subjectCode: tbSubj,
                  bookCode: 'g9-book',
                  bookName: '门禁测试教材',
                  versionCode: 'v1',
                  gradeCode: '07',
                  phaseCode: '04',
                  source: 'entry'
                }
              }
            });
          }, cfg.contextDelayMs !== undefined ? cfg.contextDelayMs : 20);
        });
      },
      trackEvent(opCode, fields) {
        const snap = Object.create(null);
        for (const k of Object.keys(fields)) {
          Object.defineProperty(snap, k, { value: fields[k], enumerable: true, writable: true, configurable: true });
        }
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
        window.__G9__.beforeCloseCbs.push(cb);
        return () => {
          const i = window.__G9__.beforeCloseCbs.indexOf(cb);
          if (i >= 0) window.__G9__.beforeCloseCbs.splice(i, 1);
        };
      }
    };
  }
  window.__G9_FIRE_CLOSE__ = () => {
    window.__G9__.beforeCloseCbs.slice().forEach(cb => cb());
  };
  if (cfg.noHost) return;
  if (cfg.lateMs) {
    setTimeout(() => {
      window.ExperimentHost = makeHost();
      window.dispatchEvent(new CustomEvent('experimentHostReady', {
        detail: { apiVersion: cfg.apiVersion !== undefined ? cfg.apiVersion : 1 }
      }));
    }, cfg.lateMs);
  } else {
    window.ExperimentHost = makeHost();
  }
}

const REQUIRED_HOST_FIELDS = [
  'i_user_id', 'd_uc_phase_code', 'd_uc_grade_code', 'd_uc_area_code',
  'i_experiment_id', 'i_experiment_name', 'd_subject',
  'i_tab_type', 'i_chapter_type', 'i_chapter_tab',
  'd_version_code', 'd_book_code', 'd_book_name', 'i_gradecode', 'i_phasecode'
];

export async function runG9(htmlPath, sharedBrowser, expIdOpt) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G9-JSBridge协议与故障边界',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G9_NO_HTML', 'G9', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const expId = expIdOpt || basename(dirname(htmlPath));
  const issues = [];
  const bundle = buildVirtualBundle(htmlPath, expId);
  const rawHtml = bundle.readFile('index.html').toString('utf8');

  // 1. 静态协议与故障边界核查
  const blocks = extractInlineBlocks(rawHtml);
  let parsedContent = null;
  const cm = rawHtml.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (cm) {
    try { parsedContent = JSON.parse(cm[1]); } catch (e) {}
  }

  for (const sc of blocks.scripts) {
    const cleanJs = stripJsComments(sc.content);
    if (/(?:window|global|self)\s*\.\s*ExperimentHost\s*=/.test(cleanJs)) {
      issues.push(makeIssue('G9_HOST_OVERRIDE', 'G9', sc.id, '禁止资产代码创建或替换 window.ExperimentHost', '仅读取并调用宿主提供的 window.ExperimentHost'));
    }
    if (/\bfun-bridge\b|\bFunBridge\b/.test(cleanJs)) {
      issues.push(makeIssue('G9_LEGACY_BRIDGE', 'G9', sc.id, '禁止残留旧趣味 Bridge 引用或降级逻辑', '仅对接 ExperimentHost v1.0'));
    }
    const unknownHostApi = cleanJs.match(/\bExperimentHost\s*(?:\?\.)?\s*\.\s*(?!apiVersion\b|getContext\b|trackEvent\b|notifyReady\b|notifyError\b|requestClose\b|onBeforeClose\b)([A-Za-z_$][\w$]*)/);
    if (unknownHostApi) {
      issues.push(makeIssue(
        'G9_BRIDGE_UNKNOWN_API',
        'G9',
        sc.id,
        `发现非 v1 六项 API 调用: ExperimentHost.${unknownHostApi[1]}（违反协议 §8 与 MEDIA-08，严禁私造音频或前后台桥方法）`,
        '仅允许使用 v1 六项固定 API，音频交由标准 H5 媒体能力与 api.registerMedia 管理'
      ));
    }
    if (sc.id === 'tx-stage-script') {
      if (/\.getContext\s*\(\s*['"](?:2d|webgl|webgl2|bitmaprenderer)['"]/i.test(cleanJs)) {
        issues.push(makeIssue('G9_RAW_CANVAS_CTX', 'G9', sc.id, '舞台脚本存在裸调 canvas.getContext()，绕过运行期故障边界', '统一改用 api.renderCanvas2d(canvasEl, drawFn)'));
      }
      if (/\bnew\s+(?:(?:window|global|self)\.)?Image\s*\(/i.test(cleanJs)) {
        issues.push(makeIssue('G9_RAW_IMAGE', 'G9', sc.id, '舞台脚本存在裸建 new Image()，异步 onload 绕过运行期故障边界', '统一改用 api.loadAssetImage(name, onReady, onError)'));
      }
      if (/\brequestAnimationFrame\s*\(/.test(cleanJs)) {
        issues.push(makeIssue('G9_RAW_RAF', 'G9', sc.id, '舞台脚本存在裸调 requestAnimationFrame()，动画帧绕过故障边界', '统一改用 api.raf(fn) / api.cancelRaf(id)'));
      }
    }
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G9-JSBridge协议与故障边界', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const expectedSubject = parsedContent && parsedContent.meta && SUBJECT_CODE_MAP[parsedContent.meta.subject]
    ? SUBJECT_CODE_MAP[parsedContent.meta.subject]
    : null;
  const simSubject = expectedSubject || '13';
  const taskCount = parsedContent && Array.isArray(parsedContent.tasks) ? parsedContent.tasks.length : 0;
  let hasStageCanvas = false;

  try {
    // 2. 早到宿主 + Ready 不等 getContext + 15 字段组装 + 返回键保留现场 + 实验中关闭去重报 414
    {
      const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
      const pageErrors = [];
      page.on('pageerror', e => pageErrors.push(e.message));
      page.setDefaultTimeout(5000);
      await page.addInitScript(mockHostInitScript, { subjectCode: simSubject, contextDelayMs: 60 });
      await mountVirtualOrigin(page, bundle);
      try {
        await page.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await page.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'contextResult'), null, { timeout: 3000 });
        await page.waitForTimeout(80);

        hasStageCanvas = await page.evaluate(() => document.querySelectorAll('#stageMount canvas').length > 0);

        // 返回键退出意图校验（若页面存在且可见）
        const backVisible = await page.evaluate(() => {
          const btn = document.getElementById('btnBack');
          return !!(btn && !btn.classList.contains('is-hidden') && btn.offsetWidth > 0);
        });
        if (backVisible) {
          const stateBefore = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
          await page.click('#btnBack');
          await page.waitForTimeout(50);
          const stateAfter = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
          const toastText = await page.evaluate(() => (document.getElementById('toast') || {}).textContent || '');
          if (JSON.stringify(stateBefore) !== JSON.stringify(stateAfter)) {
            issues.push(makeIssue('G9_BACK_MUTATED_STATE', 'G9', '#btnBack', '点击返回键 requestClose 后篡改了当前实验状态', '仅调用 host.requestClose() 交出意图，不得清空现场'));
          }
          if (toastText.includes('当前已是实验首屏页面')) {
            issues.push(makeIssue('G9_BACK_FALLBACK_TOAST', 'G9', '#btnBack', '存在宿主时点击返回仍弹出无宿主兜底提示', '有宿主时仅调用 requestClose()'));
          }
        }

        const res = await page.evaluate(() => {
          window.__G9_FIRE_CLOSE__();
          window.__G9_FIRE_CLOSE__(); // 重复关闭必须幂等去重
          return window.__G9__.calls.slice();
        });

        const idxReady = res.findIndex(c => c.api === 'notifyReady');
        const idxCtxRes = res.findIndex(c => c.api === 'contextResult');
        const idx401 = res.findIndex(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773401');
        if (res.filter(c => c.api === 'notifyReady').length !== 1) {
          issues.push(makeIssue('G9_READY_COUNT', 'G9', 'notifyReady', `notifyReady 调用次数异常（实测 ${res.filter(c => c.api === 'notifyReady').length}，应为 1）`, '确保首屏挂载后仅通知一次 notifyReady'));
        }
        if (idxReady >= 0 && idxCtxRes >= 0 && idxReady > idxCtxRes) {
          issues.push(makeIssue('G9_READY_BLOCKED_BY_CONTEXT', 'G9', 'notifyReady', 'notifyReady 晚于 getContext 返回，违反协议 §7 不等上下文原则', '首屏完成即发 notifyReady，不等待 getContext'));
        }
        const getCtxCall = res.find(c => c.api === 'getContext');
        if (expectedSubject && (!getCtxCall || getCtxCall.payload.options.textbookSubjectCode !== expectedSubject)) {
          issues.push(makeIssue('G9_SUBJECT_MISMATCH', 'G9', 'getContext', `getContext 未按实验学科传入 textbookSubjectCode=${expectedSubject}`, '核对 <body data-subject> 与 content.meta.subject'));
        }
        const tracks = res.filter(c => c.api === 'trackEvent');
        const t401 = tracks.filter(t => t.payload.opCode === 'FT64773401');
        if (t401.length !== 1 || (idxCtxRes >= 0 && idx401 < idxCtxRes)) {
          issues.push(makeIssue('G9_401_MISSING_OR_EARLY', 'G9', 'FT64773401', 'FT64773401 未在 getContext 落定后准确上报 1 次', '检查 tx-bridge FIFO 队列与 tx-shell 入场埋点'));
        } else {
          const f401 = t401[0].payload.fields;
          const missing = REQUIRED_HOST_FIELDS.filter(k => typeof f401[k] !== 'string' || f401[k].length === 0);
          if (missing.length) {
            issues.push(makeIssue('G9_401_MISSING_HOST_FIELDS', 'G9', 'FT64773401', `FT64773401 缺少公共字段: ${missing.join(', ')}`, '确保 tx-bridge 组装全部 15 个公共字段'));
          }
        }
        if (backVisible && res.filter(c => c.api === 'requestClose').length !== 1) {
          issues.push(makeIssue('G9_REQUEST_CLOSE_COUNT', 'G9', 'requestClose', '点击返回键未准确调用 1 次 requestClose()', '检查 btnBack 与 bridge.requestExit()'));
        }
        const t414 = tracks.filter(t => t.payload.opCode === 'FT64773414');
        if (t414.length !== 1) {
          issues.push(makeIssue('G9_414_COUNT', 'G9', 'FT64773414', `实验中关闭回调触发两次应仅上报 1 次 FT64773414，实测 ${t414.length}`, '检查 onBeforeClose 去重与状态门禁'));
        } else if (taskCount > 0) {
          try {
            const info = JSON.parse(t414[0].payload.fields.i_achieve_task_info);
            if (!Array.isArray(info) || info.length !== taskCount) {
              issues.push(makeIssue('G9_414_TASK_INFO', 'G9', 'FT64773414', `i_achieve_task_info 任务数不匹配（实测 ${info.length}，应为 ${taskCount}）`, '检查 buildAchieveTaskInfo'));
            }
          } catch (e) {
            issues.push(makeIssue('G9_414_TASK_INFO_JSON', 'G9', 'FT64773414', 'i_achieve_task_info 非合法 JSON 字符串', '检查 buildAchieveTaskInfo'));
          }
        }
        for (const tr of tracks) {
          const bytes = Buffer.byteLength(JSON.stringify({ opCode: tr.payload.opCode, fields: tr.payload.fields }), 'utf8');
          if (bytes > 262144) {
            issues.push(makeIssue('G9_TRACK_OVER_256K', 'G9', tr.payload.opCode, `单条埋点超出 256 KiB (${bytes}B)`, '压缩字段体积'));
          }
          for (const [k, v] of Object.entries(tr.payload.fields)) {
            if (typeof v !== 'string') {
              issues.push(makeIssue('G9_NON_STRING_FIELD', 'G9', `${tr.payload.opCode}.${k}`, 'trackEvent 字段值必须全为字符串', '使用 String() / JSON.stringify() 序列化'));
              break;
            }
          }
        }
        if (pageErrors.length > 0) {
          issues.push(makeIssue('G9_NORMAL_PAGEERROR', 'G9', 'runtime', `正常协议流程出现未捕获异常: ${pageErrors[0]}`, '修复首屏或桥接异常'));
        }
        if (res.some(c => c.api === 'notifyError')) {
          issues.push(makeIssue('G9_NORMAL_UNEXPECTED_ERROR', 'G9', 'notifyError', '正常流程意外上报了 notifyError', '排查首屏错误边界'));
        }
      } finally {
        await page.close();
      }
    }

    // 3. 慢上下文（slowContext）FIFO 顺序与 15 字段完整性 + 提前关闭同步冲刷（earlyClose）
    {
      const slowPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      slowPage.setDefaultTimeout(5000);
      await slowPage.addInitScript(mockHostInitScript, { subjectCode: simSubject, contextDelayMs: 360 });
      await mountVirtualOrigin(slowPage, bundle);
      try {
        await slowPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await slowPage.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'notifyReady'));
        const mid = await slowPage.evaluate(() => {
          window.TX.bridge.track('g9-early-probe', { probe: '1' });
          return window.__G9__.calls.filter(c => c.api === 'trackEvent').length;
        });
        if (mid !== 0) {
          issues.push(makeIssue('G9_SLOW_CTX_PREMATURE_SEND', 'G9', 'tx-bridge', 'getContext 尚未返回时早到埋点未进缓冲队列即被提前发出', '所有埋点在 contextSettled 前统一入 FIFO 缓冲队列'));
        }
        await slowPage.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'contextResult'), null, { timeout: 3000 });
        await slowPage.waitForTimeout(50);
        const slowTracks = await slowPage.evaluate(() => window.__G9__.calls.filter(c => c.api === 'trackEvent'));
        const ops = slowTracks.map(t => t.payload.opCode);
        if (ops.length < 2 || ops[0] !== 'FT64773401' || ops[1] !== 'g9-early-probe') {
          issues.push(makeIssue('G9_SLOW_CTX_ORDER', 'G9', 'tx-bridge', `慢上下文冲刷顺序错误（实测 ${ops.join(' -> ')}，应为 FT64773401 -> g9-early-probe）`, '检查 FIFO 顺序与 401 登记时机'));
        } else {
          for (const tr of slowTracks.slice(0, 2)) {
            const missing = REQUIRED_HOST_FIELDS.filter(k => !tr.payload.fields[k]);
            if (missing.length) {
              issues.push(makeIssue('G9_SLOW_CTX_MISSING_FIELDS', 'G9', tr.payload.opCode, `慢上下文冲刷的 ${tr.payload.opCode} 缺少公共字段: ${missing.join(', ')}`, '确保 flushPendingTracks 在 context 赋值后组装公共字段'));
            }
          }
        }
      } finally {
        await slowPage.close();
      }

      const earlyPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      earlyPage.setDefaultTimeout(5000);
      await earlyPage.addInitScript(mockHostInitScript, { subjectCode: simSubject, contextDelayMs: 3000 });
      await mountVirtualOrigin(earlyPage, bundle);
      try {
        await earlyPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await earlyPage.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'notifyReady'));
        const earlyTracks = await earlyPage.evaluate(() => {
          window.TX.bridge.track('g9-early-close-probe', { step: '1' });
          window.__G9_FIRE_CLOSE__();
          return window.__G9__.calls.filter(c => c.api === 'trackEvent');
        });
        const ops = earlyTracks.map(t => t.payload.opCode);
        if (ops.join(',') !== 'FT64773401,g9-early-close-probe,FT64773414') {
          issues.push(makeIssue('G9_EARLY_CLOSE_ORDER', 'G9', 'onBeforeClose', `上下文未回提前关闭冲刷顺序错误（实测 ${ops.join(',')}）`, 'onBeforeClose 须先同步 settleContext 再执行关闭回调'));
        }
        if (earlyTracks.some(t => ('i_user_id' in t.payload.fields) || ('i_experiment_id' in t.payload.fields))) {
          issues.push(makeIssue('G9_EARLY_CLOSE_FAKE_ID', 'G9', 'onBeforeClose', '上下文未回降级交出时伪造了 i_user_id 或 i_experiment_id', '严禁伪造宿主身份字段'));
        }
      } finally {
        await earlyPage.close();
      }
    }

    // 4. 晚到宿主 + apiVersion!==1 + TIMEOUT + 跨学科教材过滤 & §5 载荷边界
    {
      const latePage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      latePage.setDefaultTimeout(5000);
      await latePage.addInitScript(mockHostInitScript, { subjectCode: simSubject, lateMs: 120, contextDelayMs: 20 });
      await mountVirtualOrigin(latePage, bundle);
      try {
        await latePage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await latePage.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'contextResult'), null, { timeout: 3000 });
        await latePage.waitForTimeout(60);
        const lateCalls = await latePage.evaluate(() => window.__G9__.calls.slice());
        const late401 = lateCalls.find(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773401');
        if (lateCalls.filter(c => c.api === 'notifyReady').length !== 1 || !late401 || !late401.payload.fields.i_user_id) {
          issues.push(makeIssue('G9_LATE_HOST', 'G9', 'experimentHostReady', '晚到宿主注入后未补发 notifyReady 或未带齐 FT64773401 公共字段', '检查 experimentHostReady 监听与 pending 冲刷'));
        }
      } finally {
        await latePage.close();
      }

      const badVerPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      badVerPage.setDefaultTimeout(5000);
      await badVerPage.addInitScript(mockHostInitScript, { apiVersion: 2 });
      await mountVirtualOrigin(badVerPage, bundle);
      try {
        await badVerPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await badVerPage.waitForTimeout(80);
        const badCalls = await badVerPage.evaluate(() => window.__G9__.calls.slice());
        if (badCalls.length !== 0) {
          issues.push(makeIssue('G9_BAD_API_VERSION', 'G9', 'apiVersion', `apiVersion=2 时仍调用了宿主方法 (${badCalls.length} 次)`, 'apiVersion !== 1 时严禁调用任何宿主方法'));
        }
      } finally {
        await badVerPage.close();
      }

      const timeoutPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      timeoutPage.setDefaultTimeout(5000);
      await timeoutPage.addInitScript(mockHostInitScript, {
        subjectCode: simSubject,
        contextDelayMs: 60,
        contextMode: 'timeout'
      });
      await mountVirtualOrigin(timeoutPage, bundle);
      try {
        await timeoutPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await timeoutPage.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'contextResult'), null, { timeout: 3000 });
        await timeoutPage.waitForTimeout(60);
        const tCalls = await timeoutPage.evaluate(() => window.__G9__.calls.slice());
        const t401 = tCalls.find(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773401');
        if (tCalls.filter(c => c.api === 'notifyReady').length !== 1 || !t401 || ('i_user_id' in t401.payload.fields) || tCalls.some(c => c.api === 'notifyError')) {
          issues.push(makeIssue('G9_CONTEXT_TIMEOUT', 'G9', 'getContext', '上下文 TIMEOUT 后未按预期降级继续运行或虚构了身份', '确保 TIMEOUT 不阻塞 Ready、不报 notifyError、不编造身份'));
        }
      } finally {
        await timeoutPage.close();
      }

      const crossBookPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      crossBookPage.setDefaultTimeout(5000);
      await crossBookPage.addInitScript(mockHostInitScript, {
        subjectCode: simSubject,
        textbookSubjectCode: simSubject === '13' ? '19' : '13',
        contextDelayMs: 20
      });
      await mountVirtualOrigin(crossBookPage, bundle);
      try {
        await crossBookPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await crossBookPage.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'contextResult'), null, { timeout: 3000 });
        await crossBookPage.waitForTimeout(50);
        const probe = await crossBookPage.evaluate(() => {
          const b = window.TX.bridge;
          const rejectBlank = b.track('   ', {});
          const pf = Object.create(null);
          Object.defineProperty(pf, '__proto__', { value: 'own-ok', enumerable: true });
          const allowProto = b.track('g9-future-code', pf);
          const rejectOver256k = b.track('g9-huge', { p: '中'.repeat(90000) });
          const f401 = window.__G9__.calls.find(c => c.api === 'trackEvent' && c.payload.opCode === 'FT64773401');
          const protoCall = window.__G9__.calls.find(c => c.api === 'trackEvent' && c.payload.opCode === 'g9-future-code');
          const protoVal = protoCall && Object.getOwnPropertyDescriptor(protoCall.payload.fields, '__proto__')
            ? Object.getOwnPropertyDescriptor(protoCall.payload.fields, '__proto__').value
            : null;
          return {
            rejectBlank,
            allowProto,
            rejectOver256k,
            leakedWrongBook: !!(f401 && ('d_book_code' in f401.payload.fields)),
            protoVal
          };
        });
        if (probe.leakedWrongBook) {
          issues.push(makeIssue('G9_CROSS_SUBJECT_BOOK', 'G9', 'textbook', '跨学科教材字段被混入埋点 d_book_code', '教材 subjectCode 必须与最终实验学科一致'));
        }
        if (probe.rejectBlank !== false || probe.allowProto !== true || probe.protoVal !== 'own-ok' || probe.rejectOver256k !== false) {
          issues.push(makeIssue('G9_PAYLOAD_CONTRACT', 'G9', 'trackEvent', 'trackEvent 空白码/__proto__/256KiB UTF-8 边界校验未通过', '核对 tx-bridge §5 校验逻辑'));
        }
      } finally {
        await crossBookPage.close();
      }
    }

    // 5. 初始化错误：unsupported_environment 与（若含 Canvas）init_failed
    {
      const unsupPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      unsupPage.setDefaultTimeout(5000);
      await unsupPage.addInitScript(mockHostInitScript, { subjectCode: simSubject, contextDelayMs: 15 });
      await unsupPage.addInitScript(() => {
        Object.defineProperty(window, 'PointerEvent', { value: undefined, configurable: true, writable: true });
      });
      await mountVirtualOrigin(unsupPage, bundle);
      try {
        await unsupPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await unsupPage.waitForTimeout(120);
        const uCalls = await unsupPage.evaluate(() => {
          window.__G9_FIRE_CLOSE__();
          return window.__G9__.calls.slice();
        });
        if (uCalls.filter(c => c.api === 'notifyError' && c.payload.code === 'unsupported_environment').length !== 1 ||
            uCalls.some(c => c.api === 'notifyReady') ||
            uCalls.some(c => c.api === 'trackEvent')) {
          issues.push(makeIssue('G9_UNSUPPORTED_ENV', 'G9', 'notifyError', '缺 PointerEvent 时未准确报 unsupported_environment 或误发了 Ready/埋点', '检查 tx-shell 能力自检与 bridge.hasError() 拦截'));
        }
      } finally {
        await unsupPage.close();
      }

      if (hasStageCanvas) {
        const initFailPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
        initFailPage.setDefaultTimeout(5000);
        await initFailPage.addInitScript(mockHostInitScript, { subjectCode: simSubject, contextDelayMs: 15 });
        await initFailPage.addInitScript(() => {
          HTMLCanvasElement.prototype.getContext = function () { return null; };
        });
        await mountVirtualOrigin(initFailPage, bundle);
        try {
          await initFailPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
          await initFailPage.waitForTimeout(120);
          const iCalls = await initFailPage.evaluate(() => window.__G9__.calls.slice());
          if (iCalls.filter(c => c.api === 'notifyError' && c.payload.code === 'init_failed').length !== 1 ||
              iCalls.some(c => c.api === 'notifyReady') ||
              iCalls.some(c => c.api === 'trackEvent')) {
            issues.push(makeIssue('G9_INIT_CANVAS_FAIL', 'G9', 'notifyError', '首屏必要 Canvas 上下文不可用时未报 init_failed 或误发了 Ready/401', '确保所有必要绘制均通过 api.renderCanvas2d'));
          }
        } finally {
          await initFailPage.close();
        }
      }
    }

    // 6. 异步素材回调持续绘制失败（async-render-failure，零用户操作！）
    if (hasStageCanvas && bundle.hasExternalAssets) {
      const asyncPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      const asyncErrors = [];
      asyncPage.on('pageerror', e => asyncErrors.push(e.message));
      asyncPage.setDefaultTimeout(5000);
      await asyncPage.addInitScript(mockHostInitScript, { subjectCode: simSubject, contextDelayMs: 15 });
      await mountVirtualOrigin(asyncPage, bundle, { assetDelayMs: 280 });
      try {
        await asyncPage.goto('http://tx-gate.local/index.html', { waitUntil: 'domcontentloaded' });
        await asyncPage.waitForFunction(() => window.__G9__.calls.some(c => c.api === 'notifyReady'), null, { timeout: 4000 });
        await asyncPage.evaluate(() => {
          window.__G9_CANVAS_HIT__ = false;
          HTMLCanvasElement.prototype.getContext = function () {
            window.__G9_CANVAS_HIT__ = true;
            throw new Error('G9: injected persistent required Canvas failure');
          };
        });
        // 零用户操作，仅等待延迟素材到达触发异步 onload 重绘
        await asyncPage.waitForTimeout(440);
        const asyncOut = await asyncPage.evaluate(() => ({
          hit: !!window.__G9_CANVAS_HIT__,
          calls: window.__G9__.calls.slice()
        }));
        if (asyncErrors.length > 0) {
          issues.push(makeIssue('G9_ASYNC_RENDER_UNCAUGHT', 'G9', 'img.onload', `异步素材回调 Canvas 故障泄漏了 ${asyncErrors.length} 次未捕获异常: ${asyncErrors[0]}`, '所有素材加载与 Canvas 绘制必须走 api.loadAssetImage + api.renderCanvas2d'));
        }
        if (asyncOut.hit && asyncOut.calls.filter(c => c.api === 'notifyError' && c.payload.code === 'runtime_fatal').length !== 1) {
          issues.push(makeIssue('G9_ASYNC_RENDER_NO_FATAL', 'G9', 'notifyError', 'Ready 后异步素材回调中必要 Canvas 绘制持续失败，但宿主未在零操作下收到 runtime_fatal', '通过 api.loadAssetImage 与 api.renderCanvas2d 纳入统一故障边界'));
        }
      } finally {
        await asyncPage.close();
      }
    }

    // 7. 普通素材全部失败（imagesFailed）：局部降级继续可玩，绝不误报 runtime_fatal（协议 §6）
    if (bundle.hasExternalAssets) {
      const imgFailPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
      const imgFailErrors = [];
      imgFailPage.on('pageerror', e => imgFailErrors.push(e.message));
      imgFailPage.setDefaultTimeout(5000);
      await imgFailPage.addInitScript(mockHostInitScript, { subjectCode: simSubject, contextDelayMs: 15 });
      await mountVirtualOrigin(imgFailPage, bundle, { abortAssets: true });
      try {
        await imgFailPage.goto('http://tx-gate.local/index.html', { waitUntil: 'load' });
        await imgFailPage.waitForTimeout(160);
        const fCalls = await imgFailPage.evaluate(() => window.__G9__.calls.slice());
        if (fCalls.filter(c => c.api === 'notifyReady').length !== 1) {
          issues.push(makeIssue('G9_IMG_FAIL_NO_READY', 'G9', 'imagesFailed', '普通素材图片加载失败导致页面未发出 notifyReady', '普通图片失败应走局部降级，不阻塞 Ready'));
        }
        if (fCalls.some(c => c.api === 'notifyError')) {
          issues.push(makeIssue('G9_IMG_FAIL_FALSE_FATAL', 'G9', 'imagesFailed', '普通素材图片下载失败被误报为 notifyError（违反协议 §6）', 'api.loadAssetImage 的 onerror 不得触发 runtime_fatal'));
        }
        if (imgFailErrors.length > 0) {
          issues.push(makeIssue('G9_IMG_FAIL_PAGEERROR', 'G9', 'imagesFailed', `素材图片失败引发未捕获异常: ${imgFailErrors[0]}`, '渲染前检查 img.complete && img.naturalWidth > 0'));
        }
      } finally {
        await imgFailPage.close();
      }
    }
  } catch (err) {
    issues.push(makeIssue('G9_CRASH', 'G9', 'runtime', `G9 协议门禁执行异常: ${err.message}`, '排查页面启动或宿主桥接逻辑'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return {
    gate: 'G9-JSBridge协议与故障边界',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0
      ? `ExperimentHost v1.0 全场景通过（来源:${bundle.source.toUpperCase()}，早/晚到、慢上下文、提前关闭、初始化/异步绘制故障边界与图片降级全绿）`
      : `发现 ${issues.length} 项 JSBridge 协议或故障边界问题`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g9-jsbridge-protocol.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g9-jsbridge-protocol.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG9(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
