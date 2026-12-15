#!/usr/bin/env node
/**
 * 工作流一键环境体检工具（零外部依赖，即使尚未运行 npm install 也可直接执行）
 * 用法：
 *   npm run doctor
 *   node tools/doctor.mjs [--json]
 *
 * 退出码：
 *   0 = 全部 7 项核心环境依赖就绪
 *   2 = 存在缺失依赖（ENV_NOT_READY），已输出对应平台的可复制安装命令
 */
import { existsSync } from 'fs';
import { spawnSync } from 'child_process';
import { platform } from 'os';
import { loadPlaywright } from './lib/common.mjs';

export const MIN_NODE_MAJOR = 18;
export const MIN_NODE_MINOR = 17;

export function parseNodeVersion(verStr = process.versions.node) {
  const m = String(verStr || '').replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return { major: 0, minor: 0, patch: 0, raw: String(verStr || '') };
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), raw: m[0] };
}

export function isNodeVersionSupported(verStr = process.versions.node) {
  const v = parseNodeVersion(verStr);
  return v.major > MIN_NODE_MAJOR || (v.major === MIN_NODE_MAJOR && v.minor >= MIN_NODE_MINOR);
}

function getPlatformInstallHints(osPlatform = platform()) {
  const isMac = osPlatform === 'darwin';
  const isWin = osPlatform === 'win32';
  return {
    node: isMac
      ? 'brew install node@20  # 或使用 nvm install 20 && nvm use 20'
      : isWin
        ? 'winget install OpenJS.NodeJS.LTS  # 或前往 https://nodejs.org 安装 >= 18.17 LTS'
        : 'nvm install 20 && nvm use 20  # 或安装 Node.js >= 18.17 LTS',
    npmDeps: 'npm install',
    playwrightPkg: 'npm install',
    chromium: 'npx playwright install chromium',
    python3: isMac
      ? 'brew install python3'
      : isWin
        ? 'winget install Python.Python.3.12'
        : 'sudo apt-get update && sudo apt-get install -y python3 python3-pip',
    pillow: isWin ? 'python -m pip install pillow' : 'python3 -m pip install pillow',
    webp: isMac
      ? 'python3 -m pip install --upgrade pillow  # 或 brew install webp'
      : isWin
        ? 'python -m pip install --upgrade pillow'
        : 'python3 -m pip install --upgrade pillow  # 或 sudo apt-get install -y webp'
  };
}

/**
 * 纯函数评估逻辑：便于单元测试对任意缺失组合做 100% 确定性覆盖
 */
export function evaluateEnvironmentChecks(probes, osPlatform = platform()) {
  const hints = getPlatformInstallHints(osPlatform);
  const checks = [];

  // 1. Node.js >= 18.17
  const nodeOk = isNodeVersionSupported(probes.nodeVersion);
  checks.push({
    id: 'node-version',
    name: `Node.js (>= ${MIN_NODE_MAJOR}.${MIN_NODE_MINOR})`,
    scope: '全流程基础运行时',
    ok: nodeOk,
    detail: nodeOk ? `v${parseNodeVersion(probes.nodeVersion).raw}` : `当前 v${parseNodeVersion(probes.nodeVersion).raw}，低于最低要求 v${MIN_NODE_MAJOR}.${MIN_NODE_MINOR}.0`,
    fix: nodeOk ? null : hints.node
  });

  // 2. npm 依赖 acorn（G2 Chromium 94 AST 扫描）
  const acornOk = Boolean(probes.hasAcorn);
  checks.push({
    id: 'acorn-pkg',
    name: 'npm 依赖 · acorn',
    scope: 'G2 Chromium 94 语法/API 门禁',
    ok: acornOk,
    detail: acornOk ? (probes.acornVersion ? `v${probes.acornVersion}` : '已安装') : '未安装（尚未执行 npm install）',
    fix: acornOk ? null : hints.npmDeps
  });

  // 3. Playwright npm 包
  const pwOk = Boolean(probes.hasPlaywright);
  checks.push({
    id: 'playwright-pkg',
    name: 'npm 依赖 · playwright',
    scope: 'G3–G8 真实浏览器验收与截图',
    ok: pwOk,
    detail: pwOk ? '已安装' : '未安装',
    fix: pwOk ? null : hints.playwrightPkg
  });

  // 4. Playwright Chromium 浏览器内核
  const chromiumOk = pwOk && Boolean(probes.hasChromium);
  checks.push({
    id: 'chromium-browser',
    name: 'Playwright Chromium 内核',
    scope: 'G3–G8 真实浏览器渲染与交互通关',
    ok: chromiumOk,
    detail: chromiumOk
      ? (probes.chromiumVersion ? `Chromium v${probes.chromiumVersion} (可正常启动)` : (probes.chromiumPath || '已就绪'))
      : (!pwOk ? '等待先安装 playwright 包' : (probes.chromiumError || '未下载或无法启动 Chromium 内核')),
    fix: chromiumOk ? null : hints.chromium
  });

  // 5. Python 3
  const pyOk = Boolean(probes.hasPython3);
  checks.push({
    id: 'python3',
    name: 'Python 3',
    scope: 'Stage 1.5 写实器材抠图与红线 10 核验板',
    ok: pyOk,
    detail: pyOk ? (probes.pythonVersion || '已安装') : '未检测到 python3',
    fix: pyOk ? null : hints.python3
  });

  // 6. Python Pillow (PIL)
  const pilOk = pyOk && Boolean(probes.hasPillow);
  checks.push({
    id: 'python-pillow',
    name: 'Python 库 · Pillow (PIL)',
    scope: 'prepare-asset.py 抠图 / make-asset-review-sheet.py 拼图板',
    ok: pilOk,
    detail: pilOk
      ? (probes.pillowVersion ? `v${probes.pillowVersion}` : '已安装')
      : (!pyOk ? '等待先安装 Python 3' : '未安装 Pillow'),
    fix: pilOk ? null : hints.pillow
  });

  // 7. WebP 编码支持（Pillow 内置 libwebp 或系统 cwebp 二选一即可）
  const webpOk = (pilOk && Boolean(probes.pillowHasWebp)) || Boolean(probes.hasCwebp);
  checks.push({
    id: 'webp-encoder',
    name: 'WebP 透明压缩能力（Pillow WebP 或 cwebp）',
    scope: '写实器材透明 .webp 导出',
    ok: webpOk,
    detail: webpOk
      ? (probes.pillowHasWebp ? 'Pillow 内置 WebP 可用' : '系统 cwebp 可用')
      : 'Pillow 未启用 WebP 且未检测到系统 cwebp',
    fix: webpOk ? null : hints.webp
  });

  const missing = checks.filter((c) => !c.ok);
  const fixCommands = [];
  for (const m of missing) {
    if (m.fix && !fixCommands.includes(m.fix)) {
      fixCommands.push(m.fix);
    }
  }

  return {
    ok: missing.length === 0,
    platform: osPlatform,
    checks,
    missingCount: missing.length,
    fixCommands
  };
}

