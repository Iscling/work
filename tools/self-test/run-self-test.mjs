#!/usr/bin/env node
/**
 * 工作流自身负向回归测试（self-test v2.0）
 * 故意制造典型破损与违规产物，断言 G1/G2(Cr94)/G9/validator 必须 100% 精准拦截，防止门禁退化放水。
 */
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { ROOT_DIR } from '../lib/common.mjs';
import { validateContent } from '../lib/content-validator.mjs';
import { runG1 } from '../gates/g1-static-contract.mjs';
import { runG2 } from '../gates/g2-cr94-baseline.mjs';
import { runG9 } from '../gates/g9-pedagogical-compliance.mjs';

const tmpDir = mkdtempSync(join(tmpdir(), 'science-lab-selftest-'));

const guideB64 = readFileSync(resolve(ROOT_DIR, 'template', 'assets', 'guide-hand.png')).toString('base64');
const validContent = {
  meta: { id: 'probe-exp', title: '测试实验', resetMode: 'none', visualMode: 'photorealistic', showBackButton: true },
  equipmentAssets: [
    {
      id: 'beaker',
      name: '250 mL 高硼硅玻璃烧杯',
      spec: '透明高硼硅玻璃带倾倒嘴与清晰刻度线',
      asset: 'beaker.png',
      perspective: 'front'
    }
  ],
  tasks: [
    { id: 't1', title: '准备器材', description: '点击烧杯准备溶液', interaction: { kind: 'equipment-click', target: 'beaker' } },
    { id: 't2', title: '观察记录', description: '拖拽滴管完成滴加', interaction: { kind: 'equipment-drag', target: 'beaker' } }
  ],
  summary: {
    title: '实验完成',
    coreConclusion: '核心实验结论。',
    conclusionCards: [
      { title: '结论一', content: '要点一说明。' },
      { title: '结论二', content: '要点二说明。' }
    ]
  }
};

function makeMinimalHtml(overrides = {}) {
  const tokens = overrides.tokensCss || ':root { --canvas: #F2F9FE; }';
  const guard = overrides.guardCss || 'body { -webkit-tap-highlight-color: transparent; user-select: none; -webkit-touch-callout: none; overscroll-behavior: none; touch-action: manipulation; }';
  const stageCss = overrides.stageCss || '.box { width: 50px; touch-action: none; }';
  const contentJson = JSON.stringify(overrides.content || validContent);
  const assetsJson = JSON.stringify(overrides.assetsMap !== undefined ? overrides.assetsMap : { 'beaker.png': `data:image/png;base64,${guideB64}` });
  const stageJs = overrides.stageJs || '(function(){ document.addEventListener("contextmenu",function(e){e.preventDefault();}); document.addEventListener("dragstart",function(e){e.preventDefault();}); document.addEventListener("gesturestart",function(e){e.preventDefault();}); var x = 1 < 2 ? 0.9 : 1; })();';
  const extraBody = overrides.extraBody || '';
  return `<!DOCTYPE html>
<html lang="zh-CN" data-reset-mode="${(overrides.content || validContent).meta.resetMode || 'none'}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
  <title>测试</title>
  <style id="tx-tokens-style">${tokens}</style>
  <style id="tx-guard-style">${guard}</style>
  <style id="tx-stage-style">${stageCss}</style>
</head>
<body>
  <!-- tx-task-experiment-shell-start -->
  <img id="guideHand" src="data:image/png;base64,${guideB64}" alt="">
  ${extraBody}
  <!-- tx-task-experiment-shell-end -->
  <script id="tx-content-data" type="application/json">${contentJson}</script>
  <script id="tx-assets-data" type="application/json">${assetsJson}</script>
  <script id="tx-stage-script">${stageJs}</script>
</body>
</html>`;
}

