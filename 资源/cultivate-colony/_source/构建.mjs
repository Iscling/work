#!/usr/bin/env node
/**
 * 培养细菌资源构建脚本
 *
 * 输入：_source/原始/样例.html（归档原样，只读）
 *       ../../壳/shell.css、shell.html、shell.js（母版壳，只读）
 * 输出：../index.html（上机包入口，单文件：壳 + 场景 + 适配层内联）
 *
 * 做法：按行号切片保留场景的 CSS / DOM / JS 主体，用定点替换摘掉
 *       样例自带的导航、任务板块、报告弹窗、HUD Toast、引导手等
 *       「已由壳接管」的部分。每处切片都带断言，源文件变了就直接报错，
 *       不产出静默错误的 index.html。
 *
 * 用法：node 资源/cultivate-colony/_source/构建.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');
const SRC = path.join(HERE, '原始/样例.html');
const OUT = path.resolve(HERE, '../index.html');

const SHELL_CSS = path.join(ROOT, '壳/shell.css');
const SHELL_HTML = path.join(ROOT, '壳/shell.html');
const SHELL_JS = path.join(ROOT, '壳/shell.js');
const LESSON = path.resolve(HERE, '../lesson.json');

function die(msg) {
  console.error('[构建失败] ' + msg);
  process.exit(1);
}

const lines = fs.readFileSync(SRC, 'utf8').split('\n');
const total = lines.length;
if (total < 2900) die('源文件行数异常：' + total);

function L(a, b) {
  if (a < 1 || b > total || a > b) die('切片越界：' + a + '-' + b + '（共 ' + total + ' 行）');
  return lines.slice(a - 1, b).join('\n');
}

/* 取一段并断言关键内容，防止源文件改动后静默产出错文件 */
function pick(a, b, expect) {
  const s = L(a, b);
  if (expect && !s.includes(expect)) {
    die('切片 ' + a + '-' + b + ' 未包含预期内容「' + expect + '」');
  }
  return s;
}

/* ---------------- 1. 场景 CSS ---------------- */

/* 385-416 是菌落实拍图与 photo-mode，图片删掉后整段失效，一并丢弃 */
const cssScene = pick(97, 658, '.workbench-viewport')
  .replace(/ {2}\/\* 培养完成后的菌落实拍图[\s\S]*?\.dish-stage\.photo-mode \.dish-bottom \{[\s\S]*?\n  \}\n\n/, '');
if (cssScene.includes('photo-mode')) die('photo-mode 样式未清理');

const cssSceneFixed = cssScene
  .replace('min-height: 500px;', 'min-height: 0;')
  .replace('left: 72%;', 'left: 66%;')
  /* 培养箱温度数码管 22px 不在字号档位内，收到最大档 17 */
  .replace('    font-size: 22px;', '    font-size: 17px;');
if (cssSceneFixed.includes('font-size: 22px')) die('未收敛 22px 字号');
if (cssSceneFixed.includes('min-height: 500px')) die('未替换 .workbench-viewport 的 min-height');
if (cssSceneFixed.includes('left: 72%')) die('未替换 .dish-stage 的 left');

