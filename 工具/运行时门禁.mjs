#!/usr/bin/env node
/**
 * 运行时门禁：一次浏览器、六个视口、七个状态，按 G 族判定。
 *
 * 用法：
 *   node 工具/运行时门禁.mjs <资源目录> [--entry index.html] [--shots shots]
 *                                  [--out runtime-report.json] [--profile profiles/junior.json]
 *
 * 依赖 playwright（见 /Users/iscling/node_modules）。
 * 退出码：0 = PASS / PASS_WITH_REVIEW；1 = FAIL；2 = INCOMPLETE / PENDING_REVIEW / ENV_NOT_READY。
 *
 * 覆盖：G01 G02 G03 G04 G06 G08 G09 G10 G11 G12 G13 G14 G15 G16 G18 G19
 * 不覆盖：G00 G05 G07 G17 G20（人审 / 契约校验）
 */
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HARD = 'HARD';
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VIEWPORTS = [[960, 600], [1280, 800], [1152, 768], [1024, 768], [900, 600], [800, 600]];
const STATES = ['initial', 'inProgress', 'stepDone', 'allDone', 'toast', 'expanded', 'collapsed'];

const NAMES = {
  G01: '导航唯一性与居中',
  G02: '布局比例与响应式',
  G03: '色彩与排版',
  G04: '任务板块结构',
  G06: '展开收起',
  G08: '复合状态反馈',
  G09: 'Toast 基础',
  G10: '安全区与居中',
  G11: '操作组 / 提示 / Toast 避让',
  G12: '按钮分类与流程按钮',
  G13: '引导手',
  G14: '推进与操作解耦',
  G15: '拖拽松手',
  G16: '重置策略',
  G18: '触控尺寸',
  G19: '器材响应与模型变化',
};

function argValue(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const target = process.argv[2];
if (!target) {
  console.error('用法: node 工具/运行时门禁.mjs <资源目录> [--entry index.html] [--shots shots] [--out report.json]');
  process.exit(2);
}
const root = path.resolve(target);
const profilePath = path.resolve(argValue('--profile', path.join(REPO, 'profiles', 'junior.json')));
/* 验收证据与上机包分离：默认写到同级 <资源名>_验收/ */
const acceptDir = path.join(path.dirname(root), path.basename(root) + '_验收');
const shotsDir = path.resolve(argValue('--shots', path.join(acceptDir, 'shots')));
const outPath = path.resolve(argValue('--out', path.join(acceptDir, 'reports', 'runtime-report.json')));

/* ---------- 门禁收集 ---------- */
const results = new Map();
function bucket(id) {
  if (!results.has(id)) results.set(id, { fails: [], notes: [], skips: [], nas: [] });
  return results.get(id);
}
function check(id, ok, detail) {
  const b = bucket(id);
  if (ok) { if (detail) b.notes.push(detail); } else b.fails.push(detail || '未通过');
}
/* 三态：FAIL 优先，其次 SKIP（环境不具备 → 门禁没跑完，计 INCOMPLETE），否则 PASS。
   SKIP 不是豁免：它让整体结论停在 INCOMPLETE，必须补跑或转人审。 */
function skip(id, reason) {
  bucket(id).skips.push(reason);
}
/* N/A：判据前置条件不成立（如资源未使用壳标准拖拽组件），既不算 PASS 也不算 INCOMPLETE。
   使用时必须在证据里写明替代覆盖（哪条判据兜住了同一风险），否则应记 SKIP。 */
function notApplicable(id, reason) {
  bucket(id).nas.push(reason);
}
function finalizeGates() {
  return [...results.entries()].map(([id, b]) => {
    const status = b.fails.length ? 'FAIL'
      : (b.skips.length ? 'INCOMPLETE' : (b.nas.length ? 'N/A' : 'PASS'));
    let evidence;
    if (b.fails.length) evidence = b.fails.concat(b.skips).join('；');
    else if (b.skips.length) evidence = '未跑完：' + b.skips.join('；');
    else if (b.nas.length) evidence = '不适用：' + b.nas.join('；');
    else evidence = b.notes.join('；') || '通过';
    return { id, name: NAMES[id], severity: HARD, status, evidence };
  });
}

/* ---------- 工具 ---------- */
const near = (a, b, tol) => Math.abs(a - b) <= tol;

function panelBand(profile, vw) {
  if (vw >= 960) return [profile.layout.columns.taskPanelMin, profile.layout.columns.taskPanelMax];
  const band = profile.layout.responsive.find((r) => vw >= r.min && (r.max === null || vw <= r.max));
  return band ? band.taskPanel : null;
}

async function open(page, base, query) {
  await page.goto(base + (query || ''), { waitUntil: 'load' });
  await page.waitForFunction(() => {
    const n = document.getElementById('taskName');
    return window.Lab && n && n.textContent !== '';
  });
}

async function rects(page) {
  return page.evaluate(() => {
    const r = (el) => {
      const b = el.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height, right: b.right, bottom: b.bottom };
    };
    const q = (s) => document.querySelector(s);
    const app = q('#app'), nav = q('.nav'), panel = q('#taskPanel'), lab = q('#lab');
    const safe = q('.lab__safe'), content = q('#labContent'), flow = q('#flowBtn');
    return {
      vw: innerWidth, vh: innerHeight,
      scrollW: document.documentElement.scrollWidth,
      scrollH: document.documentElement.scrollHeight,
      app: app && r(app), nav: nav && r(nav), panel: panel && r(panel),
      lab: lab && r(lab), safe: safe && r(safe), content: content && r(content),
      flow: flow && r(flow),
      kids: content ? Array.from(content.children).map(r) : [],
    };
  });
}