const cases = [
  {
    name: '0. 合法基线样本（含合法 ES5 三元 p<.88?.9:x，不得误报）',
    run: () => {
      const f = join(tmpDir, 'ok.html');
      writeFileSync(f, makeMinimalHtml({
        stageJs: '(function(){ document.addEventListener("contextmenu",function(){}); document.addEventListener("dragstart",function(){}); document.addEventListener("gesturestart",function(){}); var p = 0.5; var v = p<.88?.9:1; })();'
      }));
      const r1 = runG1(f);
      const r2 = runG2(f);
      return r1.status === 'PASS' && r2.status === 'PASS';
    }
  },
  {
    name: '1. 缺失 resetMode 必须被校验器拦截',
    run: () => {
      const bad = JSON.parse(JSON.stringify(validContent));
      delete bad.meta.resetMode;
      const r = validateContent(bad);
      return !r.valid && r.issues.some(i => i.code === 'RESET_MODE_REQUIRED');
    }
  },
  {
    name: '2. 仅部分任务含 substeps（不满足全任务>=2步）必须被拦截',
    run: () => {
      const bad = JSON.parse(JSON.stringify(validContent));
      bad.tasks[0].substeps = [{ id: 's1', title: '子步1' }, { id: 's2', title: '子步2' }];
      const r = validateContent(bad);
      return !r.valid && r.issues.some(i => i.code === 'MULTISTEP_PARTIAL');
    }
  },
  {
    name: '3. 全按钮伪互动（无器材直操 + blocking-button 无举证）必须被拦截',
    run: () => {
      const bad = JSON.parse(JSON.stringify(validContent));
      bad.tasks[0].interaction = { kind: 'blocking-button' };
      bad.tasks[1].interaction = { kind: 'blocking-button', reason: '无器材' };
      const r = validateContent(bad);
      return !r.valid && r.issues.some(i => i.code === 'BUTTON_NEEDS_REASON') && r.issues.some(i => i.code === 'NO_EQUIPMENT_INTERACTION');
    }
  },
  {
    name: '4. Chromium 94 合法现代语法（?. / ?? / async-await / Grid / gap / ResizeObserver）不得误报',
    run: () => {
      const f = join(tmpDir, 'cr94-ok.html');
      writeFileSync(f, makeMinimalHtml({
        stageCss: '.grid { display: grid; gap: 8px; inset: 0; width: clamp(10px, 5vw, 20px); aspect-ratio: 4/3; }',
        stageJs: '(async function(){ document.addEventListener("contextmenu",function(){}); document.addEventListener("dragstart",function(){}); document.addEventListener("gesturestart",function(){}); var a = window?.foo ?? 1; var v = Object.values({x:1}); var ro = typeof ResizeObserver; })();'
      }));
      const r = runG2(f);
      return r.status === 'PASS';
    }
  },
  {
    name: '5. Chromium 95+ 禁用 JS API（structuredClone / .inert / .toSorted / Object.groupBy）必须被 G2 拦截',
    run: () => {
      const f = join(tmpDir, 'cr95api.html');
      writeFileSync(f, makeMinimalHtml({
        stageJs: '(function(){ var c = structuredClone({}); document.body.inert = true; var s = [3,1].toSorted(); var g = Object.groupBy([], function(x){return x;}); })();'
      }));
      const r = runG2(f);
      const codes = new Set(r.issues.map(i => i.code));
      return r.status === 'FAIL' && codes.has('G2_API_GLOBAL') && codes.has('G2_API_INERT') && codes.has('G2_API_METHOD') && codes.has('G2_API_STATIC');
    }
  },
  {
    name: '6. Chromium 95+ 禁用 CSS（:has / dvh / color-mix / @container / @layer / 原生嵌套 &）必须被 G2 拦截',
    run: () => {
      const f = join(tmpDir, 'css95.html');
      writeFileSync(f, makeMinimalHtml({
        stageCss: '@layer base { .x:has(.y) { height: 100dvh; color: color-mix(in srgb, red 50%, blue); container-type: inline-size; & .child { width: 10px; } } }'
      }));
      const r = runG2(f);
      const codes = new Set(r.issues.map(i => i.code));
      return r.status === 'FAIL' && codes.has('CSS_HAS') && codes.has('CSS_DVH') && codes.has('CSS_COLOR_MIX') && codes.has('CSS_CONTAINER') && codes.has('CSS_AT_LAYER');
    }
  },
  {
    name: '7. 舞台脚本动态 createElement("style") 逃逸必须被 G2 拦截',
    run: () => {
      const f = join(tmpDir, 'dynstyle.html');
      writeFileSync(f, makeMinimalHtml({ stageJs: 'var s = document.createElement("style");' }));
      const r = runG2(f);
      return r.status === 'FAIL' && r.issues.some(i => i.code === 'G2_DYNAMIC_STYLE');
    }
  },
  {
    name: '8. 设计稿标注色 #FF00CC 与高位 emoji（含 U+2B50 ⭐）必须被 G1 拦截',
    run: () => {
      const f = join(tmpDir, 'emoji.html');
      writeFileSync(f, makeMinimalHtml({ stageCss: '.x { color: #FF00CC; }', extraBody: '<div>太棒了⭐</div>' }));
      const r = runG1(f);
      return r.status === 'FAIL' && r.issues.some(i => i.code === 'G1_MAGENTA_SPEC') && r.issues.some(i => i.code === 'G1_EMOJI_HTML');
    }
  },
  {
    name: '9. HTML5 拖放 draggable="true" 与 @font-face 随包字体必须被拦截',
    run: () => {
      const f = join(tmpDir, 'dnd.html');
      writeFileSync(f, makeMinimalHtml({
        tokensCss: '@font-face { font-family: X; src: url(x.woff); }',
        stageJs: 'var el = document.body; el.innerHTML = "<div draggable=\\"true\\"></div>";'
      }));
      const r1 = runG1(f);
      const r2 = runG2(f);
      return r1.status === 'FAIL' && r1.issues.some(i => i.code === 'G1_FONT_FACE') &&
        r2.status === 'FAIL' && r2.issues.some(i => i.code === 'G2_HTML5_DND');
    }
  },
  {
    name: '10. 注释中的禁用写法不得触发误报',
    run: () => {
      const f = join(tmpDir, 'comments.html');
      writeFileSync(f, makeMinimalHtml({
        stageCss: '/* display: grid; gap: 10px; color: #FF00CC; */ .ok { color: #3C94FF; }',
        stageJs: '/* ⭐ ResizeObserver draggable="true" */ (function(){ document.addEventListener("contextmenu",function(){}); document.addEventListener("dragstart",function(){}); document.addEventListener("gesturestart",function(){}); })();'
      }));
      const r1 = runG1(f);
      const r2 = runG2(f);
      return r1.status === 'PASS' && r2.status === 'PASS';
    }
  },
  {
    name: '11. 并列兄弟 <button> 不得误报，真实嵌套 <button><button> 必须被拦截',
    run: () => {
      const okFile = join(tmpDir, 'sibling-btn.html');
      writeFileSync(okFile, makeMinimalHtml({
        extraBody: '<button type="button">返回</button><button type="button">下一步</button>'
      }));
      const badFile = join(tmpDir, 'nested-btn.html');
      writeFileSync(badFile, makeMinimalHtml({
        extraBody: '<button type="button"><span>外层</span><button type="button">内层</button></button>'
      }));
      const rOk = runG1(okFile);
      const rBad = runG1(badFile);
      return rOk.status === 'PASS' && rBad.status === 'FAIL' && rBad.issues.some(i => i.code === 'G1_NESTED_BUTTON');
    }
  },
  {
    name: '12. 缺失写实器材清单、用 .svg 充数或缺失 #tx-assets-data 栅格图必须被拦截',
    run: () => {
      const noEquip = JSON.parse(JSON.stringify(validContent));
      delete noEquip.equipmentAssets;
      const rNoEquip = validateContent(noEquip);

      const svgEquip = JSON.parse(JSON.stringify(validContent));
      svgEquip.equipmentAssets[0].asset = 'fake-beaker.svg';
      const rSvg = validateContent(svgEquip);

      const missingAssetHtml = join(tmpDir, 'missing-equip-asset.html');
      writeFileSync(missingAssetHtml, makeMinimalHtml({ assetsMap: {} }));
      const rG1Missing = runG1(missingAssetHtml);

      return !rNoEquip.valid && rNoEquip.issues.some(i => i.code === 'EQUIPMENT_ASSETS_REQUIRED') &&
        !rSvg.valid && rSvg.issues.some(i => i.code === 'EQUIPMENT_ASSET_RASTER') &&
        rG1Missing.status === 'FAIL' && rG1Missing.issues.some(i => i.code === 'G1_EQUIP_ASSET_MISSING');
    }
  },
  {
    name: '13. 舞台底部硬切分全宽灰蓝桌面色带必须被 G1 拦截',
    run: () => {
      const f = join(tmpDir, 'bench-band.html');
      writeFileSync(f, makeMinimalHtml({
        stageCss: '.scene { background: linear-gradient(180deg, #FBFDFF 0%, #F4F9FE 72%, #E5EFF9 72%, #EDF4FC 100%); }'
      }));
      const r = runG1(f);
      return r.status === 'FAIL' && r.issues.some(i => i.code === 'G1_STAGE_BENCH_BAND');
    }
  },
  {
    name: '14. G9 教研红线：模拟实验冒充“实测数据”、绝对化表述与非规范单位 ml 必须被拦截',
    run: async () => {
      const badContent = JSON.parse(JSON.stringify(validContent));
      badContent.tasks[0].description = '加入 10 ml 清水，实测数据表明它绝对会变色。';
      const f = join(tmpDir, 'g9-redline.html');
      writeFileSync(f, makeMinimalHtml({ content: badContent }));
      const r = await runG9(f, null, { release: false });
      const codes = new Set(r.issues.map(i => i.code));
      return r.status === 'FAIL' && codes.has('G9_SIMULATION_AS_REAL') && codes.has('G9_ABSOLUTE_CLAIM') && codes.has('G9_UNIT_FORMAT');
    }
  },
  {
    name: '15. G9 红线 10：--release 模式下未经科学性复核的 AI 素材必须阻断上线',
    run: async () => {
      const f = join(tmpDir, 'g9-release.html');
      writeFileSync(f, makeMinimalHtml());
      const rDev = await runG9(f, null, { release: false });
      const rRel = await runG9(f, null, { release: true });
      return rDev.status === 'PASS' && rRel.status === 'FAIL' && rRel.issues.some(i => i.code === 'G9_ASSET_UNREVIEWED');
    }
  }
];

let failed = 0;
try {
  for (const c of cases) {
    const ok = await c.run();
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${c.name}`);
    if (!ok) failed++;
  }
} finally {
  rmSync(tmpDir, { recursive: true, force: true });
}

if (failed > 0) {
  console.error(`\n✗ 负向自测失败：${failed}/${cases.length} 项未达预期`);
  process.exit(1);
}
console.log(`\n★ 负向自测全通过：${cases.length}/${cases.length}`);
process.exit(0);
