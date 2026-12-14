#!/usr/bin/env node
import { mkdirSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { ROOT_DIR } from './lib/common.mjs';

const VALID_GRADES = ['primary-3-6', 'middle-7-9', 'high-10-12'];
const VALID_PARADIGMS = ['task-standard', 'task-semi-open', 'immersive'];
const VALID_ARCHETYPES = [
  'microscope',
  'variable-lab',
  'turntable-anatomy',
  'webgl-3d',
  'circuit-bench',
  'reagent-bench',
  'classify-sort',
  'custom'
];
const VALID_RESET_MODES = ['experiment', 'step', 'none'];

function parseArgs(argv) {
  const args = {
    id: null,
    title: null,
    resetMode: null,
    grade: 'middle-7-9',
    paradigm: 'task-standard',
    archetype: 'custom',
    engine: null
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title' && argv[i + 1]) { args.title = argv[++i]; }
    else if (a.startsWith('--title=')) { args.title = a.slice('--title='.length); }
    else if ((a === '--reset' || a === '--reset-mode') && argv[i + 1]) { args.resetMode = argv[++i]; }
    else if (a.startsWith('--reset=')) { args.resetMode = a.slice('--reset='.length); }
    else if (a.startsWith('--reset-mode=')) { args.resetMode = a.slice('--reset-mode='.length); }
    else if (a === '--grade' && argv[i + 1]) { args.grade = argv[++i]; }
    else if (a.startsWith('--grade=')) { args.grade = a.slice('--grade='.length); }
    else if (a === '--paradigm' && argv[i + 1]) { args.paradigm = argv[++i]; }
    else if (a.startsWith('--paradigm=')) { args.paradigm = a.slice('--paradigm='.length); }
    else if (a === '--archetype' && argv[i + 1]) { args.archetype = argv[++i]; }
    else if (a.startsWith('--archetype=')) { args.archetype = a.slice('--archetype='.length); }
    else if (a === '--engine' && argv[i + 1]) { args.engine = argv[++i]; }
    else if (a.startsWith('--engine=')) { args.engine = a.slice('--engine='.length); }
    else if (!a.startsWith('--') && !args.id) { args.id = a; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.id || !/^[a-z0-9-]+$/.test(args.id)) {
  console.error(
    '用法: node tools/init-experiment.mjs <experiment-id> --title "实验名称" --reset-mode <experiment|step|none> ' +
    '[--grade <primary-3-6|middle-7-9|high-10-12>] [--paradigm <task-standard|task-semi-open|immersive>] ' +
    '[--archetype <microscope|variable-lab|turntable-anatomy|webgl-3d|circuit-bench|reagent-bench|classify-sort|custom>] ' +
    '[--engine <name[,name2]>]'
  );
  process.exit(2);
}
if (!args.resetMode || !VALID_RESET_MODES.includes(args.resetMode)) {
  console.error('错误: 必须显式传入 --reset-mode <experiment|step|none>（也兼容 --reset；遵循规范必问重置策略，严禁默认）');
  process.exit(2);
}
if (!VALID_GRADES.includes(args.grade)) {
  console.error(`错误: 非法 --grade "${args.grade}"，允许值: ${VALID_GRADES.join(' | ')}`);
  process.exit(2);
}
if (!VALID_PARADIGMS.includes(args.paradigm)) {
  console.error(`错误: 非法 --paradigm "${args.paradigm}"，允许值: ${VALID_PARADIGMS.join(' | ')}`);
  process.exit(2);
}
if (!VALID_ARCHETYPES.includes(args.archetype)) {
  console.error(`错误: 非法 --archetype "${args.archetype}"，允许值: ${VALID_ARCHETYPES.join(' | ')}`);
  process.exit(2);
}

let engineField;
if (args.engine) {
  const parts = args.engine.split(',').map(s => s.trim()).filter(Boolean);
  for (const p of parts) {
    if (!/^[a-z0-9-]+$/.test(p)) {
      console.error(`错误: 非法 --engine 标识 "${p}"（仅允许小写字母、数字和连字符）`);
      process.exit(2);
    }
  }
  if (parts.length === 1) engineField = parts[0];
  else if (parts.length > 1) engineField = parts;
}

const title = args.title || '新互动实验';
const dir = resolve(ROOT_DIR, 'resources', args.id);
if (existsSync(dir)) {
  console.error('目录已存在，拒绝覆盖:', dir);
  process.exit(2);
}

mkdirSync(resolve(dir, 'assets'), { recursive: true });

const meta = {
  id: args.id,
  title,
  subtitle: '在此填写顶部实验总览简介（避免与步骤卡片说明逐字重复）。',
  gradeBand: args.grade,
  paradigm: args.paradigm,
  archetype: args.archetype,
  resetMode: args.resetMode,
  visualMode: 'photorealistic',
  showBackButton: true,
  learningGoal: '在此填写本实验核心教学目标（对应课程标准要求）。',
  textbookRefs: [],
  spoilerKeywords: []
};
if (engineField) {
  meta.engine = engineField;
}

const content = {
  meta,
  equipmentAssets: [
    {
      id: 'equip-main',
      name: '请填写专业实验室主器材名称（如 250 mL 高硼硅玻璃烧杯）',
      spec: '请填写专业物理材质与结构细节（如透明玻璃带倾倒嘴与白色清晰刻度）',
      asset: 'equip-main.webp',
      perspective: 'front',
      reviewStatus: 'pending'
    }
  ],
  tasks: [
    {
      id: 'step-1',
      title: '准备器材',
      description: '点击器材完成实验准备。',
      interaction: {
        kind: 'equipment-click',
        target: 'equip-main'
      }
    },
    {
      id: 'step-2',
      title: '观察与记录',
      description: '拖拽操作器材并观察现象变化。',
      interaction: {
        kind: 'equipment-drag',
        target: 'equip-target'
      }
    }
  ],
  summary: {
    mode: 'report',
    title: '实验报告单',
    experimentName: title,
    purpose: '在此填写本实验的探究目的与待验证问题。',
    phenomenon: '在此描述实验过程中观察到的关键现象变化。',
    process: [
      '步骤一：检查并准备实验器材。',
      '步骤二：按规范操作器材并记录观察结果。'
    ],
    includeTrialTable: false,
    conclusion: '在此填写基于实验现象得出的一句话核心科学结论。',
    notes: [
      '实验结束后按规范整理器材（涉及活体生物需放回自然环境）。'
    ]
  }
};

const stageCss = `/* ${args.id} 实验舞台专属样式（Chromium 94 基线：允许 Grid/gap/clamp/inset/aspect-ratio；仍禁用 :has()/dvh/svh/color-mix()/@container；右侧保持纯白通透 background: transparent，严禁底部灰蓝桌带） */
.exp-scene {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: transparent;
}
.exp-equip {
  position: absolute;
  min-width: 44px;
  min-height: 44px;
  touch-action: none;
}
.exp-prop-img {
  display: block;
  pointer-events: none;
  -webkit-user-drag: none;
  user-select: none;
}
`;

const stageJs = `(function (global) {
  'use strict';

  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var shellApi = null;
  var rootEl = null;

  var stageHooks = {
    mount: function (stageEl, api) {
      shellApi = api;
      rootEl = document.createElement('div');
      rootEl.className = 'exp-scene';
      stageEl.appendChild(rootEl);
    },
    onViewportResize: function () {
      // 在侧栏 320ms 展开/收起及窗口缩放期间每帧调用，保持实验对象尺寸不变并连续居中
    },
    onStepEnter: function (ctx) {
      // 按 ctx.taskId 渲染当前步器材、激活唯一投放目标及小手引导
      if (shellApi) {
        shellApi.setGuideTarget(null);
      }
    },
    onResetStep: function () {},
    onResetExperiment: function () {}
  };

  global.ExperimentShell.mount({
    meta: content.meta,
    tasks: content.tasks,
    summary: content.summary,
    stage: stageHooks
  });
})(window);
`;

const verifyJs = `#!/usr/bin/env node
import { mkdirSync } from 'fs';
import { resolve, join } from 'path';
import { ROOT_DIR, loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const EXP_ID = '${args.id}';

/**
 * 轻量步骤实拍截图助手：输出至 reports/<id>/shots/step-<stepName>.png，自动汇入教研审阅包 review-pack.html
 */
async function captureStep(page, expId, stepName) {
  const dir = resolve(ROOT_DIR, 'reports', expId, 'shots');
  mkdirSync(dir, { recursive: true });
  const safeName = String(stepName).replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'frame';
  const filePath = join(dir, \`step-\${safeName}.png\`);
  await page.screenshot({ path: filePath });
  return filePath;
}

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_${args.id}.mjs <dist/${args.id}/index.html>');
  process.exit(2);
}

const pw = await loadPlaywright();
if (!pw) {
  console.error('缺少 Playwright');
  process.exit(2);
}

const browser = await pw.chromium.launch();
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
  const state = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (!state || state.taskCount < 1) throw new Error('壳未成功挂载');
  await captureStep(page, EXP_ID, '01-initial');

  // TODO: 补全每一步正向操作、至少 1 次典型误操作纠偏 Toast（captureStep 可留存 error-* 帧）、重置流程及实验报告单总结断言
  if (errors.length) throw new Error('控制台存在错误: ' + errors.join('; '));
  console.log('PASS verify_${args.id}: 基础挂载通过（请补全完整业务步骤与误操作断言）');
  await browser.close();
  process.exit(0);
} catch (err) {
  console.error('FAIL verify_${args.id}:', err.message);
  await browser.close();
  process.exit(1);
}
`;

writeFileSync(resolve(dir, 'content.json'), JSON.stringify(content, null, 2) + '\n', 'utf8');
writeFileSync(resolve(dir, 'stage.css'), stageCss, 'utf8');
writeFileSync(resolve(dir, 'stage.js'), stageJs, 'utf8');
writeFileSync(resolve(dir, `verify_${args.id}.mjs`), verifyJs, 'utf8');

console.log(`已初始化实验目录: ${dir} (gradeBand=${args.grade}, paradigm=${args.paradigm}, archetype=${args.archetype}, resetMode=${args.resetMode}${engineField ? ', engine=' + (Array.isArray(engineField) ? engineField.join(',') : engineField) : ''})`);
console.log('下一步请按 SKILL.md v2.0 四角色协作流程推进：');
console.log('  1. 在 content.json 中完善 learningGoal、textbookRefs、spoilerKeywords、equipmentAssets（优先复用 @shared/ 共享库）与四段式 summary 报告单');
console.log('  2. 通过 tools/prepare-asset.py 准备透明 .webp 素材后，运行 npm run asset-board -- ' + args.id + ' 生成《素材科学性预审看板》');
console.log('  3. 编写 stage.css / stage.js / verify_' + args.id + '.mjs，执行 npm run build -- ' + args.id + ' && npm run verify -- ' + args.id);
