import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  ROOT_DIR,
  stripJsComments,
  stripCssComments,
  loadPlaywright,
  toFileUrl,
  getPythonCandidates,
  detectPython3
} from '../lib/common.mjs';
import { validateContent } from '../lib/content-validator.mjs';
import { buildExperiment, findUnusedAssets } from '../build.mjs';
import { auditStageTimers, isVerifyStubScript } from '../gates/g8-resource-verify-budget.mjs';
import { generatePedagogyReview } from '../lib/pedagogy-review.mjs';
import { readZipBuffer } from '../lib/zip-pack.mjs';
import { runG1 } from '../gates/g1-static-contract.mjs';
import { evaluateEnvironmentChecks, checkEnvironment } from '../doctor.mjs';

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

test('content-validator: 教研标准报告单 summary.report、防自由探索与教研语义告警', () => {
  const ped = makeBaseContent();
  ped.meta.subject = 'primary-science';
  ped.meta.gradeBand = 'primary-3-6';
  ped.meta.learningGoal = '观察光照对植物或动物行为的影响';
  ped.meta.coreQuestion = '光照条件会改变观察对象的位置分布吗？';
  ped.meta.variables = {
    independent: '光照有无',
    dependent: '分布数量',
    controlled: ['湿度一致', '温度适宜']
  };
  delete ped.summary.conclusionCards;
  ped.summary.coreConclusion = '在湿度与温度相同且适宜时，对象通常倾向停留在阴暗区域。';
  ped.summary.report = {
    phenomenon: '多次观察中大多数个体聚集在遮光区域。',
    conclusion: '光照会影响对象分布，对象对光照具有选择性。',
    cautions: '保持其余条件相同且适宜，观察后妥善安置。'
  };
  const rOk = validateContent(ped);
  assert.equal(rOk.valid, true);
  assert.equal(rOk.warnings.length, 0);

  // 禁止出现“自由探索”
  const freeExplore = JSON.parse(JSON.stringify(ped));
  freeExplore.summary.report.cautions = '完成后可点击自由探索继续尝试。';
  const rFree = validateContent(freeExplore);
  assert.equal(rFree.valid, false);
  assert.ok(rFree.issues.some(i => i.code === 'PEDAGOGY_NO_FREE_EXPLORE'));

  // 非法学段 / 非法 report 字段 / 未支持的实验类型 / 非法引擎 / 单卡堆叠双数据块阻断
  const badGrade = JSON.parse(JSON.stringify(ped));
  badGrade.meta.gradeBand = 'college';
  badGrade.meta.experimentType = 'free-lab';
  badGrade.meta.engines = ['unknown-engine'];
  badGrade.summary.report.extraBadKey = '未知槽位';
  badGrade.tasks[0].infoBlock = { title: '状态', items: [{ value: '正常' }] };
  badGrade.tasks[0].tableBlock = { columns: [{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }], rows: [] };
  const rBadGrade = validateContent(badGrade);
  assert.equal(rBadGrade.valid, false);
  assert.ok(rBadGrade.issues.some(i => i.code === 'META_GRADE_BAND'));
  assert.ok(rBadGrade.issues.some(i => i.code === 'UNSUPPORTED_EXPERIMENT_TYPE'));
  assert.ok(rBadGrade.issues.some(i => i.code === 'META_ENGINES'));
  assert.ok(rBadGrade.issues.some(i => i.code === 'SUMMARY_REPORT_KEY'));
  assert.ok(rBadGrade.issues.some(i => i.code === 'TASK_CARD_OVERLOAD'));

  // 触发防答案前置 / 模拟冒充实测 / 绝对化结论 / 重复文案 教研警告
  const warnCase = JSON.parse(JSON.stringify(ped));
  warnCase.meta.subtitle = '请先将器材摆放整齐并按顺序完成操作观察记录';
  warnCase.tasks[0].description = '请先将器材摆放整齐并按顺序完成操作观察记录，结论是它一定喜欢暗处，参考实测数据。';
  warnCase.summary.coreConclusion = '结果必然永远成立。';
  warnCase.summary.report.conclusion = '所有情况下都一定是这样。';
  const rWarn = validateContent(warnCase);
  assert.equal(rWarn.valid, true);
  const wCodes = new Set(rWarn.warnings.map(w => w.code));
  assert.ok(wCodes.has('PEDAGOGY_DUP_COPY'));
  assert.ok(wCodes.has('PEDAGOGY_SPOILER_RISK'));
  assert.ok(wCodes.has('PEDAGOGY_SIMULATED_AS_REAL'));
  assert.ok(wCodes.has('PEDAGOGY_ABSOLUTE_CONCLUSION'));
});

