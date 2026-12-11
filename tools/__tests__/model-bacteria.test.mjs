import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildResource } from '../build.mjs';

const RESOURCE_DIR = new URL('../../resources/bacteria-colony/', import.meta.url).pathname;

async function harness() {
  try {
    return await import('../harness/app.mjs');
  } catch {
    return null;
  }
}

function builtApp() {
  const outDir = mkdtempSync(join(tmpdir(), 'tx-bac-dist-'));
  return buildResource({ resourceDir: RESOURCE_DIR, outDir }).htmlPath;
}

/** 点一个可用的舞台动作，并等它重新可用 */
async function act(app, id) {
  const selector = `[data-action="${id}"]:not([disabled])`;
  await app.page.waitForSelector(selector, { timeout: 8000 });
  await app.click(selector);
}

/** 阶段操作完成后，点外壳「下一步 / 完成」推进 */
async function finishStage(app) {
  await app.page.waitForSelector('[data-tx-flow].is-visible', { timeout: 8000 });
  await app.click('[data-tx-flow]');
}

/** 等外壳进度出现指定文案（推进是异步的） */
function progressIs(app, expected) {
  return app.page.waitForFunction(
    (text) => document.querySelector('.tx-panel-progress').textContent.trim() === text,
    expected,
    { timeout: 8000 }
  );
}

/** 画布上的笔画/菌落像素数：皿底底色是 16% 透明，只数不透明度高的 */
function canvasAlpha(app) {
  return app.page.evaluate(() => {
    const canvas = document.querySelector('.tx-bac-dish canvas');
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let count = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 100) count += 1;
    return count;
  });
}