const CSS = [
  '/* ===== 1. 壳：外壳布局（内联自 壳/shell.css） ===== */',
  fs.readFileSync(SHELL_CSS, 'utf8').trim(),
  '',
  '/* ===== 2. 场景：器材、台面与动画（切片自样例） ===== */',
  `/* 场景令牌与重置只作用于场景容器：不碰壳的 :root / *，避免与母版共有选择器产生差异 */
.workbench-viewport{--primary-color:#2c7be5;--bench-top:linear-gradient(180deg,#d8dee8 0%,#b8c4d4 25%,#8fa0b5 85%,#6e7f96 100%)}
.workbench-viewport,.workbench-viewport *{box-sizing:border-box;margin:0;padding:0;user-select:none;-webkit-user-select:none}`,
  cssSceneFixed,
  pick(835, 879, '.tp-actions .btn-action'),
  pick(1059, 1108, '.btn-action.primary'),
  pick(1182, 1230, '.qa-option'),
  '',
  '/* ===== 3. 迁移层：把场景塞进壳的三区布局 ===== */',
  `/* 场景铺满安全区并向下延伸 114px 盖住壳的操作带：台面连续，
   器材拿到接近原设计的可用高度，阻断式按钮与 flowBtn 同排不打架。 */
#labContent{position:relative}
.workbench-viewport{position:absolute;left:0;right:0;top:0;bottom:-114px;min-height:0;border-radius:0}
.workbench-viewport[data-stage="1"] #alcoholLamp,.workbench-viewport[data-stage="1"] #tubeRack,.workbench-viewport[data-stage="1"] #inoculationLoop,.workbench-viewport[data-stage="2"] #tubeRack,.workbench-viewport[data-stage="4"] #tubeRack,.workbench-viewport[data-stage="5"] #tubeRack,.workbench-viewport[data-stage="6"] #alcoholLamp,.workbench-viewport[data-stage="6"] #tubeRack,.workbench-viewport[data-stage="6"] #inoculationLoop,.workbench-viewport[data-stage="7"] #alcoholLamp,.workbench-viewport[data-stage="7"] #tubeRack,.workbench-viewport[data-stage="7"] #inoculationLoop{display:none!important}
/* 阻断式操作按钮：同一时刻只露出当前子步骤的那一个 */
.action-dock{position:absolute;left:12px;bottom:12px;z-index:88;display:flex;flex-direction:row;gap:8px;margin:0;max-width:calc(100% - 174px)}
.action-dock:empty{display:none}
.action-dock .btn-action{min-height:44px;height:auto;padding:8px 14px;border:1px solid rgba(11,18,36,.1);border-radius:12px;background:#fff;color:rgba(11,18,36,.9);font-size:13px;line-height:1.35;font-weight:600;white-space:normal;text-align:left;max-width:330px;box-shadow:0 6px 18px rgba(11,18,36,.18)}
.action-dock .btn-action[hidden]{display:none!important}
.action-dock .btn-action:not(:disabled){background:#009EFB;border-color:#009EFB;color:#fff}
/* 讨论题面板：覆盖场景上半区，内部滚动 */
.qa-panel{position:absolute;left:12px;right:12px;top:12px;bottom:64px;z-index:87;width:auto;overflow:auto;background:rgba(255,255,255,.97);border:1px solid rgba(11,18,36,.1);border-radius:18px;padding:14px;box-shadow:0 10px 28px rgba(11,18,36,.12)}
.qa-panel[hidden]{display:none!important}
.qa-panel h3{color:rgba(11,18,36,.9)!important}
.qa-block{background:#F4F7FA;border-color:rgba(11,18,36,.1);border-radius:14px;padding:12px;margin-bottom:12px}
.qa-block[hidden]{display:none!important}
.qa-q{color:rgba(11,18,36,.9);font-size:13px;line-height:1.5}
.qa-option{width:100%;min-height:40px;text-align:left;color:rgba(11,18,36,.75);font:inherit;font-size:13px;line-height:1.4}
button:focus-visible{outline:3px solid #3C94FF;outline-offset:3px}
@media(max-height:700px){.qa-panel{top:8px;bottom:60px}.incubator-box{max-height:90%;transform:scale(.9)}}
@media(prefers-reduced-motion:reduce){.workbench-viewport .interactive-elem,.dish-stage{transition:none!important}}`
].join('\n');

/* ---------------- 2. 场景 DOM ---------------- */

/* 1313 一行里挤了引导文本 / 操作区 / 问答区 / 点击区，只保留中间两个 */
const dockLine = pick(1313, 1313, 'id="actionToolbox"')
  .replace('<p id="stageGuideText" hidden></p>', '')
  .replace(/<button class="tap-zone"[^>]*><\/button>/, '')
  .trim();
if (!dockLine.includes('id="qaContainer"') || dockLine.includes('tapZone')) {
  die('操作区/问答区结构行改写失败');
}

const SCENE_DOM = [
  '    <div class="workbench-viewport" id="workbenchView" data-stage="1">',
  '      ' + dockLine,
  '',
  pick(1320, 1322, 'bench-surface'),
  pick(1324, 1324, 'lampGlow'),
  pick(1327, 1345, 'tubeRack'),
  pick(1348, 1351, 'dishCanvas'),
  pick(1354, 1356, 'dishLid'),
  '',
  pick(1359, 1365, 'inoculationLoop'),
  pick(1366, 1366, '</div>'),
  '',
  pick(1374, 1381, 'incubatorModal'),
  pick(1384, 1394, 'incubatorDoor'),
  '    </div>'
].join('\n');
['dishColonyPhoto', 'miniDishInIncubator', 'stageGuideText', 'stepChipFloat', 'btnNextStep'].forEach(t => {
  if (SCENE_DOM.includes(t)) die('场景 DOM 仍残留「' + t + '」');
});

/* ---------------- 3. 场景 JS ---------------- */

