/**
 * 构建：校验 → 内联 → 输出 dist/<资源>/
 *
 * 产物形态：单文件 index.html（骨架 + 样式 + 运行时 + 内容全内联），
 * 只把图片等二进制素材留在 assets/ 目录——它们无法内联且不影响离线直开。
 *
 * 用法：node tools/build.mjs <资源目录> [--out 输出目录]
 * 退出码：0 成功 / 1 校验或构建失败 / 2 ENV_NOT_READY
 */
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { validateContent } from './validate.mjs';

const TEMPLATE_DIR = new URL('../template/', import.meta.url).pathname;
const CONTENT_SLOT = 'window.__CONTENT__ = window.__CONTENT__ || null;';
const MODEL_SLOT = '/* __MODEL__ */';

export class BuildError extends Error {
  constructor(message, issues = []) {
    super(message);
    this.issues = issues;
  }
}

/**
 * 把内容包序列化成可安全嵌进 <script> 的字面量。
 * `<` 全量转义：否则题干里的 `</script>` 会提前闭合脚本，页面白屏。
 * U+2028/U+2029 同样转义：ES2019 之前它们在字符串字面量里非法。
 */
export function serializeContent(content) {
  return JSON.stringify(content)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * @param {{resourceDir: string, templateDir?: string, outDir: string}} options
 * @returns {{htmlPath: string, bytes: number}}
 */
export function buildResource(options) {
  const resourceDir = resolve(options.resourceDir);
  const templateDir = options.templateDir || TEMPLATE_DIR;
  const outDir = resolve(options.outDir);

  const contentPath = join(resourceDir, 'content.json');
  if (!existsSync(contentPath)) {
    throw new BuildError(`找不到 ${contentPath}`);
  }
  if (!existsSync(join(templateDir, 'index.html'))) {
    throw new BuildError(`找不到模板 ${join(templateDir, 'index.html')}`);
  }

  const content = JSON.parse(readFileSync(contentPath, 'utf8'));
  const issues = validateContent(content);
  if (issues.length > 0) {
    throw new BuildError(`内容包校验未通过（${issues.length} 处）`, issues);
  }

  let html = readFileSync(join(templateDir, 'index.html'), 'utf8');
  html = inlineStyles(html, templateDir);
  html = inlineScripts(html, templateDir);
  html = injectContent(html, content);
  html = injectModel(html, resourceDir, templateDir);

  mkdirSync(outDir, { recursive: true });
  // 模板素材（如引导小手）先铺底，资源自带素材可同名覆盖
  const templateAssets = join(templateDir, 'assets');
  if (existsSync(templateAssets)) {
    cpSync(templateAssets, join(outDir, 'assets'), { recursive: true });
  }
  const assetsFrom = join(resourceDir, 'assets');
  if (existsSync(assetsFrom)) {
    cpSync(assetsFrom, join(outDir, 'assets'), { recursive: true });
  }

  const htmlPath = join(outDir, 'index.html');
  writeFileSync(htmlPath, html, 'utf8');
  return { htmlPath, bytes: Buffer.byteLength(html, 'utf8') };
}

function inlineStyles(html, templateDir) {
  return html.replace(/<link[^>]+rel\s*=\s*["']stylesheet["'][^>]*href\s*=\s*["']([^"']+)["'][^>]*>/gi, (tag, href) => {
    const css = readLocal(templateDir, href, tag);
    if (/<\/style/i.test(css)) {
      throw new BuildError(`${href} 含 </style>，内联会截断样式`);
    }
    return `<style>\n${css.replace(/\s+$/, '')}\n</style>`;
  });
}

function inlineScripts(html, templateDir) {
  return html.replace(/<script[^>]+\bsrc\s*=\s*["']([^"']+)["'][^>]*>\s*<\/script>/gi, (tag, src) => {
    const code = readLocal(templateDir, src, tag);
    if (/<\/script/i.test(code)) {
      throw new BuildError(`${src} 含 </script>，内联会截断脚本；请在源码里改写该字面量`);
    }
    return `<script>\n${code.replace(/\s+$/, '')}\n</script>`;
  });
}

function injectContent(html, content) {
  if (!html.includes(CONTENT_SLOT)) {
    throw new BuildError('模板缺少内容注入槽位 window.__CONTENT__');
  }
  return html.replace(CONTENT_SLOT, () => `window.__CONTENT__ = ${serializeContent(content)};`);
}

/** 资源自带 model.js 用它，否则退回模板里的示例模型 */
function injectModel(html, resourceDir, templateDir) {
  if (!html.includes(MODEL_SLOT)) {
    throw new BuildError(`模板缺少模型注入槽位 ${MODEL_SLOT}`);
  }
  const own = join(resourceDir, 'model.js');
  const fallback = join(templateDir, 'models/sample-model.js');
  const sourcePath = existsSync(own) ? own : fallback;
  if (!existsSync(sourcePath)) {
    throw new BuildError(`找不到模型文件：${sourcePath}`);
  }
  const code = readFileSync(sourcePath, 'utf8');
  if (/<\/script/i.test(code)) {
    throw new BuildError(`${sourcePath} 含 </script>，内联会截断脚本`);
  }
  return html.replace(MODEL_SLOT, () => code.replace(/\s+$/, ''));
}

function readLocal(templateDir, href, tag) {
  if (/^(?:https?:)?\/\//i.test(href)) {
    throw new BuildError(`拒绝内联远程资源：${tag}`);
  }
  const path = join(templateDir, href.replace(/^\.\//, ''));
  if (!existsSync(path)) {
    throw new BuildError(`引用的文件不存在：${href}`);
  }
  return readFileSync(path, 'utf8');
}

export function main(args) {
  const resourceDir = args[0];
  if (!resourceDir) {
    console.error('[build] 用法：node tools/build.mjs <资源目录> [--out 输出目录]');
    return 2;
  }

  const outIndex = args.indexOf('--out');
  let outDir = outIndex > -1 ? args[outIndex + 1] : null;
  if (!outDir) {
    const contentPath = join(resolve(resourceDir), 'content.json');
    if (!existsSync(contentPath)) {
      console.error(`[build] 找不到 ${contentPath}（ENV_NOT_READY）`);
      return 2;
    }
    const meta = JSON.parse(readFileSync(contentPath, 'utf8')).meta || {};
    outDir = join('dist', meta.resourceId || 'resource');
  }

  try {
    const result = buildResource({ resourceDir, outDir });
    console.log(`[build] 输出 ${result.htmlPath}（${(result.bytes / 1024).toFixed(1)} KB）`);
    return 0;
  } catch (error) {
    if (error instanceof BuildError && error.issues.length > 0) {
      console.error(`[build] ${error.message}`);
      for (const item of error.issues) {
        console.error(`  ✗ ${item.field}  [${item.code}] ${item.message}`);
        console.error(`    修复：${item.fix}`);
      }
      return 1;
    }
    if (error instanceof BuildError) {
      console.error(`[build] ${error.message}`);
      return existsSync(dirname(resolve(resourceDir))) ? 1 : 2;
    }
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = main(process.argv.slice(2));
}
