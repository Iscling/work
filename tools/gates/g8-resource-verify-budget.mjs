#!/usr/bin/env node
import { existsSync, statSync, lstatSync, readdirSync, readFileSync } from 'fs';
import { resolve, basename, dirname, join } from 'path';
import { spawnSync } from 'child_process';
import { ROOT_DIR, toFileUrl, loadPlaywright, makeIssue, printGateResult, resolveDistHtml } from '../lib/common.mjs';

function computeDirBytes(dir) {
  let total = 0;
  if (!existsSync(dir)) return 0;
  const entries = readdirSync(dir);
  for (const name of entries) {
    if (name === '.DS_Store') continue;
    const full = join(dir, name);
    let st;
    try {
      st = lstatSync(full);
    } catch (e) {
      continue;
    }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      total += computeDirBytes(full);
    } else if (st.isFile()) {
      total += st.size;
    }
  }
  return total;
}

function readEmbeddedMeta(htmlPath) {
  try {
    const rawHtml = readFileSync(htmlPath, 'utf8');
    const m = rawHtml.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!m) return {};
    const parsed = JSON.parse(m[1]);
    return (parsed && parsed.meta && typeof parsed.meta === 'object') ? parsed.meta : {};
  } catch (e) {
    return {};
  }
}

export async function runG8(htmlPath, sharedBrowser, expIdOpt) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G8-单实验通关与性能预算',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G8_NO_HTML', 'G8', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const pkgDir = dirname(htmlPath);
  const expId = expIdOpt || basename(pkgDir);
  const issues = [];

  // 1. HTML 与全量离线包体积预算检测
  const htmlBytes = statSync(htmlPath).size;
  if (htmlBytes > 1500 * 1024) {
    issues.push(makeIssue(
      'G8_HTML_SIZE',
      'G8',
      'dist/index.html',
      `单页 HTML 体积 ${(htmlBytes / 1024).toFixed(1)}KB 超出 1500KB 上限`,
      '优化内嵌资源或将大图/模型拆至 dist/<id>/assets/'
    ));
  }

  const meta = readEmbeddedMeta(htmlPath);
  const isHeavyPkg = meta.paradigm === 'immersive' ||
    meta.archetype === 'webgl-3d' ||
    meta.archetype === 'turntable-anatomy';
  const pkgLimitMb = isHeavyPkg ? 8 : 3;
  const pkgLimitBytes = pkgLimitMb * 1024 * 1024;
  const pkgBytes = computeDirBytes(pkgDir);
  if (pkgBytes > pkgLimitBytes) {
    issues.push(makeIssue(
      'G8_PKG_SIZE',
      'G8',
      'dist/<id>/',
      `离线目录包总体积 ${(pkgBytes / 1024 / 1024).toFixed(2)}MB 超出 ${pkgLimitMb}MB 预算上限（${isHeavyPkg ? '沉浸式/3D/序列帧' : '常规实验'}）`,
      '压缩 WebP 素材分辨率/质量或精简 3D 模型与序列帧数量'
    ));
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G8-单实验通关与性能预算', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }
  const browser = sharedBrowser || await pw.chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    const domCount = await page.evaluate(() => document.querySelectorAll('*').length);
    if (domCount > 800) {
      issues.push(makeIssue('G8_DOM_BUDGET', 'G8', 'document', `DOM 节点数 ${domCount} 超出 800 预算（低端平板渲染掉帧风险）`, '简化复杂图形改用 Canvas 或合并 SVG 路径'));
    }
    await page.close();
  } catch (err) {
    issues.push(makeIssue('G8_DOM_CRASH', 'G8', 'runtime', `DOM 预算测量失败: ${err.message}`, '修复运行错误'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  // 2. 执行单实验专属业务通关断言脚本 verify_<id>.mjs
  const verifyScript = resolve(ROOT_DIR, 'resources', expId, `verify_${expId}.mjs`);
  if (!existsSync(verifyScript)) {
    return {
      gate: 'G8-单实验通关与性能预算',
      status: 'SKIPPED',
      summary: `缺少单实验通关脚本 resources/${expId}/verify_${expId}.mjs（分母不缩水，记 INCOMPLETE）`,
      issues
    };
  }

  const run = spawnSync('node', [verifyScript, htmlPath], {
    encoding: 'utf8',
    env: process.env,
    timeout: 120000
  });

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

  return {
    gate: 'G8-单实验通关与性能预算',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0
      ? `业务全步骤+误操作通关通过（HTML ${(htmlBytes / 1024).toFixed(1)}KB，包体 ${(pkgBytes / 1024).toFixed(1)}KB / 限 ${pkgLimitMb}MB）`
      : `发现 ${issues.length} 项业务通关/预算问题`,
    issues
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
