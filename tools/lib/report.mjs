import { relative } from 'node:path';

/** 结果锚点：与架构文档的 RESULT 口径一致 */
export const RESULT = {
  PASS: 'PASS',
  FAIL: 'FAIL',
  ENV_NOT_READY: 'ENV_NOT_READY',
};

/**
 * 统一的门禁输出格式：文件:行:列 + 规则号 + 修复建议。
 * @param {string} title 门名称
 * @param {number} fileCount 扫描文件数
 * @param {Array<{file:string,line:number|null,column:number|null,code:string,message:string,fix:string}>} issues
 */
export function printIssues(title, fileCount, issues) {
  console.log(`${title} | 扫描 ${fileCount} 个文件`);
  for (const issue of issues) {
    const where = `${relative(process.cwd(), issue.file)}:${issue.line ?? '-'}:${issue.column ?? '-'}`;
    console.log(`  ✗ ${where}  [${issue.code}] ${issue.message}`);
    console.log(`    修复：${issue.fix}`);
  }
  console.log(issues.length ? `RESULT=FAIL（${issues.length} 处）` : `RESULT=${RESULT.PASS}`);
}
