import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const STATE_SRC = readFileSync(new URL('../../template/runtime/tx-state.js', import.meta.url), 'utf8');
const CORE_SRC = readFileSync(new URL('../../template/runtime/tx-core.js', import.meta.url), 'utf8');

function createSandbox() {
  const sandbox = {};
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  return sandbox;
}

function loadTx() {
  const sandbox = createSandbox();
  vm.runInContext(STATE_SRC, sandbox);
  return sandbox.TX;
}

test('AC3 初始阶段为 idle', () => {
  const TX = loadTx();
  assert.equal(TX.createStore().get().phase, 'idle');
});

test('AC3 合法迁移 idle -> entering -> active', () => {
  const store = loadTx().createStore();
  store.transition('entering');
  assert.equal(store.get().phase, 'entering');
  store.transition('active');
  assert.equal(store.get().phase, 'active');
});

test('AC3 非法迁移抛 RUNTIME_INVALID_TRANSITION', () => {
  const store = loadTx().createStore();
  assert.throws(
    () => store.transition('completed'),
    (error) => error.code === 'RUNTIME_INVALID_TRANSITION'
  );
  assert.equal(store.get().phase, 'idle');
});

test('AC3 同阶段切换步骤合法（active -> active）', () => {
  const store = loadTx().createStore();
  store.transition('entering');
  store.transition('active');
  store.transition('active');
  assert.equal(store.get().phase, 'active');
});

test('AC4 setState 浅合并并只通知一次', () => {
  const store = loadTx().createStore();
  let calls = 0;
  let changed = null;
  store.subscribe((state, prev, changedKeys) => {
    calls += 1;
    changed = changedKeys;
  });

  store.setState({ stepIndex: 2, collapsed: true });
  assert.equal(calls, 1);
  assert.deepEqual(Array.from(changed), ['stepIndex', 'collapsed']);
  assert.equal(store.get().stepIndex, 2);
  assert.equal(store.get().collapsed, true);
});

test('AC4 相同值不触发通知', () => {
  const store = loadTx().createStore();
  let calls = 0;
  store.subscribe(() => {
    calls += 1;
  });
  store.setState({ stepIndex: 0 });
  assert.equal(calls, 0);
});

test('AC4 退订后不再通知', () => {
  const store = loadTx().createStore();
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls += 1;
  });
  store.setState({ stepIndex: 1 });
  unsubscribe();
  store.setState({ stepIndex: 2 });
  assert.equal(calls, 1);
});

test('AC3 reset 归零并进入 reset 阶段', () => {
  const store = loadTx().createStore();
  store.transition('entering');
  store.transition('active');
  store.setState({ taskIndex: 2, stepIndex: 3, collapsed: true, stepDone: true, dirty: true, completedTasks: { t1: true } });

  store.reset();
  const state = store.get();
  assert.equal(state.phase, 'reset');
  assert.equal(state.taskIndex, 0);
  assert.equal(state.stepIndex, 0);
  assert.equal(state.collapsed, false);
  assert.equal(state.stepDone, false);
  assert.equal(state.dirty, false);
  assert.equal(Object.keys(state.completedTasks).length, 0);
});

test('AC3 实验中途重做：active -> reset -> entering -> active', () => {
  const store = loadTx().createStore();
  store.transition('entering');
  store.transition('active');
  store.transition('reset');
  store.transition('entering');
  store.transition('active');
  assert.equal(store.get().phase, 'active');
});

test('AC3 reset 后必须先进 entering 才能 active', () => {
  const store = loadTx().createStore();
  store.transition('entering');
  store.transition('active');
  store.reset();
  assert.throws(() => store.transition('active'), /非法阶段迁移/);
  store.transition('entering');
  store.transition('active');
  assert.equal(store.get().phase, 'active');
});

test('AC5 tx-core 未加载 tx-state 时启动即报错', () => {
  const sandbox = createSandbox();
  assert.throws(() => vm.runInContext(CORE_SRC, sandbox), /tx-state\.js 必须先于 tx-core\.js 加载/);
});

test('AC5 tx-core 暴露 TX API 且优先级正确', () => {
  const sandbox = createSandbox();
  vm.runInContext(STATE_SRC, sandbox);
  vm.runInContext(CORE_SRC, sandbox);

  const TX = sandbox.TX;
  assert.equal(typeof TX.getState, 'function');
  assert.equal(typeof TX.setState, 'function');
  assert.equal(typeof TX.transition, 'function');
  assert.equal(TX.content, null);
  assert.equal(TX.getState().phase, 'idle');
});

test('AC5 prefersReducedMotion 走 matchMedia（Chromium 53 可用）', () => {
  const sandbox = createSandbox();
  sandbox.matchMedia = () => ({ matches: true });
  vm.runInContext(STATE_SRC, sandbox);
  vm.runInContext(CORE_SRC, sandbox);
  assert.equal(sandbox.TX.prefersReducedMotion(), true);
});