test('G8 auditStageTimers & stub拦截 & 死素材检测: ES2022 语法不绕过计时审计、占位脚本必拦、死素材可识别', () => {
  const tmp = mkdtempSync(join(tmpdir(), 'science-lab-timer-'));
  try {
    const slowHtml = join(tmp, 'slow.html');
    writeFileSync(slowHtml, '<script id="tx-stage-script">api.after(function(){}, 12000); setTimeout(function(){}, 15 * 1000);</script>');
    const slowRes = auditStageTimers(slowHtml);
    assert.equal(slowRes.violations.length, 2);
    assert.equal(slowRes.maxTimerMs, 15000);
    assert.equal(slowRes.parseErrors.length, 0);

    // 验证 Chromium 94 合法 ES2022 语法（类字段 / 逻辑赋值 / 数字分隔符）不会静默绕过 ≤10s 审计
    const es2022Html = join(tmp, 'es2022-slow.html');
    writeFileSync(es2022Html, '<script id="tx-stage-script">class Sim { delay = 12_000; } let x = 0; x ??= 1; api.after(() => {}, 12_000);</script>');
    const es2022Res = auditStageTimers(es2022Html);
    assert.equal(es2022Res.parseErrors.length, 0);
    assert.equal(es2022Res.violations.length, 1);
    assert.equal(es2022Res.maxTimerMs, 12000);

    // 验证语法错误不会静默吞错
    const brokenHtml = join(tmp, 'broken.html');
    writeFileSync(brokenHtml, '<script id="tx-stage-script">function ( { broken</script>');
    const brokenRes = auditStageTimers(brokenHtml);
    assert.equal(brokenRes.parseErrors.length, 1);

    const fastHtml = join(tmp, 'fast.html');
    writeFileSync(fastHtml, '<script id="tx-stage-script">api.after(function(){}, api.isReducedMotion() ? 10 : 2500);</script>');
    const fastRes = auditStageTimers(fastHtml);
    assert.equal(fastRes.violations.length, 0);
    assert.equal(fastRes.maxTimerMs, 2500);

    // 占位通关脚本识别
    const stubFile = join(tmp, 'verify_stub.mjs');
    writeFileSync(stubFile, '// TX_VERIFY_STUB\nconsole.log("stub");');
    assert.equal(isVerifyStubScript(stubFile), true);
    const realVerify = resolve(ROOT_DIR, 'resources', 'woodlouse-light', 'verify_woodlouse-light.mjs');
    assert.equal(existsSync(realVerify), true);
    assert.equal(isVerifyStubScript(realVerify), false);

    // 冗余未引用死素材检测
    const unused = findUnusedAssets({
      assetFiles: ['beaker.webp', 'old-draft.webp', 'used-in-js.webp'],
      equipmentAssets: [{ asset: 'beaker.webp' }],
      stageJs: 'api.asset("used-in-js.webp")',
      stageCss: ''
    });
    assert.deepEqual(unused, ['old-draft.webp']);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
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

test('buildExperiment: 构建完全确定性（默认 ZIP 外置资源模式与按需引擎注入）', () => {
  const dir1 = mkdtempSync(join(tmpdir(), 'science-lab-det1-'));
  const dir2 = mkdtempSync(join(tmpdir(), 'science-lab-det2-'));
  const dirAs = mkdtempSync(join(tmpdir(), 'science-lab-eng-'));
  try {
    const r1 = buildExperiment('woodlouse-light', { outDir: dir1 });
    const r2 = buildExperiment('woodlouse-light', { outDir: dir2 });
    const h1 = readFileSync(r1.outHtmlPath);
    const h2 = readFileSync(r2.outHtmlPath);
    assert.ok(h1.equals(h2));
    assert.ok(h1.toString('utf8').includes('data-reset-mode="experiment"'));
    assert.ok(h1.toString('utf8').includes('./assets/guide-hand.png'));
    assert.equal(h1.toString('utf8').includes('tx-engine-'), false);

    // 同步产出的 <id>.zip 字节级确定性 + 根目录平铺（index.html + assets/*）校验
    assert.ok(existsSync(r1.outZipPath));
    assert.ok(r1.outZipPath.endsWith('woodlouse-light.zip'));
    const z1 = readFileSync(r1.outZipPath);
    const z2 = readFileSync(r2.outZipPath);
    assert.ok(z1.equals(z2));
    const entries = readZipBuffer(z1);
    assert.ok(entries.has('index.html'));
    assert.ok(entries.has('assets/guide-hand.png'));
    assert.ok(entries.has('assets/woodlouse.webp'));
    assert.ok(entries.get('index.html').data.equals(h1));
    assert.equal(runG1(r1.outHtmlPath, { expId: 'woodlouse-light', requireZip: true }).status, 'PASS');

    // 按需引擎注入（animal-skeletons 自动按 lens -> turntable-anatomy 顺序注入）
    const rAs = buildExperiment('animal-skeletons', { outDir: dirAs });
    const hAs = readFileSync(rAs.outHtmlPath, 'utf8');
    const lensPos = hAs.indexOf('id="tx-engine-lens"');
    const ttPos = hAs.indexOf('id="tx-engine-turntable-anatomy"');
    assert.ok(lensPos > 0 && ttPos > lensPos);
    assert.equal(runG1(rAs.outHtmlPath, { expId: 'animal-skeletons', requireZip: true }).status, 'PASS');
  } finally {
    rmSync(dir1, { recursive: true, force: true });
    rmSync(dir2, { recursive: true, force: true });
    rmSync(dirAs, { recursive: true, force: true });
  }
});

test('buildExperiment(--inline): 单文件内联模式切回自动清理旧 assets/ 且 ZIP 仅含根目录 index.html', () => {
  const dir = mkdtempSync(join(tmpdir(), 'science-lab-extzip-'));
  try {
    // 默认 ZIP 外置资源模式
    const extRes = buildExperiment('woodlouse-light', { outDir: dir });
    const extEntries = readZipBuffer(readFileSync(extRes.outZipPath));
    assert.ok(extEntries.has('index.html'));
    assert.ok(extEntries.has('assets/guide-hand.png'));
    assert.ok(extEntries.has('assets/woodlouse.webp'));
    assert.equal(runG1(extRes.outHtmlPath, { expId: 'woodlouse-light', requireZip: true }).status, 'PASS');

    // 切到 --inline 单文件内联模式后，旧 assets/ 自动清除，HTML 含 Base64 且 ZIP 仅含根目录 index.html
    const inlineRes = buildExperiment('woodlouse-light', { outDir: dir, inlineAssets: true });
    assert.ok(readFileSync(inlineRes.outHtmlPath, 'utf8').includes('data:image/png;base64,'));
    const inlineEntries = readZipBuffer(readFileSync(inlineRes.outZipPath));
    assert.deepEqual(Array.from(inlineEntries.keys()), ['index.html']);
    assert.equal(runG1(inlineRes.outHtmlPath, { expId: 'woodlouse-light', requireZip: true }).status, 'PASS');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('doctor: 环境缺失时按平台输出对应安装命令，且当前开发机体检全绿', async () => {
  const allMissingMac = evaluateEnvironmentChecks({
    nodeVersion: '16.20.2',
    hasAcorn: false,
    hasPlaywright: false,
    hasChromium: false,
    hasPython3: false,
    hasPillow: false,
    pillowHasWebp: false,
    hasCwebp: false
  }, 'darwin');
  assert.equal(allMissingMac.ok, false);
  assert.equal(allMissingMac.missingCount, 7);
  assert.ok(allMissingMac.fixCommands.some(c => c.includes('npm install')));
  assert.ok(allMissingMac.fixCommands.some(c => c.includes('npx playwright install chromium')));
  assert.ok(allMissingMac.fixCommands.some(c => c.includes('python3 -m pip install pillow')));
  assert.ok(allMissingMac.fixCommands.some(c => c.includes('brew install webp')));

  // 仅缺 Chromium 与 Pillow 时精准只报这几项
  const partialWin = evaluateEnvironmentChecks({
    nodeVersion: '20.11.0',
    hasAcorn: true,
    hasPlaywright: true,
    hasChromium: false,
    hasPython3: true,
    hasPillow: false,
    pillowHasWebp: false,
    hasCwebp: true
  }, 'win32');
  assert.equal(partialWin.ok, false);
  assert.deepEqual(
    partialWin.checks.filter(c => !c.ok).map(c => c.id),
    ['chromium-browser', 'python-pillow']
  );
  assert.ok(partialWin.fixCommands.includes('npx playwright install chromium'));
  assert.ok(partialWin.fixCommands.includes('python -m pip install pillow'));

  // 跨平台 Python 3 探测候选：Windows 优先 python / py -3，避免误撞商店占位 python3.exe
  const winCands = getPythonCandidates('win32');
  assert.deepEqual(winCands.map(c => `${c.bin}${c.prefixArgs.length ? ' ' + c.prefixArgs.join(' ') : ''}`), ['python', 'py -3', 'python3']);
  assert.deepEqual(getPythonCandidates('darwin').map(c => c.bin), ['python3']);
  const hostPy = detectPython3();
  assert.ok(hostPy && /^Python\s+3\./i.test(hostPy.version));

  // 素材核验拼图板需包含 Windows 常见中文字体，避免中文标注回退乱码
  const reviewSheetSrc = readFileSync(resolve(ROOT_DIR, 'tools', 'make-asset-review-sheet.py'), 'utf8');
  assert.ok(reviewSheetSrc.includes('msyh.ttc') && reviewSheetSrc.includes('simhei.ttf'));

  // 当前机器真实探测应全绿就绪
  const realReport = await checkEnvironment();
  assert.equal(realReport.ok, true, JSON.stringify(realReport.checks));
});

test('runtime resetMode=none: 顶栏、底栏与完成总结弹窗中零重置入口（严格互斥）', async () => {
  const pw = await loadPlaywright();
  assert.ok(pw, '测试环境应已安装 Playwright');

  const tmp = mkdtempSync(join(tmpdir(), 'science-lab-none-'));
  try {
    // 复用 woodlouse-light 构建结果并改写为 resetMode=none 进行运行时隔离测试
    const res = buildExperiment('woodlouse-light', { outDir: tmp });
    let html = readFileSync(res.outHtmlPath, 'utf8');
    html = html
      .replace('data-reset-mode="experiment"', 'data-reset-mode="none"')
      .replace('"resetMode":"experiment"', '"resetMode":"none"');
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

test('runtime JSBridge & 埋点全量回归(FT64773401-FT64773414): 多步骤/单层双形态、14点全覆盖与全部协议边界', async () => {
  const pw = await loadPlaywright();
  assert.ok(pw, '测试环境应已安装 Playwright');

  const tmpWl = mkdtempSync(join(tmpdir(), 'science-lab-br-wl-'));
  const tmpEw = mkdtempSync(join(tmpdir(), 'science-lab-br-ew-'));
  const tmpProbe = mkdtempSync(join(tmpdir(), 'science-lab-br-probe-'));
  const browser = await pw.chromium.launch();

  async function openMockHostPage(htmlPath) {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    page.setDefaultTimeout(5000);
    await page.addInitScript(() => {
      window.__HOST_MSGS__ = [];
      window.nbLabFunTransport = {
        postMessage: function (raw) {
          window.__HOST_MSGS__.push(JSON.parse(raw));
        }
      };
    });
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    await page.waitForTimeout(60);
    return page;
  }

  async function dragTo(page, fromSel, toSel, rx = 0.5, ry = 0.5) {
    const f = await page.locator(fromSel).boundingBox();
    const t = await page.locator(toSel).boundingBox();
    assert.ok(f && t, `找不到拖拽元素: ${fromSel} -> ${toSel}`);
    await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + t.width * rx, t.y + t.height * ry, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(240);
  }

  try {
    // === A. 多步骤全通关（woodlouse-light）：锁死 401/402(多步)/403/404/405/412(去重)/413(1&2且不重报409)/exitRequested/414 ===
    const wlRes = buildExperiment('woodlouse-light', { outDir: tmpWl });
    const wlPage = await openMockHostPage(wlRes.outHtmlPath);
    try {
      const handshake = await wlPage.evaluate(() => {
        const beforeBind = window.__HOST_MSGS__.slice();
        const boundOk = window.__nbLabFunBind('tok-wl', 1);
        const rejectOldOrder = window.__nbLabFunBind('tok-stale', 1);
        window.dispatchEvent(new CustomEvent('nbLabLifecycle', { detail: { state: 'foreground' } }));
        window.dispatchEvent(new CustomEvent('nbLabLifecycle', { detail: { state: 'background' } }));
        window.dispatchEvent(new CustomEvent('nbLabLifecycle', { detail: { state: 'foreground' } }));
        window.__EXPERIMENT_SHELL__.setReducedMotion(true);
        return { beforeBind, boundOk, rejectOldOrder };
      });
      assert.equal(handshake.beforeBind.length, 1);
      assert.equal(handshake.beforeBind[0].type, 'nbLabFunHello');
      assert.equal(handshake.boundOk, true);
      assert.equal(handshake.rejectOldOrder, false);

      await dragTo(wlPage, '#wlSoilBag', '#wlTray', 0.5, 0.5);
      await dragTo(wlPage, '#wlBlackBoard', '#wlTray', 0.75, 0.5);
      await wlPage.click('#wlGlassPlate');
      await wlPage.click('#btnFlow');

      await dragTo(wlPage, '#wlDish', '#wlTray', 0.5, 0.5);
      await wlPage.click('[data-action-id="btn-acclimate"]');
      await wlPage.waitForTimeout(820);
      await wlPage.click('#btnFlow');

      await wlPage.click('[data-toggle-id="sw-xray"]');
      for (let i = 0; i < 3; i++) {
        await wlPage.click('[data-action-id="btn-record"]');
        await wlPage.waitForTimeout(80);
      }
      await wlPage.click('#btnFlow');

      await wlPage.click('[data-action-id="opt-a"]'); // 错选 false
      await wlPage.click('[data-action-id="opt-b"]'); // 选对 true
      await dragTo(wlPage, '#wlTray', '#wlNatureBed', 0.5, 0.5);
      await wlPage.click('#btnFlow'); // 完成 -> 412
      await wlPage.click('#btnSummaryClose'); // 413 choice=2
      await wlPage.click('#btnFlow'); // 重看总结，不得重复报 412
      await wlPage.click('#btnSummaryRestart'); // 413 choice=1
      await wlPage.click('#btnConfirmReset'); // 从报告重做，不得重复报 409
      await wlPage.click('#btnBack'); // exitRequested，宿主存在时不弹本地兜底 Toast

      const wlCheck = await wlPage.evaluate(() => {
        const toastText = (document.getElementById('toast') || {}).textContent || '';
        window.dispatchEvent(new CustomEvent('nbLabWillClose'));
        return { toastText, msgs: window.__HOST_MSGS__.slice() };
      });
      assert.equal(wlCheck.toastText.includes('当前已是实验首屏页面'), false);
      assert.ok(wlCheck.msgs.some(m => m.token === 'tok-wl' && m.type === 'nbLabFunReady' && m.detail.contractVersion === 1));
      assert.ok(wlCheck.msgs.some(m => m.token === 'tok-wl' && m.type === 'exitRequested'));

      const wlTracks = wlCheck.msgs.filter(m => m.type === 'nbLabTrack').map(m => m.detail);
      const wlBy = (c) => wlTracks.filter(t => t.opCode === c);

      assert.equal(wlBy('FT64773401').length, 1);
      assert.equal(wlBy('FT64773402').length, 8);
      assert.equal(wlBy('FT64773402')[0].fields.i_sub_task_cnt, '2');
      assert.equal(wlBy('FT64773402')[0].fields.i_sub_task_num, '1');
      assert.ok(wlBy('FT64773402')[0].fields.i_sub_task_name.length > 0);
      assert.equal(wlBy('FT64773405').length, 3);
      assert.equal(wlBy('FT64773403').length, 1);
      assert.equal(wlBy('FT64773403')[0].fields.i_subtask_num, '1');
      assert.equal(wlBy('FT64773404').length, 2);
      assert.deepEqual(wlBy('FT64773404').map(e => e.fields.i_answer_result), ['false', 'true']);
      assert.equal(wlBy('FT64773409').length, 0);
      assert.equal(wlBy('FT64773412').length, 1);
      assert.match(wlBy('FT64773412')[0].fields.i_time_cost, /^\d+$/);
      const wlTaskInfo = JSON.parse(wlBy('FT64773412')[0].fields.i_achieve_task_info);
      assert.equal(wlTaskInfo.length, 4);
      assert.equal(wlTaskInfo[0].sub_task_info.length, 2);
      assert.equal(wlTaskInfo[0].sub_task_info[0].subtask_state, '1');
      assert.deepEqual(wlBy('FT64773413').map(e => e.fields.i_choice_result), ['2', '1']);
      assert.equal(wlBy('FT64773414').length, 1);
    } finally {
      await wlPage.close();
    }

    // === B. 单层全通关（earthworm-light）：锁死 402(单层)/406/407/408/409(顶栏)/403/404/412 ===
    const ewRes = buildExperiment('earthworm-light', { outDir: tmpEw });
    const ewPage = await openMockHostPage(ewRes.outHtmlPath);
    try {
      await ewPage.evaluate(() => {
        window.__nbLabFunBind('tok-ew', 1);
        window.dispatchEvent(new CustomEvent('nbLabLifecycle', { detail: { state: 'foreground' } }));
        window.__EXPERIMENT_SHELL__.setReducedMotion(true);
      });
      await dragTo(ewPage, '#ewDish', '#ewBox', 0.5, 0.5);
      await ewPage.click('#btnResetExp');
      await ewPage.click('#btnConfirmReset'); // 顶栏重置 -> 409
      await ewPage.waitForTimeout(80);

      await dragTo(ewPage, '#ewDish', '#ewBox', 0.5, 0.5);
      await dragTo(ewPage, '#ewDarkCover', '#ewBox', 0.72, 0.5);
      await dragTo(ewPage, '#ewClearCover', '#ewBox', 0.28, 0.5);
      await ewPage.click('#btnFlow');

      await ewPage.click('[data-choice-id="dark"]'); // 406 + 407
      for (const counts of [{ light: 1, mid: 1, dark: 8 }, { light: 1, mid: 0, dark: 9 }, { light: 2, mid: 1, dark: 7 }]) {
        await ewPage.click('[data-action-id="btn-timer"]');
        await ewPage.waitForTimeout(260);
        await ewPage.click('[data-action-id="btn-uncover"]');
        for (const k of ['light', 'mid', 'dark']) {
          for (let i = 0; i < counts[k]; i++) await ewPage.click(`[data-zone-inc="${k}"]`);
        }
        await ewPage.click('[data-action-id="btn-record-trial"]');
      }
      await ewPage.click('#btnFlow');
      await ewPage.click('[data-choice-id="opt-light"]'); // 403 + 404(false)
      await ewPage.click('[data-choice-id="opt-dark"]'); // 404(true)
      await ewPage.click('#btnFlow');
      await dragTo(ewPage, '#ewBox', '#ewHabitat', 0.5, 0.5);
      await ewPage.click('#btnFlow'); // 412

      const ewTracks = await ewPage.evaluate(() =>
        window.__HOST_MSGS__.filter(m => m.type === 'nbLabTrack').map(m => m.detail)
      );
      const ewBy = (c) => ewTracks.filter(t => t.opCode === c);

      assert.equal(ewBy('FT64773409').length, 1);
      assert.equal(ewBy('FT64773402').length, 4);
      assert.equal(ewBy('FT64773402')[0].fields.i_sub_task_cnt, '0');
      assert.equal(ewBy('FT64773402')[0].fields.i_sub_task_num, '');
      assert.equal(ewBy('FT64773402')[0].fields.i_sub_task_name, '');
      assert.equal(ewBy('FT64773406').length, 1);
      assert.equal(ewBy('FT64773407').length, 1);
      assert.equal(ewBy('FT64773407')[0].fields.i_choice_content, '黑暗一端');
      assert.equal(ewBy('FT64773408').length, 1);
      assert.equal(ewBy('FT64773408')[0].fields.i_choice_result, 'true');
      assert.equal(ewBy('FT64773403').length, 1);
      assert.deepEqual(ewBy('FT64773404').map(e => e.fields.i_answer_result), ['false', 'true']);
      assert.equal(ewBy('FT64773412').length, 1);
    } finally {
      await ewPage.close();
    }

    // === C. 预留埋点与协议边界探针：410/411/413(3)/409(step)/nbLabFunError/pageTimer 后台暂停/4096 上限 ===
    let stepHtml = readFileSync(wlRes.outHtmlPath, 'utf8')
      .replace('data-reset-mode="experiment"', 'data-reset-mode="step"')
      .replace('"resetMode":"experiment"', '"resetMode":"step"')
      .replace(
        'global.ExperimentShell.mount({',
        'window.__CAPTURE_API__ = null; var _origMount = global.ExperimentShell.mount; global.ExperimentShell.mount = function(m){ window.__CAPTURE_API__ = _origMount(m); return window.__CAPTURE_API__; }; global.ExperimentShell.mount({'
      );
    const probeHtmlPath = join(tmpProbe, 'step-probe.html');
    writeFileSync(probeHtmlPath, stepHtml, 'utf8');

    const probePage = await openMockHostPage(probeHtmlPath);
    try {
      const probeRes = await probePage.evaluate(async () => {
        window.__nbLabFunBind('tok-probe', 1);
        window.dispatchEvent(new CustomEvent('nbLabLifecycle', { detail: { state: 'foreground' } }));
        const api = window.__CAPTURE_API__;

        // 1. 白名单与 4096 长度校验
        const rejectFunCode = window.NBLabScienceBridge.track('FT64773301', { i_exit_step: '1' });
        const allowLongInfo = window.NBLabScienceBridge.track('FT64773412', {
          i_task_cnt: '4', i_achieve_task_cnt: '4', i_achieve_task_info: '[' + 'x'.repeat(2500) + ']', i_time_cost: '5'
        });
        const rejectOverOther = window.NBLabScienceBridge.track('FT64773401', {
          i_task_cnt: '4', i_task_name: 'a'.repeat(1200)
        });

        // 2. FT64773410（原理标注 API + 顶栏 trackKind='principle' 开关）与 FT64773411（点击步骤）
        api.trackPrincipleAnnotation();
        api.setTopToggles([{ id: 'sw-principle', label: '原理标注', checked: false, trackKind: 'principle' }]);
        document.querySelector('[data-toggle-id="sw-principle"]').click();
        api.trackStepClick(1);

        // 3. resetMode='step' 单步重置 -> FT64773409
        api.reportDirty(true);
        document.getElementById('btnResetStep').click();

        // 4. FT64773413 choice='3'（总结弹窗退出 -> 先报 413 再发 exitRequested）
        api.trackSummaryChoice('3');

        // 5. pageTimer 切后台暂停验证（用 performance.now 增量模拟）
        let fakeNow = 10000;
        const origNow = performance.now.bind(performance);
        performance.now = () => fakeNow;
        window.dispatchEvent(new CustomEvent('nbLabLifecycle', { detail: { state: 'background' } }));
        const tBgStart = window.NBLabScienceBridge.pageTimer.seconds();
        fakeNow += 5000; // 后台停留 5 秒，不得计入
        const tBgEnd = window.NBLabScienceBridge.pageTimer.seconds();
        window.dispatchEvent(new CustomEvent('nbLabLifecycle', { detail: { state: 'foreground' } }));
        fakeNow += 3000; // 前台 3 秒，应计入
        const tFgEnd = window.NBLabScienceBridge.pageTimer.seconds();
        performance.now = origNow;

        // 6. nbLabFunError（已 ready 后仍可报一次 runtime_fatal，重复报被拦截）
        const errFirst = window.NBLabScienceBridge.error('runtime_fatal');
        const errSecond = window.NBLabScienceBridge.error('init_failed');

        return {
          rejectFunCode, allowLongInfo, rejectOverOther,
          tBgStart, tBgEnd, tFgEnd, errFirst, errSecond,
          msgs: window.__HOST_MSGS__.slice()
        };
      });

      assert.equal(probeRes.rejectFunCode, false);
      assert.equal(probeRes.allowLongInfo, true);
      assert.equal(probeRes.rejectOverOther, false);
      assert.equal(probeRes.tBgEnd, probeRes.tBgStart);
      assert.equal(probeRes.tFgEnd - probeRes.tBgEnd, 3);
      assert.equal(probeRes.errFirst, true);
      assert.equal(probeRes.errSecond, false);

      const pTracks = probeRes.msgs.filter(m => m.type === 'nbLabTrack').map(m => m.detail);
      const pBy = (c) => pTracks.filter(t => t.opCode === c);

      assert.equal(pBy('FT64773410').length, 2);
      assert.equal(pBy('FT64773410')[0].fields.i_sub_task_cnt, '2');
      assert.equal(pBy('FT64773411').length, 1);
      assert.equal(pBy('FT64773411')[0].fields.i_task_num, '2');
      assert.equal(pBy('FT64773409').length, 1);
      assert.equal(pBy('FT64773409')[0].fields.i_sub_task_num, '1');
      assert.equal(pBy('FT64773413').length, 1);
      assert.equal(pBy('FT64773413')[0].fields.i_choice_result, '3');

      // 确认 413(choice=3) 在 exitRequested 之前发出，且 nbLabFunError(runtime_fatal) 准确到达宿主
      const idx413 = probeRes.msgs.findIndex(m => m.type === 'nbLabTrack' && m.detail.opCode === 'FT64773413');
      const idxExit = probeRes.msgs.findIndex(m => m.type === 'exitRequested');
      assert.ok(idx413 >= 0 && idxExit > idx413);
      assert.ok(probeRes.msgs.some(m => m.type === 'nbLabFunError' && m.detail.code === 'runtime_fatal'));
    } finally {
      await probePage.close();
    }
  } finally {
    await browser.close();
    rmSync(tmpWl, { recursive: true, force: true });
    rmSync(tmpEw, { recursive: true, force: true });
    rmSync(tmpProbe, { recursive: true, force: true });
  }
});
