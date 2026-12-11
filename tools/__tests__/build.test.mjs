import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parse } from 'acorn';
import { BuildError, buildResource, serializeContent } from '../build.mjs';
import { assertStructure } from '../gates/m1-structure.mjs';

const VALID = JSON.parse(readFileSync(new URL('./fixtures/content-valid.json', import.meta.url), 'utf8'));

function makeResource(content, { withAsset = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'tx-build-'));
  writeFileSync(join(dir, 'content.json'), JSON.stringify(content));
  if (withAsset) {
    mkdirSync(join(dir, 'assets'), { recursive: true });
    writeFileSync(join(dir, 'assets', 'pixel.png'), 'png');
  }
  return dir;
}

function build(content, options) {
  const resourceDir = makeResource(content, options);
  const outDir = join(dirname2(resourceDir), 'out-' + Date.now() + Math.random().toString(16).slice(2));
  const result = buildResource({ resourceDir, outDir });
  return { ...result, html: readFileSync(result.htmlPath, 'utf8'), outDir };
}

function dirname2(path) {
  return path.slice(0, path.lastIndexOf('/'));
}

const scriptBodies = (html) => Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g)).map((m) => m[1]);

test('serializeContent 把 < 与 U+2028 全部转义', () => {
  const text = serializeContent({ hint: '</script><b>', note: 'a\u2028b' });
  assert.ok(!text.includes('<'));
  assert.ok(text.includes('\\u003c/script'));
  assert.ok(text.includes('\\u2028'));
});

test('构建成功：产物自包含，M1 零 issue', () => {
  const { html, outDir } = build(VALID);
  assert.ok(!/<script[^>]+\bsrc=/i.test(html));
  assert.ok(!/<link[^>]+rel="stylesheet"/i.test(html));
  assert.ok(html.includes('window.__CONTENT__ = {'));
  assert.deepEqual(assertStructure(html, { baseDir: outDir }), []);
});

test('模板素材（引导小手）随构建复制到 assets/', () => {
  const { outDir } = build(VALID);
  assert.equal(existsSync(join(outDir, 'assets', 'guide-hand.png')), true);
});

test('构建确定性：两次构建字节完全一致', () => {
  const first = build(VALID);
  const second = build(VALID);
  assert.equal(first.html, second.html);
});

test('题干含 </script> 时不截断脚本，且所有内联脚本仍可解析', () => {
  const risky = JSON.parse(JSON.stringify(VALID));
  risky.tasks[0].steps[0].hint = '先点这里</script><script>alert(1)</script>';
  const { html } = build(risky);

  assert.ok(!html.includes('</script><script>alert(1)'), '原始 </script> 不应出现在产物里');
  assert.ok(html.includes('\\u003c/script'), '应转义为 \\u003c/script');

  const bodies = scriptBodies(html);
  // 内容 + 4 个运行时 + 模型 + 启动，共 7 段内联脚本
  assert.equal(bodies.length, 7);
  for (const body of bodies) {
    assert.doesNotThrow(() => parse(body, { ecmaVersion: 2016, sourceType: 'script' }));
  }
});

test('内容校验不过时构建失败，且不产出文件', () => {
  const broken = JSON.parse(JSON.stringify(VALID));
  broken.config.resetMode = 'always';
  const resourceDir = makeResource(broken);
  const outDir = join(tmpdir(), 'tx-should-not-exist-' + Date.now());

  assert.throws(
    () => buildResource({ resourceDir, outDir }),
    (error) => error instanceof BuildError && error.issues.some((item) => item.field.includes('resetMode'))
  );
  assert.equal(existsSync(join(outDir, 'index.html')), false);
});

test('素材被复制到产物目录', () => {
  const { outDir } = build(VALID, { withAsset: true });
  assert.equal(existsSync(join(outDir, 'assets', 'pixel.png')), true);
});

// ---- M1 反向用例：拿模板原样当交付物 ----

const TEMPLATE_HTML = readFileSync(new URL('../../template/index.html', import.meta.url), 'utf8');
const fields = (issues) => issues.map((item) => item.field);

test('M1 · 模板原样交付被拦下（未内联脚本与样式）', () => {
  const issues = assertStructure(TEMPLATE_HTML, { baseDir: tmpdir() });
  assert.ok(fields(issues).includes('script[src]'));
  assert.ok(fields(issues).includes('link[stylesheet]'));
  assert.ok(fields(issues).includes('__CONTENT__'));
});

test('M1 · 外链资源被拦下', () => {
  const html = TEMPLATE_HTML.replace('<title>', '<script src="https://cdn.example.com/x.js"></script>\n<title>');
  const issues = assertStructure(html, { baseDir: tmpdir() });
  assert.ok(fields(issues).includes('外部资源'));
});

test('M1 · ES Module 脚本被拦下', () => {
  const html = TEMPLATE_HTML.replace('<script>', '<script type="module">');
  const issues = assertStructure(html, { baseDir: tmpdir() });
  assert.ok(fields(issues).includes('script[type=module]'));
});

test('M1 · 缺四区节点被拦下', () => {
  const html = TEMPLATE_HTML.replace('data-tx-stage', 'data-x-stage');
  const issues = assertStructure(html, { baseDir: tmpdir() });
  assert.ok(fields(issues).includes('data-tx-stage'));
});

test('M1 · 引用不存在的本地素材被拦下', () => {
  const html = TEMPLATE_HTML.replace('<body>', '<body><img src="assets/ghost.png">');
  const issues = assertStructure(html, { baseDir: tmpdir() });
  assert.ok(fields(issues).includes('素材 assets/ghost.png'));
});

test('M1 · 缺 title 与 viewport 被拦下', () => {
  const html = TEMPLATE_HTML.replace(/<title>[\s\S]*?<\/title>/, '<title> </title>')
    .replace(/<meta name="viewport"[^>]*>/, '');
  const issues = assertStructure(html, { baseDir: tmpdir() });
  assert.ok(fields(issues).includes('title'));
  assert.ok(fields(issues).includes('meta[viewport]'));
});
