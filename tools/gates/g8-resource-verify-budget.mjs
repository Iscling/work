#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'fs';
import { resolve, join, basename, dirname } from 'path';
import { spawnSync } from 'child_process';
import { ROOT_DIR, toFileUrl, loadPlaywright, extractInlineBlocks, makeIssue, printGateResult, resolveDistHtml } from '../lib/common.mjs';

let acorn;
try {
  acorn = await import('acorn');
} catch (e) {
  console.error('[环境未就绪] 缺少必需依赖 "acorn"（G8 推演时长 AST 扫描引擎）。');
  console.error('请先在仓库根目录执行安装命令：\n  npm install\n（也可运行 npm run doctor 检查全部环境依赖）');
  process.exit(2);
}

const MAX_SINGLE_DEDUCTION_MS = 10000; // 《智慧教育平台技术要求》单次推演等待时长 ≤ 10s
const MAX_INTERACTION_LATENCY_MS = 1000; // 《智慧教育平台技术要求》人机交互响应速度 ≤ 1s
const MAX_FIRST_LOAD_MS = 180000; // 首次运行等待时长 ≤ 3mins
const MAX_ZIP_BYTES = 1500 * 1024; // 交付 .zip 包体积上限 1500 KB

export const VERIFY_STUB_MARKER = 'TX_VERIFY_STUB';

export function isVerifyStubScript(scriptPath) {
  if (!scriptPath || !existsSync(scriptPath)) return false;
  const text = readFileSync(scriptPath, 'utf8');
  return text.includes(VERIFY_STUB_MARKER);
}

function extractNumericDelays(node, out) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'Literal' && typeof node.value === 'number' && isFinite(node.value)) {
    out.push(node.value);
    return;
  }
  if (node.type === 'ConditionalExpression') {
    extractNumericDelays(node.consequent, out);
    extractNumericDelays(node.alternate, out);
    return;
  }
  if (node.type === 'BinaryExpression' && node.left && node.right) {
    const lv = [];
    const rv = [];
    extractNumericDelays(node.left, lv);
    extractNumericDelays(node.right, rv);
    if (lv.length === 1 && rv.length === 1) {
      if (node.operator === '*') out.push(lv[0] * rv[0]);
      else if (node.operator === '+') out.push(lv[0] + rv[0]);
      else if (node.operator === '-') out.push(lv[0] - rv[0]);
      else if (node.operator === '/' && rv[0] !== 0) out.push(lv[0] / rv[0]);
    }
  }
}

function walkAst(node, visitor) {
  if (!node || typeof node !== 'object') return;
  if (typeof node.type === 'string') visitor(node);
  for (const key of Object.keys(node)) {
    if (key === 'loc' || key === 'start' || key === 'end') continue;
    const val = node[key];
    if (Array.isArray(val)) {
      for (const item of val) walkAst(item, visitor);
    } else if (val && typeof val === 'object') {
      walkAst(val, visitor);
    }
  }
}

export function auditStageTimers(htmlPath) {
  const rawHtml = readFileSync(htmlPath, 'utf8');
  const blocks = extractInlineBlocks(rawHtml);
  const stageBlocks = blocks.scripts.filter(s => s.id === 'tx-stage-script' || (s.id && s.id.startsWith('tx-engine-')));
  let maxTimerMs = 0;
  const violations = [];
  const parseErrors = [];

  for (const sc of stageBlocks) {
    let ast;
    try {
      // 与 G2 Chromium 94 基线严格对齐：ecmaVersion 必须为 2022，杜绝 ES2021/ES2022 合法语法导致静默跳过计时审查
      ast = acorn.parse(sc.content, { ecmaVersion: 2022, sourceType: 'script', locations: true });
    } catch (e) {
      parseErrors.push({
        id: sc.id,
        message: e && e.message ? e.message : String(e)
      });
      continue;
    }
    walkAst(ast, (node) => {
      if (node.type !== 'CallExpression' || !Array.isArray(node.arguments) || node.arguments.length < 2) return;
      const callee = node.callee;
      const isTimerCall =
        (callee.type === 'Identifier' && callee.name === 'setTimeout') ||
        (callee.type === 'MemberExpression' && !callee.computed && callee.property && callee.property.type === 'Identifier' &&
          (callee.property.name === 'after' || callee.property.name === 'setTimeout'));
      if (!isTimerCall) return;

      const delays = [];
      extractNumericDelays(node.arguments[1], delays);
      for (const d of delays) {
        if (d > maxTimerMs) maxTimerMs = d;
        if (d > MAX_SINGLE_DEDUCTION_MS) {
          violations.push({
            ms: d,
            line: node.loc ? node.loc.start.line : 0
          });
        }
      }
    });
  }

  return { maxTimerMs, violations, parseErrors };
}

