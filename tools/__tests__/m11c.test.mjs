import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { scanSource } from '../gates/m11c-css.mjs';

const GATE = fileURLToPath(new URL('../gates/m11c-css.mjs', import.meta.url));
const TEMPLATE_STYLES = fileURLToPath(new URL('../../template/styles', import.meta.url));

function codes(css) {
  return scanSource(css, 'x.css').map((issue) => issue.code);
}

test('AC2 display:grid 判 FAIL', () => {
  assert.deepEqual(codes('.a { display: grid; }'), ['CSS_GRID']);
  assert.deepEqual(codes('.a { display:inline-grid; }'), ['CSS_GRID']);
});

test('AC2 flex gap 判 FAIL', () => {
  assert.deepEqual(codes('.a { gap: 8px; }'), ['CSS_FLEX_GAP']);
  assert.deepEqual(codes('.a { gap: 8px 12px; }'), ['CSS_FLEX_GAP']);
});

test('AC2 clamp/min/max 函数判 FAIL', () => {
  assert.deepEqual(codes('.a { width: clamp(1px, 2px, 3px); }'), ['CSS_CLAMP']);
  assert.deepEqual(codes('.a { width: min(1px, 2px); }'), ['CSS_CLAMP']);
  assert.deepEqual(codes('.a { width: max(1px, 2px); }'), ['CSS_CLAMP']);
});

test('AC2 其余禁用特性判 FAIL', () => {
  assert.deepEqual(codes('.a { aspect-ratio: 16 / 9; }'), ['CSS_ASPECT_RATIO']);
  assert.deepEqual(codes('.a { inset: 0; }'), ['CSS_INSET']);
  assert.deepEqual(codes('.a:focus-visible { outline: 1px; }'), ['CSS_FOCUS_VISIBLE']);
  assert.deepEqual(codes('.a { backdrop-filter: blur(1px); }'), ['CSS_BACKDROP_FILTER']);
  assert.deepEqual(codes('.a { overscroll-behavior: none; }'), ['CSS_OVERSCROLL_BEHAVIOR']);
  assert.deepEqual(codes('.a { scroll-behavior: smooth; }'), ['CSS_SCROLL_BEHAVIOR']);
  assert.deepEqual(codes('.a { position: sticky; }'), ['CSS_POSITION_STICKY']);
  assert.deepEqual(codes('.a { margin-inline-start: 8px; }'), ['CSS_LOGICAL_PROPERTY']);
  assert.deepEqual(codes('.a:is(.b) { color: red; }'), ['CSS_IS_WHERE']);
  assert.deepEqual(codes('@media (prefers-reduced-motion: reduce) { .a { transition: none; } }'), [
    'CSS_PREFERS_REDUCED_MOTION',
  ]);
});

test('AC2 注释中的禁用特性不误伤', () => {
  assert.deepEqual(codes('/* display: grid; gap: 8px; */\n.a { margin-right: 8px; }'), []);
});

test('AC2 合法 flex 布局通过', () => {
  const css = [
    '.a { display: flex; flex-direction: column; margin-right: 8px; }',
    '.b { min-width: 0; max-width: 480px; }',
    '.c { position: fixed; left: 50%; transform: translateX(-50%); }',
  ].join('\n');
  assert.deepEqual(scanSource(css, 'ok.css'), []);
});

test('AC2 行号准确', () => {
  const issues = scanSource('.a {\n  color: red;\n}\n.b {\n  display: grid;\n}', 'x.css');
  assert.equal(issues.length, 1);
  assert.equal(issues[0].line, 5);
});

test('AC2 门禁对 template/styles 通过（真实骨架）', () => {
  const stdout = execFileSync(process.execPath, [GATE, TEMPLATE_STYLES], { encoding: 'utf8' });
  assert.match(stdout, /RESULT=PASS/);
});
