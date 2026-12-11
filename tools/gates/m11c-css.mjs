/**
 * M11c · CSS 基线门（Chromium 53）
 *
 * 为什么存在：这些特性在桌面 Chrome 正常，在学习机上是"样式静默失效"
 * （布局塌成单列、间距消失），不报错，最难查。
 *
 * 用法：node tools/gates/m11c-css.mjs <目录|文件> [...]
 * 退出码：0 PASS / 1 FAIL / 2 ENV_NOT_READY
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { collectFiles } from '../lib/js-files.mjs';
import { printIssues } from '../lib/report.mjs';

export const RULE_ID = 'M11c';

const RULES = [
  {
    code: 'CSS_GRID',
    pattern: /display\s*:\s*(inline-)?grid\b/i,
    since: 'Chromium 57',
    fix: '改用 flex + margin',
  },
  {
    code: 'CSS_FLEX_GAP',
    pattern: /(^|[;{\s])gap\s*:/i,
    since: 'Chromium 84',
    fix: '改用子元素 margin（最后一个用 :last-child 归零）',
  },
  {
    code: 'CSS_CLAMP',
    pattern: /\b(clamp|min|max)\s*\(/i,
    since: 'Chromium 79',
    fix: '改用固定值 + 媒体查询',
  },
  {
    code: 'CSS_ASPECT_RATIO',
    pattern: /(^|[;{\s])aspect-ratio\s*:/i,
    since: 'Chromium 88',
    fix: '改用 padding-top 百分比占位',
  },
  {
    code: 'CSS_INSET',
    pattern: /(^|[;{\s])inset\s*:/i,
    since: 'Chromium 87',
    fix: '改用 top/right/bottom/left',
  },
  {
    code: 'CSS_FOCUS_VISIBLE',
    pattern: /:focus-visible\b/i,
    since: 'Chromium 86',
    fix: '改用 :focus + 类名控制',
  },
  {
    code: 'CSS_BACKDROP_FILTER',
    pattern: /backdrop-filter\s*:/i,
    since: 'Chromium 76',
    fix: '改用半透明纯色背景',
  },
  {
    code: 'CSS_OVERSCROLL_BEHAVIOR',
    pattern: /overscroll-behavior\s*:/i,
    since: 'Chromium 63',
    fix: '改用 overflow:hidden + touch-action',
  },
  {
    code: 'CSS_SCROLL_BEHAVIOR',
    pattern: /scroll-behavior\s*:\s*smooth/i,
    since: 'Chromium 61',
    fix: '改用 JS 逐帧滚动',
  },
  {
    code: 'CSS_POSITION_STICKY',
    pattern: /position\s*:\s*sticky/i,
    since: 'Chromium 56',
    fix: '改用固定定位 + 占位元素',
  },
  {
    code: 'CSS_PREFERS_REDUCED_MOTION',
    pattern: /prefers-reduced-motion/i,
    since: 'Chromium 74',
    fix: '改用 JS matchMedia 判定后加类',
  },
  {
    code: 'CSS_LOGICAL_PROPERTY',
    pattern: /(margin|padding|border|inset)-(inline|block)(-start|-end)?\s*:/i,
    since: 'Chromium 69',
    fix: '改用 top/right/bottom/left 与 margin-* 物理属性',
  },
  {
    code: 'CSS_IS_WHERE',
    pattern: /:(is|where)\s*\(/i,
    since: 'Chromium 88',
    fix: '展开为并列选择器',
  },
];

/** 用等量换行替换注释，保持行号不偏移 */
function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => '\n'.repeat((comment.match(/\n/g) || []).length));
}

/**
 * @param {string} source
 * @param {string} filename
 * @returns {Array<object>}
 */
export function scanSource(source, filename) {
  const code = stripComments(source);
  const issues = [];

  for (const rule of RULES) {
    const regex = new RegExp(rule.pattern.source, rule.pattern.flags.includes('g') ? rule.pattern.flags : rule.pattern.flags + 'g');
    let match;
    while ((match = regex.exec(code)) !== null) {
      const line = code.slice(0, match.index).split('\n').length;
      const column = match.index - code.lastIndexOf('\n', match.index - 1);
      issues.push({
        ruleId: RULE_ID,
        code: rule.code,
        file: filename,
        line: line,
        column: column,
        message: `${match[0].trim()} 需要 ${rule.since}+，目标内核不支持`,
        fix: rule.fix,
      });
      if (match[0].length === 0) regex.lastIndex += 1;
    }
  }

  return issues;
}

export function main(args) {
  const files = collectFiles(args, '.css');
  if (files.length === 0) {
    console.error(`[${RULE_ID}] 未找到任何 .css 文件，无法判定（ENV_NOT_READY）`);
    return 2;
  }

  const issues = [];
  for (const file of files) {
    issues.push(...scanSource(readFileSync(file, 'utf8'), file));
  }
  printIssues(`[${RULE_ID}] CSS 基线（Chromium 53）`, files.length, issues);
  return issues.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
