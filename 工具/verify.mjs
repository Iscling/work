#!/usr/bin/env node
/**
 * 资源静态门禁（M1–M20 / S2）
 * 用法：node 工具/verify.mjs <resourceDir> [--entry index.html] [--out verify-report.json]
 * 零依赖；只读；不修改资源。
 * 运行时门禁由 工具/运行时门禁.mjs 执行；人审 G00/G05/G07/G17 不在此脚本内。
 */
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const KB = 1024;
const MB = 1024 * KB;
const HARD = 'HARD';
const REPORT = 'REPORT';

function argValue(name, fallback) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const target = process.argv[2];
if (!target) {
  console.error('用法: node 工具/verify.mjs <resourceDir> [--out verify-report.json]');
  process.exit(2);
}

const root = path.resolve(target);
const entryName = argValue('--entry', 'index.html');
const acceptDir = path.join(path.dirname(root), path.basename(root) + '_验收');
const outPath = argValue('--out', path.join(acceptDir, 'reports', 'verify-report.json'));
const gates = [];

function gate(id, name, severity, status, evidence) {
  gates.push({ id, name, severity, status, evidence });
}

async function exists(p) {
  try { await stat(p); return true; } catch { return false; }
}

async function walk(dir, list = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return list; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await walk(full, list);
    else list.push(full);
  }
  return list;
}

function sizeOf(files) {
  return files.reduce((sum, f) => sum + (f.size || 0), 0);
}

