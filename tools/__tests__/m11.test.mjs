import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { scanSource as scanSyntax } from '../gates/m11a-syntax.mjs';
import { scanSource as scanApi } from '../gates/m11b-runtime-api.mjs';

const GATE_M11A = fileURLToPath(new URL('../gates/m11a-syntax.mjs', import.meta.url));
const FIXTURE_BAD = fileURLToPath(new URL('./fixtures/bad-optional.js', import.meta.url));
const FIXTURE_OK = fileURLToPath(new URL('./fixtures/ok-es2016.js', import.meta.url));

function runGate(gate, target) {
  try {
    const stdout = execFileSync(process.execPath, [gate, target], { encoding: 'utf8', stdio: 'pipe' });
    return { status: 0, stdout };
  } catch (error) {
    return { status: error.status, stdout: String(error.stdout || '') };
  }
}

test('AC1 可选链 `?.` 判 FAIL 并给出行列', () => {
  const issues = scanSyntax('var a = {};\nvar b = a?.c;\n', 'bad.js');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'RUNTIME_SYNTAX_TOO_NEW');
  assert.equal(issues[0].line, 2);
  assert.equal(issues[0].column, 11);
});

test('AC1 空值合并 `??` 判 FAIL', () => {
  assert.equal(scanSyntax('var a = null ?? 1;', 'bad.js').length, 1);
});

test('AC1 async 函数判 FAIL', () => {
  assert.equal(scanSyntax('async function f() {}', 'bad.js').length, 1);
});

test('AC1 对象展开判 FAIL', () => {
  assert.equal(scanSyntax('var a = { b: 1 };\nvar c = { ...a };', 'bad.js').length, 1);
});

test('AC2 纯 ES2016 语法通过', () => {
  const code = [
    'var list = [1, 2, 3];',
    'var pow = 2 ** 3;',
    'var text = `n=${pow}`;',
    'var spread = [...list];',
    'var arrow = (x) => x + 1;',
    'function rest(...args) { return args.length; }',
    'class A { constructor() { this.x = 1; } }',
  ].join('\n');
  assert.deepEqual(scanSyntax(code, 'ok.js'), []);
});

test('AC3 Object.entries 判 FAIL', () => {
  const issues = scanApi('var o = { a: 1 };\nvar pairs = Object.entries(o);', 'bad.js');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'RUNTIME_API_TOO_NEW');
  assert.match(issues[0].message, /Chromium 54/);
  assert.equal(issues[0].line, 2);
});

test('AC3 字符串补位与 Promise.allSettled 判 FAIL', () => {
  assert.equal(scanApi('var s = "1".padStart(2, "0");', 'bad.js').length, 1);
  assert.equal(scanApi('Promise.allSettled([]);', 'bad.js').length, 1);
});

test('AC3 全局标识符判 FAIL', () => {
  assert.equal(scanApi('var g = globalThis;', 'bad.js').length, 1);
  assert.equal(scanApi('new ResizeObserver(function () {});', 'bad.js').length, 1);
  assert.equal(scanApi('var h = visualViewport.height;', 'bad.js').length, 1);
});

test('AC3 .finally 判 FAIL', () => {
  assert.equal(scanApi('Promise.resolve().finally(function () {});', 'bad.js').length, 1);
});

test('AC4 字符串与注释中的 API 名不误伤', () => {
  const code = [
    '// Object.entries 仅出现在注释',
    'var note = "Object.entries 与 padStart 只是文案";',
    'var o = { entries: 1 };',
    'var v = o.entries;',
  ].join('\n');
  assert.deepEqual(scanApi(code, 'ok.js'), []);
});

test('AC5 无 .js 文件时退出码 2（ENV_NOT_READY）', () => {
  const result = runGate(GATE_M11A, '/tmp/__m11_missing_dir__');
  assert.equal(result.status, 2);
});

test('AC1 门禁对坏文件退出码 1，对好文件退出码 0', () => {
  const bad = runGate(GATE_M11A, FIXTURE_BAD);
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /RESULT=FAIL/);

  const ok = runGate(GATE_M11A, FIXTURE_OK);
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /RESULT=PASS/);
});