test('模型：7 个阶段各有子动作，全部走完才推进外壳', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp(), { reducedMotion: 'reduce' });
  try {
    assert.equal(await app.text('.tx-panel-progress'), '步骤 1 / 7');
    assert.equal(await app.text('.tx-bac-guide'), '日期要写在皿底，不能写在皿盖上（皿盖可能被调换）。');
    assert.deepEqual(await app.texts('.tx-bac-btn'), ['① 翻转培养皿（露出皿底）', '② 标注日期并翻回']);

    // 阶段 1：翻转 + 标注，两个子动作，外壳只走一步
    assert.equal(await app.page.$eval('[data-action="label-dish"]', (el) => el.disabled), true, '没翻转前不能标注');
    assert.equal(await canvasAlpha(app), 0, '一开始画布上没有笔画');
    await act(app, 'turn-dish');
    assert.equal(await app.text('.tx-panel-progress'), '步骤 1 / 7', '子动作完成不推进外壳');
    await act(app, 'label-dish');
    assert.equal(await app.text('.tx-panel-progress'), '步骤 1 / 7', '阶段完成也不自动推进');
    assert.equal(await app.text('[data-tx-flow-label]'), '下一步');
    await finishStage(app);
    await progressIs(app, '步骤 2 / 7');

    // 阶段 2/3：灼烧、蘸取
    await act(app, 'light-lamp');
    await act(app, 'burn-loop');
    await act(app, 'cool-loop');
    await finishStage(app);
    await progressIs(app, '步骤 3 / 7');
    await act(app, 'open-tube');
    await act(app, 'dip');
    await finishStage(app);
    await progressIs(app, '步骤 4 / 7');

    // 阶段 4：划线后画布必须留下痕迹
    await act(app, 'open-lid');
    await act(app, 'streak-1');
    await finishStage(app);
    await progressIs(app, '步骤 5 / 7');
    assert.ok(await canvasAlpha(app) > 0, '一区划线后画布不应空白');

    // 阶段 5：二区、三区各自灼烧后再划
    await act(app, 'burn-2');
    await act(app, 'streak-2');
    await act(app, 'burn-3');
    await act(app, 'streak-3');
    await finishStage(app);
    await progressIs(app, '步骤 6 / 7');

    // 阶段 6：倒置 + 培养，菌落长出
    await act(app, 'invert');
    await act(app, 'incubate');
    await finishStage(app);
    await progressIs(app, '步骤 7 / 7');
    assert.equal(await app.page.$eval('.tx-bac-qa', (el) => el.hidden), false, '第 7 步出现问答');

    // 阶段 7：错答标红不推进，答对才进入下一题
    const blocks = '.tx-bac-block';
    assert.equal((await app.texts(blocks)).length, 3);
    await app.page.click('[data-qa-block="0"] [data-correct="0"]');
    assert.equal(await app.page.$eval('[data-qa-block="0"] [data-correct="0"]', (el) => el.classList.contains('is-wrong')), true);
    assert.equal(await app.text('.tx-panel-progress'), '步骤 7 / 7', '错答不推进');
    assert.equal(await app.page.$eval('[data-qa-block="1"]', (el) => el.hidden), true, '错答不放出下一题');

    for (let q = 0; q < 3; q++) {
      await app.page.click(`[data-qa-block="${q}"] [data-correct="1"]`);
      if (q < 2) {
        await app.page.waitForSelector(`[data-qa-block="${q + 1}"]:not([hidden])`, { timeout: 5000 });
      }
    }

    await app.page.waitForSelector('[data-tx-flow].is-visible', { timeout: 8000 });
    assert.equal(await app.text('[data-tx-flow-label]'), '完成');
    await app.click('[data-tx-flow]');
    await app.page.waitForSelector('.tx-modal-title', { timeout: 8000 });
    assert.equal(await app.text('.tx-panel-progress'), '已完成 · 共 7 个步骤');
    assert.ok(await canvasAlpha(app) > 0, '培养完成后画布上应有菌落');
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test('模型：真实时长下动作互斥，子动作未完成前外壳不推进', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    const started = Date.now();
    await act(app, 'turn-dish');
    assert.equal(
      await app.page.$eval('.tx-bac-dish', (el) => el.classList.contains('is-flipping') || el.classList.contains('is-inverted')),
      true,
      '翻转过程中应处于倒置动画态'
    );
    await act(app, 'label-dish');

    // 标注动画 400ms 后画标记，1100ms 才进入完成帧
    await app.page.waitForSelector('.tx-bac-dish.is-labeled', { timeout: 3000 });
    assert.equal(await app.text('.tx-panel-progress'), '步骤 1 / 7', '标注完毕前外壳不应推进');
    await app.page.waitForSelector('[data-tx-flow].is-visible', { timeout: 4000 });
    await app.click('[data-tx-flow]');
    await progressIs(app, '步骤 2 / 7');
    const elapsed = Date.now() - started;
    assert.ok(elapsed >= 1500 && elapsed < 4000, `第一步总时长应接近真实动画（实际 ${elapsed}ms）`);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test('模型：完成后「再做一次」把舞台与问答清空', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp(), { reducedMotion: 'reduce' });
  try {
    const plan = [
      ['turn-dish', 'label-dish'],
      ['light-lamp', 'burn-loop', 'cool-loop'],
      ['open-tube', 'dip'],
      ['open-lid', 'streak-1'],
      ['burn-2', 'streak-2', 'burn-3', 'streak-3'],
      ['invert', 'incubate']
    ];
    for (const stage of plan) {
      for (const id of stage) await act(app, id);
      await finishStage(app);
    }
    for (let q = 0; q < 3; q++) {
      await app.page.waitForSelector(`[data-qa-block="${q}"]:not([hidden])`, { timeout: 5000 });
      await app.page.click(`[data-qa-block="${q}"] [data-correct="1"]`);
    }
    await app.page.waitForSelector('[data-tx-flow].is-visible', { timeout: 8000 });
    await app.click('[data-tx-flow]');
    await app.page.waitForSelector('.tx-modal-title', { timeout: 8000 });

    await app.click('.tx-modal-actions .tx-btn--primary');
    await app.page.waitForSelector('.tx-bac-btn', { timeout: 5000 });

    assert.equal(await app.text('.tx-panel-progress'), '步骤 1 / 7');
    assert.equal(await app.text('.tx-modal-title'), null, '完成态视图应被清掉');
    assert.equal(await app.page.$eval('.tx-bac-qa', (el) => el.children.length), 0, '问答应被清空');
    assert.equal(await canvasAlpha(app), 0, '画布应回到空白');
    assert.deepEqual(
      await app.page.$eval('.tx-bac-dish', (el) => el.className),
      'tx-bac-dish',
      '培养皿的状态类名应全部复位'
    );
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test('模型：destroy 移除舞台与注入样式', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp(), { reducedMotion: 'reduce' });
  try {
    await app.page.evaluate(() => window.ExperimentModel.destroy());
    assert.equal(await app.page.$('.tx-bac'), null);
    assert.equal(await app.page.$('#tx-bac-style'), null);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});