const jsState = pick(1450, 1470, 'const state = {')
  .replace('  currentStage: 1,', '  currentStage: 0,');
if (!jsState.includes('currentStage: 0')) die('未把 currentStage 初值改为 0');

const jsEngine = pick(1532, 1713, 'const CM = 37.8')
  .replace('const DISH_LEFT_PCT = 0.72;', 'const DISH_LEFT_PCT = 0.66;');
if (jsEngine.includes('DISH_LEFT_PCT = 0.72')) die('未替换 DISH_LEFT_PCT');

/* 样例自带的 HUD Toast / 下一步按钮 / 引导手 / 任务板块刷新，全部由壳接管 */
const CLEAN = [
  [/\s*document\.getElementById\('tapZone'\)\.hidden\s*=\s*[^;]+;/g, ''],
  [/\n[ \t]*const stageGuideText = document\.getElementById\('stageGuideText'\);?/g, ''],
  [/\n[ \t]*stageGuideText\.innerText = "[^"]*";/g, ''],
  [/\n[ \t]*showNext\(\d+\);/g, ''],
  [/\s*if \(window\.guideMotion\) window\.guideMotion\.refresh\(\);/g, ''],
  [/\n[ \t]*dishColonyPhoto\.classList\.(?:add|remove)\('visible'\);/g, ''],
  [/if \(!stageGuideText \|\| !actionToolbox \|\| !qaContainer\) return;/g,
    'if (!actionToolbox || !qaContainer) return;']
];
const clean = s => CLEAN.reduce((acc, [re, to]) => acc.replace(re, to), s);

const DOM_CACHE = `// DOM 元素缓存（场景静态挂在 #labContent 内，解析期即可取到）
const lampCap = document.getElementById('lampCap');
const lampGlow = document.getElementById('lampGlow');
const flameCanvas = document.getElementById('flameCanvas');
const dishStage = document.getElementById('dishStage');
const dishLid = document.getElementById('dishLid');
const dishLabelText = document.getElementById('dishLabelText');
const dishCanvas = document.getElementById('dishCanvas');
const dishCtx = dishCanvas.getContext('2d');
const tubeElem = document.getElementById('tubeElem');
const tubeStopper = document.getElementById('tubeStopper');
const inoculationLoop = document.getElementById('inoculationLoop');
const loopTip = document.getElementById('loopTip');
const loopShaft = document.getElementById('loopShaft');
const loopFilm = document.getElementById('loopFilm');
const incubatorModal = document.getElementById('incubatorModal');
const incubatorDoor = document.getElementById('incubatorDoor');
const incubationFill = document.getElementById('incubationFill');
const incubationTimerLabel = document.getElementById('incubationTimerLabel');
const ledTemp = document.getElementById('ledTemp');
const workbenchView = document.getElementById('workbenchView');
const alcoholLamp = document.getElementById('alcoholLamp');
const tubeRack = document.getElementById('tubeRack');
const actionToolbox = document.getElementById('actionToolbox');
const qaContainer = document.getElementById('qaContainer');`;

const SUBSTEP_API = `/* 子步骤完成：只刷新按钮显隐，进度推进交给壳的 flowBtn（G14 不放门禁） */
function completeSubstep(index) {
  const list = state.substepDone[state.currentStage - 1];
  if (list && index >= 0 && index < list.length) list[index] = true;
  syncBlockingActions();
}

/* 同一时刻只露出当前未完成子步骤对应的按钮，并标成引导目标（G13） */
function syncBlockingActions() {
  const list = state.substepDone[state.currentStage - 1] || [];
  const index = list.indexOf(false);
  Array.from(actionToolbox.querySelectorAll('.btn-action')).forEach((button, i) => {
    button.hidden = i !== index;
    if (i === index) button.setAttribute('data-guide-target', '');
    else button.removeAttribute('data-guide-target');
  });
  Array.from(qaContainer.querySelectorAll('.qa-option')).forEach(option => option.removeAttribute('data-guide-target'));
  const qa = qaContainer.querySelector('.qa-block:not([hidden]) .qa-option:not(:disabled)');
  if (state.currentStage === 7 && qa) qa.setAttribute('data-guide-target', '');
}

/* Toast 交给壳：level 1=提示，2=操作反馈（优先级由壳保证，G11） */
function showToast(text, isWarning) {
  if (state.currentStage === 1 && !isWarning) return;
  if (window.Lab && Lab.showToast) Lab.showToast(text, isWarning ? 1 : 2);
}`;

