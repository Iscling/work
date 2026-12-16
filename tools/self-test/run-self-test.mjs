#!/usr/bin/env node
/**
 * 工作流自身负向回归测试（self-test）
 * 故意制造 10 类典型破损产物，断言 G1/G2/validator 必须 100% 精准拦截，防止门禁退化放水。
 */
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { ROOT_DIR } from '../lib/common.mjs';
import { validateContent } from '../lib/content-validator.mjs';
import { createZipBuffer } from '../lib/zip-pack.mjs';
import { runG1 } from '../gates/g1-static-contract.mjs';
import { runG2 } from '../gates/g2-cr94-baseline.mjs';
import { auditStageTimers, isVerifyStubScript } from '../gates/g8-resource-verify-budget.mjs';
import { evaluateEnvironmentChecks } from '../doctor.mjs';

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
    name: '0. 合法 Chromium 94 基线样本（?. / ?? / async / Grid / gap / clamp / inset / ResizeObserver 均应放行）',
    run: () => {
      const f = join(tmpDir, 'ok.html');
      writeFileSync(f, makeMinimalHtml({
        stageCss: '.box { display: grid; gap: 8px; inset: 0; width: clamp(10px, 5vw, 20px); aspect-ratio: 16 / 9; touch-action: none; }',
        stageJs: '(function(){ document.addEventListener("contextmenu",function(){}); document.addEventListener("dragstart",function(){}); document.addEventListener("gesturestart",function(){}); const run = async (o) => ({ ...o, v: o?.x ?? 1, vals: Object.values(o || {}) }); const ro = typeof ResizeObserver; })();'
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
    name: '4. Chromium 94 不支持的 RegExp /v（Cr112+）与顶层 await 必须被 G2 拦截',
    run: () => {
      const f = join(tmpDir, 'post94syntax.html');
      writeFileSync(f, makeMinimalHtml({ stageJs: 'const re = /[a--b]/v;' }));
      const r = runG2(f);
      return r.status === 'FAIL' && r.issues.some(i => i.code === 'G2_JS_SYNTAX');
    }
  },
  {
    name: '5. Chromium 94 不支持的 structuredClone / Object.groupBy / toSorted / .inert 必须被 G2 拦截',
    run: () => {
      const f = join(tmpDir, 'cr94api.html');
      writeFileSync(f, makeMinimalHtml({ stageJs: 'var a = structuredClone({}); var b = Object.groupBy([], fn); var c = [1].toSorted(); el.inert = true;' }));
      const r = runG2(f);
      const codes = new Set(r.issues.map(i => i.code));
      return r.status === 'FAIL' && codes.has('G2_API_GLOBAL') && codes.has('G2_API_STATIC') && codes.has('G2_API_METHOD') && codes.has('G2_API_INERT');
    }
  },
  {
    name: '6. Chromium 94 不支持的 :has() / dvh / color-mix() / @container / @layer / 原生 & 嵌套必须被 G2 拦截',
    run: () => {
      const f = join(tmpDir, 'css94.html');
      writeFileSync(f, makeMinimalHtml({ stageCss: '@layer base { .x:has(.y) { height: 100dvh; color: color-mix(in srgb, red 50%, blue); container-type: inline-size; &.on { opacity: 1; } } }' }));
      const r = runG2(f);
      const codes = new Set(r.issues.map(i => i.code));
      return r.status === 'FAIL' && codes.has('CSS_LAYER') && codes.has('CSS_HAS') && codes.has('CSS_DVH') && codes.has('CSS_COLOR_MIX') && codes.has('CSS_CONTAINER') && codes.has('CSS_NESTING');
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
        stageCss: '/* :has(.a) 100dvh color-mix(in srgb, red, blue) color: #FF00CC; */ .ok { color: #3C94FF; }',
        stageJs: '/* ⭐ structuredClone toSorted draggable="true" */ (function(){ document.addEventListener("contextmenu",function(){}); document.addEventListener("dragstart",function(){}); document.addEventListener("gesturestart",function(){}); })();'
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
    name: '14. 总结页出现“自由探索”必须被教研契约阻断，模拟冒充实测与绝对化表述必须触发教研告警',
    run: () => {
      const bad = JSON.parse(JSON.stringify(validContent));
      delete bad.summary.conclusionCards;
      bad.summary.coreConclusion = '结果一定永远成立。';
      bad.summary.report = {
        phenomenon: '依据实测数据展示结果。',
        conclusion: '所有情况下必然成立。',
        cautions: '进入自由探索模块继续。'
      };
      const r = validateContent(bad);
      const wCodes = new Set((r.warnings || []).map(w => w.code));
      return !r.valid &&
        r.issues.some(i => i.code === 'PEDAGOGY_NO_FREE_EXPLORE') &&
        wCodes.has('PEDAGOGY_SIMULATED_AS_REAL') &&
        wCodes.has('PEDAGOGY_ABSOLUTE_CONCLUSION');
    }
  },
  {
    name: '15. 单次推演等待超过 10s（10000ms）必须被 G8 推演时长门禁拦截',
    run: () => {
      const f = join(tmpDir, 'slow-deduction.html');
      writeFileSync(f, makeMinimalHtml({
        stageJs: '(function(){ api.after(function(){}, 12500); })();'
      }));
      const r = auditStageTimers(f);
      return r.violations.length === 1 && r.violations[0].ms === 12500;
    }
  },
  {
    name: '16. 未提供 UI 规范的实验类型与单卡堆叠 infoBlock+tableBlock（C14）必须被拦截',
    run: () => {
      const bad = JSON.parse(JSON.stringify(validContent));
      bad.meta.experimentType = 'free-lab';
      bad.tasks[0].infoBlock = { title: '状态', items: [{ value: '正常' }] };
      bad.tasks[0].tableBlock = { columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], rows: [] };
      const r = validateContent(bad);
      return !r.valid &&
        r.issues.some(i => i.code === 'UNSUPPORTED_EXPERIMENT_TYPE') &&
        r.issues.some(i => i.code === 'TASK_CARD_OVERLOAD');
    }
  },
  {
    name: '17. 交付 ZIP 缺失、损坏、套层目录、与 index.html 失同步或混入垃圾文件必须被 G1 拦截',
    run: () => {
      const zipProbeDir = join(tmpDir, 'probe-exp');
      mkdirSync(zipProbeDir, { recursive: true });
      const htmlFile = join(zipProbeDir, 'index.html');
      const zipFile = join(zipProbeDir, 'probe-exp.zip');
      const htmlText = makeMinimalHtml();
      writeFileSync(htmlFile, htmlText, 'utf8');

      // 1) 缺 ZIP
      const rMissing = runG1(htmlFile, { expId: 'probe-exp', requireZip: true });
      // 2) 损坏 ZIP
      writeFileSync(zipFile, Buffer.from('not-a-valid-zip-payload'));
      const rCorrupt = runG1(htmlFile, { expId: 'probe-exp', requireZip: true });
      // 3) 套了一层 probe-exp/index.html 顶层目录（非根目录平铺）
      writeFileSync(zipFile, createZipBuffer([{ name: 'probe-exp/index.html', data: htmlText }]));
      const rNested = runG1(htmlFile, { expId: 'probe-exp', requireZip: true });
      // 4) ZIP 内 index.html 与磁盘失同步 + 混入 .DS_Store
      writeFileSync(zipFile, createZipBuffer([
        { name: 'index.html', data: htmlText + '<!-- tampered -->' },
        { name: '.DS_Store', data: Buffer.from('junk') }
      ]));
      const rDrift = runG1(htmlFile, { expId: 'probe-exp', requireZip: true });
      // 5) 正确根目录平铺 ZIP 放行
      writeFileSync(zipFile, createZipBuffer([{ name: 'index.html', data: htmlText }]));
      const rOk = runG1(htmlFile, { expId: 'probe-exp', requireZip: true });

      return rMissing.status === 'FAIL' && rMissing.issues.some(i => i.code === 'G1_ZIP_MISSING') &&
        rCorrupt.status === 'FAIL' && rCorrupt.issues.some(i => i.code === 'G1_ZIP_CORRUPT') &&
        rNested.status === 'FAIL' && rNested.issues.some(i => i.code === 'G1_ZIP_NO_ROOT_INDEX') &&
        rDrift.status === 'FAIL' && rDrift.issues.some(i => i.code === 'G1_ZIP_INDEX_MISMATCH') && rDrift.issues.some(i => i.code === 'G1_ZIP_UNEXPECTED_ENTRY') &&
        rOk.status === 'PASS';
    }
  },
  {
    name: '18. 环境体检必须准确识别缺 Node/acorn/Playwright/Chromium/Python/Pillow/WebP 并输出安装命令',
    run: () => {
      const rep = evaluateEnvironmentChecks({
        nodeVersion: '16.14.0',
        hasAcorn: false,
        hasPlaywright: true,
        hasChromium: false,
        hasPython3: true,
        hasPillow: false,
        pillowHasWebp: false,
        hasCwebp: false
      }, 'darwin');
      const failedIds = new Set(rep.checks.filter(c => !c.ok).map(c => c.id));
      return !rep.ok &&
        failedIds.has('node-version') &&
        failedIds.has('acorn-pkg') &&
        failedIds.has('chromium-browser') &&
        failedIds.has('python-pillow') &&
        failedIds.has('webp-encoder') &&
        rep.fixCommands.some(c => c.includes('npm install')) &&
        rep.fixCommands.some(c => c.includes('npx playwright install chromium')) &&
        rep.fixCommands.some(c => c.includes('pip install pillow'));
    }
  },
  {
    name: '19. G8 在 ES2022 语法下不得绕过 ≤10s 审计、语法坏块不得静默吞错且必须拦截 TX_VERIFY_STUB 占位脚本',
    run: () => {
      const es22 = join(tmpDir, 'es22-slow.html');
      writeFileSync(es22, makeMinimalHtml({
        stageJs: '(function(){ class Box { ms = 11_500; } let v = 0; v ??= 1; api.after(() => {}, 11_500); })();'
      }));
      const rEs22 = auditStageTimers(es22);

      const broken = join(tmpDir, 'broken-timer.html');
      writeFileSync(broken, makeMinimalHtml({ stageJs: 'function ( broken {' }));
      const rBroken = auditStageTimers(broken);

      const stub = join(tmpDir, 'verify_demo.mjs');
      writeFileSync(stub, '// TX_VERIFY_STUB\nthrow new Error("stub");');

      return rEs22.parseErrors.length === 0 &&
        rEs22.violations.length === 1 &&
        rEs22.maxTimerMs === 11500 &&
        rBroken.parseErrors.length === 1 &&
        isVerifyStubScript(stub) === true;
    }
  },
  {
    name: '20. 舞台脚本裸调 canvas.getContext("2d") / new Image() / requestAnimationFrame() 必须被 G1 拦截',
    run: () => {
      const f = join(tmpDir, 'raw-stage-bypass.html');
      writeFileSync(f, makeMinimalHtml({
        stageJs: '(function(){ var c = document.createElement("canvas"); var ctx = c.getContext("2d"); var im = new Image(); requestAnimationFrame(function(){}); })();'
      }));
      const r1 = runG1(f);
      const codes = new Set(r1.issues.map(i => i.code));
      return r1.status === 'FAIL' &&
        codes.has('G1_STAGE_RAW_CANVAS_CTX') &&
        codes.has('G1_STAGE_RAW_IMAGE') &&
        codes.has('G1_STAGE_RAW_RAF');
    }
  },
  {
    name: '21. 篡改 window.ExperimentHost 或残留旧趣味 fun-bridge 引用必须被 G1 拦截（注释中不误报）',
    run: () => {
      const fBad = join(tmpDir, 'bad-bridge.html');
      writeFileSync(fBad, makeMinimalHtml({
        stageJs: '(function(){ window.ExperimentHost = {}; var old = "fun-bridge"; })();'
      }));
      const rBad = runG1(fBad);
      const badCodes = new Set(rBad.issues.map(i => i.code));

      const fComment = join(tmpDir, 'comment-bridge.html');
      writeFileSync(fComment, makeMinimalHtml({
        stageJs: '(function(){ /* 禁止 window.ExperimentHost = {} 或 fun-bridge 或 canvas.getContext("2d") 或 new Image() 或 requestAnimationFrame() */ document.addEventListener("contextmenu",function(){}); document.addEventListener("dragstart",function(){}); document.addEventListener("gesturestart",function(){}); })();'
      }));
      const rComment = runG1(fComment);

      return rBad.status === 'FAIL' &&
        badCodes.has('G1_BRIDGE_HOST_OVERRIDE') &&
        badCodes.has('G1_LEGACY_BRIDGE') &&
        rComment.status === 'PASS';
    }
  },
  {
    name: '22. 私造非 v1 六项 API（如 ExperimentHost.pauseAudio / muteAudio）必须被 G1 拦截（MEDIA-08）',
    run: () => {
      const fAudioBridge = join(tmpDir, 'bad-audio-bridge.html');
      writeFileSync(fAudioBridge, makeMinimalHtml({
        stageJs: '(function(){ if (window.ExperimentHost) window.ExperimentHost.pauseAudio(); })();'
      }));
      const rBad = runG1(fAudioBridge);
      const badCodes = new Set(rBad.issues.map(i => i.code));

      const fValid = join(tmpDir, 'valid-v1-bridge.html');
      writeFileSync(fValid, makeMinimalHtml({
        stageJs: '(function(){ if (window.ExperimentHost && window.ExperimentHost.apiVersion === 1) { window.ExperimentHost.notifyReady(); } })();'
      }));
      const rValid = runG1(fValid);

      return rBad.status === 'FAIL' &&
        badCodes.has('G1_BRIDGE_UNKNOWN_API') &&
        rValid.status === 'PASS';
    }
  }
];

let failed = 0;
try {
  for (const c of cases) {
    const ok = c.run();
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