export async function runG8(htmlPath, sharedBrowser, expIdOpt, opts = {}) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G8-单实验通关与性能预算',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G8_NO_HTML', 'G8', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const expId = expIdOpt || basename(dirname(htmlPath));
  const issues = [];

  // 1. HTML / ZIP 体积与单次推演延时上限（≤ 10s）检测
  const bytes = statSync(htmlPath).size;
  if (bytes > 1500 * 1024) {
    issues.push(makeIssue('G8_HTML_SIZE', 'G8', 'dist/index.html', `单页 HTML 体积 ${(bytes / 1024).toFixed(1)}KB 超出 1500KB 上限`, '优化内嵌资源或改用 --external-assets 去除 Base64 膨胀'));
  }

  const zipPath = join(dirname(htmlPath), `${expId}.zip`);
  const zipBytes = existsSync(zipPath) ? statSync(zipPath).size : 0;
  if (zipBytes > MAX_ZIP_BYTES) {
    issues.push(makeIssue('G8_ZIP_SIZE', 'G8', `dist/${expId}/${expId}.zip`, `交付压缩包体积 ${(zipBytes / 1024).toFixed(1)}KB 超出 1500KB 上限`, '压缩写实器材 WebP 分辨率/质量或清理未引用素材'));
  }

  const timerAudit = auditStageTimers(htmlPath);
  for (const pe of timerAudit.parseErrors) {
    issues.push(makeIssue(
      'G8_TIMER_AST_PARSE_FAIL',
      'G8',
      pe.id || 'tx-stage-script',
      `舞台脚本 AST 解析失败导致无法完成 ≤10s 推演时长审查: ${pe.message}`,
      '修复 stage.js 语法错误（需符合 ES2022/Chromium 94 经典脚本规范）'
    ));
  }
  for (const v of timerAudit.violations) {
    issues.push(makeIssue(
      'G8_DEDUCTION_WAIT_BUDGET',
      'G8',
      `tx-stage-script:L${v.line}`,
      `单次推演/静置延时 ${v.ms}ms 超出教研与智慧教育平台上限（≤ ${MAX_SINGLE_DEDUCTION_MS}ms）`,
      '压缩等待/推演时长至 ≤ 10s，并在画面上显性标明加速后的实验时间尺度（如“静置 2 分钟 / 第 3 天”）'
    ));
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G8-单实验通关与性能预算', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  let domCount = 0;
  let loadMs = 0;
  let interactionMs = 0;

  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const tLoadStart = Date.now();
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    loadMs = Date.now() - tLoadStart;
    if (loadMs > MAX_FIRST_LOAD_MS) {
      issues.push(makeIssue('G8_LOAD_BUDGET', 'G8', 'page.load', `首屏加载耗时 ${loadMs}ms 超出 3 分钟上限`, '排查阻塞脚本与超大内嵌资源'));
    }

    domCount = await page.evaluate(() => document.querySelectorAll('*').length);
    if (domCount > 800) {
      issues.push(makeIssue('G8_DOM_BUDGET', 'G8', 'document', `DOM 节点数 ${domCount} 超出 800 预算（低端平板渲染掉帧风险）`, '简化复杂图形改用 Canvas 或合并 SVG 路径'));
    }

    // 2. 实测人机交互响应延迟（≤ 1s，依据《智慧教育平台技术要求》）
    const collapseBtn = await page.$('#btnCollapse');
    if (collapseBtn) {
      const beforeExpanded = await collapseBtn.getAttribute('aria-expanded');
      const tClickStart = Date.now();
      await collapseBtn.click();
      await page.waitForFunction(
        (prev) => {
          const el = document.getElementById('btnCollapse');
          return el && el.getAttribute('aria-expanded') !== prev;
        },
        beforeExpanded,
        { timeout: 3000 }
      );
      interactionMs = Date.now() - tClickStart;
      if (interactionMs > MAX_INTERACTION_LATENCY_MS) {
        issues.push(makeIssue(
          'G8_INTERACTION_LATENCY',
          'G8',
          '#btnCollapse',
          `人机交互响应耗时 ${interactionMs}ms 超出教研性能标准（≤ ${MAX_INTERACTION_LATENCY_MS}ms）`,
          '排查主线程同步重排或高开销 Canvas 重绘'
        ));
      }
    }

    await page.close();
  } catch (err) {
    issues.push(makeIssue('G8_DOM_CRASH', 'G8', 'runtime', `性能/响应预算测量失败: ${err.message}`, '修复运行错误'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  const metrics = {
    bytes,
    zipBytes,
    domCount,
    loadMs,
    interactionMs,
    maxTimerMs: timerAudit.maxTimerMs,
    stepShots: [],
    audit: null
  };

  // 3. 执行单实验专属业务通关断言脚本 verify_<id>.mjs（严禁占位脚本假通关）
  const verifyScript = opts.verifyScriptPath || resolve(ROOT_DIR, 'resources', expId, `verify_${expId}.mjs`);
  if (!existsSync(verifyScript)) {
    return {
      gate: 'G8-单实验通关与性能预算',
      status: 'SKIPPED',
      summary: `缺少单实验通关脚本 resources/${expId}/verify_${expId}.mjs（分母不缩水，记 INCOMPLETE）`,
      issues,
      metrics
    };
  }
  if (isVerifyStubScript(verifyScript)) {
    issues.push(makeIssue(
      'G8_VERIFY_STUB',
      'G8',
      `verify_${expId}.mjs`,
      `resources/${expId}/verify_${expId}.mjs 仍是脚手架占位脚本（含 ${VERIFY_STUB_MARKER}），未编写全步骤与误操作通关断言`,
      `补全全部步骤正向操作、典型误操作纠偏/试错、重置恢复与实验报告单断言，并删除 ${VERIFY_STUB_MARKER} 标记`
    ));
    return {
      gate: 'G8-单实验通关与性能预算',
      status: 'SKIPPED',
      summary: `单实验通关脚本仍为占位模板（${VERIFY_STUB_MARKER}，拒绝假绿，记 INCOMPLETE）`,
      issues,
      metrics
    };
  }

  // 注入标准关键步骤截图输出目录 TX_SHOTS_DIR 与连续审计输出路径 TX_AUDIT_JSON
  const shotsDir = opts.shotsDir || resolve(ROOT_DIR, 'reports', expId, 'shots');
  mkdirSync(shotsDir, { recursive: true });
  const auditJsonPath = opts.auditJsonPath || resolve(ROOT_DIR, 'reports', expId, 'runtime-audit.json');
  if (existsSync(auditJsonPath)) {
    try { rmSync(auditJsonPath, { force: true }); } catch (e) {}
  }
  const beforePngs = new Set(readdirSync(shotsDir).filter(f => f.toLowerCase().endsWith('.png')));
  const runStartMs = Date.now() - 50;

  const run = spawnSync(process.execPath, [verifyScript, htmlPath], {
    encoding: 'utf8',
    env: { ...process.env, TX_SHOTS_DIR: shotsDir, TX_AUDIT_JSON: auditJsonPath },
    timeout: 120000
  });

  if (existsSync(auditJsonPath)) {
    try {
      const parsedAudit = JSON.parse(readFileSync(auditJsonPath, 'utf8'));
      const uxList = Array.isArray(parsedAudit.uxViolations) ? parsedAudit.uxViolations : [];
      const br = parsedAudit.bridge || {};
      const brList = Array.isArray(br.violations) ? br.violations : [];
      metrics.audit = {
        framesScanned: parsedAudit.framesScanned || 0,
        maxSafeJitterPx: parsedAudit.maxSafeJitterPx || 0,
        maxBotJitterPx: parsedAudit.maxBotJitterPx || 0,
        checkpoints: Array.isArray(parsedAudit.checkpoints) ? parsedAudit.checkpoints : [],
        uxViolationCount: uxList.length,
        uxViolations: uxList,
        bridgeTrackTotal: br.trackTotal || 0,
        bridgeOpCounts: br.opCounts || {},
        reportCloseTested: !!br.reportCloseTested,
        reportClosePass: !!br.reportClosePass,
        bridgeViolationCount: brList.length,
        bridgeViolations: brList
      };
      for (const v of uxList) {
        issues.push(makeIssue(
          'G8_CONTINUOUS_UX_AUDIT',
          'G8',
          `${v.code}@${v.taskId}/${v.field}`,
          v.message,
          '严格按 specs/task-experiment-design/SKILL.md 修复中间态重叠、抖动、裁切或热区违规'
        ));
      }
      for (const bv of brList) {
        issues.push(makeIssue(
          'G8_CONTINUOUS_BRIDGE_AUDIT',
          'G8',
          `${bv.code}@${bv.opCode}`,
          bv.message,
          '严格按 specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md 修复全流程埋点或生命周期违规'
        ));
      }
      if (metrics.audit.framesScanned <= 0) {
        issues.push(makeIssue(
          'G8_CONTINUOUS_AUDIT_EMPTY',
          'G8',
          'runtime-audit.json',
          '连续 UX 哨兵巡检帧数为 0，未实际采集运行期布局状态',
          '确认 verify_<id>.mjs 调用了 session.open() 与 session.finish()'
        ));
      }
      if (!metrics.audit.reportCloseTested) {
        issues.push(makeIssue(
          'G8_MISSING_REPORT_CLOSE_AUDIT',
          'G8',
          `verify_${expId}.mjs`,
          '全流程通关脚本未在实验报告单打开态执行 session.auditReportClose() 防误报 FT64773414 审计',
          '在打开 summaryModal 后、点击重做实验前调用 await session.auditReportClose()'
        ));
      }
    } catch (e) {
      issues.push(makeIssue('G8_AUDIT_JSON_CORRUPT', 'G8', 'runtime-audit.json', `连续审计报告解析失败: ${e.message}`, '检查 verify-harness 输出'));
    }
  } else if (!run.error && !run.signal && run.status === 0) {
    issues.push(makeIssue(
      'G8_MISSING_CONTINUOUS_AUDIT',
      'G8',
      `verify_${expId}.mjs`,
      `单实验通关脚本未接入 tools/lib/verify-harness.mjs（未生成 runtime-audit.json），禁止静默绕过全流程连续 UX 规范哨兵与埋点审计`,
      `在 resources/${expId}/verify_${expId}.mjs 中使用 createVerifySession(htmlPath) 并在末尾调用 await session.finish()`
    ));
  }

  const afterPngs = readdirSync(shotsDir).filter(f => f.toLowerCase().endsWith('.png')).sort();
  for (const f of afterPngs) {
    const full = join(shotsDir, f);
    if (!beforePngs.has(f) || statSync(full).mtimeMs >= runStartMs) {
      metrics.stepShots.push(full);
    }
  }

  if (run.error || run.signal || run.status !== 0) {
    const detail = (run.stderr || run.stdout || '').trim().split('\n').slice(-4).join(' | ');
    issues.push(makeIssue(
      'G8_VERIFY_FAIL',
      'G8',
      `verify_${expId}.mjs`,
      `业务通关断言失败 (exit=${run.status}): ${detail || '无输出'}`,
      '修复实验交互逻辑或核对 verify 脚本断言'
    ));
  }

  const zipText = zipBytes > 0 ? ` / ZIP ${(zipBytes / 1024).toFixed(1)}KB` : '';
  const shotText = metrics.stepShots.length > 0 ? `，过程截图 ${metrics.stepShots.length} 张` : '';
  const auditText = metrics.audit
    ? `，连续巡检 ${metrics.audit.framesScanned} 帧/最大抖动 ${metrics.audit.maxSafeJitterPx}px/全流程埋点 ${metrics.audit.bridgeTrackTotal} 条`
    : '';
  return {
    gate: 'G8-单实验通关与性能预算',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0
      ? `业务全步骤+误操作通关通过（HTML ${(bytes / 1024).toFixed(1)}KB${zipText}，交互响应 ${interactionMs}ms≤1s，最大推演 ${timerAudit.maxTimerMs}ms≤10s${shotText}${auditText}）`
      : `发现 ${issues.length} 项业务通关/性能预算/连续哨兵问题`,
    issues,
    metrics
  };
}

if (process.argv[1] && process.argv[1].endsWith('g8-resource-verify-budget.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g8-resource-verify-budget.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG8(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
