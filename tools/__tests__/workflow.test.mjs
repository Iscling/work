import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  stripJsComments,
  stripCssComments,
  loadPlaywright,
  toFileUrl
} from '../lib/common.mjs';
import { validateContent } from '../lib/content-validator.mjs';
import { buildExperiment } from '../build.mjs';
import { runG9 } from '../gates/g9-pedagogical-compliance.mjs';
import { runG10 } from '../gates/g10-performance-budget.mjs';
import { generateAssetReviewBoard } from '../asset-review-board.mjs';

function makeBaseContent() {
  return {
    meta: {
      id: 'unit-sample',
      title: '单元测试样板实验',
      resetMode: 'none',
      visualMode: 'photorealistic',
      showBackButton: true
    },
    equipmentAssets: [
      {
        id: 'beaker',
        name: '250 mL 高硼硅玻璃烧杯',
        spec: '透明硼硅玻璃带倾倒嘴与清晰刻度线',
        asset: 'beaker.webp',
        perspective: 'front'
      }
    ],
    tasks: [
      {
        id: 't1',
        title: '第一步器材操作',
        description: '点击烧杯开始操作',
        interaction: { kind: 'equipment-click', target: 'beaker' }
      },
      {
        id: 't2',
        title: '第二步观察记录',
        description: '拖动滴管滴加试剂',
        interaction: { kind: 'equipment-drag', target: 'beaker' }
      }
    ],
    summary: {
      title: '实验完成',
      coreConclusion: '核心实验结论。',
      conclusionCards: [
        { title: '要点一', content: '实验现象记录说明。' },
        { title: '要点二', content: '对应原理解释说明。' }
      ]
    }
  };
}

test('content-validator: 合法单层与多步骤配置均可稳定通过', () => {
  const single = makeBaseContent();
  const r1 = validateContent(single);
  assert.equal(r1.valid, true);
  assert.equal(r1.computedHierarchy, 'single');

  const multi = makeBaseContent();
  multi.meta.resetMode = 'experiment';
  multi.tasks[0].substeps = [{ id: 's1', title: '子步骤一' }, { id: 's2', title: '子步骤二' }];
  multi.tasks[1].substeps = [{ id: 's3', title: '子步骤三' }, { id: 's4', title: '子步骤四' }];
  const r2 = validateContent(multi);
  assert.equal(r2.valid, true);
  assert.equal(r2.computedHierarchy, 'multi-step');
});

test('content-validator: 拦截缺失/非法 resetMode、混合层级、伪互动与超限总结卡', () => {
  const noReset = makeBaseContent();
  delete noReset.meta.resetMode;
  assert.equal(validateContent(noReset).valid, false);

  const badReset = makeBaseContent();
  badReset.meta.resetMode = 'auto';
  assert.equal(validateContent(badReset).valid, false);

  const partialSub = makeBaseContent();
  partialSub.tasks[0].substeps = [{ id: 's1', title: '仅一个子步' }];
  const rPart = validateContent(partialSub);
  assert.equal(rPart.valid, false);
  assert.ok(rPart.issues.some(i => i.code === 'MULTISTEP_PARTIAL'));

  const onlyBtn = makeBaseContent();
  onlyBtn.tasks[0].interaction = { kind: 'blocking-button' };
  onlyBtn.tasks[1].interaction = { kind: 'blocking-button', reason: '无器材' };
  const rBtn = validateContent(onlyBtn);
  assert.equal(rBtn.valid, false);
  assert.ok(rBtn.issues.some(i => i.code === 'BUTTON_NEEDS_REASON'));
  assert.ok(rBtn.issues.some(i => i.code === 'NO_EQUIPMENT_INTERACTION'));

  const tooManyCards = makeBaseContent();
  tooManyCards.summary.conclusionCards.push(
    { title: '要点三', content: '说明三' },
    { title: '要点四', content: '说明四' },
    { title: '要点五', content: '超出四张上限' }
  );
  assert.equal(validateContent(tooManyCards).valid, false);

  const noAssets = makeBaseContent();
  delete noAssets.equipmentAssets;
  const rNoAssets = validateContent(noAssets);
  assert.equal(rNoAssets.valid, false);
  assert.ok(rNoAssets.issues.some(i => i.code === 'EQUIPMENT_ASSETS_REQUIRED'));

  const badSchematic = makeBaseContent();
  delete badSchematic.equipmentAssets;
  badSchematic.meta.visualMode = 'schematic-only';
  const rBadSch = validateContent(badSchematic);
  assert.equal(rBadSch.valid, false);
  assert.ok(rBadSch.issues.some(i => i.code === 'SCHEMATIC_REASON_REQUIRED'));
});