function detectPython3() {
  const candidates = platform() === 'win32' ? ['python3', 'python'] : ['python3'];
  for (const bin of candidates) {
    const res = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 5000 });
    if (!res.error && res.status === 0) {
      const text = (res.stdout || res.stderr || '').trim();
      if (/Python\s+3\./i.test(text)) {
        return { bin, version: text };
      }
    }
  }
  return null;
}

/**
 * 探测本机真实环境依赖
 */
export async function checkEnvironment(opts = {}) {
  const probes = {
    nodeVersion: process.versions.node,
    hasAcorn: false,
    acornVersion: null,
    hasPlaywright: false,
    hasChromium: false,
    chromiumPath: null,
    chromiumVersion: null,
    chromiumError: null,
    hasPython3: false,
    pythonVersion: null,
    hasPillow: false,
    pillowVersion: null,
    pillowHasWebp: false,
    hasCwebp: false
  };

  try {
    const acornMod = await import('acorn');
    probes.hasAcorn = true;
    probes.acornVersion = acornMod.version || (acornMod.default && acornMod.default.version) || null;
  } catch (e) {}

  const pw = await loadPlaywright();
  if (pw && pw.chromium) {
    probes.hasPlaywright = true;
    if (opts.skipBrowserLaunch) {
      try {
        const execPath = pw.chromium.executablePath();
        if (execPath && existsSync(execPath)) {
          probes.hasChromium = true;
          probes.chromiumPath = execPath;
        }
      } catch (e) {}
    } else {
      // Playwright 1.50+ 无头模式默认使用 chromium_headless_shell，不能仅靠 executablePath() 判存在；真实启动一次最可靠且顺带验证系统动态库
      let browser = null;
      try {
        browser = await pw.chromium.launch();
        probes.hasChromium = true;
        probes.chromiumVersion = browser.version();
      } catch (e) {
        probes.hasChromium = false;
        probes.chromiumError = String(e && e.message ? e.message.split('\n')[0] : 'Chromium 启动失败');
      } finally {
        if (browser) {
          try { await browser.close(); } catch (e) {}
        }
      }
    }
  }

  if (!opts.nodeOnly) {
    const py = detectPython3();
    if (py) {
      probes.hasPython3 = true;
      probes.pythonVersion = py.version;
      const pilRes = spawnSync(
        py.bin,
        ['-c', 'import PIL, PIL.features; print(PIL.__version__ + "|" + ("1" if PIL.features.check("webp") else "0"))'],
        { encoding: 'utf8', timeout: 8000 }
      );
      if (!pilRes.error && pilRes.status === 0) {
        const [ver, webpFlag] = (pilRes.stdout || '').trim().split('|');
        probes.hasPillow = true;
        probes.pillowVersion = ver || null;
        probes.pillowHasWebp = webpFlag === '1';
      }
    }

    const cwebpRes = spawnSync('cwebp', ['-version'], { encoding: 'utf8', timeout: 5000 });
    if (!cwebpRes.error && cwebpRes.status === 0) {
      probes.hasCwebp = true;
    }
  }

  return evaluateEnvironmentChecks(probes);
}

export function printDoctorReport(report, asJson = false) {
  if (asJson) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log('==================================================');
  console.log('  science-lab-workflow v1.3 · 本机运行环境一键体检');
  console.log('==================================================');
  for (const c of report.checks) {
    const mark = c.ok ? '✓' : '✗';
    console.log(`  ${mark} ${c.name}  [${c.detail}]`);
    if (!c.ok) {
      console.log(`      用途：${c.scope}`);
      if (c.fix) console.log(`      安装：${c.fix}`);
    }
  }
  console.log('--------------------------------------------------');
  if (report.ok) {
    console.log('★ 环境体检全通过（7/7 就绪），可直接运行 npm test 或开始制作实验！');
  } else {
    console.log(`✗ 检测到 ${report.missingCount} 项缺失环境依赖，请按顺序执行以下安装命令后重跑 npm run doctor：`);
    report.fixCommands.forEach((cmd, idx) => {
      console.log(`  ${idx + 1}. ${cmd}`);
    });
  }
}

const isCli = process.argv[1] && process.argv[1].endsWith('doctor.mjs');
if (isCli) {
  const asJson = process.argv.includes('--json');
  const report = await checkEnvironment();
  printDoctorReport(report, asJson);
  process.exit(report.ok ? 0 : 2);
}
