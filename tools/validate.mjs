#!/usr/bin/env node
import { readFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { ROOT_DIR } from './lib/common.mjs';
import { validateContent } from './lib/content-validator.mjs';

const target = process.argv[2];
if (!target) {
  console.error('用法: node tools/validate.mjs <实验ID 或 content.json路径>');
  process.exit(2);
}

let jsonPath = resolve(target);
if (!existsSync(jsonPath) || !jsonPath.endsWith('.json')) {
  jsonPath = resolve(ROOT_DIR, 'resources', target, 'content.json');
}
if (!existsSync(jsonPath)) {
  console.error('找不到 content.json:', jsonPath);
  process.exit(2);
}

let parsed;
try {
  parsed = JSON.parse(readFileSync(jsonPath, 'utf8'));
} catch (err) {
  console.error('JSON 解析失败:', err.message);
  process.exit(1);
}

const result = validateContent(parsed);
if (result.valid) {
  console.log(`PASS content.json 校验通过（层级模式: ${result.computedHierarchy}, resetMode: ${parsed.meta.resetMode}）`);
  process.exit(0);
} else {
  console.error(`FAIL content.json 校验失败（共 ${result.issues.length} 项）:`);
  for (const iss of result.issues) {
    console.error(`  - [${iss.code}] (${iss.field}) ${iss.message} -> ${iss.fix}`);
  }
  process.exit(1);
}
