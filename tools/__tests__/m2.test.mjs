import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { assertLayout, expectedGeometry, expectedPanelWidth, SPEC } from '../gates/m2-layout.mjs';
import { buildResource } from '../build.mjs';

const FIXTURE = new URL('./fixtures/content-valid.json', import.meta.url);

/** 一份"已知良好"的 1280x800 测量结果，用于纯函数断言 */
function sample(overrides = {}) {
  const base = {
    viewport: { width: 1280, height: 800 },
    mainContentWidth: 1256,
    panelWidth: 266,
    zones: {
      nav: { x: 0, y: 24, width: 1280, height: 48 },
      panel: { x: 12, y: 76, width: 266, height: 712 },
      stage: { x: 288, y: 76, width: 980, height: 712 },
      toast: { x: 0, y: 0, width: 0, height: 0 },
      title: { x: 592, y: 28, width: 96, height: 40 },
      back: { x: 24, y: 24, width: 48, height: 48 },
      flow: { x: 1140, y: 724, width: 96, height: 32 }
    },
    scroll: { scrollWidth: 1280, scrollHeight: 800, clientWidth: 1280, clientHeight: 800 }
  };
  return { ...base, ...overrides, zones: { ...base.zones, ...(overrides.zones || {}) } };
}

const fields = (issues) => issues.map((item) => item.field);

test('健康测量结果零 issue', () => {
  assert.deepEqual(assertLayout([sample()]), []);
});

test('面板压到舞台上报重叠，并给出两区几何', () => {
  const issues = assertLayout([sample({ zones: { panel: { x: 100, y: 76, width: 266, height: 712 } } })]);
  assert.ok(fields(issues).includes('视口 1280x800 · panel/stage'));
  assert.match(issues.find((item) => item.field.includes('panel/stage')).message, /重叠/);
});

test('面板贴边与 nav 相交也能抓到', () => {
  const issues = assertLayout([sample({ zones: { panel: { x: 12, y: 40, width: 266, height: 748 } } })]);
  assert.ok(fields(issues).includes('视口 1280x800 · nav/panel'));
});

test('纵向溢出被拦下', () => {
  const issues = assertLayout([sample({ scroll: { scrollWidth: 1280, scrollHeight: 860, clientWidth: 1280, clientHeight: 800 } })]);
  assert.deepEqual(fields(issues), ['视口 1280x800 · 纵向']);
});

test('横向溢出被拦下', () => {
  const issues = assertLayout([sample({ scroll: { scrollWidth: 1320, scrollHeight: 800, clientWidth: 1280, clientHeight: 800 } })]);
  assert.deepEqual(fields(issues), ['视口 1280x800 · 横向']);
});

test('面板宽度偏离 266 被拦下', () => {
  const issues = assertLayout([sample({ panelWidth: 360, zones: { panel: { x: 12, y: 76, width: 360, height: 712 } } })]);
  assert.ok(fields(issues).includes('视口 1280x800 · panel'));
  assert.match(issues.find((item) => item.field === '视口 1280x800 · panel').message, /期望 266px/);
});

test('nav 节点缺失被拦下', () => {
  const issues = assertLayout([sample({ zones: { nav: null } })]);
  assert.doesNotThrow(() => JSON.stringify(issues));
  assert.ok(fields(issues).includes('视口 1280x800 · nav'));
});

test('标题偏离中线被拦下', () => {
  const issues = assertLayout([sample({ zones: { title: { x: 600, y: 28, width: 96, height: 40 } } })]);
  assert.deepEqual(fields(issues), ['视口 1280x800 · title']);
});

test('返回热区不是 48×48 被拦下', () => {
  const issues = assertLayout([sample({ zones: { back: { x: 24, y: 24, width: 36, height: 36 } } })]);
  assert.deepEqual(fields(issues), ['视口 1280x800 · back']);
});

test('流程按钮尺寸与右下内边距被拦下', () => {
  const issues = assertLayout([sample({ zones: { flow: { x: 1100, y: 700, width: 80, height: 28 } } })]);
  assert.ok(fields(issues).every((field) => field === '视口 1280x800 · flow'));
  assert.ok(issues.some((item) => /96×32/.test(item.message)));
  assert.ok(issues.some((item) => /32\/32/.test(item.message)));
});

test('toast 无提示时尺寸为 0 不算错误（浮层容器常态）', () => {
  const issues = assertLayout([sample()]);
  assert.ok(!fields(issues).some((field) => field.includes('toast')));
});

test('toast 节点缺失仍被拦下', () => {
  const issues = assertLayout([sample({ zones: { toast: null } })]);
  assert.deepEqual(fields(issues), ['视口 1280x800 · toast']);
});

test('面板宽度固定 266，不随视口缩放', () => {
  for (const width of [760, 960, 1280, 1920, 2560]) {
    assert.equal(expectedPanelWidth(width, width - 24), SPEC.panelWidth);
  }
});

test('expectedGeometry 与标注一致（960×600）', () => {
  const geometry = expectedGeometry(960, 600);
  assert.deepEqual(geometry.panel, { x: 12, y: 76, width: 266, height: 512 });
  assert.deepEqual(geometry.stage, { x: 288, y: 76, width: 660, height: 512 });
  assert.deepEqual(geometry.nav, { x: 0, y: 24, width: 960, height: 48 });
});

// ---- 真浏览器集成：正例 + 反例 ----

function buildFixture(extraCss = '') {
  const resourceDir = mkdtempSync(join(tmpdir(), 'tx-m2-res-'));
  writeFileSync(join(resourceDir, 'content.json'), readFileSync(FIXTURE, 'utf8'), 'utf8');
  const outDir = mkdtempSync(join(tmpdir(), 'tx-m2-dist-'));
  const result = buildResource({ resourceDir, outDir });
  if (extraCss) {
    const html = readFileSync(result.htmlPath, 'utf8');
    const index = html.lastIndexOf('</style>');
    writeFileSync(result.htmlPath, `${html.slice(0, index)}${extraCss}\n${html.slice(index)}`, 'utf8');
  }
  return result.htmlPath;
}

async function harness() {
  try {
    return await import('../harness/layout.mjs');
  } catch {
    return null;
  }
}

test('真浏览器 · 构建产物四视口通过', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const htmlPath = buildFixture();
  const samples = await mod.measureLayout(pathToFileURL(htmlPath).href);
  assert.deepEqual(assertLayout(samples), []);
});

test('真浏览器 · 面板改成绝对定位压住舞台时报重叠', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const htmlPath = buildFixture(
    '\n.tx-main { position: relative; }\n.tx-task-panel { position: absolute; left: 0; top: 0; height: 100%; }\n'
  );
  const samples = await mod.measureLayout(pathToFileURL(htmlPath).href);
  const issues = assertLayout(samples);
  assert.ok(
    issues.some((item) => item.field.includes('panel/stage') && /重叠/.test(item.message)),
    `应报 panel/stage 重叠，实际：${JSON.stringify(fields(issues))}`
  );
});
