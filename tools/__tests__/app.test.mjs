import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildResource } from '../build.mjs';

const VALID = JSON.parse(readFileSync(new URL('./fixtures/content-valid.json', import.meta.url), 'utf8'));

async function harness() {
  try {
    return await import('../harness/app.mjs');
  } catch {
    return null;
  }
}

function builtApp(content = VALID) {
  const resourceDir = mkdtempSync(join(tmpdir(), 'tx-app-'));
  writeFileSync(join(resourceDir, 'content.json'), JSON.stringify(content));
  const outDir = mkdtempSync(join(tmpdir(), 'tx-app-dist-'));
  return buildResource({ resourceDir, outDir }).htmlPath;
}

const ACTION = '[data-target="action"]';
const FLOW = '[data-tx-flow]';

/** 完成当前步骤：点模型动作，再点外壳「下一步 / 完成」 */
async function finishStep(app) {
  await app.click(ACTION);
  await app.click(FLOW);
}

test('启动即渲染：导航、任务面板、舞台按钮都来自内容包', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    assert.equal(await app.text('.tx-nav-title'), '细胞吸水与失水');
    assert.equal(await app.text('.tx-panel-progress'), '任务 1 / 2');
    assert.equal(await app.text('.tx-panel-title'), '制作装片');
    assert.equal(await app.text('.tx-panel-desc'), '在载玻片上放置洋葱鳞片叶表皮。');
    assert.deepEqual(await app.texts('.tx-card-name'), ['制作装片', '观察变化']);
    assert.deepEqual(await app.texts('.tx-substep-name'), ['滴水', '盖片']);
    assert.equal(await app.text('.tx-card.is-active .tx-card-name'), '制作装片');
    assert.equal(await app.text('.tx-substep.is-current .tx-substep-name'), '滴水');
    assert.equal(await app.text(ACTION), '滴水');
    assert.equal((await app.state()).phase, 'active');
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test('点舞台按钮完成步骤：出现「下一步」，点击后才推进', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    await app.click(ACTION);

    let state = await app.state();
    assert.equal(state.phase, 'active');
    assert.equal(state.stepIndex, 0, '动作完成不自动推进');
    assert.equal(state.stepDone, true);
    assert.equal(await app.text('[data-tx-flow-label]'), '下一步');

    await app.click(FLOW);
    state = await app.state();
    assert.equal(state.stepIndex, 1);
    assert.equal(state.stepDone, false);
    assert.equal(await app.text('.tx-panel-progress'), '任务 1 / 2');
    assert.equal(await app.text('.tx-substep.is-current .tx-substep-name'), '盖片');
    assert.deepEqual(await app.texts('.tx-substep.is-done .tx-substep-name'), ['滴水']);
    assert.equal(await app.text(ACTION), '盖片');
  } finally {
    await app.close();
  }
});

test('跨任务推进时面板整体换任务', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    await finishStep(app);
    await finishStep(app);

    const state = await app.state();
    assert.equal(state.taskIndex, 1);
    assert.equal(state.stepIndex, 0);
    assert.equal(await app.text('.tx-panel-title'), '观察变化');
    assert.equal(await app.text('.tx-panel-progress'), '任务 2 / 2');
    assert.deepEqual(await app.texts('.tx-substep-name'), ['加蔗糖', '对比']);
    assert.equal(await app.text(ACTION), '加蔗糖');
  } finally {
    await app.close();
  }
});

test('走完全流程进入完成态，展示结论与两个按钮', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    for (let i = 0; i < 4; i++) await finishStep(app);

    assert.equal((await app.state()).phase, 'completed');
    assert.equal(await app.text('.tx-panel-progress'), '已完成 · 共 2 个任务');
    assert.equal(await app.text('.tx-modal-title'), '实验完成');
    assert.deepEqual(await app.texts('.tx-summary-item'), ['清水中的细胞吸水', '蔗糖溶液中的细胞失水']);
    assert.deepEqual(await app.texts('.tx-modal-actions .tx-btn'), ['再做一次', '返回']);
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test('完成后「再做一次」回到第一步，状态被重置', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    for (let i = 0; i < 4; i++) await finishStep(app);
    await app.click('.tx-modal-actions .tx-btn--primary');

    const state = await app.state();
    assert.equal(state.phase, 'active');
    assert.equal(state.taskIndex, 0);
    assert.equal(state.stepIndex, 0);
    assert.equal(state.stepDone, false);
    assert.equal(state.dirty, false);
    assert.deepEqual(state.completedTasks, {});
    assert.equal(await app.text('.tx-panel-progress'), '任务 1 / 2');
    assert.equal(await app.text('.tx-panel-title'), '制作装片');
    assert.equal(await app.text(ACTION), '滴水');
    assert.equal(await app.text('.tx-modal-title'), null, '完成态视图应被清掉');
  } finally {
    await app.close();
  }
});