const STAGE_API = `/* 壳每次 render 都会回调 mount，进入同一阶段必须幂等 */
function enterStage(stageNum) {
  if (!stageNum || state.currentStage === stageNum) return;
  switchStage(stageNum);
}

function switchStage(stageNum) {
  state.currentStage = stageNum;
  state.stageDone = false;
  workbenchView.dataset.stage = String(stageNum);
  if (stageNum !== 6) incubatorModal.style.display = 'none';
  applyDishTransform();
  dishLid.classList.toggle('open-fully', stageNum === 7);
  renderSidebarUI();
  if (stageNum <= 5) resetLoopToRest();
  else inoculationLoop.style.display = 'none';
}`;

const CREATE_BTN = `function createBtn(text, onClick, isPrimary = false) {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn-action' + (isPrimary ? ' primary' : '');
  btn.innerText = text;
  btn.addEventListener('click', () => { if (btn.disabled) return; btn.disabled = true; onClick(); });
  return btn;
}`;

const CHECK_QA = `window.checkQA = function (el, qIndex, isCorrect) {
  const parent = el.parentElement;
  Array.from(parent.children).forEach(child => { child.classList.remove('selected-correct', 'selected-wrong'); });

  if (isCorrect) {
    el.classList.add('selected-correct');
    state.qaAnswered[qIndex - 1] = true;
    Array.from(parent.children).forEach(child => { child.disabled = true; });
    const nextBlock = parent.closest('.qa-block').nextElementSibling;
    if (nextBlock) {
      nextBlock.hidden = false;
      Array.from(nextBlock.querySelectorAll('.qa-option')).forEach(button => { button.disabled = false; });
    }
    completeSubstep(qIndex - 1);
    showToast('问题 ' + qIndex + ' 回答正确！');
  } else {
    el.classList.add('selected-wrong');
    state.qaAnswered[qIndex - 1] = false;
    showToast('回答有偏差，请重新思考。', true);
  }
  syncBlockingActions();
};`;

const RESET_AND_WIRE = `/* 全局重置：壳在「重置实验」确认后、重新渲染前回调 */
function resetExperiment() {
  animToken++;
  runningTimers.forEach(id => { clearInterval(id); clearTimeout(id); });
  runningTimers = [];
  runningFrames.forEach(id => cancelAnimationFrame(id));
  runningFrames = [];
  if (flameAnimationId) {
    cancelAnimationFrame(flameAnimationId);
    flameAnimationId = null;
  }

  Object.assign(state, {
    currentStage: 0,
    dishLabeled: false,
    isLampLit: false,
    lampCapRemoved: false,
    loopTemp: 25,
    isLoopSterilized: false,
    hasBacteriaOnLoop: false,
    dishLidState: 'closed',
    dishFlipped: false,
    streakCountZone1: 0,
    streakCountZone2: 0,
    streakCountZone3: 0,
    dishAngle: 0,
    dishInverted: false,
    incubationProgress: 0,
    coloniesGrown: false,
    qaAnswered: [false, false, false],
    stageDone: false,
    substepDone: SUBSTEPS.map(steps => steps.map(() => false))
  });

  streaksZone1 = [];
  streaksZone2 = [];
  streaksZone3 = [];
  colonies = [];

  lampCap.classList.remove('removed');
  lampGlow.classList.remove('lit');
  fCtx.clearRect(0, 0, 100, 100);

  dishLabelText.classList.remove('visible');
  dishLid.classList.remove('ajar', 'open-fully');
  dishStage.classList.remove('flipping');

  tubeStopper.classList.remove('opened');
  tubeElem.style.transform = 'rotate(0deg)';

  inoculationLoop.classList.remove('glowing');
  inoculationLoop.style.transition = '';
  loopFilm.classList.remove('active');

  incubatorModal.classList.remove('show');
  incubatorModal.style.display = 'none';
  incubatorDoor.classList.remove('opened');
  incubationFill.style.width = '0%';
  incubationTimerLabel.innerText = '培养进度：0 / 24 小时';

  renderDishCanvas();
  switchStage(1);
  resetLoopToRest();
}

/* 挂到壳：壳负责状态机，场景只负责「当前是第几步」与自身清理 */
Lab.onReset(resetExperiment);
Lab.mount(function (container, task, step) {
  const lesson = Lab.state.lesson;
  if (!lesson) return;
  const globalIndex = lesson.tasks.slice(0, Lab.state.taskIndex)
    .reduce((n, t) => n + t.steps.length, 0) + Lab.state.stepIndex;
  enterStage(globalIndex + 1);
});`;

