/**
 * M1 · 交付与结构门
 * 检查构建产物是否"自包含 + 可直开"：DOCTYPE/lang/title/viewport、无外链、
 * 无未内联的 css/js、非 module 脚本、内容已注入、四区节点齐全、静态素材存在。
 *
 * 用法：node tools/gates/m1-structure.mjs <dist/xxx/index.html>
 * 退出码：0 PASS / 1 FAIL / 2 ENV_NOT_READY
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RULE_ID = 'M1';

const ZONES = ['data-tx-nav', 'data-tx-task-panel', 'data-tx-stage', 'data-tx-toast'];

/**
 * @param {string} html 构建产物全文
 * @param {{baseDir: string}} options baseDir 用于校验相对素材是否真实存在
 * @returns {Array<object>}
 */
export function assertStructure(html, options = {}) {
  const baseDir = options.baseDir || process.cwd();
  const issues = [];

  if (!/^<!DOCTYPE html>/i.test(html.trim())) {
    issues.push(issue('doctype', '缺少 <!DOCTYPE html>', '补到文件首行；缺失会触发怪异模式，盒模型全线偏移'));
  }
  if (!/<html[^>]*\blang\s*=\s*["']zh-CN["']/i.test(html)) {
    issues.push(issue('html[lang]', '缺少 lang="zh-CN"', '补到 <html> 上，影响朗读与断词'));
  }

  const title = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (!title || !title[1].trim()) {
    issues.push(issue('title', '<title> 为空', '填资源标题，学习机列表页依赖它显示'));
  }

  const viewport = html.match(/<meta[^>]+name\s*=\s*["']viewport["'][^>]*>/i);
  if (!viewport) {
    issues.push(issue('meta[viewport]', '缺少 viewport', '补 width=device-width, user-scalable=no'));
  } else {
    const content = (viewport[0].match(/content\s*=\s*["']([^"']*)["']/i) || [, ''])[1];
    if (!/width\s*=\s*device-width/.test(content)) {
      issues.push(issue('meta[viewport]', `content 缺少 width=device-width：${content}`, '按模板的 viewport 写法补齐'));
    }
    if (!/user-scalable\s*=\s*no/.test(content)) {
      issues.push(issue('meta[viewport]', `content 缺少 user-scalable=no：${content}`, '学习机需禁用手势缩放，避免拖拽时页面跟着缩放'));
    }
  }

  const remote = html.match(/\b(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\/[^"']*["']/gi) || [];
  if (remote.length > 0) {
    issues.push(
      issue('外部资源', `发现 ${remote.length} 处外链：${remote.slice(0, 3).join(' , ')}`, '全部改为内联或本地相对路径；离线学习机无法访问外网')
    );
  }

  const scriptSrc = html.match(/<script[^>]+\bsrc\s*=/gi) || [];
  if (scriptSrc.length > 0) {
    issues.push(issue('script[src]', `有 ${scriptSrc.length} 个脚本未内联`, '构建时把 runtime/*.js 内联进 <script>'));
  }
  const linkHref = html.match(/<link[^>]+rel\s*=\s*["']stylesheet["'][^>]*>/gi) || [];
  if (linkHref.length > 0) {
    issues.push(issue('link[stylesheet]', `有 ${linkHref.length} 个样式表未内联`, '构建时把 styles/*.css 内联进 <style>'));
  }

  if (/<script[^>]+\btype\s*=\s*["']module["']/i.test(html)) {
    issues.push(issue('script[type=module]', '存在 ES Module 脚本', 'file:// 下会被 CORS 拦截，改回普通 <script> + IIFE'));
  }

  if (!/window\.__CONTENT__\s*=\s*\{/.test(html)) {
    issues.push(issue('__CONTENT__', '内容未注入（window.__CONTENT__ 不是对象）', '跑 tools/build.mjs，不要直接交付模板'));
  }

  for (const zone of ZONES) {
    if (!html.includes(zone)) {
      issues.push(issue(zone, '缺少四区节点', `补 [${zone}]；缺区会导致运行时取不到容器`));
    }
  }

  for (const ref of localRefs(html)) {
    if (!existsSync(resolve(baseDir, ref))) {
      issues.push(issue(`素材 ${ref}`, '引用了不存在的本地文件', '把文件放进 dist/<资源>/ 对应目录，或改掉引用'));
    }
  }

  return issues;
}

/** 抽出 <img src> / <video poster> / css url() 里的相对路径（跳过 data:） */
function localRefs(html) {
  const refs = new Set();
  const attrPattern = /\b(?:src|poster)\s*=\s*["']([^"']+)["']/gi;
  const urlPattern = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
  for (const pattern of [attrPattern, urlPattern]) {
    let match;
    while ((match = pattern.exec(html)) !== null) {
      const value = match[1].trim();
      if (!value || /^(?:[a-z]+:|\/\/|#|data:)/i.test(value)) continue;
      refs.add(value.replace(/[?#].*$/, ''));
    }
  }
  return Array.from(refs);
}

function issue(field, message, fix) {
  return { code: `CONTENT_STRUCTURE`, ruleId: RULE_ID, field, message, fix };
}

export function main(args) {
  const htmlPath = resolve(args[0] || '');
  if (!args[0] || !existsSync(htmlPath)) {
    console.error(`[M1] 找不到构建产物：${htmlPath || '(未提供路径)'}（ENV_NOT_READY）`);
    return 2;
  }

  const issues = assertStructure(readFileSync(htmlPath, 'utf8'), { baseDir: dirname(htmlPath) });
  console.log(`[M1] 交付与结构门 | ${htmlPath}`);
  for (const item of issues) {
    console.log(`  ✗ ${item.field}  [${item.code}] ${item.message}`);
    console.log(`    修复：${item.fix}`);
  }
  console.log(issues.length ? `RESULT=FAIL（${issues.length} 处）` : 'RESULT=PASS');
  return issues.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