test('完成弹窗按 Esc 关闭，焦点回到流程按钮', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    for (let i = 0; i < 4; i++) await finishStep(app);
    await app.page.keyboard.press('Escape');

    assert.equal(await app.text('.tx-modal-title'), null);
    assert.equal((await app.state()).phase, 'completed');
    assert.equal(await app.page.evaluate(() => document.activeElement === document.querySelector('[data-tx-flow]')), true);
  } finally {
    await app.close();
  }
});

test('重做实验：无变化时禁用，操作后弹确认，取消保留进度', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    assert.equal(await app.page.evaluate(() => document.querySelector('.tx-reset-experiment').disabled), true);

    await app.click(ACTION);
    assert.equal(await app.page.evaluate(() => document.querySelector('.tx-reset-experiment').disabled), false);

    await app.click('.tx-reset-experiment');
    assert.equal(await app.text('.tx-modal-title'), '重新开始实验？');
    assert.equal(await app.text('.tx-modal-desc'), '当前实验进度和操作结果将被清除。');
    assert.deepEqual(await app.texts('.tx-modal-actions .tx-btn'), ['取消', '重做实验']);

    await app.click('.tx-modal-actions .tx-btn--ghost');
    assert.equal(await app.text('.tx-modal-title'), null);
    assert.equal((await app.state()).stepDone, true);

    await app.click('.tx-reset-experiment');
    await app.click('.tx-modal-actions .tx-btn--danger');
    const state = await app.state();
    assert.equal(state.stepIndex, 0);
    assert.equal(state.stepDone, false);
    assert.equal(state.dirty, false);
    assert.equal(await app.text(ACTION), '滴水');
  } finally {
    await app.close();
  }
});

test('收起面板后显示当前步骤上下文浮层', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    assert.equal(await app.page.evaluate(() => getComputedStyle(document.querySelector('[data-tx-context]')).display), 'none');

    await app.click('[data-tx-panel-toggle]');
    assert.equal(await app.page.evaluate(() => document.querySelector('[data-tx-app]').classList.contains('is-panel-collapsed')), true);
    assert.equal(await app.page.evaluate(() => getComputedStyle(document.querySelector('[data-tx-context]')).display), 'block');
    assert.equal(await app.text('.tx-context-chip-name'), '滴水');

    await app.click('[data-tx-panel-toggle]');
    assert.equal(await app.page.evaluate(() => getComputedStyle(document.querySelector('[data-tx-context]')).display), 'none');
  } finally {
    await app.close();
  }
});

test('toast 单条互斥，提示不打断反馈', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    await app.page.evaluate(() => window.TX.toast('第一条'));
    await app.page.evaluate(() => window.TX.toast('第二条'));
    assert.equal((await app.texts('.tx-toast')).length, 1);
    assert.equal(await app.text('.tx-toast'), '第二条');

    await app.page.evaluate(() => window.TX.toast('低优先级提示', 'hint', 'hint'));
    assert.equal(await app.text('.tx-toast'), '第二条', '提示不得打断反馈');
  } finally {
    await app.close();
  }
});

test('single 模式只用步骤卡片，不渲染任务层', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const content = JSON.parse(JSON.stringify(VALID));
  content.config.taskHierarchyMode = 'single';
  content.tasks = [content.tasks[0]];
  const app = await mod.openApp(builtApp(content));
  try {
    assert.equal(await app.text('.tx-panel-progress'), '步骤 1 / 2');
    assert.equal(await app.text('.tx-panel-title'), null, '单模式下不显示任务名');
    assert.deepEqual(await app.texts('.tx-card-name'), ['滴水', '盖片']);
    assert.equal(await app.text('.tx-card.is-active .tx-card-name'), '滴水');
  } finally {
    await app.close();
  }
});

