#!/usr/bin/env node
import { mkdirSync, writeFileSync, existsSync } from 'fs';
import { resolve } from 'path';
import { ROOT_DIR } from './lib/common.mjs';

function parseArgs(argv) {
  const args = { id: null, title: null, resetMode: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--title' && argv[i + 1]) { args.title = argv[++i]; }
    else if (a.startsWith('--title=')) { args.title = a.slice('--title='.length); }
    else if ((a === '--reset' || a === '--reset-mode') && argv[i + 1]) { args.resetMode = argv[++i]; }
    else if (a.startsWith('--reset=')) { args.resetMode = a.slice('--reset='.length); }
    else if (a.startsWith('--reset-mode=')) { args.resetMode = a.slice('--reset-mode='.length); }
    else if (!a.startsWith('--') && !args.id) { args.id = a; }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.id || !/^[a-z0-9-]+$/.test(args.id)) {
  console.error('用法: node tools/init-experiment.mjs <experiment-id> --title "实验名称" --reset-mode <experiment|step|none>');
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
    title,
    subtitle: '在此填写顶部实验总览简介（避免与步骤卡片说明逐字重复）。',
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
    title: '实验完成',
    coreConclusion: '在此填写本实验的一句话核心科学结论。',
    conclusionCards: [
      { title: '关键操作', content: '在此总结关键规范动作。' },
      { title: '现象与规律', content: '在此总结观察到的现象与原理。' }
    ]
  }
};

const stageCss = `/* ${args.id} 实验舞台专属样式（右侧保持纯白通透 background: transparent，严禁底部灰蓝桌带，严禁 Grid/gap/clamp/inset） */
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
import { loadPlaywright, toFileUrl } from '../../tools/lib/common.mjs';

const htmlPath = process.argv[2];
if (!htmlPath) {
  console.error('用法: node verify_${args.id}.mjs <dist/index.html>');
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

console.log(`已初始化实验目录: ${dir}`);
console.log('下一步请按 SKILL.md Stage 1.5：');
console.log('  1. 在 content.json 的 equipmentAssets 中登记全部真实专业实验室器材及统一视角');
console.log('  2. 生成纯白棚拍器材图并通过 tools/prepare-asset.py 导出透明 .webp 至 assets/ 目录');