/* ---------- 主流程 ---------- */
async function main() {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch (e) {
    console.error('缺少 playwright。请在仓库目录安装或确认 /Users/iscling/node_modules 可用。');
    process.exit(2);
  }
  if (!existsSync(root)) { console.error(`目录不存在: ${root}`); process.exit(2); }

  const profile = JSON.parse(await readFile(profilePath, 'utf8'));

  let entry = argValue('--entry');
  if (!entry) entry = existsSync(path.join(root, 'index.html')) ? 'index.html' : 'shell.html';
  const entryPath = path.join(root, entry);
  if (!existsSync(entryPath)) { console.error(`入口不存在: ${entryPath}`); process.exit(2); }
  const base = pathToFileURL(entryPath).href;

  await mkdir(shotsDir, { recursive: true });

  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(String(e.message).split('\n')[0]));

  const shotList = [];
  try {
    await open(page, base);
    const lesson = await page.evaluate(() => JSON.parse(JSON.stringify(window.Lab.state.lesson)));

    const t0 = lesson.tasks[0];
    const t1 = lesson.tasks[1] || t0;
    const s0 = t0.steps[0];
    const s1 = t0.steps[1] || t1.steps[0];
    const lastTask = lesson.tasks[lesson.tasks.length - 1];
    const lastStep = lastTask.steps[lastTask.steps.length - 1];

    /* ================= 相位 A：六视口几何（G02 / G10 / G18） ================= */
    const geom = [];
    for (const [vw, vh] of VIEWPORTS) {
      await page.setViewportSize({ width: vw, height: vh });
      /* 「下一步」只在步骤完成后出现（G14 段 A），量几何要先完成第 1 步 */
      await open(page, base, '?done=' + encodeURIComponent(t0.id + ':' + s0.id));
      const g = await rects(page);
      geom.push({ vw, vh, g });
      const tag = `${vw}×${vh}`;

      check('G02', g.app && near(g.app.w, vw, 1) && near(g.app.h, vh, 1), `${tag} .app ${Math.round(g.app.w)}×${Math.round(g.app.h)}`);
      check('G02', g.nav && near(g.nav.h, profile.layout.navHeight, 1), `${tag} 导航高 ${g.nav.h.toFixed(1)}`);
      const band = panelBand(profile, vw);
      check('G02', band && g.panel.w >= band[0] - 1 && g.panel.w <= band[1] + 1,
        `${tag} 任务板块 ${g.panel.w.toFixed(1)}px（档位 ${band ? band.join('–') : '无'}）`);
      check('G02', near(g.lab.x - g.panel.right, profile.layout.columns.gap, 1),
        `${tag} 栏间距 ${(g.lab.x - g.panel.right).toFixed(1)}px`);
      check('G02', g.scrollW <= vw + 1 && g.scrollH <= vh + 1,
        `${tag} 滚动 ${g.scrollW}×${g.scrollH}`);

      check('G10', g.content.y >= g.safe.y - 1 && g.content.bottom <= g.safe.bottom + 1 &&
        g.content.x >= g.safe.x - 1 && g.content.right <= g.safe.right + 1,
        `${tag} 内容容器在安全区内`);
      const narrow = g.kids.filter((k) => k.w > 0 && k.w < g.safe.w - 4);
      for (const k of narrow) {
        const dx = (k.x + k.w / 2) - (g.safe.x + g.safe.w / 2);
        check('G10', Math.abs(dx) <= (profile.centering.maxErrorPx || 2),
          `${tag} 内容居中偏差 ${dx.toFixed(1)}px`);
      }
      check('G10', g.flow && g.flow.y >= g.safe.bottom - 1,
        `${tag} 流程按钮位于安全区下方 ${(g.flow.y - g.safe.bottom).toFixed(0)}px`);
    }

    /* 1280 不放大：任务板块宽度与 960 相同 */
    const g960 = geom.find((x) => x.vw === 960).g;
    const g1280 = geom.find((x) => x.vw === 1280).g;
    check('G02', near(g960.panel.w, g1280.panel.w, 1),
      `1280 任务板块 ${g1280.panel.w.toFixed(1)}px vs 960 ${g960.panel.w.toFixed(1)}px`);

    /* 流程按钮几何（960） */
    const gf = g960.flow;
    check('G12', near(gf.h, profile.controls.buttonHeight, 1), `流程按钮高 ${gf.h.toFixed(1)}px`);
    check('G12', gf.w >= 126 - 1 && gf.w <= 160 + 1, `流程按钮宽 ${gf.w.toFixed(1)}px`);
    const offRight = g960.lab.right - gf.right;
    const offBottom = g960.lab.bottom - gf.bottom;
    check('G12', offRight >= 24 && offRight <= 26, `流程按钮距右 ${offRight.toFixed(1)}px`);
    check('G12', offBottom >= 24 && offBottom <= 26, `流程按钮距下 ${offBottom.toFixed(1)}px`);

    /* ================= 相位 B：六视口 × 七状态截图（G02 / G09 附带测量） ================= */
    const stateQuery = {
      initial: '',
      inProgress: `?task=${encodeURIComponent(t0.id)}&step=${encodeURIComponent(s1.id)}&done=${encodeURIComponent(t0.id + ':' + s0.id)}`,
      stepDone: `?task=${encodeURIComponent(t0.id)}&step=${encodeURIComponent(s0.id)}&done=${encodeURIComponent(t0.id + ':' + s0.id)}`,
      allDone: '?alldone=1',
      toast: `?task=${encodeURIComponent(t0.id)}&step=${encodeURIComponent(s0.id)}&done=${encodeURIComponent(t0.id + ':' + s0.id)}`,
      expanded: '',
      collapsed: '?collapsed=1',
    };

    for (const [vw, vh] of VIEWPORTS) {
      await page.setViewportSize({ width: vw, height: vh });
      for (const state of STATES) {
        await open(page, base, stateQuery[state]);
        if (state === 'allDone') await page.evaluate(() => window.Lab.openSummary());
        if (state === 'toast') await page.evaluate(() => window.Lab.showToast('放置正确', 2));
        const file = path.join(shotsDir, `${vw}x${vh}__${state}.png`);
        await page.screenshot({ path: file });
        shotList.push(path.relative(root, file).split(path.sep).join('/'));

        const snap = await page.evaluate(() => window.Lab.snapshot());
        if (state === 'collapsed') check('G06', snap.collapsed === true, `${vw}×${vh} collapsed=${snap.collapsed}`);
        if (state === 'toast') {
          check('G09', snap.toastVisible === true, `${vw}×${vh} Toast 可见=${snap.toastVisible}`);
          const t = await page.evaluate(() => {
            const el = document.getElementById('toast');
            const cs = getComputedStyle(el);
            return { w: el.getBoundingClientRect().width, ws: cs.whiteSpace, fs: cs.fontSize, lh: cs.lineHeight };
          });
          check('G09', t.w <= 620 + 1, `${vw}×${vh} Toast 宽 ${t.w.toFixed(0)}px`);
          check('G09', t.ws === 'nowrap', `${vw}×${vh} Toast white-space=${t.ws}`);
        }
      }
    }

    /* ================= 相位 C：壳完整性（G01 / G04 / G06 / G12 / G18） ================= */
    await page.setViewportSize({ width: 960, height: 600 });
    await open(page, base);

    const shell = await page.evaluate(() => {
      const q = (s) => document.querySelector(s);
      const visible = (el) => {
        if (!el) return false;
        const b = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      };
      const panel = q('#taskPanel');
      const navTitle = q('#navTitle');
      const nav = q('.nav');
      const t = navTitle.getBoundingClientRect();
      const n = nav.getBoundingClientRect();
      const buttons = Array.from(document.querySelectorAll('button')).filter(visible).map((b) => {
        const r = b.getBoundingClientRect();
        return { id: b.id || b.className, w: r.width, h: r.height };
      });
      return {
        h1Count: document.querySelectorAll('h1').length,
        navTitleIsH1: !!navTitle && navTitle.tagName === 'H1',
        navTitleText: navTitle ? navTitle.textContent.trim() : '',
        navTitleCentered: Math.abs((t.left + t.width / 2) - (n.left + n.width / 2)),
        panelCount: document.querySelectorAll('#taskPanel').length,
        panelTexts: {
          progress: q('#taskProgress') ? q('#taskProgress').textContent.trim() : '',
          state: q('#taskState') ? q('#taskState').textContent.trim() : '',
          name: q('#taskName') ? q('#taskName').textContent.trim() : '',
          desc: q('#taskDesc') ? q('#taskDesc').textContent.trim() : '',
          steps: q('#taskSteps') ? q('#taskSteps').textContent.trim() : '',
        },
        panelButtons: panel ? Array.from(panel.querySelectorAll('button')).map((b) => b.id) : [],
        taskStateAttr: q('#taskState') ? q('#taskState').getAttribute('data-state') : null,
        flowLabel: q('#flowBtn') ? q('#flowBtn').textContent.trim() : '',
        buttons,
      };
    });

    check('G01', shell.h1Count === 1 && shell.navTitleIsH1, `h1 数量 ${shell.h1Count}`);
    check('G01', shell.navTitleText === lesson.meta.title, `导航标题「${shell.navTitleText}」`);
    check('G01', shell.navTitleCentered <= 2, `标题居中偏差 ${shell.navTitleCentered.toFixed(1)}px`);
    check('G01', shell.panelCount === 1, `任务板块数量 ${shell.panelCount}`);

    check('G04', shell.panelTexts.name === t0.name, `任务名称「${shell.panelTexts.name}」`);
    check('G04', !!shell.panelTexts.progress && !!shell.panelTexts.state && !!shell.panelTexts.desc && !!shell.panelTexts.steps,
      `板块字段 progress/state/desc/steps 齐全`);
    check('G04', shell.panelButtons.every((id) => id === 'resetStep'), `板块内按钮 ${shell.panelButtons.join(',') || '无'}`);

    check('G08', !!shell.taskStateAttr && !!shell.panelTexts.state, `状态「${shell.panelTexts.state}」data-state=${shell.taskStateAttr}`);
    check('G12', ['下一步', '完成'].indexOf(shell.flowLabel) > -1, `流程按钮文案「${shell.flowLabel}」`);

    for (const b of shell.buttons) {
      check('G18', b.w >= profile.controls.minTouch[0] - 0.5 && b.h >= profile.controls.minTouch[1] - 0.5,
        `热区 ${b.id} ${Math.round(b.w)}×${Math.round(b.h)}`);
    }

    /* 器材命中框（G18）：当前可见的 [data-equipment] 必须够大、可命中 */
    const eqBoxes = await page.evaluate(() => {
      const out = [];
      const els = document.querySelectorAll('[data-equipment]');
      for (let i = 0; i < els.length; i++) {
        const el = els[i];
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden]')) continue;
        const r = el.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        out.push({ id: el.getAttribute('data-equipment'), w: r.width, h: r.height, pe: cs.pointerEvents });
      }
      return out;
    });
    if (!eqBoxes.length) skip('G18', '场景无 [data-equipment]，器材命中框未量（1.0.0 资源常见）');
    for (const e of eqBoxes) {
      check('G18', e.w >= 44 - 0.5 && e.h >= 44 - 0.5, `器材 ${e.id} 命中框 ${Math.round(e.w)}×${Math.round(e.h)}`);
      check('G18', e.pe !== 'none', `器材 ${e.id} pointer-events=${e.pe}`);
    }

    /* 展开 / 收起（G06） */
    const before = await page.evaluate(() => {
      const s = window.Lab.snapshot();
      const r = document.getElementById('labContent').getBoundingClientRect();
      return { s, w: r.width, h: r.height };
    });
    await page.click('#collapseHandle');
    const collapsed = await page.evaluate(() => ({
      s: window.Lab.snapshot(),
      chip: document.getElementById('contextChip').textContent.trim(),
      chipVisible: !document.getElementById('contextChip').hidden,
    }));
    check('G06', collapsed.s.collapsed === true, `收起后 data-collapsed=${collapsed.s.collapsed}`);
    check('G06', collapsed.chipVisible && collapsed.chip.indexOf(s0.name) > -1,
      `收起浮层「${collapsed.chip}」`);
    await page.click('#collapseHandle');
    const after = await page.evaluate(() => {
      const s = window.Lab.snapshot();
      const r = document.getElementById('labContent').getBoundingClientRect();
      return { s, w: r.width, h: r.height };
    });
    check('G06', after.s.taskIndex === before.s.taskIndex && after.s.stepIndex === before.s.stepIndex,
      `展开收起后任务/步骤 ${after.s.taskIndex}/${after.s.stepIndex}`);
    check('G06', near(after.w, before.w, 1) && near(after.h, before.h, 1),
      `内容尺寸 ${before.w.toFixed(0)}×${before.h.toFixed(0)} → ${after.w.toFixed(0)}×${after.h.toFixed(0)}`);

    /* ================= 相位 D：重置策略（G16）与完成总结（G08） ================= */
    const bootWithMode = (mode) => page.evaluate((m) => {
      const l = JSON.parse(JSON.stringify(window.Lab.state.lesson));
      l.layout.resetMode = m;
      window.Lab.boot(l);
    }, mode);

    /* experiment */
    await open(page, base);
    await bootWithMode('experiment');
    let mod = await page.evaluate(() => ({
      expVisible: !document.getElementById('resetExperiment').hidden,
      stepVisible: !document.getElementById('resetStep').hidden,
    }));
    check('G16', mod.expVisible && !mod.stepVisible, `experiment：实验入口 ${mod.expVisible} / 步骤入口 ${mod.stepVisible}`);
    await page.evaluate((ids) => window.Lab.markDone(ids[0], ids[1]), [t0.id, s0.id]);
    await page.click('#resetExperiment');
    check('G16', await page.evaluate(() => window.Lab.snapshot().resetOpen === true), 'experiment：确认框已打开');
    const beforeCancel = await page.evaluate(() => window.Lab.snapshot());
    await page.click('#resetCancel');
    const afterCancel = await page.evaluate(() => window.Lab.snapshot());
    check('G16', afterCancel.resetOpen === false && JSON.stringify(afterCancel.done) === JSON.stringify(beforeCancel.done),
      `experiment：取消后 open=${afterCancel.resetOpen}、done 不变`);
    await page.click('#resetExperiment');
    await page.keyboard.press('Escape');
    check('G16', await page.evaluate(() => window.Lab.snapshot().resetOpen === false), 'experiment：Esc 后已关闭');
    await page.click('#resetExperiment');
    await page.click('#resetConfirm');
    const afterReset = await page.evaluate(() => window.Lab.snapshot());
    check('G16', afterReset.taskIndex === 0 && afterReset.stepIndex === 0 && Object.keys(afterReset.done).length === 0,
      `experiment：确认后 ${afterReset.taskIndex}/${afterReset.stepIndex} done=${Object.keys(afterReset.done).length}`);

    /* step */
    await open(page, base);
    await bootWithMode('step');
    mod = await page.evaluate(() => ({
      expVisible: !document.getElementById('resetExperiment').hidden,
      stepVisible: !document.getElementById('resetStep').hidden,
    }));
    check('G16', !mod.expVisible && !mod.stepVisible, `step：未操作时 实验入口=${mod.expVisible} 步骤入口=${mod.stepVisible}`);
    /* 走操作完成入口制造「已产生变化」。旧壳无 completeStep，只能先放开再点流程按钮——
       兼容用，随 1.1.0 资源淘汰后删除。 */
    await page.evaluate(() => {
      if (typeof window.Lab.completeStep === 'function') window.Lab.completeStep();
      else {
        const b = document.getElementById('flowBtn');
        b.hidden = false;
        b.click();
      }
    });
    await page.evaluate((ids) => window.Lab.goto(ids[0], ids[1]), [t0.id, s0.id]);
    const stepReset = await page.evaluate(() => ({
      visible: !document.getElementById('resetStep').hidden,
      snap: window.Lab.snapshot(),
    }));
    check('G16', stepReset.visible, `step：操作后步骤入口可见=${stepReset.visible}`);
    await page.click('#resetStep');
    const afterStepReset = await page.evaluate(() => ({
      hidden: document.getElementById('resetStep').hidden,
      snap: window.Lab.snapshot(),
    }));
    check('G16', afterStepReset.hidden && afterStepReset.snap.stepIndex === stepReset.snap.stepIndex,
      `step：重置后入口隐藏=${afterStepReset.hidden}、步骤 ${afterStepReset.snap.stepIndex}`);

    /* none */
    await open(page, base);
    await bootWithMode('none');
    mod = await page.evaluate(() => ({
      expVisible: !document.getElementById('resetExperiment').hidden,
      stepVisible: !document.getElementById('resetStep').hidden,
    }));
    check('G16', !mod.expVisible && !mod.stepVisible, `none：实验入口=${mod.expVisible} 步骤入口=${mod.stepVisible}`);

    /* 完成总结（G08 / G17 的可见部分） */
    await open(page, base);
    await page.evaluate(() => { window.Lab.markAllDone(); window.Lab.openSummary(); });
    const summary = await page.evaluate(() => ({
      open: !document.getElementById('summaryModal').hidden,
      cards: document.querySelectorAll('#summaryCards .summary__card').length,
    }));
    check('G08', summary.open, `完成态总结弹窗 open=${summary.open}`);
    check('G08', summary.cards >= 2 && summary.cards <= 4, `总结卡片 ${summary.cards} 张`);
    const doneState = await page.evaluate(() => ({
      text: document.getElementById('taskState').textContent.trim(),
      attr: document.getElementById('taskState').getAttribute('data-state'),
    }));
    check('G08', doneState.text && doneState.attr && doneState.attr !== shell.taskStateAttr,
      `完成态状态「${doneState.text}」data-state=${doneState.attr}`);
    await page.click('#summaryRestart');
    const afterRestart = await page.evaluate(() => ({ open: !document.getElementById('summaryModal').hidden, snap: window.Lab.snapshot() }));
    check('G08', !afterRestart.open && afterRestart.snap.taskIndex === 0 && afterRestart.snap.stepIndex === 0,
      `重新实验后 ${afterRestart.snap.taskIndex}/${afterRestart.snap.stepIndex} open=${afterRestart.open}`);

    /* ================= 相位 E：排版（G03）与孤字换行 ================= */
    await open(page, base);
    const typo = await page.evaluate(() => {
      const body = getComputedStyle(document.body);
      const sizes = new Set();
      const wraps = [];
      const orphans = [];
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
      let el = walker.nextNode();
      while (el) {
        const cs = getComputedStyle(el);
        if (cs.display !== 'none' && cs.visibility !== 'hidden' && !el.closest('[hidden]')) {
          if (['SPAN', 'P', 'H1', 'H2', 'H3', 'H4', 'LI', 'DIV', 'BUTTON', 'A'].indexOf(el.tagName) > -1 &&
            el.textContent && el.textContent.trim()) {
            sizes.add(parseFloat(cs.fontSize));
          }
          const node = Array.from(el.childNodes).find((n) => n.nodeType === 3 && n.textContent.trim());
          if (node && !el.closest('button')) {
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 && r.height > 0);
            if (rects.length >= 2) {
              const fs = parseFloat(cs.fontSize) || 14;
              const lh = cs.lineHeight === 'normal' ? fs * 1.2 : parseFloat(cs.lineHeight);
              wraps.push({ text: node.textContent.trim().slice(0, 12), ratio: lh / fs });
              const last = rects[rects.length - 1];
              if (last.width <= fs * 2.4) {
                orphans.push({ text: node.textContent.trim().slice(0, 14), w: Math.round(last.width), fs });
              }
            }
          }
        }
        el = walker.nextNode();
      }
      return { fontFamily: body.fontFamily, sizes: [...sizes], wraps, orphans };
    });

    check('G03', /^\s*"?HYzhengyuan"?\s*,/.test(typo.fontFamily), `字体栈 ${typo.fontFamily.slice(0, 40)}`);
    const allowedSizes = new Set(Object.values(profile.typography.scale).map(Number));
    const badSizes = typo.sizes.filter((s) => !allowedSizes.has(s));
    check('G03', badSizes.length === 0, `字号档位外 ${badSizes.join('、') || '无'}`);
    const badLh = typo.wraps.filter((w) => w.ratio < 1.5);
    check('G03', badLh.length === 0, `换行元素行高 <1.5：${badLh.map((w) => w.text).join('、') || '无'}`);
    check('G03', typo.orphans.length === 0,
      `孤字换行 ${typo.orphans.length} 处：${typo.orphans.map((o) => `${o.text}（末行 ${o.w}px）`).join('；') || '无'}`);

    /* ================= 相位 F：引导手 / Toast 时序 / 命中顺序 / 拖拽（G13–G15） ================= */
    await open(page, base);
    await page.waitForTimeout(5200);
    const guideShown = await page.evaluate(() => !document.getElementById('guide').hidden);
    check('G13', guideShown, `空闲 5s 引导手可见=${guideShown}`);
    await page.keyboard.press('Shift');
    await page.waitForTimeout(100);
    check('G13', await page.evaluate(() => document.getElementById('guide').hidden), '按键后引导手已隐藏');

    /* Toast 3 秒自动消失 + 优先级 */
    await open(page, base);
    await page.evaluate(() => window.Lab.showToast('提示', 1));
    await page.evaluate(() => window.Lab.showToast('反馈', 2));
    const toastText = await page.evaluate(() => document.getElementById('toast').textContent);
    check('G11', toastText === '反馈', `Toast 优先级取「${toastText}」`);
    await page.evaluate(() => window.Lab.showToast('提示 2', 1));
    check('G11', await page.evaluate(() => document.getElementById('toast').textContent) === '反馈',
      `低优先级未覆盖高优先级=${await page.evaluate(() => document.getElementById('toast').textContent === '反馈')}`);
    const toastGeom = await page.evaluate(() => {
      const t = document.getElementById('toast').getBoundingClientRect();
      const s = document.querySelector('.lab__safe').getBoundingClientRect();
      return { top: t.top, safeBottom: s.bottom };
    });
    check('G11', toastGeom.top >= toastGeom.safeBottom - 1,
      `Toast 顶部 ${toastGeom.top.toFixed(0)} / 安全区底 ${toastGeom.safeBottom.toFixed(0)}`);
    await page.waitForTimeout(3200);
    check('G09', await page.evaluate(() => document.getElementById('toast').hidden), '3s 后 Toast 已隐藏');

    /* ---------- 器材操作探针（G14 段 C / G19 共用） ---------- */
    /* 取当前步骤实际要操作的器材；1.0.0 无 operation → null */
    function bindingOf(ti, si) {
      const step = lesson.tasks[ti] && lesson.tasks[ti].steps[si];
      const it = step && step.interaction;
      if (!it || !it.operation) return null;
      if (it.operation === 'compound') {
        const seq = it.sequence || [];
        for (let i = 0; i < seq.length; i++) {
          if (seq[i].operation === 'o1_click' || seq[i].operation === 'o2_drag') return seq[i];
        }
        return seq.length ? seq[0] : null;
      }
      return it;
    }

    /* 对器材做一次真实指针操作，返回命中框与操作前后的外观指纹 */
    async function probeEquipment(b) {
      const ref = b.equipmentRef || b.sourceRef;
      if (!ref) return { miss: '步骤未绑定器材' };
      const read = (id) => {
        const el = document.querySelector('[data-equipment="' + id + '"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const s = el.outerHTML;
        let h = 0;
        for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
        return {
          x: r.x, y: r.y, w: r.width, h: r.height,
          cx: r.x + r.width / 2, cy: r.y + r.height / 2,
          pe: getComputedStyle(el).pointerEvents,
          fp: s.length + '#' + h,
        };
      };
      const before = await page.evaluate(read, ref);
      if (!before) return { miss: `页面缺 [data-equipment="${ref}"]` };
      const isDrag = b.operation === 'o2_drag' || b.operation === 'o4_trace' || b.operation === 'o6_pour';
      if (isDrag) {
        if (!b.equipmentRef) return { miss: '拖拽缺目标 equipmentRef' };
        const target = await page.evaluate(read, b.equipmentRef);
        if (!target) return { miss: `拖拽目标 [data-equipment="${b.equipmentRef}"] 不存在` };
        await page.mouse.move(before.cx, before.cy);
        await page.mouse.down();
        await page.mouse.move(target.cx, target.cy, { steps: 12 });
        await page.mouse.up();
      } else {
        await page.mouse.click(before.cx, before.cy);
      }
      await page.waitForTimeout(300);
      const after = await page.evaluate(read, ref);
      return {
        ref, w: before.w, h: before.h, pe: before.pe,
        changed: !!after && after.fp !== before.fp,
      };
    }

    /* 推进与操作解耦（G14）+ 器材响应（G19）
     * A 完成后才出现 / B 未操作不推进 / C 器材有可见响应 / D 完成后推进
     */
    await open(page, base);
    /* flowVisible 是壳新增字段；旧资源没有快照字段时直接读 DOM，结论一致 */
    const g14a = await page.evaluate(() => {
      const s = window.Lab.snapshot();
      const btn = document.getElementById('flowBtn');
      s.flowVisible = typeof s.flowVisible === 'boolean' ? s.flowVisible : !(btn && btn.hidden);
      return s;
    });
    check('G14', g14a.flowVisible === false,
      `A 未完成时「下一步」可见=${g14a.flowVisible}（期望 false）`);

    await page.evaluate(() => document.getElementById('flowBtn').click());
    const g14b = await page.evaluate(() => window.Lab.snapshot());
    check('G14', g14b.taskIndex === g14a.taskIndex && g14b.stepIndex === g14a.stepIndex,
      `B 未操作点「下一步」仍停在 ${g14b.taskIndex}/${g14b.stepIndex}（期望 ${g14a.taskIndex}/${g14a.stepIndex}）`);

    const bind0 = bindingOf(g14a.taskIndex, g14a.stepIndex);
    if (!bind0) {
      skip('G14', 'C 段无 operation 绑定，器材响应未验证（1.0.0 记 INTERACTION_DEGRADED）');
      skip('G19', '1.0.0 交互契约未绑定器材，无 [data-equipment] 可判');
    } else {
      const p = await probeEquipment(bind0);
      if (p.miss) {
        check('G14', false, `C 器材响应无从验证：${p.miss}`);
        check('G19', false, p.miss);
      } else {
        check('G14', p.changed, `C 操作 ${p.ref} 后器材外观变化=${p.changed}`);
        check('G19', p.w >= 44 - 0.5 && p.h >= 44 - 0.5, `命中框 ${p.w.toFixed(0)}×${p.h.toFixed(0)}（下限 44×44）`);
        check('G19', p.pe !== 'none', `${p.ref} pointer-events=${p.pe}`);
        check('G19', p.changed, `操作后 ${p.ref} 外观指纹变化=${p.changed}`);
      }
    }

    /* D：操作完成后「下一步」出现并推进 */
    await open(page, base);
    const canComplete = await page.evaluate(() => typeof window.Lab.completeStep === 'function');
    if (!canComplete) {
      skip('G14', '入口未提供 Lab.completeStep，无法驱动操作完成（旧壳）');
    } else {
      await page.evaluate(() => window.Lab.completeStep());
      const g14c = await page.evaluate(() => window.Lab.snapshot());
      check('G14', g14c.flowVisible === true, `D 完成后「下一步」可见=${g14c.flowVisible}（期望 true）`);
      const nextOf = (ti, si) => {
        if (si < lesson.tasks[ti].steps.length - 1) return { ti, si: si + 1 };
        if (ti < lesson.tasks.length - 1) return { ti: ti + 1, si: 0 };
        return { ti, si };
      };
      const e1 = nextOf(g14c.taskIndex, g14c.stepIndex);
      await page.click('#flowBtn');
      const g14d = await page.evaluate(() => window.Lab.snapshot());
      check('G14', g14d.taskIndex === e1.ti && g14d.stepIndex === e1.si,
        `D 完成后推进 ${g14c.taskIndex}/${g14c.stepIndex} → ${g14d.taskIndex}/${g14d.stepIndex}（期望 ${e1.ti}/${e1.si}）`);
    }

    /* 拖拽松手（G15） */
    await open(page, base);
    const src = await page.evaluate(() => {
      const el = document.getElementById('draggable');
      const t = document.getElementById('dropTarget');
      if (!el || !t) return null;
      const a = el.getBoundingClientRect();
      const b = t.getBoundingClientRect();
      return {
        a: { x: a.x, y: a.y, w: a.width, h: a.height, cx: a.x + a.width / 2, cy: a.y + a.height / 2 },
        b: { cx: b.x + b.width / 2, cy: b.y + b.height / 2 },
        toast: (window.Lab.state.lesson.tasks[0].steps[0].success || {}).toast || null,
      };
    });
    if (!src) {
      /* 规范 09 的器材拖拽不走壳的 #draggable/#dropTarget，A37 的「取消不卡住」由
         M7（pointercancel / lostpointercapture 复位分支）静态兜底，「接触有反馈」由 G19 兜底，
         这里不重复机检，避免把合法实现误判成未跑完。 */
      const custom = await page.evaluate(() => {
        const eqs = document.querySelectorAll('[data-equipment]');
        const lesson = window.Lab && window.Lab.state && window.Lab.state.lesson;
        return {
          equipmentCount: eqs.length,
          hasDrag: lesson ? JSON.stringify(lesson).indexOf('o2_drag') > -1 : false,
        };
      });
      if (custom.equipmentCount > 0 && custom.hasDrag) {
        notApplicable('G15',
          `资源用 [data-equipment] 自定义指针拖拽（${custom.equipmentCount} 件器材，含 o2_drag），无 #draggable/#dropTarget；取消复位由 M7（pointercancel）覆盖，接触反馈由 G19 覆盖`);
      } else {
        skip('G15', '未找到 #draggable/#dropTarget，拖拽落到资源自定义脚本，需 G19 或人审补证');
      }
    } else {
      await page.mouse.move(src.a.cx, src.a.cy);
      await page.mouse.down();
      await page.mouse.move(src.b.cx, src.b.cy, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(400);
      const hit = await page.evaluate(() => {
        const el = document.getElementById('draggable');
        const t = document.getElementById('dropTarget');
        const a = el.getBoundingClientRect();
        const b = t.getBoundingClientRect();
        return {
          dx: (a.x + a.width / 2) - (b.x + b.width / 2),
          dy: (a.y + a.height / 2) - (b.y + b.height / 2),
          toast: document.getElementById('toast').textContent,
          toastVisible: !document.getElementById('toast').hidden,
        };
      });
      check('G15', Math.abs(hit.dx) <= 2 && Math.abs(hit.dy) <= 2, `接触后吸附偏差 ${hit.dx.toFixed(1)},${hit.dy.toFixed(1)}`);
      check('G15', hit.toastVisible && (!src.toast || hit.toast === src.toast), `接触后 Toast「${hit.toast}」`);

      /* 未接触回位 */
      await open(page, base);
      const orig = await page.evaluate(() => {
        const a = document.getElementById('draggable').getBoundingClientRect();
        return { x: a.x, y: a.y, cx: a.x + a.width / 2, cy: a.y + a.height / 2 };
      });
      await page.mouse.move(orig.cx, orig.cy);
      await page.mouse.down();
      await page.mouse.move(orig.cx, orig.cy - 120, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(400);
      const back = await page.evaluate(() => {
        const a = document.getElementById('draggable').getBoundingClientRect();
        return { x: a.x, y: a.y, toast: document.getElementById('toast').textContent };
      });
      check('G15', near(back.x, orig.x, 2) && near(back.y, orig.y, 2), `未接触回位偏差 ${(back.x - orig.x).toFixed(1)},${(back.y - orig.y).toFixed(1)}`);

      /* 取消路径：拖拽中触发 lostpointercapture */
      await open(page, base);
      await page.mouse.move(orig.cx, orig.cy);
      await page.mouse.down();
      await page.mouse.move(orig.cx + 60, orig.cy + 40, { steps: 6 });
      await page.evaluate(() => {
        const el = document.getElementById('draggable');
        el.dispatchEvent(new Event('lostpointercapture'));
      });
      await page.waitForTimeout(400);
      const cancelled = await page.evaluate(() => {
        const a = document.getElementById('draggable').getBoundingClientRect();
        return { x: a.x, y: a.y };
      });
      await page.mouse.up();
      check('G15', near(cancelled.x, orig.x, 2) && near(cancelled.y, orig.y, 2),
        `取消后偏差 ${(cancelled.x - orig.x).toFixed(1)},${(cancelled.y - orig.y).toFixed(1)}`);
    }
  } finally {
    await browser.close();
  }

  /* ---------- 汇总 ---------- */
  const gates = finalizeGates();
  const hardFail = gates.some((g) => g.status === 'FAIL') || pageErrors.length > 0;
  const incomplete = !hardFail && gates.some((g) => g.status === 'INCOMPLETE');
  const report = {
    resource: path.basename(root),
    entry,
    generatedAt: new Date().toISOString(),
    runtimeResult: hardFail ? 'FAIL' : (incomplete ? 'INCOMPLETE' : 'PASS'),
    gates,
    gatesNotRun: ['G00', 'G05', 'G07', 'G17', 'G20'],
    shots: shotList,
    pageErrors,
  };
  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');

  for (const g of gates) console.log(`${g.status.padEnd(4)} ${g.id} ${g.name} — ${g.evidence}`);
  if (pageErrors.length) pageErrors.forEach((e) => console.log(`FAIL 页面错误 — ${e}`));
  const relOut = path.relative(process.cwd(), outPath);
  const shownOut = relOut.startsWith('..') ? outPath : relOut;
  console.log(`\n运行时结论：${report.runtimeResult}；截图 ${shotList.length} 张；报告 ${shownOut}`);
  process.exit(hardFail ? 1 : (incomplete ? 2 : 0));
}

main().catch((e) => { console.error(e); process.exit(2); });
