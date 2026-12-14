#!/usr/bin/env node
import { readFileSync, existsSync, statSync } from 'fs';
import { dirname, resolve, join } from 'path';
import {
  ROOT_DIR,
  stripHtmlComments,
  stripCssComments,
  stripJsComments,
  extractInlineBlocks,
  sha256File,
  makeIssue,
  printGateResult,
  resolveDistHtml
} from '../lib/common.mjs';
import { validateContent } from '../lib/content-validator.mjs';
import { createHash } from 'crypto';

// 白名单状态符号（仅允许 8 枚安全字形，其余 emoji / 高位码位在学习机字体中可能变 tofu）
const ALLOWED_SYMBOLS = new Set([0x2605, 0x2606, 0x2713, 0x2714, 0x2717, 0x2718, 0x2715, 0x2716]);

function findDisallowedEmoji(text) {
  const found = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    const inEmojiBlock =
      (cp >= 0x1F000 && cp <= 0x1FAFF) ||
      (cp >= 0x2600 && cp <= 0x27BF) ||
      (cp >= 0x2B00 && cp <= 0x2BFF) ||
      cp === 0xFE0F;
    if (inEmojiBlock && !ALLOWED_SYMBOLS.has(cp)) {
      found.push(`U+${cp.toString(16).toUpperCase()}(${ch})`);
      if (found.length >= 6) break;
    }
  }
  return found;
}

