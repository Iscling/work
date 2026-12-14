#!/usr/bin/env node
import { existsSync } from 'fs';
import { performance } from 'perf_hooks';
import {
  toFileUrl,
  loadPlaywright,
  makeIssue,
  printGateResult,
  resolveDistHtml
} from '../lib/common.mjs';

const MAX_COLD_LOAD_MS = 5000;
const MAX_INTERACTION_MS = 1000;

export async function runG10(htmlPath, sharedBrowser) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G10-交互性能与响应',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G10_NO_HTML', 'G10', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G10-交互性能与响应', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const issues = [];
  let loadMs = 0;
  let interactionMs = 0;

  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const pageErrors = [];
    const failedRequests = [];

    page.on('pageerror', err => {
      pageErrors.push(err && err.message ? err.message : String(err));
    });
    page.on('requestfailed', req => {
      failedRequests.push({
        url: req.url(),
        reason: req.failure() ? req.failure().errorText : 'failed'
      });
    });

    // 1. 测量本地离线冷启动加载时长（≤ 5000ms，远严于《智慧教育平台》首开≤3min/复开≤90s标准）
    const tLoad0 = performance.now();
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    loadMs = Math.round(performance.now() - tLoad0);

    if (loadMs > MAX_COLD_LOAD_MS) {
      issues.push(makeIssue(
        'G10_LOAD_SLOW',
        'G10-PERF',
        'page.load',
        `本地离线冷启动耗时 ${loadMs}ms 超出 ${MAX_COLD_LOAD_MS}ms 上限`,
        '压缩素材体积、减少初始化同步阻塞计算或延后非首屏绘制'
      ));
    }

    await page.waitForTimeout(50);

    // 2. 测量真实人机交互响应至下一帧绘制延迟（≤ 1000ms，对齐《智慧教育平台》人机交互响应 ≤ 1s 硬要求）
    let targetDesc = 'stage.click';
    let targetLocator = null;

    const candidates = [
      ['#btnCollapse', page.locator('#btnCollapse').first()],
      ['[data-tx-equip]', page.locator('[data-tx-equip]').first()],
      ['#appShell button:not([disabled])', page.locator('#appShell button:not([disabled])').first()]
    ];
    for (const [desc, loc] of candidates) {
      try {
        if ((await loc.count()) > 0 && (await loc.isVisible())) {
          const isDisabled = await loc.isDisabled().catch(() => false);
          if (!isDisabled) {
            targetDesc = desc;
            targetLocator = loc;
            break;
          }
        }
      } catch (e) {}
    }

    const tInteract0 = performance.now();
    if (targetLocator) {
      await targetLocator.click({ timeout: 4000 });
    } else {
      await page.mouse.click(480, 300);
    }
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve())));
    interactionMs = Math.round(performance.now() - tInteract0);

    if (interactionMs > MAX_INTERACTION_MS) {
      issues.push(makeIssue(
        'G10_INTERACTION_SLOW',
        'G10-PERF',
        targetDesc,
        `人机交互响应耗时 ${interactionMs}ms 超出 ${MAX_INTERACTION_MS}ms 上限（违反《智慧教育平台》人机交互响应 ≤ 1s 要求）`,
        '避免在点击回调中执行重型同步计算或阻塞主线程渲染'
      ));
    }

    // 3. 核查零未捕获脚本错误、零外网请求、零资源加载失败
    for (const msg of pageErrors) {
      issues.push(makeIssue(
        'G10_PAGE_ERROR',
        'G10-PERF',
        'pageerror',
        `性能探针期间捕获未处理异常: ${msg}`,
        '修复页面初始化或交互事件中的运行时错误'
      ));
    }

    const perfResources = await page.evaluate(() => {
      return performance.getEntriesByType('resource').map(e => ({
        name: e.name,
        initiatorType: e.initiatorType || '',
        transferSize: typeof e.transferSize === 'number' ? e.transferSize : -1
      }));
    });

    const reportedUrls = new Set();
    for (const res of perfResources) {
      if (/^https?:\/\//i.test(res.name)) {
        reportedUrls.add(res.name);
        if (res.transferSize === 0) {
          issues.push(makeIssue(
            'G10_RESOURCE_HTTP_FAILED',
            'G10-OFFLINE',
            'performance.resource',
            `发现外网资源请求且加载失败（transferSize=0）: ${res.name}`,
            '彻底移除所有外网请求，确保全量离线零网络依赖'
          ));
        } else {
          issues.push(makeIssue(
            'G10_EXTERNAL_NETWORK',
            'G10-OFFLINE',
            'performance.resource',
            `运行期产生外网网络请求: ${res.name}`,
            '将资源打包为全量离线目录包 ./assets/，严禁访问外部网络'
          ));
        }
      }
    }

    for (const fr of failedRequests) {
      if (reportedUrls.has(fr.url)) continue;
      issues.push(makeIssue(
        'G10_RESOURCE_FAILED',
        'G10-OFFLINE',
        'requestfailed',
        `资源加载失败: ${fr.url} (${fr.reason})`,
        '检查 ./assets/ 离线素材路径是否完整打包'
      ));
    }

    await page.close();
  } catch (err) {
    issues.push(makeIssue('G10_CRASH', 'G10', 'runtime', `性能门禁执行异常: ${err.message}`, '检查页面加载与交互脚本'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return {
    gate: 'G10-交互性能与响应',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0
      ? `冷启动 ${loadMs}ms（≤${MAX_COLD_LOAD_MS}ms），交互响应 ${interactionMs}ms（≤${MAX_INTERACTION_MS}ms），零脚本异常与外网请求`
      : `发现 ${issues.length} 项性能/稳定性问题（冷启动 ${loadMs}ms，交互 ${interactionMs}ms）`,
    issues,
    metrics: { loadMs, interactionMs }
  };
}

if (process.argv[1] && process.argv[1].endsWith('g10-performance-budget.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g10-performance-budget.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG10(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