/* 剥注释后再判，避免示例代码/注释里的 ?. 或 <video> 误报（探究学 0804/0806 实测踩坑） */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/(^|[^:"'`\\\w])\/\/[^\n]*/g, '$1');
}

/* 把同目录的本地外链 CSS/JS 内联后再判定，使开发形态（壳/shell.html）也能被检查。
   交付形态要求全内联；此处只为让同一套门禁既能查交付物、也能查源文件。
   M1 的体积仍按 index.html 原始字节计，不因内联而虚高。 */
async function inlineLocal(html, dir) {
  const jobs = [];
  html = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/rel\s*=\s*["']stylesheet["']/i.test(tag)) return tag;
    const m = /href\s*=\s*["']([^"']+)["']/i.exec(tag);
    if (!m || /^(https?:)?\/\//.test(m[1]) || m[1].startsWith('data:')) return tag;
    const key = '\u0000L' + jobs.length + '\u0000';
    jobs.push({ key, file: path.resolve(dir, m[1]) });
    return key;
  });
  html = html.replace(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>\s*<\/script>/gi, (tag, src) => {
    if (/^(https?:)?\/\//.test(src)) return tag;
    const key = '\u0000S' + jobs.length + '\u0000';
    jobs.push({ key, file: path.resolve(dir, src) });
    return key;
  });
  const loaded = await Promise.all(jobs.map(async (j) => {
    try {
      const text = await readFile(j.file, 'utf8');
      return j.key.charAt(1) === 'L' ? '<style>\n' + text + '\n</style>' : '<script>\n' + text + '\n</script>';
    } catch { return ''; }
  }));
  jobs.forEach((j, i) => { html = html.split(j.key).join(loaded[i]); });
  return html;
}

function base64Bytes(html) {
  let max = 0;
  const re = /;base64,([A-Za-z0-9+/=]+)/g;
  let m;
  while ((m = re.exec(html))) {
    const bytes = Math.floor((m[1].length * 3) / 4);
    if (bytes > max) max = bytes;
  }
  return max;
}

function validateLesson(lesson) {
  const errors = [];
  const need = ['schemaVersion', 'resourceId', 'ageBand', 'meta', 'layout', 'tasks', 'summary'];
  for (const k of need) if (!(k in lesson)) errors.push(`缺少 ${k}`);
  if (!['1.0.0', '1.1.0'].includes(lesson.schemaVersion)) errors.push('schemaVersion 必须为 1.0.0 或 1.1.0');
  if (!/^[a-z0-9][a-z0-9_-]{2,63}$/.test(lesson.resourceId || '')) errors.push('resourceId 不合法');
  if (!['primary', 'junior', 'senior'].includes(lesson.ageBand)) errors.push('ageBand 不合法');
  if (!['experiment', 'step', 'none'].includes(lesson.layout?.resetMode)) errors.push('resetMode 不合法');
  if (!['single', 'multiStep'].includes(lesson.layout?.taskHierarchyMode)) errors.push('taskHierarchyMode 不合法');
  if (!Array.isArray(lesson.tasks) || lesson.tasks.length < 1 || lesson.tasks.length > 6) errors.push('tasks 数量必须 1–6');
  if (lesson.layout?.taskHierarchyMode === 'multiStep') {
    for (const t of lesson.tasks || []) {
      if (!Array.isArray(t.steps) || t.steps.length < 2) errors.push(`多步骤模式下任务 ${t.id} 步骤数 < 2`);
    }
  }
  if (lesson.schemaVersion === '1.1.0') {
    for (const t of lesson.tasks || []) {
      for (const s of t.steps || []) {
        if (!s.interaction || (!s.interaction.operation && !s.interaction.nonEquipmentReason)) {
          errors.push(`步骤 ${t.id}${s.id} 缺 interaction.operation 或 nonEquipmentReason（1.1.0 必填其一）`);
        }
      }
    }
  }
  if (!Array.isArray(lesson.summary?.cards) || lesson.summary.cards.length < 2 || lesson.summary.cards.length > 4) {
    errors.push('summary.cards 必须 2–4 张');
  }
  if (lesson.visual) {
    if ('hotspotHighlight' in lesson.visual && lesson.visual.hotspotHighlight !== 'unspecified') errors.push('hotspotHighlight 必须为 unspecified');
    if ('equipmentNameDisplay' in lesson.visual && lesson.visual.equipmentNameDisplay !== 'unspecified') errors.push('equipmentNameDisplay 必须为 unspecified');
  }
  return errors;
}

async function main() {
  if (!(await exists(root))) {
    console.error(`目录不存在: ${root}`);
    process.exit(2);
  }
  if (!(await exists(path.join(root, entryName)))) {
    console.error(`缺少 ${entryName}`);
    process.exit(2);
  }

  const indexPath = path.join(root, entryName);
  const rawHtml = await readFile(indexPath, 'utf8');
  const html = await inlineLocal(rawHtml, root);
  const indexSize = (await stat(indexPath)).size;
  const allFiles = await walk(root);
  const assetDir = path.join(root, 'assets');
  const assetFiles = (await exists(assetDir)) ? await walk(assetDir) : [];

  // M1 体积
  const media = assetFiles.filter((f) => !/\.(svg|mp3|mp4)$/i.test(f));
  const mediaSize = sizeOf(await Promise.all(media.map(async (f) => ({ size: (await stat(f)).size }))));
  const totalSize = sizeOf(await Promise.all(allFiles.map(async (f) => ({ size: (await stat(f)).size }))));
  const m1 = [];
  if (indexSize > 600 * KB) m1.push(`index.html ${(indexSize / KB).toFixed(0)}KB > 600KB`);
  if (mediaSize > 3 * MB) m1.push(`assets 图片 ${(mediaSize / MB).toFixed(2)}MB > 3MB`);
  if (totalSize > 50 * MB) m1.push(`整包 ${(totalSize / MB).toFixed(1)}MB > 50MB`);
  gate('M1', '体积预算', HARD, m1.length ? 'FAIL' : 'PASS', m1.length ? m1.join('；') : `index ${(indexSize / KB).toFixed(0)}KB；assets 图片 ${(mediaSize / KB).toFixed(0)}KB；整包 ${(totalSize / MB).toFixed(2)}MB`);

  // M2 图片格式
  const badImages = assetFiles.filter((f) => /\.(png|jpe?g|gif)$/i.test(f));
  gate('M2', 'assets 无 PNG/JPEG/GIF', HARD, badImages.length ? 'FAIL' : 'PASS',
    badImages.length ? badImages.map((f) => path.relative(root, f)).join('；') : '全部为 WebP/SVG/音视频');

  // M3 base64
  const b64 = base64Bytes(html);
  gate('M3', 'index.html 无 ≥100KB base64', HARD, b64 >= 100 * KB ? 'FAIL' : 'PASS',
    b64 ? `最大内嵌 ${(b64 / KB).toFixed(0)}KB` : '未发现 base64');

  // M4 外链
  const external = [];
  if (/(src|href)\s*=\s*["']https?:/i.test(html)) external.push('html 外链');
  if (/url\(\s*["']?https?:/i.test(html)) external.push('CSS url 外链');
  if (/@import\s+url\(\s*["']?https?:/i.test(html)) external.push('@import 外链');
  gate('M4', '无外链 / 网络字体', HARD, external.length ? 'FAIL' : 'PASS', external.length ? external.join('；') : '未发现 http(s) 外链');

  // M5 音效
  const sfx = assetFiles.filter((f) => /\.mp3$/i.test(f));
  const sfxSizes = await Promise.all(sfx.map(async (f) => ({ f, size: (await stat(f)).size })));
  const sfxTotal = sfxSizes.reduce((s, x) => s + x.size, 0);
  const sfxBad = sfxSizes.filter((x) => x.size > 100 * KB || !/\/sfx_[a-z0-9_]+\.mp3$/i.test(x.f));
  const m5 = [];
  if (sfx.length > 5) m5.push(`音效 ${sfx.length} 个 > 5`);
  if (sfxTotal > 500 * KB) m5.push(`音效总量 ${(sfxTotal / KB).toFixed(0)}KB > 500KB`);
  if (sfxBad.length) m5.push(`命名或单文件超限：${sfxBad.map((x) => path.basename(x.f)).join('、')}`);
  gate('M5', '音效数量 / 体积 / 命名', HARD, m5.length ? 'FAIL' : 'PASS', m5.length ? m5.join('；') : `${sfx.length} 个，合计 ${(sfxTotal / KB).toFixed(0)}KB`);

  // M6 定时器与 observer（报告项）
  const setIntervals = (html.match(/setInterval\s*\(/g) || []).length;
  const observers = (html.match(/new\s+(ResizeObserver|MutationObserver)/g) || []).length;
  const disconnects = (html.match(/\.disconnect\s*\(/g) || []).length;
  const m6 = [];
  if (setIntervals > 0) m6.push(`setInterval ${setIntervals} 处，需确认未驱动动画/读数`);
  if (observers > disconnects) m6.push(`observer ${observers} 个，disconnect ${disconnects} 处，疑似未配对`);
  gate('M6', '定时器 / observer 配对', REPORT, m6.length ? 'REPORT' : 'PASS', m6.length ? m6.join('；') : '未发现风险');

  // M7 触屏拖拽
  const code = stripComments(html);
  const hasPointerDown = /pointerdown/.test(code);
  const m7 = [];
  if (hasPointerDown && !/touch-action\s*:\s*none/.test(code)) m7.push('有 pointerdown 但无 touch-action:none');
  if (hasPointerDown && !/pointercancel/.test(code)) m7.push('有拖拽但无 pointercancel');
  if (/mousedown/.test(code) && /mousemove/.test(code)) m7.push('疑似 mouse-only 拖动');
  if (/dataTransfer|draggable\s*=\s*["']true/i.test(code)) m7.push('使用了 HTML5 拖放 API（触屏不触发 dragstart）');
  gate('M7', 'Pointer Events / touch-action / pointercancel', HARD, m7.length ? 'FAIL' : 'PASS', m7.length ? m7.join('；') : '通过');

  // M8 选择与长按
  const m8 = [];
  if (!/user-select\s*:\s*none/.test(html)) m8.push('缺少 user-select:none');
  if (!/-webkit-touch-callout\s*:\s*none/.test(html)) m8.push('缺少 -webkit-touch-callout:none');
  gate('M8', '全局选择与长按', HARD, m8.length ? 'FAIL' : 'PASS', m8.length ? m8.join('；') : '通过');

  // M9 视频
  const hasVideo = /<video[\s>]/i.test(html);
  const m9 = [];
  if (hasVideo) {
    if (!/poster\s*=/.test(html)) m9.push('video 缺少 poster');
    if (!/controlsList\s*=/.test(html)) m9.push('video 缺少 controlsList');
  }
  gate('M9', '视频收窄与封面', HARD, m9.length ? 'FAIL' : 'PASS', hasVideo ? (m9.length ? m9.join('；') : '通过') : '未使用 video');

  // M10 拖拽松手
  const m10 = [];
  if (hasPointerDown) {
    for (const evt of ['pointercancel', 'lostpointercapture', 'releasePointerCapture', 'visibilitychange']) {
      if (!html.includes(evt)) m10.push(`缺少 ${evt}`);
    }
    if (!/getBoundingClientRect/.test(html)) m10.push('未见轮廓/矩形接触判定');
    if (!/blur/.test(html)) m10.push('缺少 window blur 收尾');
  }
  gate('M10', '拖拽结束路径 / 接触判定 / 吸附回位', HARD, m10.length ? 'FAIL' : 'PASS', hasPointerDown ? (m10.length ? m10.join('；') : '通过') : '未使用拖拽');

  // M11 安全区与居中
  const m11 = [];
  if (/calc\(\s*50%\s*[+-]/.test(html)) m11.push('出现 calc(50% ± 固定值)');
  if (!/lab__safe|safe-area|safety-area/.test(html)) m11.push('未见安全区容器标记');
  gate('M11', '三区预留 / 居中 ≤2px', HARD, m11.length ? 'FAIL' : 'PASS', m11.length ? m11.join('；') : '静态结构通过；≤2px 需运行时测量');

  // M12 Toast
  const m12 = [];
  if (!/white-space\s*:\s*nowrap/.test(html)) m12.push('Toast 未声明单行');
  if (!/620/.test(html)) m12.push('未见 620px 最大宽');
  if (!/3000|3\s*\*\s*1000/.test(html)) m12.push('未见 3 秒时长');
  gate('M12', 'Toast 单行 / 620 / 3s / 优先级', HARD, m12.length ? 'FAIL' : 'PASS', m12.length ? m12.join('；') : '通过');

  // M13 收起最细粒度
  const m13 = [];
  if (!/contextChip|context-chip|contextChip/.test(html)) m13.push('未见收起上下文浮层');
  gate('M13', '收起显示最细粒度步骤', HARD, m13.length ? 'FAIL' : 'PASS', m13.length ? m13.join('；') : '静态通过');

  // lesson.json（M17–M19 与 S2 共用）
  let lesson = null;
  let lessonErrors = ['缺少 lesson.json'];
  if (await exists(path.join(root, 'lesson.json'))) {
    try {
      lesson = JSON.parse(await readFile(path.join(root, 'lesson.json'), 'utf8'));
      lessonErrors = validateLesson(lesson);
    } catch (e) {
      lessonErrors = [`lesson.json 解析失败：${e.message}`];
    }
  }

  // M14 脚本语法基线（ES2015 上限，§3.3）
  const m14 = [];
  const optChain = code.match(/[\w)\]]\?\.[A-Za-z_$[(]/g) || [];
  const nullish = code.match(/(^|[^?])\?\?(?!=)/g) || [];
  const nullishAssign = code.match(/\?\?=/g) || [];
  if (optChain.length) m14.push(`可选链 ?. ${optChain.length} 处`);
  if (nullish.length) m14.push(`空值合并 ?? ${nullish.length} 处`);
  if (nullishAssign.length) m14.push(`??= ${nullishAssign.length} 处`);
  gate('M14', 'ES2015 语法基线（禁 ?. / ?? / ??=）', HARD, m14.length ? 'FAIL' : 'PASS',
    m14.length ? m14.join('；') : '未发现 ES2020+ 语法');

  // M15 ES2016+ 运行时 API（只报告，§3.3）
  const es2016 = code.match(/\bObject\.(entries|values|fromEntries|hasOwn)\b|\bArray\.prototype\.(includes|flat|flatMap)\b|\.replaceAll\s*\(|Promise\.(allSettled|any)\s*\(|\.finally\s*\(|\bstructuredClone\b/g) || [];
  const es2016Uniq = [...new Set(es2016)];
  gate('M15', 'ES2016+ 运行时 API', REPORT, es2016Uniq.length ? 'REPORT' : 'PASS',
    es2016Uniq.length ? `${es2016.length} 处：${es2016Uniq.join('、')}（只报告，需按学习机内核确认）` : '未发现');

  // M16 触屏双通道回退（报告项，待学习机内核版本确认）
  const m16 = [];
  if (hasPointerDown && !/touchstart/.test(code)) m16.push('仅 pointerdown，无 touchstart 回退');
  gate('M16', 'Pointer 与 touch 双通道回退', REPORT, m16.length ? 'REPORT' : 'PASS',
    m16.length ? `${m16.join('；')}（Chromium <55 / X5 内核不触发 Pointer Events）` : '通过或未使用拖拽');

  // M17 上屏 emoji（学习机字体缺字形 → 豆腐块）
  const ALLOWED_EMOJI = '★☆✓✔✗✘✕✖';
  const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
  function scanEmoji(text, where, out) {
    let m;
    EMOJI_RE.lastIndex = 0;
    while ((m = EMOJI_RE.exec(text))) {
      const ch = m[0];
      if (ALLOWED_EMOJI.indexOf(ch) > -1) continue;
      out.push({ ch, where, high: ch.codePointAt(0) >= 0x1F900 });
    }
  }
  const emojiHits = [];
  scanEmoji(code, 'index.html', emojiHits);
  if (lesson) scanEmoji(JSON.stringify(lesson), 'lesson.json', emojiHits);
  const emojiSummary = {};
  emojiHits.forEach((h) => { emojiSummary[h.ch] = (emojiSummary[h.ch] || 0) + 1; });
  const emojiList = Object.keys(emojiSummary).map((ch) => `U+${ch.codePointAt(0).toString(16).toUpperCase()} ×${emojiSummary[ch]}`);
  const emojiHigh = emojiHits.some((h) => h.high);
  gate('M17', '上屏字符无白名单外 emoji', HARD, emojiHits.length ? 'FAIL' : 'PASS',
    emojiHits.length
      ? `${emojiList.join('、')}${emojiHigh ? '（含 U+1F900+ 高位 emoji）' : ''}；白名单仅 ${ALLOWED_EMOJI}`
      : '未发现白名单外 emoji');

  // M18 单任务不得出现任务编号（规范 §4.5 / G04）
  const m18 = [];
  const taskCount = lesson && Array.isArray(lesson.tasks) ? lesson.tasks.length : null;
  if (taskCount === 1) {
    if (/任务\s*1\s*[：:]/.test(code)) m18.push('出现「任务 1：」');
    if (/任务\s*1\s*\/\s*1/.test(code)) m18.push('出现「任务 1 / 1」');
    if (/任务\s*1\s*of\s*1/i.test(code)) m18.push('出现「任务 1 of 1」');
  }
  gate('M18', '单任务不显示任务编号与圆点', HARD,
    taskCount === null ? 'PASS' : (m18.length ? 'FAIL' : 'PASS'),
    taskCount === null ? '缺少 lesson.json，无法判定任务数' : (taskCount !== 1 ? '多任务资源，不适用' : (m18.length ? m18.join('；') : '未发现任务编号')));

  // M19 规范偏离（色板 / 圆角 / 字号 / 渐变；命中禁用色时 FAIL）
  const PALETTE = new Set(['#3c94ff', '#009efb', '#ff6868', '#67c23a', '#ffa100', '#8961cd',
    '#333333', '#ffffff', '#f4f7fa', '#eff3f8']);
  const RGBA_OK = /^rgba?\(\s*(11,\s*18,\s*36|60,\s*148,\s*255|0,\s*0,\s*0|255,\s*255,\s*255)\s*,/;
  /* 圆角档位（profiles/junior.json）：外框 24、内层 14–18、按钮 12、直角 0 */
  const inRadiusBand = (n) => n === 0 || n === 12 || n === 24 || (n >= 14 && n <= 18);
  const FONTS = new Set(['10', '12', '13', '14', '15', '16', '17']);
  const styleBlocks = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
  const offColor = new Set();
  const offRadius = new Set();
  const offFont = new Set();
  let gradientButtons = 0;
  let forbiddenColor = false;
  for (const m of styleBlocks.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = m[2];
    if (/(?:^|;)\s*(?:color|background|background-color|border|border-color)\s*:/i.test(body) && /linear-gradient\s*\(/i.test(body)) gradientButtons++;
    for (const d of body.split(';')) {
      const i = d.indexOf(':');
      if (i < 0) continue;
      const k = d.slice(0, i).trim().toLowerCase();
      const v = d.slice(i + 1).trim();
      if (/^(color|background|background-color|border|border-color)$/.test(k)) {
        for (const h of v.match(/#[0-9a-fA-F]{3,8}/g) || []) {
          let low = h.toLowerCase();
          if (low.length === 4) low = '#' + low[1] + low[1] + low[2] + low[2] + low[3] + low[3];
          if (low === '#ff00cc') forbiddenColor = true;
          else if (!PALETTE.has(low)) offColor.add(low);
        }
        for (const r of v.match(/rgba?\([^)]*\)/g) || []) {
          if (!RGBA_OK.test(r.replace(/\s+/g, ' '))) offColor.add(r);
        }
      }
      if (k === 'border-radius') {
        for (const n of v.match(/\d+/g) || []) {
          if (!inRadiusBand(Number(n)) && !/%/.test(v) && !/999/.test(v)) offRadius.add(n + 'px');
        }
      }
      if (k === 'font-size') {
        const px = /^(\d+(?:\.\d+)?)px$/.exec(v);
        if (px && !FONTS.has(px[1])) offFont.add(v);
      }
    }
  }
  const m19 = [];
  if (offColor.size) m19.push(`色板外 ${offColor.size} 个：${[...offColor].slice(0, 6).join('、')}${offColor.size > 6 ? ' …' : ''}`);
  if (offRadius.size) m19.push(`圆角档位外：${[...offRadius].join('、')}`);
  if (offFont.size) m19.push(`字号档位外：${[...offFont].join('、')}`);
  if (gradientButtons) m19.push(`渐变填充 ${gradientButtons} 处`);
  if (forbiddenColor) m19.push('命中禁用色 #FF00CC');
  gate('M19', '规范偏离（色板 / 圆角 / 字号 / 渐变）', REPORT,
    forbiddenColor ? 'FAIL' : (m19.length ? 'REPORT' : 'PASS'),
    m19.length ? m19.join('；') + '（自定义插画色可豁免，需在设计单说明）' : '未发现偏离');

  // M20 交互契约绑定（1.1.0 硬门禁；1.0.0 记 INTERACTION_DEGRADED）
  const OPERATIONS = ['o1_click', 'o2_drag', 'o3_hold', 'o4_trace', 'o5_rotate', 'o6_pour', 'compound'];
  const OP_TYPE = {
    o1_click: 'click_hotspot', o3_hold: 'click_hotspot', o5_rotate: 'click_hotspot',
    o2_drag: 'drag_drop', o4_trace: 'drag_drop', o6_pour: 'drag_drop'
  };
  const HARD_OPS = ['o1_click', 'o2_drag'];
  const BUTTON_TYPES = ['blocking_button', 'toggle', 'multi_button', 'slider', 'input'];
  const REASONS = ['safety_confirm', 'abstract_judgment', 'reading_input', 'other'];
  const m20 = [];
  const m20Warn = [];
  let m20Evidence = '';
  if (!lesson) {
    m20Evidence = '缺少 lesson.json，无法判定';
  } else if (lesson.schemaVersion !== '1.1.0') {
    m20Evidence = `schemaVersion ${lesson.schemaVersion}：交互契约未绑定器材，记 INTERACTION_DEGRADED；按 1.1.0 重做后本门禁生效`;
  } else {
    const equipment = new Map();
    const sceneEquipment = lesson.scene && Array.isArray(lesson.scene.equipment) ? lesson.scene.equipment : [];
    for (const e of sceneEquipment) equipment.set(e.id, e.interactive === true);
    const usedAsSource = new Set();
    let directCount = 0;

    const checkOp = (op, where) => {
      if (!op || !op.operation) { m20.push(`${where} 缺 operation`); return; }
      if (OPERATIONS.indexOf(op.operation) === -1) { m20.push(`${where} operation ${op.operation} 不在枚举内`); return; }
      if (op.operation === 'compound') { m20.push(`${where} compound 不得嵌套`); return; }
      if (op.type && OP_TYPE[op.operation] && OP_TYPE[op.operation] !== op.type) {
        m20.push(`${where} ${op.operation} 只能配 ${OP_TYPE[op.operation]}，实际 ${op.type}`);
      }
      for (const ref of [op.equipmentRef, op.sourceRef]) {
        if (ref && equipment.get(ref) === true) usedAsSource.add(ref);
      }
      if (HARD_OPS.indexOf(op.operation) > -1) {
        /* 拖拽的目标可以是 interactive=false（如培养箱），源必须 interactive=true */
        const isDrag = op.operation === 'o2_drag';
        if (!op.equipmentRef) m20.push(`${where} ${op.operation} 缺 equipmentRef`);
        else if (!equipment.has(op.equipmentRef)) m20.push(`${where} equipmentRef ${op.equipmentRef} 不在 scene.equipment`);
        else if (!isDrag && !equipment.get(op.equipmentRef)) m20.push(`${where} equipmentRef ${op.equipmentRef} 的 interactive 不为 true`);
        else directCount++;
        if (isDrag) {
          if (!op.sourceRef) m20.push(`${where} o2_drag 缺 sourceRef`);
          else if (!equipment.has(op.sourceRef)) m20.push(`${where} sourceRef ${op.sourceRef} 不在 scene.equipment`);
          else if (!equipment.get(op.sourceRef)) m20.push(`${where} sourceRef ${op.sourceRef} 的 interactive 不为 true`);
        }
      } else {
        m20Warn.push(`${where} ${op.operation}`);
      }
    };

    const tasks = Array.isArray(lesson.tasks) ? lesson.tasks : [];
    for (const t of tasks) {
      const before = directCount;
      for (const s of (t.steps || [])) {
        const it = s.interaction || {};
        const where = `${t.id}${s.id}`;
        if (it.operation === 'compound') {
          if (!Array.isArray(it.sequence) || it.sequence.length < 2) m20.push(`${where} compound 缺 sequence（≥2 项）`);
          else it.sequence.forEach((op, i) => checkOp(op, `${where}#${i + 1}`));
        } else if (it.operation) {
          if (BUTTON_TYPES.indexOf(it.type) > -1) m20.push(`${where} ${it.type} 不应声明 operation（按钮不是器材操作）`);
          else checkOp(it, where);
        } else if (BUTTON_TYPES.indexOf(it.type) > -1) {
          if (!it.nonEquipmentReason) m20.push(`${where} ${it.type} 缺 nonEquipmentReason`);
          else if (REASONS.indexOf(it.nonEquipmentReason) === -1) m20.push(`${where} nonEquipmentReason ${it.nonEquipmentReason} 不在四类内`);
        } else {
          m20.push(`${where} 既无 operation 也无 nonEquipmentReason`);
        }
      }
      if (directCount === before) m20.push(`任务 ${t.id} 无器材直操作`);
    }
    for (const [id, interactive] of equipment) {
      if (interactive && !usedAsSource.has(id)) m20.push(`器材 ${id} interactive=true 但未被引用为操作源`);
    }
    if (!equipment.size) m20.push('scene.equipment 为空，无法建立器材绑定');
    m20Evidence = m20.length
      ? m20.join('；')
      : (m20Warn.length ? `通过；${m20Warn.length} 处扩展原语只记录：${m20Warn.join('、')}` : '全部步骤已绑定器材或登记非器材理由');
  }
  /* 缺 lesson.json 由 S2 报（一键验收按交付物不全记 INCOMPLETE），M20 不重复判 FAIL */
  gate('M20', '交互契约绑定（器材 / operation / 覆盖率）', HARD,
    !lesson ? 'REPORT' : (m20.length ? 'FAIL' : 'PASS'),
    lesson ? m20Evidence : '缺少 lesson.json，交互契约无法判定（见 S2）');

  gate('S2', 'lesson.json schema 校验', HARD, lessonErrors.length ? 'FAIL' : 'PASS',
    lessonErrors.length ? lessonErrors.join('；') : '通过');

  /* 状态为 FAIL 即整单失败——报告级门禁（M19）只有命中禁用项时才置 FAIL，同样要挡门 */
  const hardFail = gates.some((g) => g.status === 'FAIL');
  const report = {
    resource: path.basename(root),
    generatedAt: new Date().toISOString(),
    staticResult: hardFail ? 'FAIL' : 'PASS',
    result: 'INCOMPLETE',
    resultReason: '运行时门禁由 工具/运行时门禁.mjs 执行；人审 G00/G05/G07/G17 未在本脚本执行；未验证 ≠ 已通过',
    gates,
    gatesNotRun: ['G00', 'G05', 'G07', 'G17']
  };

  await mkdir(path.dirname(outPath), { recursive: true });
  await writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  console.log(`\n报告已写入: ${outPath}`);
  process.exit(hardFail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
