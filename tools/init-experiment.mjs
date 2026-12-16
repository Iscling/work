#!/usr/bin/env node
import { mkdirSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { ROOT_DIR, assertMinNodeVersion } from './lib/common.mjs';

assertMinNodeVersion();

function parseArgs(argv) {
  const args = { id: null, title: null, resetMode: null, subject: 'biology', gradeBand: 'middle-7-9' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title' && argv[i + 1]) { args.title = argv[++i]; }
    else if (a.startsWith('--title=')) { args.title = a.slice('--title='.length); }
    else if ((a === '--reset' || a === '--reset-mode') && argv[i + 1]) { args.resetMode = argv[++i]; }
    else if (a.startsWith('--reset=')) { args.resetMode = a.slice('--reset='.length); }
    else if (a.startsWith('--reset-mode=')) { args.resetMode = a.slice('--reset-mode='.length); }
    else if (a === '--subject' && argv[i + 1]) { args.subject = argv[++i]; }
    else if (a.startsWith('--subject=')) { args.subject = a.slice('--subject='.length); }
    else if ((a === '--grade' || a === '--grade-band') && argv[i + 1]) { args.gradeBand = argv[++i]; }
    else if (a.startsWith('--grade=')) { args.gradeBand = a.slice('--grade='.length); }
    else if (a.startsWith('--grade-band=')) { args.gradeBand = a.slice('--grade-band='.length); }
    else if (!a.startsWith('--') && !args.id) { args.id = a; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.id || !/^[a-z0-9-]+$/.test(args.id)) {
  console.error('用法: node tools/init-experiment.mjs <experiment-id> --title "实验名称" --reset-mode <experiment|step|none> [--subject primary-science|biology] [--grade primary-3-6|middle-7-9|high-10-12]');
  process.exit(2);
}
if (!args.resetMode || ['experiment', 'step', 'none'].indexOf(args.resetMode) === -1) {
  console.error('错误: 必须显式传入 --reset-mode <experiment|step|none>（也兼容 --reset；遵循规范必问重置策略，严禁默认）');
  process.exit(2);
}

const title = args.title || '新互动实验';
const dir = resolve(ROOT_DIR, 'resources', args.id);
if (existsSync(dir)) {
  console.error('目录已存在，拒绝覆盖:', dir);
  process.exit(2);
}

mkdirSync(resolve(dir, 'assets'), { recursive: true });

const content = {
  meta: {
    id: args.id,
    experimentType: 'task-experiment',
    title,
    subtitle: '在此填写顶部实验总览简介（避免与步骤卡片说明逐字重复，且不提前剧透结论）。',
    subject: args.subject,
    gradeBand: args.gradeBand,
    textbookRef: '请填写对应教材版本与章节（小科优先教科/苏教/大象版，生物按最新课标教材）',
    learningGoal: '请填写本实验的核心知识、科学思维与探究能力目标',
    coreQuestion: '请填写驱动本实验探究的核心科学问题',
    variables: {
      independent: '请填写自变量（本实验改变的条件）',
      dependent: '请填写因变量（观察或统计的结果）',
      controlled: ['请填写保持相同且适宜的控制变量']
    },
    resetMode: args.resetMode,
    visualMode: 'photorealistic',
    showBackButton: true
  },
  equipmentAssets: [
    {
      id: 'equip-main',
      name: '请填写专业实验室主器材名称（如 250 mL 高硼硅玻璃烧杯）',
      spec: '请填写专业物理材质与结构细节（如透明玻璃带倾倒嘴与白色清晰刻度）',
      asset: 'equip-main.webp',
      perspective: 'front'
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
    title: `${title} · 实验报告`,
    coreConclusion: '在特定且适宜的实验条件下，在此填写一句话核心科学结论（严禁绝对化表述）。',
    report: {
      phenomenon: '概括本实验观察到的关键现象与趋势（避免与左侧统计表逐行重复）。',
      conclusion: '基于观察记录与证据归纳出的严谨科学结论。',
      cautions: '关键操作规范、单一变量控制提醒、安全注意或适用条件说明。'
    }
  }
};

const stageCss = `/* ${args.id} 实验舞台专属样式（右侧保持纯白通透 background: transparent，严禁底部灰蓝桌带，严禁 :has()/dvh/color-mix/@container/原生&嵌套等 Cr94+ 特性） */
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

  // 约定：所有异步素材加载走 shellApi.loadAssetImage，所有必要 Canvas 2D 绘制走 shellApi.renderCanvas2d，
  // 所有帧动画走 shellApi.raf/cancelRaf，所有自定义 DOM 监听包一层 shellApi.runBoundary（由 build.mjs 与 G1/G9 强锁）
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
// TX_VERIFY_STUB: 请补全全步骤正向交互、误操作防呆/试错、重置恢复与实验报告单断言后删除本行标记
import { mkdirSync } from 'fs';
import { join } from 'path';
import { loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_${args.id}.mjs <dist/index.html>');
  process.exit(2);
}

const shotsDir = process.env.TX_SHOTS_DIR || '';
if (shotsDir) mkdirSync(shotsDir, { recursive: true });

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

async function snap(filename) {
  if (shotsDir) {
    await page.screenshot({ path: join(shotsDir, filename) });
  }
}

try {
  await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
  const state = await page.evaluate(() => window.__EXPERIMENT_SHELL__.getState());
  if (!state || state.taskCount < 1) throw new Error('壳未成功挂载');

  // 示例：在关键交互态/试错态/实验报告弹窗处调用 await snap('step2-trial.png') 自动落盘供人工读图核查
  await snap('step1-ready.png');

  throw new Error('TX_VERIFY_STUB: 尚未编写完整业务步骤、误操作纠偏、重置与报告单断言，请完善后删除占位抛错与顶部标记');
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

console.log(`已初始化实验目录: ${dir}`);
console.log('下一步请按 SKILL.md Stage 1.5：');
console.log('  1. 在 content.json 的 equipmentAssets 中登记全部真实专业实验室器材及统一视角');
console.log('  2. 生成纯白棚拍器材图并通过 tools/prepare-asset.py 导出透明 .webp 至 assets/ 目录');
console.log('  3. 运行 python3 tools/make-asset-review-sheet.py ' + args.id + ' 产出 AI 素材科学核验拼图板（红线 10）');