test('模型契约缺失时启动失败并记录原因，不静默白屏', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    const reason = await app.page.evaluate(() => window.TX.assertModel({ mount: function () {} }));
    assert.equal(reason, '模型缺少方法 enterStep()');
    assert.equal(await app.page.evaluate(() => window.TX.assertModel(null)), '未找到 window.ExperimentModel');
    assert.equal(await app.page.evaluate(() => window.TX.assertModel(window.ExperimentModel)), null);
  } finally {
    await app.close();
  }
});

test('真实资源（单任务 7 步）：导航只报步骤进度，面板不重复任务名', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const resourceDir = new URL('../../resources/bacteria-colony/', import.meta.url).pathname;
  const outDir = mkdtempSync(join(tmpdir(), 'tx-real-dist-'));
  const app = await mod.openApp(buildResource({ resourceDir, outDir }).htmlPath);
  try {
    assert.equal(await app.text('.tx-nav-title'), '培养并观察细菌菌落');
    assert.equal(await app.text('.tx-panel-progress'), '步骤 1 / 7');
    assert.equal(await app.text('.tx-panel-title'), null, '单模式下不显示任务名');
    assert.equal(await app.text('.tx-panel-desc'), '按无菌操作规范完成平板划线接种，37℃ 倒置培养 24 小时后观察菌落分布。');
    assert.equal((await app.texts('.tx-card-name')).length, 7);
    // 步骤流程与完成态由 model-bacteria.test.mjs 覆盖，这里只验证外壳对单任务内容包的处理
    assert.deepEqual(app.errors, []);
  } finally {
    await app.close();
  }
});

test('引导与目标高亮作用于舞台内元素', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  try {
    const info = await app.page.evaluate(() => ({
      targeted: document.querySelectorAll('[data-target].is-target').length,
      guided: document.querySelectorAll('[data-target].is-guided').length,
      total: document.querySelectorAll('[data-target]').length
    }));
    assert.deepEqual(info, { targeted: 1, guided: 1, total: 1 });
  } finally {
    await app.close();
  }
});

test('小手引导：空闲 5 秒出现，指尖对准目标，操作打断后可重播，完整演示只一次', async (t) => {
  const mod = await harness();
  if (!mod) return t.skip('Playwright 不可用');
  const app = await mod.openApp(builtApp());
  const visible = () => app.page.evaluate(() => document.querySelector('.tx-guide-hand').classList.contains('is-visible'));
  try {
    await app.page.waitForTimeout(4500);
    assert.equal(await visible(), false, '5 秒内不应出现');

    await app.page.waitForSelector('.tx-guide-hand.is-visible', { timeout: 3000 });
    assert.equal(await app.page.evaluate(() => document.querySelector('.tx-guide-hand').getBoundingClientRect().width), 96, '小手固定 96px');

    const delta = await app.page.evaluate(() => {
      const hand = document.querySelector('.tx-guide-hand').getBoundingClientRect();
      const target = document.querySelector('[data-target="action"]').getBoundingClientRect();
      return {
        dx: Math.abs(hand.left + 37 - (target.left + target.width / 2)),
        dy: Math.abs(hand.top + 31 - (target.top + target.height / 2))
      };
    });
    // 点击动画峰值位移 3px，容差取 4px
    assert.ok(delta.dx <= 4 && delta.dy <= 4, `指尖未对准目标中心：${JSON.stringify(delta)}`);

    // 演示中被用户操作打断：立即消失，且不计入已演示
    await app.page.mouse.move(12, 12);
    await app.page.mouse.move(24, 24);
    assert.equal(await visible(), false, '操作应立即取消演示');

    await app.page.waitForSelector('.tx-guide-hand.is-visible', { timeout: 7000 });
    await app.page.waitForTimeout(2500);
    assert.equal(await visible(), false, '完整演示 3 次后消失');

    await app.page.waitForTimeout(5500);
    assert.equal(await visible(), false, '同一目标只完整演示一次');
  } finally {
    await app.close();
  }
});
