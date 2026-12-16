#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync, cpSync, readdirSync, statSync, rmSync } from 'fs';
import { resolve, join, extname } from 'path';
import { ROOT_DIR, assertMinNodeVersion, stripJsComments } from './lib/common.mjs';
import { validateContent } from './lib/content-validator.mjs';
import { packDistDirectory } from './lib/zip-pack.mjs';

const ENGINE_DEPS = {
  'turntable-anatomy': ['lens']
};

function resolveEngines(meta) {
  const raw = meta && Array.isArray(meta.engines) ? meta.engines : [];
  const ordered = [];
  const seen = new Set();
  function add(name) {
    if (!name || seen.has(name)) return;
    const deps = ENGINE_DEPS[name] || [];
    for (const d of deps) add(d);
    seen.add(name);
    ordered.push(name);
  }
  for (const name of raw) add(name);
  return ordered;
}

function parseArgs(argv) {
  const res = { id: null, outDir: null, externalAssets: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' && argv[i + 1]) res.outDir = argv[++i];
    else if (a === '--inline' || a === '--inline-assets') res.externalAssets = false;
    else if (a === '--external-assets') res.externalAssets = true;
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

export function findUnusedAssets({ assetFiles = [], equipmentAssets = [], teacherImage = '', stageJs = '', stageCss = '' }) {
  const declared = new Set();
  if (Array.isArray(equipmentAssets)) {
    for (const ea of equipmentAssets) {
      if (ea && typeof ea.asset === 'string' && ea.asset.trim()) {
        declared.add(ea.asset.trim());
      }
    }
  }
  if (typeof teacherImage === 'string' && teacherImage.trim()) {
    declared.add(teacherImage.trim().replace(/^\.?\/?assets\//, ''));
  }
  return assetFiles.filter(name => !declared.has(name) && !stageJs.includes(name) && !stageCss.includes(name));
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

  const bridgeJs = readFileSync(join(tplDir, 'runtime', 'tx-bridge.js'), 'utf8');
  const clockJs = readFileSync(join(tplDir, 'runtime', 'tx-clock.js'), 'utf8');
  const toastJs = readFileSync(join(tplDir, 'runtime', 'tx-toast.js'), 'utf8');
  const dragJs = readFileSync(join(tplDir, 'runtime', 'tx-drag.js'), 'utf8');
  const guideJs = readFileSync(join(tplDir, 'runtime', 'tx-guide.js'), 'utf8');
  const shellJs = readFileSync(join(tplDir, 'runtime', 'tx-shell.js'), 'utf8');
  const stageJs = readFileSync(stageJsPath, 'utf8');

  // 按 meta.engines 声明按需注入 template/engines/<name>.js（零侵入、零多余体积）
  const engineNames = resolveEngines(content.meta);
  const engineBlocks = [];
  for (const engName of engineNames) {
    const engPath = join(tplDir, 'engines', `${engName}.js`);
    if (!existsSync(engPath)) {
      throw new Error(`找不到声明的公共交互引擎: ${engPath}`);
    }
    const engJs = readFileSync(engPath, 'utf8');
    if (/createElement\s*\(\s*['"]style['"]\s*\)/i.test(stripJsComments(engJs))) {
      throw new Error(`引擎 ${engName}.js 禁止使用 document.createElement("style") 动态注入样式`);
    }
    guardInlineTag(`engines/${engName}.js`, engJs, 'script');
    engineBlocks.push(`\n  <script id="tx-engine-${engName}">\n${engJs}\n  </script>`);
  }
  const engineScriptsHtml = engineBlocks.join('');

  // 防止动态 createElement('style') 绕过 CSS94 静态门禁，并强制必要 Canvas/素材异步回调纳入壳层统一故障边界
  const cleanStageJs = stripJsComments(stageJs);
  if (/createElement\s*\(\s*['"]style['"]\s*\)/i.test(cleanStageJs)) {
    throw new Error('stage.js 禁止使用 document.createElement("style") 动态注入样式；请将样式统一写入 stage.css');
  }
  if (/\.getContext\s*\(\s*['"](?:2d|webgl|webgl2|bitmaprenderer)['"]/i.test(cleanStageJs)) {
    throw new Error('stage.js 禁止裸调 canvas.getContext()；请统一使用 api.renderCanvas2d(canvasEl, fn) 纳入壳层故障边界');
  }
  if (/\bnew\s+(?:(?:window|global|self)\.)?Image\s*\(/i.test(cleanStageJs)) {
    throw new Error('stage.js 禁止裸建 new Image()；请统一使用 api.loadAssetImage(name, onReady, onError) 确保异步素材回调纳入故障边界');
  }
  if (/\brequestAnimationFrame\s*\(/.test(cleanStageJs)) {
    throw new Error('stage.js 禁止裸调 requestAnimationFrame()；请统一使用 api.raf(fn) / api.cancelRaf(id) 确保动画帧纳入故障边界与虚拟时钟');
  }

  guardInlineTag('tokens.css', tokensCss, 'style');
  guardInlineTag('tablet-guard.css', guardCss, 'style');
  guardInlineTag('shell.css', shellCss, 'style');
  guardInlineTag('stage.css', stageCss, 'style');
  guardInlineTag('stage.js', stageJs, 'script');

  // 平台实际上传 .zip 包：默认外置 assets/（去除 33% Base64 膨胀）；传 --inline / { externalAssets: false } 可切单文件内联
  const useExternalAssets = opts.inlineAssets === true
    ? false
    : (opts.externalAssets !== undefined ? Boolean(opts.externalAssets) : true);

  const outDir = opts.outDir ? resolve(opts.outDir) : resolve(ROOT_DIR, 'dist', expId);
  mkdirSync(outDir, { recursive: true });
  // 每次构建先清理旧 assets/，避免删除素材或切换模式时残留旧文件混入 ZIP
  if (existsSync(join(outDir, 'assets'))) {
    rmSync(join(outDir, 'assets'), { recursive: true, force: true });
  }

  const guidePngPath = join(tplDir, 'assets', 'guide-hand.png');
  let guideHandUri;
  if (useExternalAssets) {
    mkdirSync(join(outDir, 'assets'), { recursive: true });
    cpSync(guidePngPath, join(outDir, 'assets', 'guide-hand.png'));
    guideHandUri = './assets/guide-hand.png';
  } else {
    const b64 = readFileSync(guidePngPath).toString('base64');
    guideHandUri = `data:image/png;base64,${b64}`;
  }

  // 扫描实验自带的写实透明素材目录 resources/<id>/assets/（忽略 raw/ 原始高分辨率底图）
  const MIME_BY_EXT = {
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.svg': 'image/svg+xml'
  };
  const assetsMap = {};
  const bundledFiles = [];
  const resAssetsDir = join(resDir, 'assets');
  if (existsSync(resAssetsDir)) {
    const entries = readdirSync(resAssetsDir).sort();
    for (const name of entries) {
      if (name === 'raw' || name.startsWith('.')) continue;
      const fullPath = join(resAssetsDir, name);
      if (!statSync(fullPath).isFile()) continue;
      const mime = MIME_BY_EXT[extname(name).toLowerCase()];
      if (!mime) continue;
      bundledFiles.push(name);
      if (useExternalAssets) {
        mkdirSync(join(outDir, 'assets'), { recursive: true });
        cpSync(fullPath, join(outDir, 'assets', name));
        assetsMap[name] = `./assets/${name}`;
      } else {
        const b64 = readFileSync(fullPath).toString('base64');
        assetsMap[name] = `data:${mime};base64,${b64}`;
      }
    }
  }
  const unusedAssets = findUnusedAssets({
    assetFiles: bundledFiles,
    equipmentAssets: content.equipmentAssets,
    teacherImage: content.summary && content.summary.teacherImage,
    stageJs,
    stageCss
  });

  // 确定性替换（无时间戳、无随机值）
  const finalHtml = shellHtml
    .replace(/\{\{RESET_MODE\}\}/g, escapeHtmlAttr(content.meta.resetMode))
    .replace(/\{\{TITLE\}\}/g, escapeHtmlAttr(content.meta.title))
    .replace('{{TOKENS_CSS}}', () => tokensCss)
    .replace('{{GUARD_CSS}}', () => guardCss)
    .replace('{{SHELL_CSS}}', () => shellCss)
    .replace('{{STAGE_CSS}}', () => stageCss)
    .replace('{{GUIDE_HAND_URI}}', () => guideHandUri)
    .replace('{{CONTENT_JSON}}', () => serializeJsonForScript(content))
    .replace('{{ASSETS_JSON}}', () => serializeJsonForScript(assetsMap))
    .replace('{{RUNTIME_BRIDGE_JS}}', () => bridgeJs)
    .replace('{{RUNTIME_CLOCK_JS}}', () => clockJs)
    .replace('{{RUNTIME_TOAST_JS}}', () => toastJs)
    .replace('{{RUNTIME_DRAG_JS}}', () => dragJs)
    .replace('{{RUNTIME_GUIDE_JS}}', () => guideJs)
    .replace('{{RUNTIME_SHELL_JS}}', () => shellJs)
    .replace('{{ENGINE_SCRIPTS}}', () => engineScriptsHtml)
    .replace('{{STAGE_JS}}', () => stageJs);

  const outHtmlPath = join(outDir, 'index.html');
  writeFileSync(outHtmlPath, finalHtml, 'utf8');

  // 同步生成根目录平铺交付包 dist/<id>/<id>.zip（解压直接见 index.html，外置模式同级含 assets/）
  const zipId = (content.meta && content.meta.id) || expId;
  const zipInfo = packDistDirectory(outDir, `${zipId}.zip`);

  return {
    outHtmlPath,
    outZipPath: zipInfo.zipPath,
    bytes: Buffer.byteLength(finalHtml, 'utf8'),
    zipBytes: zipInfo.bytes,
    zipEntries: zipInfo.entryNames,
    unusedAssets,
    engines: engineNames,
    externalAssets: useExternalAssets,
    hierarchyMode: validation.computedHierarchy,
    resetMode: content.meta.resetMode
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('build.mjs')) {
  assertMinNodeVersion();
  const args = parseArgs(process.argv.slice(2));
  if (!args.id) {
    console.error('用法: node tools/build.mjs <experiment-id> [--out <目录>] [--inline]');
    process.exit(2);
  }
  try {
    const res = buildExperiment(args.id, args);
    const modeLabel = res.externalAssets ? 'ZIP外置资源' : '单文件内联';
    console.log(
      `构建完成(${modeLabel}): ${res.outHtmlPath} (${(res.bytes / 1024).toFixed(1)} KB) + ZIP包: ${res.outZipPath} (${(res.zipBytes / 1024).toFixed(1)} KB, 层级: ${res.hierarchyMode}, resetMode: ${res.resetMode}${res.engines.length ? `, 引擎: ${res.engines.join('+')}` : ''})`
    );
    if (res.unusedAssets.length > 0) {
      console.warn(`  ! 警告: 检测到 ${res.unusedAssets.length} 个未在 equipmentAssets 或舞台脚本中引用的冗余素材（${res.unusedAssets.join(', ')}），建议清理以减小包体积`);
    }
    if (!res.externalAssets && res.bytes > 800 * 1024) {
      console.warn(`  ! 提示: 内联单文件 HTML 已达 ${(res.bytes / 1024).toFixed(1)} KB（> 800 KB）；平台上传 ZIP 建议去掉 --inline 改用默认外置资源模式`);
    }
    console.log(`  ! 提醒: build 仅用于开发期快速预览（~0.1s），对外交付前请执行一键复核：npm run review -- ${args.id}`);
    process.exit(0);
  } catch (err) {
    console.error('构建失败:', err.message);
    process.exit(1);
  }
}
