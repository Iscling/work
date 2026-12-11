import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { validateContent } from '../validate.mjs';

const VALID = JSON.parse(readFileSync(new URL('./fixtures/content-valid.json', import.meta.url), 'utf8'));

/** 克隆后打补丁，避免测试间互相污染 */
function patch(mutator) {
  const copy = JSON.parse(JSON.stringify(VALID));
  mutator(copy);
  return copy;
}

const fields = (issues) => issues.map((item) => item.field);

test('AC1 合法内容包无 issue', () => {
  assert.deepEqual(validateContent(VALID), []);
});

test('AC2 tasks 为空被拦下，字段指向 tasks', () => {
  const issues = validateContent(patch((c) => { c.tasks = []; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'CONTENT_SCHEMA_VIOLATION');
  assert.equal(issues[0].field, '(root).tasks');
});

test('AC3 step.id 跨任务重名被拦下，指向第二处', () => {
  const issues = validateContent(patch((c) => { c.tasks[1].steps[0].id = 'drop-water'; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].code, 'CONTENT_RULE_VIOLATION');
  assert.equal(issues[0].field, 'tasks[1].steps[0].id');
  assert.match(issues[0].message, /drop-water/);
});

test('AC4 resetMode 非法值被拦下，字段路径为 config.resetMode', () => {
  const issues = validateContent(patch((c) => { c.config.resetMode = 'always'; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, '(root).config.resetMode');
  assert.match(issues[0].fix, /experiment \/ step \/ none/);
});

test('AC5 multiStep 与 steps.length 不符被拦下', () => {
  const issues = validateContent(patch((c) => { c.tasks[0].steps = [c.tasks[0].steps[0]]; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, 'tasks[0].steps');
  assert.match(issues[0].message, /至少 2 步/);
});

test('single 模式允许只有一个任务的单步资源', () => {
  const issues = validateContent(
    patch((c) => {
      c.config.taskHierarchyMode = 'single';
      c.tasks = [c.tasks[0]];
      c.tasks[0].steps = [c.tasks[0].steps[0]];
    })
  );
  assert.deepEqual(issues, []);
});

test('single 模式却给了 2 个任务被拦下', () => {
  const issues = validateContent(patch((c) => { c.config.taskHierarchyMode = 'single'; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, 'config.taskHierarchyMode');
  assert.match(issues[0].message, /只能有 1 个任务，当前 2 个/);
});

test('缺必填字段给出完整字段路径', () => {
  const issues = validateContent(patch((c) => { delete c.tasks[0].steps[1].name; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, '(root).tasks[0].steps[1].name');
  assert.equal(issues[0].message, '缺少必填字段');
});

test('未知字段被拦下（防止拼写错误静默通过）', () => {
  const issues = validateContent(patch((c) => { c.config.resetmode = 'step'; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, '(root).config.resetmode');
  assert.equal(issues[0].message, '未知字段');
});

test('id 不符合小写连字符规则被拦下', () => {
  const issues = validateContent(patch((c) => { c.tasks[0].id = 'Place_Slide'; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, '(root).tasks[0].id');
});

test('schemaVersion 主版本不符被拦下', () => {
  const issues = validateContent(patch((c) => { c.schemaVersion = '2.0'; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, '(root).schemaVersion');
});

test('completion.image 缺 imageAlt 被拦下', () => {
  const issues = validateContent(patch((c) => { c.completion.image = 'assets/done.png'; }));
  assert.deepEqual(fields(issues), ['completion.imageAlt']);
});

test('profile 不存在被拦下（学段学科组合无规范）', () => {
  const issues = validateContent(patch((c) => { c.meta.stage = 'senior'; }));
  assert.deepEqual(fields(issues), ['meta.stage / meta.subject']);
});

test('结论少于 2 条被拦下', () => {
  const issues = validateContent(patch((c) => { c.completion.conclusions = ['只有一条']; }));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].field, '(root).completion.conclusions');
});

test('结构错误时不继续跑语义检查（避免噪音）', () => {
  const issues = validateContent(patch((c) => {
    c.tasks = [];
    c.config.resetMode = 'always';
  }));
  // tasks 为空 + resetMode 非法 → 两条结构错误，语义层不介入
  assert.equal(issues.length, 2);
  for (const item of issues) assert.equal(item.code, 'CONTENT_SCHEMA_VIOLATION');
});

// ---- CLI 层：退出码与 RESULT 行 ----

const CLI = new URL('../validate.mjs', import.meta.url).pathname;

function makeResourceDir(content) {
  const dir = mkdtempSync(join(tmpdir(), 'tx-content-'));
  if (content) writeFileSync(join(dir, 'content.json'), JSON.stringify(content));
  return dir;
}

function runCli(dir) {
  return spawnSync(process.execPath, [CLI, dir], { encoding: 'utf8' });
}

test('CLI · 合法内容但教学规范缺失 → 退出码 0 + PENDING_REVIEW', () => {
  const result = runCli(makeResourceDir(VALID));
  assert.equal(result.status, 0);
  assert.match(result.stdout, /RESULT=PENDING_REVIEW/);
});

test('CLI · 教学规范已提供 → RESULT=PASS', () => {
  const result = runCli(makeResourceDir(patch((c) => { c.meta.teachingSpec = '初中生物教学规范 v1'; })));
  assert.equal(result.status, 0);
  assert.match(result.stdout, /RESULT=PASS/);
});

test('CLI · 非法内容 → 退出码 1 + 打印字段路径与修复建议', () => {
  const result = runCli(makeResourceDir(patch((c) => { c.config.resetMode = 'always'; })));
  assert.equal(result.status, 1);
  assert.match(result.stdout, /config\.resetMode/);
  assert.match(result.stdout, /修复：/);
  assert.match(result.stdout, /RESULT=FAIL/);
});

test('CLI · content.json 缺失 → 退出码 2（ENV_NOT_READY）', () => {
  const result = runCli(makeResourceDir(null));
  assert.equal(result.status, 2);
  assert.match(result.stderr, /ENV_NOT_READY/);
});