test('stripJsComments & stripCssComments: 剥离注释同时保留行号与字符串字面量', () => {
  const js = [
    'var u = "https://example.com/*not-comment*/";',
    '// single line comment with ResizeObserver',
    'var b = /* inline block */ 42;'
  ].join('\n');
  const stripped = stripJsComments(js);
  assert.equal(stripped.split('\n').length, 3);
  assert.ok(stripped.includes('https://example.com/*not-comment*/'));
  assert.equal(stripped.includes('ResizeObserver'), false);
  assert.ok(stripped.includes('var b ='));

  const css = '/* display: grid;\n gap: 8px; */\n.ok { color: #3C94FF; }';
  const strippedCss = stripCssComments(css);
  assert.equal(strippedCss.split('\n').length, 3);
  assert.equal(strippedCss.includes('display: grid'), false);
  assert.ok(strippedCss.includes('#3C94FF'));
});

test('buildExperiment: 默认离线目录包确定性构建 + --inline-assets 兼容模式', () => {
  const dir1 = mkdtempSync(join(tmpdir(), 'science-lab-det1-'));
  const dir2 = mkdtempSync(join(tmpdir(), 'science-lab-det2-'));
  const dir3 = mkdtempSync(join(tmpdir(), 'science-lab-inline-'));
  try {
    const r1 = buildExperiment('bacteria-colony', { outDir: dir1 });
    const r2 = buildExperiment('bacteria-colony', { outDir: dir2 });
    const h1 = readFileSync(r1.outHtmlPath, 'utf8');
    const h2 = readFileSync(r2.outHtmlPath, 'utf8');
    assert.equal(h1, h2);
    assert.equal(r1.packageMode, 'offline-dir');
    assert.ok(h1.includes('data-reset-mode="step"'));
    assert.ok(h1.includes('./assets/guide-hand.png'));
    assert.equal(existsSync(join(dir1, 'assets', 'guide-hand.png')), true);

    const r3 = buildExperiment('bacteria-colony', { outDir: dir3, inlineAssets: true });
    const h3 = readFileSync(r3.outHtmlPath, 'utf8');
    assert.equal(r3.packageMode, 'inline');
    assert.ok(h3.includes('data:image/png;base64,'));
  } finally {
    rmSync(dir1, { recursive: true, force: true });
    rmSync(dir2, { recursive: true, force: true });
    rmSync(dir3, { recursive: true, force: true });
  }
});

test('content-validator v2.0: 支持四段式 report 报告单、三学段、新原语与 @shared/.glb 素材', () => {
  const v2 = {
    meta: {
      id: 'onion-cell',
      title: '制作并观察洋葱鳞片叶内表皮临时装片',
      gradeBand: 'middle-7-9',
      paradigm: 'immersive',
      archetype: 'microscope',
      engine: ['microscope', 'lens'],
      learningGoal: '掌握临时装片制作与高倍显微镜倒像观察规律',
      resetMode: 'experiment',
      visualMode: 'photorealistic',
      spoilerKeywords: ['细胞壁', '液泡'],
      textbookRefs: [{ version: '人教版', grade: '七年级', term: '上册', unit: '第二单元', chapter: '第一章' }]
    },
    equipmentAssets: [
      {
        id: 'microscope',
        name: '光学显微镜',
        spec: '单目光学显微镜带物镜转换器、粗细准焦螺旋与载物台',
        asset: '@shared/equipment/microscope.webp',
        perspective: 'front',
        physicalMm: 320,
        reviewStatus: 'approved'
      },
      {
        id: 'cell-3d',
        name: '洋葱表皮3D模型',
        spec: '包含细胞壁与液泡的标准植物细胞结构模型',
        asset: 'onion-cell.glb',
        perspective: '3d',
        reviewStatus: 'pending'
      }
    ],
    tasks: [
      {
        id: 't1',
        title: '制作装片',
        description: '从洋葱鳞片叶内侧取材并制作临时装片',
        interaction: { kind: 'microscope-view', target: 'microscope' }
      },
      {
        id: 't2',
        title: '推理结论',
        description: '根据观察记录得出结论',
        interaction: { kind: 'evidence-judge', target: 'microscope' }
      }
    ],
    summary: {
      mode: 'report',
      title: '实验报告单',
      experimentName: '制作并观察洋葱鳞片叶内表皮临时装片',
      purpose: '学会制作临时装片并观察植物细胞结构',
      phenomenon: '视野中可见排列紧密、近似长方形的洋葱表皮细胞',
      process: ['滴清水', '取内表皮并展平', '一侧接触液滴缓缓盖盖玻片', '染色并显微观察'],
      includeTrialTable: true,
      conclusion: '洋葱鳞片叶内表皮细胞具有细胞壁、细胞膜、细胞质、细胞核和液泡。',
      notes: ['盖盖玻片时应防止产生气泡', '换高倍镜前须先将目标移至视野中央']
    }
  };
  const r = validateContent(v2);
  assert.equal(r.valid, true, JSON.stringify(r.issues));

  const badReport = JSON.parse(JSON.stringify(v2));
  delete badReport.summary.notes;
  const rBad = validateContent(badReport);
  assert.equal(rBad.valid, false);
});

