#!/usr/bin/env node
import { existsSync } from 'fs';
import { toFileUrl, loadPlaywright, makeIssue, printGateResult, resolveDistHtml } from '../lib/common.mjs';

const VIEWPORTS = [
  { name: '960x600-base', width: 960, height: 600 },
  { name: '1280x800-wide', width: 1280, height: 800 },
  { name: '1024x768-mid', width: 1024, height: 768 },
  { name: '900x600-edge', width: 900, height: 600 },
  { name: '760x600-min', width: 760, height: 600 }
];

export async function runG3(htmlPath, sharedBrowser) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G3-多视口与流式几何',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G3_NO_HTML', 'G3', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G3-多视口与流式几何', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const issues = [];
  let baseFontSize = null;

  try {
    for (const vp of VIEWPORTS) {
      const page = await browser.newPage({ viewport: { width: vp.width, height: vp.height } });
      const errors = [];
      page.on('pageerror', e => errors.push(String(e)));
      page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

      await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
      await page.waitForTimeout(80);

      const m = await page.evaluate(() => {
        const nav = document.getElementById('topNav').getBoundingClientRect();
        const panel = document.getElementById('taskPanel').getBoundingClientRect();
        const stage = document.getElementById('stageCard').getBoundingClientRect();
        const title = document.getElementById('navTitle');
        const titleStyle = window.getComputedStyle(title);
        const navCount = document.querySelectorAll('header, [role="banner"]').length;
        const st = window.__EXPERIMENT_SHELL__ ? window.__EXPERIMENT_SHELL__.getState() : null;
        return {
          navCount,
          nav: { x: nav.left, y: nav.top, w: nav.width, h: nav.height },
          panel: { x: panel.left, y: panel.top, w: panel.width, h: panel.height },
          stage: { x: stage.left, y: stage.top, w: stage.width, h: stage.height },
          titleFontSize: parseFloat(titleStyle.fontSize),
          docScrollW: document.documentElement.scrollWidth,
          docScrollH: document.documentElement.scrollHeight,
          innerW: window.innerWidth,
          innerH: window.innerHeight,
          isCollapsed: st ? st.isCollapsed : false
        };
      });

      if (errors.length) {
        issues.push(makeIssue('G3_CONSOLE_ERR', 'G3', vp.name, `控制台错误: ${errors[0]}`, '修复运行期异常'));
      }
      if (m.navCount !== 1) {
        issues.push(makeIssue('G3_UNIQUE_NAV', 'G3', vp.name, `顶栏数量应为 1，实测 ${m.navCount}`, '保持页面唯一导航栏'));
      }
      if (m.docScrollW > m.innerW + 1 || m.docScrollH > m.innerH + 1) {
        issues.push(makeIssue('G3_SCROLLBAR', 'G3', vp.name, `整页产生滚动溢出 (${m.docScrollW}×${m.docScrollH} > ${m.innerW}×${m.innerH})`, '检查双栏宽度与高度约束'));
      }

      if (vp.name === '960x600-base') {
        baseFontSize = m.titleFontSize;
        if (Math.abs(m.nav.y - 24) > 1 || Math.abs(m.nav.h - 48) > 1) {
          issues.push(makeIssue('G3_NAV_GEOM', 'G3', vp.name, `顶栏基准几何偏差 y=${m.nav.y}, h=${m.nav.h}（应为 y=24, h=48）`, '恢复壳顶栏基准'));
        }
        if (Math.abs(m.panel.x - 12) > 1 || Math.abs(m.panel.y - 76) > 1 || Math.abs(m.panel.w - 266) > 1 || Math.abs(m.panel.h - 512) > 1) {
          issues.push(makeIssue('G3_PANEL_GEOM', 'G3', vp.name, `左栏基准偏差 (${m.panel.x},${m.panel.y},${m.panel.w}×${m.panel.h})，应为 (12,76,266×512)`, '核对 shell.css 双栏几何'));
        }
        if (Math.abs(m.stage.x - 288) > 1 || Math.abs(m.stage.y - 76) > 1 || Math.abs(m.stage.w - 660) > 1 || Math.abs(m.stage.h - 512) > 1) {
          issues.push(makeIssue('G3_STAGE_GEOM', 'G3', vp.name, `右栏基准偏差 (${m.stage.x},${m.stage.y},${m.stage.w}×${m.stage.h})，应为 (288,76,660×512)`, '核对 shell.css 双栏几何与 10px 栏距'));
        }
      }

      if (vp.name === '1280x800-wide') {
        if (Math.abs(m.panel.w - 266) > 1) {
          issues.push(makeIssue('G3_WIDE_NO_SCALE', 'G3', vp.name, `大屏左栏被缩放至 ${m.panel.w}px（应保持 266px，由右栏承接空间）`, '保持左栏 1× 尺寸'));
        }
        if (baseFontSize !== null && Math.abs(m.titleFontSize - baseFontSize) > 0.5) {
          issues.push(makeIssue('G3_WIDE_FONT_SCALE', 'G3', vp.name, `大屏字号被放大 (${m.titleFontSize}px != ${baseFontSize}px)`, '禁止大屏等比放大字号'));
        }
        if (m.stage.w < 970) {
          issues.push(makeIssue('G3_WIDE_STAGE_GROW', 'G3', vp.name, `大屏右侧操作区未承接剩余空间 (w=${m.stage.w})`, '确保 .stage-card 使用 flex: 1'));
        }
      }

      if (vp.name === '760x600-min') {
        if (!m.isCollapsed || m.panel.w > 40) {
          issues.push(makeIssue('G3_NARROW_COLLAPSE', 'G3', vp.name, `760px 窄屏左栏未自动收起 (w=${m.panel.w})`, '760–899px 优先收起左栏释放安全区'));
        }
        if (m.stage.w < 680) {
          issues.push(makeIssue('G3_NARROW_STAGE', 'G3', vp.name, `760px 窄屏收起后右栏宽度不足 (w=${m.stage.w})`, '检查窄屏内边距与轨道宽度'));
        }
      }

      await page.close();
    }
  } catch (err) {
    issues.push(makeIssue('G3_CRASH', 'G3', 'runtime', `执行异常: ${err.message}`, '检查页面加载与脚本'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return {
    gate: 'G3-多视口与流式几何',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? '5 视口（960/1280/1024/900/760）基准几何、大屏不放大与窄屏收起全通过' : `发现 ${issues.length} 项视口布局问题`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g3-viewport-layout.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g3-viewport-layout.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG3(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
