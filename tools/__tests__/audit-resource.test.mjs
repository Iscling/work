import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditHtml, main, summarize } from '../audit-resource.mjs';

const codes = (issues) => issues.map((item) => item.code);

test('干净资源：无 issue', () => {
  const html = '<!DOCTYPE html><html><head><style>.a{display:flex}</style></head>'
    + '<body><script>var a = 1;</script></body></html>';
  assert.deepEqual(auditHtml(html).issues, []);
});

test('CSS 与运行时 API 都能识别，且行号落在整份 HTML 上', () => {
  const html = [
    '<!DOCTYPE html>',          // 1
    '<html>',                    // 2
    '<head>',                    // 3
    '<style>',                   // 4
    '.grid { display: grid; }',  // 5
    '</style>',                  // 6
    '</head>',                   // 7
    '<body>',                    // 8
    '<script>',                  // 9
    'var a = 1;',                // 10
    'new ResizeObserver(function () {});', // 11
    '</script>',                 // 12
    '</body>',                   // 13
    '</html>',
  ].join('\n');

  const { issues, blocks } = auditHtml(html);
  assert.deepEqual(blocks, { styles: 1, scripts: 1 });
  assert.deepEqual(codes(issues).sort(), ['CSS_GRID', 'RUNTIME_API_TOO_NEW']);

  const grid = issues.find((item) => item.code === 'CSS_GRID');
  const observer = issues.find((item) => item.code === 'RUNTIME_API_TOO_NEW');
  assert.equal(grid.line, 5);
  assert.equal(observer.line, 11);
});

test('summarize 按出现次数降序，sample 取首条', () => {
  const html = '<style>.a{display:grid}\n.b{display:grid}\n.c{inset:0}</style>';
  const rows = summarize(auditHtml(html).issues);
  assert.deepEqual(rows.map((row) => [row.code, row.count]), [['CSS_GRID', 2], ['CSS_INSET', 1]]);
  assert.equal(rows[0].sample.line, 1);
});

test('文件不存在时 main 返回 2', () => {
  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(main(['/definitely/not/here.html']), 2);
    assert.equal(main([]), 2);
  } finally {
    console.error = original;
  }
});