test('runtime v2.0: 四段式实验报告单 + api.trials 多轮记录 + api.inquiry 预测/上限防呆/推理 + G9/G10', async () => {
  const pw = await loadPlaywright();
  assert.ok(pw, '测试环境应已安装 Playwright');

  const tmp = mkdtempSync(join(tmpdir(), 'science-lab-v2-'));
  try {
    const res = buildExperiment('woodlouse-light', { outDir: tmp });
    const browser = await pw.chromium.launch();
    try {
      const g9Dev = await runG9(res.outHtmlPath, browser, { release: false });
      assert.equal(g9Dev.status, 'PASS');
      assert.ok(Array.isArray(g9Dev.advisories) && g9Dev.advisories.length === 8);

      const g9Rel = await runG9(res.outHtmlPath, browser, { release: true });
      assert.equal(g9Rel.status, 'FAIL');
      assert.ok(g9Rel.issues.some(i => i.code === 'G9_ASSET_UNREVIEWED'));

      const g10 = await runG10(res.outHtmlPath, browser);
      assert.equal(g10.status, 'PASS');
      assert.ok(g10.metrics.interactionMs <= 1000);

      // 测试 asset-review-board 生成看板
      const board = generateAssetReviewBoard('woodlouse-light');
      assert.equal(existsSync(board.outHtmlPath), true);
      assert.equal(board.totalCount, 8);
    } finally {
      await browser.close();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('runtime resetMode=none: 顶栏、底栏与完成总结弹窗中零重置入口（严格互斥）', async () => {
  const pw = await loadPlaywright();
  assert.ok(pw, '测试环境应已安装 Playwright');

  const tmp = mkdtempSync(join(tmpdir(), 'science-lab-none-'));
  try {
    // 复用 plant-water-transport 构建结果并改写为 resetMode=none 进行运行时隔离测试
    const res = buildExperiment('bacteria-colony', { outDir: tmp });
    let html = readFileSync(res.outHtmlPath, 'utf8');
    html = html
      .replace('data-reset-mode="step"', 'data-reset-mode="none"')
      .replace('"resetMode":"step"', '"resetMode":"none"');
    const noneHtml = join(tmp, 'none-mode.html');
    writeFileSync(noneHtml, html, 'utf8');

    const browser = await pw.chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
      await page.goto(toFileUrl(noneHtml), { waitUntil: 'load' });
      const check = await page.evaluate(() => {
        return {
          mode: document.documentElement.getAttribute('data-reset-mode'),
          hasResetExp: !!document.getElementById('btnResetExp'),
          hasResetStep: !!document.getElementById('btnResetStep'),
          hasResetModal: !!document.getElementById('resetModal'),
          hasSummaryRestart: !!document.getElementById('btnSummaryRestart')
        };
      });
      assert.equal(check.mode, 'none');
      assert.equal(check.hasResetExp, false);
      assert.equal(check.hasResetStep, false);
      assert.equal(check.hasResetModal, false);
      assert.equal(check.hasSummaryRestart, false);
    } finally {
      await browser.close();
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
