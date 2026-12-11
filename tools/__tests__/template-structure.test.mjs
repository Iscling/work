import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const HTML = readFileSync(new URL('../../template/index.html', import.meta.url), 'utf8');
const TOKENS = readFileSync(new URL('../../template/styles/tokens.css', import.meta.url), 'utf8');

test('AC5 外壳 data-tx-* 挂载点齐备', () => {
  const zones = [
    'data-tx-app',
    'data-tx-nav',
    'data-tx-task-panel',
    'data-tx-panel-toggle',
    'data-tx-stage',
    'data-tx-context',
    'data-tx-flow',
    'data-tx-toast',
    'data-tx-modal',
    'data-tx-guide-hand'
  ];
  for (const zone of zones) {
    assert.ok(HTML.includes(zone), `缺少 ${zone}`);
  }
});

test('AC5 viewport 锁定：禁缩放 / 禁电话识别', () => {
  assert.match(HTML, /name="viewport"[^>]*user-scalable=no/);
  assert.match(HTML, /name="viewport"[^>]*maximum-scale=1/);
  assert.match(HTML, /name="format-detection"[^>]*telephone=no/);
});

test('AC5 脚本顺序：tx-state -> tx-core -> tx-model-api -> tx-render -> model -> boot', () => {
  const order = ['tx-state.js', 'tx-core.js', 'tx-model-api.js', 'tx-render.js', '/* __MODEL__ */', 'TX.boot'];
  let cursor = -1;
  for (const name of order) {
    const index = HTML.indexOf(name);
    assert.ok(index > -1, `缺少 ${name}`);
    assert.ok(index > cursor, `${name} 顺序错误`);
    cursor = index;
  }
});

test('AC5 不使用 ES module 脚本（file:// 下被 CORS 拦）', () => {
  assert.ok(!HTML.includes('type="module"'));
});

test('AC5 样式表按 tokens -> base -> components 顺序加载', () => {
  const tokens = HTML.indexOf('tokens.css');
  const base = HTML.indexOf('base.css');
  const components = HTML.indexOf('components.css');
  assert.ok(tokens < base && base < components);
});

test('AC1 token 覆盖颜色 / 字号 / 间距 / 圆角 / 时长 / 层级', () => {
  const required = [
    '--system-blue',
    '--system-green',
    '--color-danger',
    '--font-sans',
    '--text-md',
    '--leading-normal',
    '--radius-outer',
    '--duration-base',
    '--z-toast',
    '--nav-top-inset',
    '--nav-height',
    '--task-panel-width',
    '--task-panel-rail',
    '--task-content-width',
    '--task-column-gap',
    '--task-primary-button-width',
    '--task-reset-button-width',
    '--touch-min'
  ];
  for (const token of required) {
    assert.ok(TOKENS.includes(`${token}:`), `缺少 token ${token}`);
  }
});

test('AC1 字体栈为系统默认，不含随包字体', () => {
  assert.match(TOKENS, /--font-sans:[^;]*-apple-system/);
  assert.ok(!/HYZhengYuan|@font-face/i.test(TOKENS), '不得使用随包字体');
});