export function runG1(htmlPath) {
  const issues = [];
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G1-结构与离线基线',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G1_NO_HTML', 'G1', 'html', `文件不存在: ${htmlPath}`, '先运行 node tools/build.mjs <id>')]
    };
  }

  const rawHtml = readFileSync(htmlPath, 'utf8');
  const cleanHtml = stripHtmlComments(rawHtml);

  // 1. 壳标记与基础文档声明
  const shellStarts = (rawHtml.match(/<!--\s*tx-task-experiment-shell-start\s*-->/g) || []).length;
  if (shellStarts !== 1) {
    issues.push(makeIssue('G1_SHELL_MARK', 'G1', 'html', `锁定壳起止标记数量异常（实测 ${shellStarts}，应为 1）`, '通过 build.mjs 从锁定母版构建'));
  }
  if (!/<!DOCTYPE\s+html>/i.test(rawHtml)) {
    issues.push(makeIssue('G1_DOCTYPE', 'G1', 'html', '缺少标准 <!DOCTYPE html>', '保留母版 DOCTYPE'));
  }
  if (!/<meta\s+[^>]*viewport[^>]*user-scalable\s*=\s*no/i.test(cleanHtml)) {
    issues.push(makeIssue('G1_VIEWPORT', 'G1', 'meta[viewport]', 'viewport 缺少 user-scalable=no 锁定缩放', '保留母版 viewport meta'));
  }

  // 2. 离线纯净（无外网 http/https 请求、无外链 script/link、无 type=module）
  const extRefs = cleanHtml.match(/(?:src|href)\s*=\s*["']https?:\/\/[^"']+["']/gi) || [];
  if (extRefs.length) {
    issues.push(makeIssue('G1_EXT_URL', 'G1', 'html', `发现外部网络资源引用: ${extRefs[0]}`, '移除全部外链，保证学习机离线直开'));
  }
  if (/<script\b[^>]*\btype\s*=\s*["']module["']/i.test(cleanHtml)) {
    issues.push(makeIssue('G1_ESM', 'G1', 'script', '禁止使用 <script type="module">（file:// 离线协议触发 CORS 阻断）', '采用经典 IIFE 内联脚本或本地非 module 的 ./assets/vendor/*.js'));
  }
  const scriptSrcRe = /<script\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi;
  let scriptSrcMatch;
  while ((scriptSrcMatch = scriptSrcRe.exec(cleanHtml)) !== null) {
    const srcVal = scriptSrcMatch[1] ?? scriptSrcMatch[2] ?? scriptSrcMatch[3] ?? '';
    if (/^\.\/assets\/vendor\/[A-Za-z0-9_./-]+\.js$/i.test(srcVal) && !srcVal.includes('..')) {
      const vendorPath = resolve(dirname(htmlPath), srcVal);
      if (!existsSync(vendorPath) || !statSync(vendorPath).isFile()) {
        issues.push(makeIssue('G1_VENDOR_JS_404', 'G1', 'script', `外置本地 vendor 脚本不存在: ${srcVal}`, '确保随离线包拷贝 dist/<id>/assets/vendor/'));
      }
    } else {
      issues.push(makeIssue('G1_UNINLINED_JS', 'G1', 'script', `存在未内联的外链 <script src="${srcVal}">`, '通过 build.mjs 统一内联（外置脚本仅允许本地存在的 ./assets/vendor/*.js）'));
    }
  }

  // 3. 禁 @font-face 随包字体、禁 #FF00CC 设计标注色、禁非法 button 嵌套、禁文本输入框唤软键盘
  const blocks = extractInlineBlocks(rawHtml);
  for (const s of blocks.styles) {
    const css = stripCssComments(s.content);
    if (/@font-face\b/i.test(css)) {
      issues.push(makeIssue('G1_FONT_FACE', 'G1', s.id, '禁止随包嵌入 @font-face 字体（学习机宿主自带 HYZhengYuan）', '删除 @font-face，复用 tokens.css 字体栈'));
    }
    if (/#FF00CC\b/i.test(css)) {
      issues.push(makeIssue('G1_MAGENTA_SPEC', 'G1', s.id, '发现设计稿标注色 #FF00CC 泄漏至产品样式', '删除 #FF00CC'));
    }
    if (s.id === 'tx-stage-style') {
      const tinyFonts = css.match(/font-size\s*:\s*([0-9.]+)px/gi) || [];
      for (const tf of tinyFonts) {
        const px = parseFloat(tf.replace(/[^0-9.]/g, ''));
        if (px < 12) {
          issues.push(makeIssue('G1_STAGE_TINY_FONT', 'G1', s.id, `舞台样式出现 ${px}px 小字号（10px 仅限规范白名单左栏元素）`, '将舞台字号调整为 >= 12px'));
          break;
        }
      }
      if (/calc\(\s*50%\s*[+-]/.test(css)) {
        issues.push(makeIssue('G1_FAKE_CENTER', 'G1', s.id, '舞台样式发现 calc(50% ± 偏移) 假居中写法', '使用 Flex 或 left:50% + translateX(-50%) 真居中'));
      }
      // 禁止在右侧纯白舞台内硬切全宽底部桌面渐变色带（如 72%, #E5EFF9 72%）
      if (/linear-gradient\(\s*180deg[^)]*(\d{2})%\s*,[^)]*\1%/i.test(css)) {
        issues.push(makeIssue(
          'G1_STAGE_BENCH_BAND',
          'G1',
          s.id,
          '舞台样式发现硬切分全宽桌面渐变色带（会破坏右侧纯白卡片视觉一致性）',
          '将舞台背景设为 background: transparent 透出纯白底色，不要画全宽底部色带'
        ));
      }
    }
  }

  const htmlWithoutScriptsStyles = cleanHtml
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '');

  if (/#FF00CC\b/i.test(htmlWithoutScriptsStyles)) {
    issues.push(makeIssue('G1_MAGENTA_HTML', 'G1', 'html', 'HTML/SVG 中残留设计稿标注色 #FF00CC', '移除 #FF00CC'));
  }
  if (/<input\b[^>]*type\s*=\s*["']?(?:text|number|search|email|tel|password)["']?/i.test(htmlWithoutScriptsStyles) || /<textarea\b/i.test(htmlWithoutScriptsStyles)) {
    issues.push(makeIssue('G1_SOFT_KEYBOARD', 'G1', 'html', '发现文本输入控件（会唤起平板系统软键盘破坏布局）', '改用滑块、步进按钮或选项控件'));
  }
  if (/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*<button\b/i.test(htmlWithoutScriptsStyles)) {
    issues.push(makeIssue('G1_NESTED_BUTTON', 'G1', 'html', '发现非法嵌套 <button> 标签', '修正 DOM 结构，禁止 button 套 button'));
  }

  // 4. 高位/装饰性 emoji 扫查（剥注释后扫描 HTML 正文 + 内联 JS 字符串）
  const emojiHtml = findDisallowedEmoji(htmlWithoutScriptsStyles);
  if (emojiHtml.length) {
    issues.push(makeIssue('G1_EMOJI_HTML', 'G1', 'html', `上屏 HTML 含禁止的 emoji/高位码位: ${emojiHtml.join(', ')}`, '改用内联 SVG 图标或纯中文'));
  }
  for (const sc of blocks.scripts) {
    const cleanJs = stripJsComments(sc.content);
    const emojiJs = findDisallowedEmoji(cleanJs);
    if (emojiJs.length) {
      issues.push(makeIssue('G1_EMOJI_JS', 'G1', sc.id, `脚本含禁止的 emoji/高位码位: ${emojiJs.join(', ')}`, '改用内联 SVG 或白名单状态符'));
    }
  }

  // 5. 内嵌 content.json 校验
  const contentMatch = rawHtml.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!contentMatch) {
    issues.push(makeIssue('G1_NO_CONTENT', 'G1', 'tx-content-data', '缺少内嵌配置块 #tx-content-data', '通过 build.mjs 注入 content.json'));
  } else {
    try {
      const parsed = JSON.parse(contentMatch[1]);
      const v = validateContent(parsed);
      if (!v.valid) {
        for (const iss of v.issues) issues.push(iss);
      }
      // 核对 <html data-reset-mode> 与 content.meta.resetMode 一致
      const rmMatch = rawHtml.match(/<html\b[^>]*data-reset-mode\s*=\s*["']([^"']+)["']/i);
      if (!rmMatch || rmMatch[1] !== parsed.meta.resetMode) {
        issues.push(makeIssue('G1_RESET_ATTR_MISMATCH', 'G1', 'html[data-reset-mode]', 'html data-reset-mode 与 content.meta.resetMode 不一致', '重新执行 build.mjs'));
      }
      // 检查 content.json 里的文案是否含禁止 emoji
      const contentEmoji = findDisallowedEmoji(JSON.stringify(parsed));
      if (contentEmoji.length) {
        issues.push(makeIssue('G1_EMOJI_CONTENT', 'G1', 'content.json', `实验文案含禁止 emoji: ${contentEmoji.join(', ')}`, '删除装饰性 emoji'));
      }

      // 5.1 核验真实专业实验器材写实素材已随产物内嵌或完整落盘（默认强制，杜绝卡通 SVG 偷工减料）
      if (parsed.meta && parsed.meta.visualMode !== 'schematic-only') {
        const assetsMatch = rawHtml.match(/<script\b[^>]*id\s*=\s*["']tx-assets-data["'][^>]*>([\s\S]*?)<\/script>/i);
        let assetsMap = null;
        if (!assetsMatch) {
          issues.push(makeIssue(
            'G1_REALISTIC_EQUIP_REQUIRED',
            'G1',
            'tx-assets-data',
            '缺少写实器材素材块 #tx-assets-data（物理/生物/化学实验必须使用真实棚拍器材精灵图）',
            '按 SKILL.md Stage 1.5 生成透明 .webp/.png 并经 build.mjs 构建'
          ));
        } else {
          try {
            assetsMap = JSON.parse(assetsMatch[1]);
          } catch (e) {
            issues.push(makeIssue('G1_ASSETS_PARSE', 'G1', 'tx-assets-data', `#tx-assets-data 解析失败: ${e.message}`, '重新执行 build.mjs'));
          }
        }
        if (assetsMap && Array.isArray(parsed.equipmentAssets)) {
          for (const ea of parsed.equipmentAssets) {
            if (!ea || !ea.asset) continue;
            const val = assetsMap[ea.asset];
            if (!val || typeof val !== 'string') {
              issues.push(makeIssue(
                'G1_EQUIP_ASSET_MISSING',
                'G1',
                `equipmentAssets:${ea.id || ea.asset}`,
                `声明的写实器材素材 "${ea.asset}" 未在 #tx-assets-data 中找到`,
                `将 ${ea.asset} 放入 resources/<id>/assets/ 并重新构建`
              ));
            } else if (/^data:image\/(?:webp|png);base64,/i.test(val)) {
              const b64 = val.replace(/^data:image\/(?:webp|png);base64,/i, '');
              const byteLen = Buffer.from(b64, 'base64').length;
              if (byteLen < 60) {
                issues.push(makeIssue(
                  'G1_EQUIP_ASSET_INVALID',
                  'G1',
                  `equipmentAssets:${ea.id || ea.asset}`,
                  `器材素材 "${ea.asset}" 数据过小（${byteLen}B），疑似空图占位`,
                  '替换为真实的棚拍透明写实器材图'
                ));
              }
            } else if (/^data:model\/gltf(?:-binary|\+json);base64,/i.test(val)) {
              const b64 = val.replace(/^data:model\/gltf(?:-binary|\+json);base64,/i, '');
              const byteLen = Buffer.from(b64, 'base64').length;
              if (byteLen < 60) {
                issues.push(makeIssue(
                  'G1_EQUIP_ASSET_INVALID',
                  'G1',
                  `equipmentAssets:${ea.id || ea.asset}`,
                  `3D 模型素材 "${ea.asset}" 数据过小（${byteLen}B），疑似空占位`,
                  '替换为真实有效的 .glb/.gltf 模型文件'
                ));
              }
            } else if (/^\.?\/?assets\/.+\.(?:webp|png|glb|gltf)$/i.test(val) && !val.includes('..')) {
              const fullAsset = resolve(dirname(htmlPath), val);
              if (!existsSync(fullAsset) || !statSync(fullAsset).isFile()) {
                issues.push(makeIssue(
                  'G1_EQUIP_ASSET_404',
                  'G1',
                  `equipmentAssets:${ea.id || ea.asset}`,
                  `外置写实器材/模型素材不存在: ${val}`,
                  '确保随离线目录包完整拷贝 dist/<id>/assets/（含 assets/shared/）'
                ));
              } else {
                const fileSize = statSync(fullAsset).size;
                if (fileSize < 60) {
                  issues.push(makeIssue(
                    'G1_EQUIP_ASSET_INVALID',
                    'G1',
                    `equipmentAssets:${ea.id || ea.asset}`,
                    `外置素材 "${val}" 文件过小（${fileSize}B），疑似空占位`,
                    '替换为真实的棚拍透明写实器材图或有效 3D 模型'
                  ));
                }
              }
            } else {
              issues.push(makeIssue(
                'G1_EQUIP_ASSET_INVALID',
                'G1',
                `equipmentAssets:${ea.id || ea.asset}`,
                `器材素材 "${ea.asset}" 必须是有效 .webp/.png/.glb/.gltf 离线写实资源`,
                '使用 tools/prepare-asset.py 导出透明 WebP/PNG 或放入 ./assets/ 目录包'
              ));
            }
          }
        }
      }
    } catch (e) {
      issues.push(makeIssue('G1_CONTENT_PARSE', 'G1', 'tx-content-data', `内嵌 JSON 解析失败: ${e.message}`, '修复 content.json 语法'));
    }
  }

  // 6. 小手引导原图 SHA-256 核验（禁止拉伸/重绘/篡改原图）
  const officialHandPath = resolve(ROOT_DIR, 'specs', 'task-experiment-design', 'assets', 'guide-hand.png');
  if (existsSync(officialHandPath)) {
    const expectedSha = sha256File(officialHandPath);
    const handTag = cleanHtml.match(/<img\b[^>]*id\s*=\s*["']guideHand["'][^>]*>/i);
    if (!handTag) {
      issues.push(makeIssue('G1_NO_GUIDE_HAND', 'G1', '#guideHand', '缺少规范引导手元素 #guideHand', '恢复母版 #guideHand'));
    } else {
      const srcM = handTag[0].match(/\bsrc\s*=\s*["']([^"']+)["']/i);
      if (!srcM) {
        issues.push(makeIssue('G1_GUIDE_HAND_SRC', 'G1', '#guideHand', '引导手缺少 src', '由 build.mjs 注入官方 guide-hand.png'));
      } else if (srcM[1].startsWith('data:image/png;base64,')) {
        const buf = Buffer.from(srcM[1].slice('data:image/png;base64,'.length), 'base64');
        const actualSha = createHash('sha256').update(buf).digest('hex');
        if (actualSha !== expectedSha) {
          issues.push(makeIssue('G1_GUIDE_HAND_SHA', 'G1', '#guideHand', '内联小手图与规范原图 SHA-256 不一致', '禁止重绘/压缩 guide-hand.png，使用原图'));
        }
      } else {
        const assetFile = resolve(dirname(htmlPath), srcM[1]);
        if (!existsSync(assetFile)) {
          issues.push(makeIssue('G1_GUIDE_HAND_404', 'G1', '#guideHand', `外链小手图不存在: ${srcM[1]}`, '确保 assets/guide-hand.png 随包存在'));
        } else if (sha256File(assetFile) !== expectedSha) {
          issues.push(makeIssue('G1_GUIDE_HAND_SHA', 'G1', '#guideHand', '外链小手图与规范原图 SHA-256 不一致', '使用原字节 guide-hand.png'));
        }
      }
    }
  }

  return {
    gate: 'G1-结构与离线基线',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? '离线结构、契约、emoji 与原图哈希全部通过' : `发现 ${issues.length} 项结构/契约违规`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g1-static-contract.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g1-static-contract.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = runG1(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : 1);
}