const JS = [
  '(function () {',
  "'use strict';",
  pick(1424, 1449, 'const STAGES = ['),
  jsState,
  '',
  DOM_CACHE,
  '',
  jsEngine,
  '',
  SUBSTEP_API,
  '',
  pick(1812, 1966, 'renderDishCanvas'),
  '',
  STAGE_API,
  '',
  clean(pick(1993, 2215, 'function renderSidebarUI()')),
  '',
  CREATE_BTN,
  '',
  clean(pick(2225, 2511, 'labelDishAnimation')),
  '',
  pick(2513, 2543, 'function renderQABlocks()'),
  '',
  CHECK_QA,
  '',
  pick(2704, 2712, 'function resetLoopToRest()'),
  '',
  RESET_AND_WIRE,
  '',
  pick(2733, 2748, 'ResizeObserver'),
  '})();'
].join('\n');

/* 生成后自检：样例自带的壳级元素不许再出现 */
['tapZone', 'stageGuideText', 'showNext', 'guideMotion', 'dishColonyPhoto',
  'btnNextStep', 'stepChipFloat', 'taskStageBadge', 'taskStatusPill', 'taskSteps',
  'toastMessage', 'hudToastContainer', 'reportOverlay', 'reportDetails',
  'btnResetAll', 'photo-mode', 'initStepper', 'positionToast', 'hideNext',
  'min-height: 500px', 'data:image'].forEach(token => {
  if (JS.includes(token)) die('生成脚本仍残留「' + token + '」');
});

/* 括号配平粗检：切片切掉闭合括号时立刻暴露 */
function balanced(src) {
  let depth = 0;
  for (const ch of src) {
    if (ch === '{' || ch === '(' || ch === '[') depth++;
    else if (ch === '}' || ch === ')' || ch === ']') depth--;
    if (depth < 0) return false;
  }
  return depth === 0;
}
if (!balanced(JS)) die('生成脚本括号不配平');

/* ---------------- 4. 组装 index.html ---------------- */

const lesson = JSON.parse(fs.readFileSync(LESSON, 'utf8'));
const shellHtml = fs.readFileSync(SHELL_HTML, 'utf8');
const shellJs = fs.readFileSync(SHELL_JS, 'utf8');

const ANCHORS = ['<link rel="stylesheet" href="shell.css">',
  '<div class="lab__content" id="labContent"></div>',
  '<script src="shell.js"></script>',
  '<title>任务式实验 · 壳</title>'];
ANCHORS.forEach(a => { if (!shellHtml.includes(a)) die('壳结构变化：找不到 ' + a); });

const html = shellHtml
  .replace('<link rel="stylesheet" href="shell.css">', '<style>\n' + CSS + '\n</style>')
  .replace('<div class="lab__content" id="labContent"></div>',
    '<div class="lab__content" id="labContent">\n' + SCENE_DOM + '\n    </div>')
  .replace('<script src="shell.js"></script>',
    '<script>window.__LESSON__ = ' + JSON.stringify(lesson) + ';</script>\n' +
    '<script>\n' + shellJs.trim() + '\n</script>\n\n<script>\n' + JS + '\n</script>')
  .replace('<title>任务式实验 · 壳</title>',
    '<title>' + lesson.meta.title + '</title>');

if (html.includes('<link rel="stylesheet"') || html.includes('<script src=')) {
  die('仍有外链样式或脚本，未完成内联');
}
if (html.includes('data:image') || html.includes('<!--aigc-badge-->')) {
  die('仍残留内嵌图片或外部角标');
}

/* 产物已在 1.0.0 基础上手工升级到 1.1.0（7 步器材交互，见 迁移对照.md §6），
 * 那些代码不在样例切片里，重跑本脚本会把它们覆盖回纯按钮版本。
 * 默认拒绝覆盖；确需回到样例切片版时显式加 --force。 */
const FORCE = process.argv.includes('--force');
if (!FORCE && fs.existsSync(OUT) && fs.readFileSync(OUT, 'utf8').includes('4.5 器材交互')) {
  die('index.html 已含 1.1.0 器材交互改造，重跑会覆盖它。确认回退请加 --force。');
}

fs.writeFileSync(OUT, html.replace(/\n{3,}/g, '\n\n'), 'utf8');
console.log('已生成 ' + path.relative(ROOT, OUT) + '（' + fs.statSync(OUT).size + ' 字节，' +
  html.split('\n').length + ' 行）');
