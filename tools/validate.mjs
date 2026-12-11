/**
 * 内容包校验器（构建前置门）
 *
 * 用法：node tools/validate.mjs <资源目录>
 * 退出码：0 PASS / 1 FAIL / 2 ENV_NOT_READY
 *
 * 分两层：
 *   1. 结构层——JSON Schema 子集（schema.json）
 *   2. 语义层——id 唯一、multiStep 条件、image/alt 成对、profile 存在
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateSchema } from './lib/schema-lib.mjs';

export const RULE_ID = 'CONTENT';

const SCHEMA_URL = new URL('./lib/schema.json', import.meta.url);
const PROFILES_DIR = new URL('../profiles/', import.meta.url);

/**
 * @param {object} content 已解析的内容包
 * @param {{profilesDir?: URL}} [options]
 * @returns {Array<object>}
 */
export function validateContent(content, options = {}) {
  const profilesDir = options.profilesDir || PROFILES_DIR;
  const schema = JSON.parse(readFileSync(SCHEMA_URL, 'utf8'));

  const issues = validateSchema(schema, content);
  if (issues.length > 0) return issues;

  return checkSemantics(content, profilesDir);
}

function checkSemantics(content, profilesDir) {
  const issues = [];

  // S1 · id 全局唯一（任务与步骤共用一个命名空间）
  const seen = new Map();
  content.tasks.forEach((task, taskIndex) => {
    registerId(task.id, `tasks[${taskIndex}].id`, seen, issues);
    task.steps.forEach((step, stepIndex) => {
      registerId(step.id, `tasks[${taskIndex}].steps[${stepIndex}].id`, seen, issues);
    });
  });

  // S2 · multiStep 要求每个任务至少 2 步（规范 §4.4）
  if (content.config.taskHierarchyMode === 'multiStep') {
    content.tasks.forEach((task, taskIndex) => {
      if (task.steps.length < 2) {
        issues.push(
          issue(
            `tasks[${taskIndex}].steps`,
            `taskHierarchyMode=multiStep 时每个任务至少 2 步，当前 ${task.steps.length} 步`,
            '补步骤，或把 config.taskHierarchyMode 改为 single'
          )
        );
      }
    });
  }

  // S3 · 图片必须成对给 alt
  if (content.completion.image && !content.completion.imageAlt) {
    issues.push(
      issue('completion.imageAlt', '有 image 但缺少 imageAlt', '补一句可朗读的图片描述（无障碍与盲听验收要求）')
    );
  }

  // S4 · profile 必须存在（防生物资源误放物理 profile）
  const profileName = `${content.meta.stage}-${content.meta.subject}`;
  if (!existsSync(new URL(`${profileName}/profile.json`, profilesDir))) {
    issues.push(
      issue('meta.stage / meta.subject', `找不到学科规范 profile：${profileName}`, `新建 profiles/${profileName}/profile.json`)
    );
  }

  // S5 · single 只允许 1 个任务（导航会隐去任务层，2 个任务就丢了层级信息）
  if (content.config.taskHierarchyMode === 'single' && content.tasks.length !== 1) {
    issues.push(
      issue(
        'config.taskHierarchyMode',
        `taskHierarchyMode=single 时只能有 1 个任务，当前 ${content.tasks.length} 个`,
        '把步骤合并到一个任务，或改为 multiStep'
      )
    );
  }

  return issues;
}

function registerId(id, field, seen, issues) {
  if (seen.has(id)) {
    issues.push(
      issue(field, `id "${id}" 重复（首次出现在 ${seen.get(id)}）`, '改成全局唯一 id；跨任务的步骤也不许重名')
    );
    return;
  }
  seen.set(id, field);
}

function issue(field, message, fix) {
  return { code: 'CONTENT_RULE_VIOLATION', ruleId: RULE_ID, field, message, fix };
}

export function main(args) {
  const resourceDir = args[0];
  if (!resourceDir) {
    console.error('[CONTENT] 用法：node tools/validate.mjs <资源目录>');
    return 2;
  }

  const contentPath = join(resourceDir, 'content.json');
  if (!existsSync(contentPath)) {
    console.error(`[CONTENT] 找不到 ${contentPath}（ENV_NOT_READY）`);
    return 2;
  }

  let content;
  try {
    content = JSON.parse(readFileSync(contentPath, 'utf8'));
  } catch (error) {
    console.error(`[CONTENT] content.json 不是合法 JSON：${error.message}`);
    return 1;
  }

  const issues = validateContent(content);
  console.log(`[CONTENT] 内容包校验：${contentPath}`);
  for (const item of issues) {
    console.log(`  ✗ ${item.field}  [${item.code}] ${item.message}`);
    console.log(`    修复：${item.fix}`);
  }

  const pendingTeaching = content.meta && content.meta.teachingSpec === 'pending';
  if (issues.length > 0) {
    console.log(`RESULT=FAIL（${issues.length} 处）`);
    return 1;
  }
  if (pendingTeaching) {
    console.log('  ⚠ 教学规范未提供（teachingSpec=pending），教学维度未验证');
    console.log('RESULT=PENDING_REVIEW');
    return 0;
  }
  console.log('RESULT=PASS');
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
