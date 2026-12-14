#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync, readdirSync, statSync } from 'fs';
import { resolve, join, dirname, extname, sep } from 'path';
import { ROOT_DIR } from './lib/common.mjs';
import { validateContent } from './lib/content-validator.mjs';

const MIME_BY_EXT = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream'
};

function parseArgs(argv) {
  const res = { id: null, outDir: null, inlineAssets: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) res.outDir = argv[++i];
    else if (a.startsWith('--out=')) res.outDir = a.slice('--out='.length);
    else if (a === '--inline-assets' || a === '--single-file') res.inlineAssets = true;
    else if (a === '--external-assets') res.inlineAssets = false;
    else if (!a.startsWith('--') && !res.id) res.id = a;
  }
  return res;
}

function escapeHtmlAttr(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function serializeJsonForScript(obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function guardInlineTag(name, text, tag) {
  const re = new RegExp(`</${tag}`, 'i');
  if (re.test(text)) {
    throw new Error(`${name} 包含非法闭合标签 </${tag}>，会导致内联 HTML 截断`);
  }
}

/**
 * 递归扫描本地素材目录（忽略 raw/ 与点开头隐藏文件/目录，按路径确定性排序）
 */
function scanLocalAssets(baseDir, relPrefix = '') {
  const results = [];
  const currentDir = relPrefix ? join(baseDir, relPrefix) : baseDir;
  if (!existsSync(currentDir)) return results;

  const entries = readdirSync(currentDir).sort();
  for (const name of entries) {
    if (name === 'raw' || name.startsWith('.')) continue;
    const fullPath = join(currentDir, name);
    const st = statSync(fullPath);
    const relPosix = relPrefix ? `${relPrefix}/${name}` : name;
    if (st.isDirectory()) {
      results.push(...scanLocalAssets(baseDir, relPosix));
    } else if (st.isFile()) {
      results.push({ relPosix, fullPath });
    }
  }
  return results;
}

/**
 * 从 content.json 中收集全部 @shared/... 共享资产引用
 */
function collectSharedRefs(content) {
  const refs = new Set();
  if (Array.isArray(content.equipmentAssets)) {
    for (const ea of content.equipmentAssets) {
      if (!ea || typeof ea !== 'object') continue;
      for (const key of ['asset', 'poster', 'model', 'strip', 'fallback']) {
        const val = ea[key];
        if (typeof val === 'string' && val.startsWith('@shared/')) {
          refs.add(val);
        }
      }
    }
  }
  if (content.summary && content.summary.teacherImage && typeof content.summary.teacherImage.src === 'string') {
    if (content.summary.teacherImage.src.startsWith('@shared/')) {
      refs.add(content.summary.teacherImage.src);
    }
  }
  return Array.from(refs).sort();
}

/**
 * 按需加载 content.meta.engine 声明的实验族引擎 / 辅助运行时脚本
 */
function loadEngineScripts(meta, tplDir) {
  const rawEngine = meta && meta.engine;
  if (!rawEngine) return '';

  const rawList = Array.isArray(rawEngine) ? rawEngine : [rawEngine];
  const ids = [];
  const seen = new Set();
  for (const item of rawList) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const id = item.trim();
    if (!/^[a-z0-9-]+$/.test(id)) {
      throw new Error(`meta.engine 包含非法引擎标识 "${id}"（仅允许小写字母、数字和连字符）`);
    }
    if (!seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }

  const blocks = [];
  for (const id of ids) {
    const enginePath = join(tplDir, 'engines', `engine-${id}.js`);
    const helperPath = join(tplDir, 'runtime', `tx-${id}.js`);
    let resolvedPath = null;
    if (existsSync(enginePath)) {
      resolvedPath = enginePath;
    } else if (existsSync(helperPath)) {
      resolvedPath = helperPath;
    } else {
      throw new Error(
        `找不到 meta.engine 指定的引擎模块 "${id}"（已查找 template/engines/engine-${id}.js 与 template/runtime/tx-${id}.js）`
      );
    }
    const code = readFileSync(resolvedPath, 'utf8');
    guardInlineTag(`engine-${id}.js`, code, 'script');
    blocks.push(`  <script id="tx-engine-${escapeHtmlAttr(id)}">\n${code}\n  </script>`);
  }

  return blocks.join('\n');
}

export function buildExperiment(expId, opts = {}) {
  const resDir = resolve(ROOT_DIR, 'resources', expId);
  const contentPath = join(resDir, 'content.json');
  const stageJsPath = join(resDir, 'stage.js');
  const stageCssPath = join(resDir, 'stage.css');

  if (!existsSync(contentPath)) {
    throw new Error(`找不到实验配置: ${contentPath}`);
  }
  if (!existsSync(stageJsPath)) {
    throw new Error(`找不到舞台实现脚本: ${stageJsPath}`);
  }

  const content = JSON.parse(readFileSync(contentPath, 'utf8'));
  const validation = validateContent(content);
  if (!validation.valid) {
    const msg = validation.issues.map(i => `[${i.code}] (${i.field}) ${i.message}`).join('\n  ');
    throw new Error(`content.json 校验失败，拒绝构建半成品:\n  ${msg}`);
  }

  const tplDir = resolve(ROOT_DIR, 'template');
  const shellHtml = readFileSync(join(tplDir, 'shell.html'), 'utf8');
  const tokensCss = readFileSync(join(tplDir, 'styles', 'tokens.css'), 'utf8');
  const guardCss = readFileSync(join(tplDir, 'styles', 'tablet-guard.css'), 'utf8');
  const shellCss = readFileSync(join(tplDir, 'styles', 'shell.css'), 'utf8');
  const stageCss = existsSync(stageCssPath) ? readFileSync(stageCssPath, 'utf8') : '';

  const clockJs = readFileSync(join(tplDir, 'runtime', 'tx-clock.js'), 'utf8');
  const toastJs = readFileSync(join(tplDir, 'runtime', 'tx-toast.js'), 'utf8');
  const dragJs = readFileSync(join(tplDir, 'runtime', 'tx-drag.js'), 'utf8');
  const guideJs = readFileSync(join(tplDir, 'runtime', 'tx-guide.js'), 'utf8');
  const shellJs = readFileSync(join(tplDir, 'runtime', 'tx-shell.js'), 'utf8');
  const stageJs = readFileSync(stageJsPath, 'utf8');

  // 防止动态 createElement('style') 绕过静态样式门禁
  if (/createElement\s*\(\s*['"]style['"]\s*\)/i.test(stageJs)) {
    throw new Error('stage.js 禁止使用 document.createElement("style") 动态注入样式；请将样式统一写入 stage.css');
  }

  guardInlineTag('tokens.css', tokensCss, 'style');
  guardInlineTag('tablet-guard.css', guardCss, 'style');
  guardInlineTag('shell.css', shellCss, 'style');
  guardInlineTag('stage.css', stageCss, 'style');
  guardInlineTag('stage.js', stageJs, 'script');

  const engineScriptsHtml = loadEngineScripts(content.meta, tplDir);

  // 默认构建为离线目录包（dist/<id>/index.html + assets/）；仅在显式指定 inlineAssets=true 时内联 base64
  const inlineAssets = opts.inlineAssets === true && opts.externalAssets !== true;
  const outDir = opts.outDir ? resolve(opts.outDir) : resolve(ROOT_DIR, 'dist', expId);
  mkdirSync(outDir, { recursive: true });

  const guidePngPath = join(tplDir, 'assets', 'guide-hand.png');
  let guideHandUri;
  if (inlineAssets) {
    const b64 = readFileSync(guidePngPath).toString('base64');
    guideHandUri = `data:image/png;base64,${b64}`;
  } else {
    mkdirSync(join(outDir, 'assets'), { recursive: true });
    cpSync(guidePngPath, join(outDir, 'assets', 'guide-hand.png'));
    guideHandUri = './assets/guide-hand.png';
  }

  // 1. 扫描实验自带素材目录 resources/<id>/assets/（递归扫描，忽略 raw/ 与隐藏文件）
  const assetsMap = {};
  const resAssetsDir = join(resDir, 'assets');
  const localAssets = scanLocalAssets(resAssetsDir);
  for (const item of localAssets) {
    const mime = MIME_BY_EXT[extname(item.relPosix).toLowerCase()];
    if (!mime) continue;
    if (inlineAssets) {
      const b64 = readFileSync(item.fullPath).toString('base64');
      assetsMap[item.relPosix] = `data:${mime};base64,${b64}`;
    } else {
      const destPath = join(outDir, 'assets', ...item.relPosix.split('/'));
      mkdirSync(dirname(destPath), { recursive: true });
      cpSync(item.fullPath, destPath);
      assetsMap[item.relPosix] = `./assets/${item.relPosix}`;
    }
  }

  // 2. 解析跨实验共享资产引用 @shared/<relPath>
  const sharedRoot = resolve(ROOT_DIR, 'shared-assets');
  const sharedRefs = collectSharedRefs(content);
  for (const ref of sharedRefs) {
    const rawRel = ref.slice('@shared/'.length).replace(/^\/+/, '');
    if (!rawRel || rawRel.split('/').some(seg => seg === '..' || seg === '.')) {
      throw new Error(`非法共享资产路径 "${ref}"（禁止目录穿越）`);
    }
    const srcPath = resolve(sharedRoot, rawRel);
    if (!srcPath.startsWith(sharedRoot + sep)) {
      throw new Error(`非法共享资产路径 "${ref}"（超出 shared-assets 目录边界）`);
    }
    if (!existsSync(srcPath) || !statSync(srcPath).isFile()) {
      throw new Error(`找不到共享资产 "${ref}"（期望文件: ${srcPath}）`);
    }
    const mime = MIME_BY_EXT[extname(srcPath).toLowerCase()];
    if (!mime) {
      throw new Error(`共享资产 "${ref}" 文件扩展名不受支持（支持: ${Object.keys(MIME_BY_EXT).join(', ')}）`);
    }
    const normalizedKey = `@shared/${rawRel}`;
    if (inlineAssets) {
      const b64 = readFileSync(srcPath).toString('base64');
      assetsMap[normalizedKey] = `data:${mime};base64,${b64}`;
    } else {
      const destPath = join(outDir, 'assets', 'shared', ...rawRel.split('/'));
      mkdirSync(dirname(destPath), { recursive: true });
      cpSync(srcPath, destPath);
      assetsMap[normalizedKey] = `./assets/shared/${rawRel}`;
    }
  }

  // 确定性替换（无时间戳、无随机值）
  let finalHtml = shellHtml
    .replace(/\{\{RESET_MODE\}\}/g, escapeHtmlAttr(content.meta.resetMode))
    .replace(/\{\{TITLE\}\}/g, escapeHtmlAttr(content.meta.title))
    .replace('{{TOKENS_CSS}}', () => tokensCss)
    .replace('{{GUARD_CSS}}', () => guardCss)
    .replace('{{SHELL_CSS}}', () => shellCss)
    .replace('{{STAGE_CSS}}', () => stageCss)
    .replace('{{GUIDE_HAND_URI}}', () => guideHandUri)
    .replace('{{CONTENT_JSON}}', () => serializeJsonForScript(content))
    .replace('{{ASSETS_JSON}}', () => serializeJsonForScript(assetsMap))
    .replace('{{RUNTIME_CLOCK_JS}}', () => clockJs)
    .replace('{{RUNTIME_TOAST_JS}}', () => toastJs)
    .replace('{{RUNTIME_DRAG_JS}}', () => dragJs)
    .replace('{{RUNTIME_GUIDE_JS}}', () => guideJs)
    .replace('{{RUNTIME_SHELL_JS}}', () => shellJs)
    .replace('{{STAGE_JS}}', () => stageJs);

  if (finalHtml.includes('{{ENGINE_SCRIPTS}}')) {
    finalHtml = finalHtml.replace('{{ENGINE_SCRIPTS}}', () => engineScriptsHtml);
  } else if (engineScriptsHtml) {
    const marker = '<script id="tx-stage-script">';
    const idx = finalHtml.indexOf(marker);
    if (idx !== -1) {
      finalHtml = `${finalHtml.slice(0, idx)}${engineScriptsHtml}\n  ${finalHtml.slice(idx)}`;
    }
  }

  const outHtmlPath = join(outDir, 'index.html');
  writeFileSync(outHtmlPath, finalHtml, 'utf8');

  return {
    outHtmlPath,
    outDir,
    bytes: Buffer.byteLength(finalHtml, 'utf8'),
    packageMode: inlineAssets ? 'inline' : 'offline-dir',
    hierarchyMode: validation.computedHierarchy,
    resetMode: content.meta.resetMode,
    assetCount: Object.keys(assetsMap).length
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('build.mjs')) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.id) {
    console.error('用法: node tools/build.mjs <experiment-id> [--out <目录>] [--inline-assets|--single-file|--external-assets]');
    process.exit(2);
  }
  try {
    const res = buildExperiment(args.id, args);
    console.log(
      `构建完成: ${res.outHtmlPath} (${(res.bytes / 1024).toFixed(1)} KB, 模式: ${res.packageMode}, 素材: ${res.assetCount}, 层级: ${res.hierarchyMode}, resetMode: ${res.resetMode})`
    );
    process.exit(0);
  } catch (err) {
    console.error('构建失败:', err.message);
    process.exit(1);
  }
}
