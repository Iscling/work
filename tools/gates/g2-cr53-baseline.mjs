#!/usr/bin/env node
/**
 * 向后兼容垫片：原 Chromium 53 门禁已升级至 Chromium 94+ 基线（见 g2-cr94-baseline.mjs）
 */
import { runG2 } from './g2-cr94-baseline.mjs';
import { printGateResult, resolveDistHtml } from '../lib/common.mjs';

export { runG2 };

if (process.argv[1] && process.argv[1].endsWith('g2-cr53-baseline.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g2-cr53-baseline.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = runG2(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : 1);
}
