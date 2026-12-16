import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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
import { runG9 } from '../gates/g9-jsbridge-protocol.mjs';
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

test('runtime ExperimentHost v1.0 & 埋点全量回归(FT64773401-FT64773414): 早/晚到宿主、15字段组装、14点全覆盖与256KiB/版本边界', async () => {
  const pw = await loadPlaywright();
  assert.ok(pw, '测试环境应已安装 Playwright');

  const tmpWl = mkdtempSync(join(tmpdir(), 'science-lab-br-wl-'));
  const tmpEw = mkdtempSync(join(tmpdir(), 'science-lab-br-ew-'));
  const tmpProbe = mkdtempSync(join(tmpdir(), 'science-lab-br-probe-'));
  const browser = await pw.chromium.launch();

  function installMockHostScript(opts = {}) {
    return (cfg) => {
      window.__HOST_CALLS__ = [];
      window.__BEFORE_CLOSE_CBS__ = [];
      function makeHost() {
        return {
          apiVersion: cfg.apiVersion !== undefined ? cfg.apiVersion : 1,
          getContext(options) {
            window.__HOST_CALLS__.push({ api: 'getContext', options: options || {} });
            return new Promise((resolve) => {
              setTimeout(() => {
                resolve(cfg.contextResult || {
                  ok: true,
                  data: {
                    user: { userId: 'u-1001', phaseCode: '04', gradeCode: '07', areaCode: '340000' },
                    experiment: { id: cfg.expId || 'exp-001', name: cfg.expName || '宿主实验名', subjectCode: cfg.subjectCode || '13' },
                    entry: { tabType: '1', chapterType: '1', chapterTab: 'ch-01' },
                    textbook: cfg.textbook !== undefined ? cfg.textbook : {
                      subjectCode: cfg.subjectCode || '13',
                      bookCode: 'bk-01',
                      bookName: '人教版七年级上册',
                      versionCode: 'v1',
                      gradeCode: '07',
                      phaseCode: '04',
                      source: 'entry'
                    }
                  }
                });
              }, cfg.contextDelayMs || 10);
            });
          },
          trackEvent(opCode, fields) {
            const snap = {};
            for (const k of Object.keys(fields)) {
              Object.defineProperty(snap, k, { value: fields[k], enumerable: true, writable: true, configurable: true });
            }
            window.__HOST_CALLS__.push({ api: 'trackEvent', opCode, fields: snap });
            return Promise.resolve({ ok: true, data: { accepted: true } });
          },
          notifyReady() {
            window.__HOST_CALLS__.push({ api: 'notifyReady' });
            return Promise.resolve({ ok: true, data: { accepted: true } });
          },
          notifyError(code) {
            window.__HOST_CALLS__.push({ api: 'notifyError', code });
            return Promise.resolve({ ok: true, data: { accepted: true } });
          },
          requestClose() {
            window.__HOST_CALLS__.push({ api: 'requestClose' });
            return Promise.resolve({ ok: true, data: { accepted: true } });
          },
          onBeforeClose(cb) {
            window.__HOST_CALLS__.push({ api: 'onBeforeClose' });
            window.__BEFORE_CLOSE_CBS__.push(cb);
            return () => {
              const i = window.__BEFORE_CLOSE_CBS__.indexOf(cb);
              if (i >= 0) window.__BEFORE_CLOSE_CBS__.splice(i, 1);
            };
          }
        };
      }
      window.__TRIGGER_BEFORE_CLOSE__ = () => {
        window.__BEFORE_CLOSE_CBS__.slice().forEach(cb => cb());
      };
      if (cfg.lateMs) {
        setTimeout(() => {
          window.ExperimentHost = makeHost();
          window.dispatchEvent(new CustomEvent('experimentHostReady', { detail: { apiVersion: cfg.apiVersion !== undefined ? cfg.apiVersion : 1 } }));
        }, cfg.lateMs);
      } else {
        window.ExperimentHost = makeHost();
      }
    };
  }

  async function dragTo(page, fromSel, toSel, rx = 0.5, ry = 0.5) {
    const f = await page.locator(fromSel).boundingBox();
    const t = await page.locator(toSel).boundingBox();
    assert.ok(f && t, `找不到拖拽元素: ${fromSel} -> ${toSel}`);
    await page.mouse.move(f.x + f.width / 2, f.y + f.height / 2);
    await page.mouse.down();
    await page.mouse.move(t.x + t.width * rx, t.y + t.height * ry, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(220);
  }

  try {
    // === A. 早到宿主 + 多步骤全通关（woodlouse-light，学科 13）：验证 Ready 不等 getContext、15 公共字段组装、401/402/403/404/405/412/413/414/requestClose ===
    const wlRes = buildExperiment('woodlouse-light', { outDir: tmpWl });
    const wlPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    wlPage.setDefaultTimeout(5000);
    await wlPage.addInitScript(installMockHostScript(), { subjectCode: '13', expId: 'wl-id-1', expName: '光对鼠妇分布的影响', contextDelayMs: 60 });
    try {
      await wlPage.goto(toFileUrl(wlRes.outHtmlPath), { waitUntil: 'load' });
      await wlPage.waitForTimeout(140);
      await wlPage.evaluate(() => window.__EXPERIMENT_SHELL__.setReducedMotion(true));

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
        await wlPage.waitForTimeout(60);
      }
      await wlPage.click('#btnFlow');

      await wlPage.click('[data-action-id="opt-a"]');
      await wlPage.click('[data-action-id="opt-b"]');
      await dragTo(wlPage, '#wlTray', '#wlNatureBed', 0.5, 0.5);
      await wlPage.click('#btnFlow'); // 412
      await wlPage.click('#btnSummaryClose'); // 413 choice=2
      await wlPage.click('#btnFlow'); // 重看不重复报 412
      await wlPage.click('#btnSummaryRestart'); // 413 choice=1
      await wlPage.click('#btnConfirmReset'); // 报告重做不重复报 409

      // 左上角返回键可重复触发 requestClose（支持宿主退出确认取消后再次点击），且不弹本地兜底 Toast
      await wlPage.click('#btnBack');
      await wlPage.click('#btnBack');

      const wlCheck = await wlPage.evaluate(() => {
        const toastText = (document.getElementById('toast') || {}).textContent || '';
        window.__TRIGGER_BEFORE_CLOSE__();
        return { toastText, calls: window.__HOST_CALLS__.slice() };
      });
      assert.equal(wlCheck.toastText.includes('当前已是实验首屏页面'), false);

      const getCtxCall = wlCheck.calls.find(c => c.api === 'getContext');
      assert.ok(getCtxCall && getCtxCall.options.textbookSubjectCode === '13');
      assert.equal(wlCheck.calls.filter(c => c.api === 'notifyReady').length, 1);
      assert.equal(wlCheck.calls.filter(c => c.api === 'requestClose').length, 2);

      // notifyReady 不应等待 60ms 的 getContext 完成后才发，应早于 FT64773401
      const idxReady = wlCheck.calls.findIndex(c => c.api === 'notifyReady');
      const idx401 = wlCheck.calls.findIndex(c => c.api === 'trackEvent' && c.opCode === 'FT64773401');
      assert.ok(idxReady >= 0 && idx401 > idxReady);

      const wlTracks = wlCheck.calls.filter(c => c.api === 'trackEvent');
      const wlBy = (code) => wlTracks.filter(t => t.opCode === code);

      // 校验 15 个公共字段由 H5 完整组装
      const f401 = wlBy('FT64773401')[0].fields;
      assert.equal(f401.i_user_id, 'u-1001');
      assert.equal(f401.d_uc_phase_code, '04');
      assert.equal(f401.d_uc_grade_code, '07');
      assert.equal(f401.d_uc_area_code, '340000');
      assert.equal(f401.d_subject, '13');
      assert.equal(f401.i_experiment_id, 'wl-id-1');
      assert.equal(f401.i_experiment_name, '光对鼠妇分布的影响');
      assert.equal(f401.i_tab_type, '1');
      assert.equal(f401.i_chapter_type, '1');
      assert.equal(f401.i_chapter_tab, 'ch-01');
      assert.equal(f401.d_version_code, 'v1');
      assert.equal(f401.d_book_code, 'bk-01');
      assert.equal(f401.d_book_name, '人教版七年级上册');
      assert.equal(f401.i_gradecode, '07');
      assert.equal(f401.i_phasecode, '04');

      assert.equal(wlBy('FT64773401').length, 1);
      assert.equal(wlBy('FT64773402').length, 8);
      assert.equal(wlBy('FT64773402')[0].fields.i_sub_task_cnt, '2');
      assert.equal(wlBy('FT64773402')[0].fields.i_sub_task_num, '1');
      assert.equal(wlBy('FT64773405').length, 3);
      assert.equal(wlBy('FT64773403').length, 1);
      assert.equal(wlBy('FT64773403')[0].fields.i_subtask_num, '1');
      assert.deepEqual(wlBy('FT64773404').map(e => e.fields.i_answer_result), ['false', 'true']);
      assert.equal(wlBy('FT64773409').length, 0);
      assert.equal(wlBy('FT64773412').length, 1);
      assert.match(wlBy('FT64773412')[0].fields.i_time_cost, /^\d+$/);
      const wlInfo = JSON.parse(wlBy('FT64773412')[0].fields.i_achieve_task_info);
      assert.equal(wlInfo.length, 4);
      assert.equal(wlInfo[0].sub_task_info.length, 2);
      assert.deepEqual(wlBy('FT64773413').map(e => e.fields.i_choice_result), ['2', '1']);
      assert.equal(wlBy('FT64773414').length, 1);
    } finally {
      await wlPage.close();
    }

    // === B. 晚到宿主（experimentHostReady）+ 单层全通关（earthworm-light，学科 19）：验证 402(单层)/406/407/408/409/403/404/412 ===
    const ewRes = buildExperiment('earthworm-light', { outDir: tmpEw });
    const ewPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    ewPage.setDefaultTimeout(5000);
    await ewPage.addInitScript(installMockHostScript(), { lateMs: 80, subjectCode: '19', expId: 'ew-id-1', expName: '蚯蚓对光照的选择' });
    try {
      await ewPage.goto(toFileUrl(ewRes.outHtmlPath), { waitUntil: 'load' });
      await ewPage.waitForTimeout(160);
      await ewPage.evaluate(() => window.__EXPERIMENT_SHELL__.setReducedMotion(true));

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
        await ewPage.waitForTimeout(240);
        await ewPage.click('[data-action-id="btn-uncover"]');
        for (const k of ['light', 'mid', 'dark']) {
          for (let i = 0; i < counts[k]; i++) await ewPage.click(`[data-zone-inc="${k}"]`);
        }
        await ewPage.click('[data-action-id="btn-record-trial"]');
      }
      await ewPage.click('#btnFlow');
      await ewPage.click('[data-choice-id="opt-light"]');
      await ewPage.click('[data-choice-id="opt-dark"]');
      await ewPage.click('#btnFlow');
      await dragTo(ewPage, '#ewBox', '#ewHabitat', 0.5, 0.5);
      await ewPage.click('#btnFlow');

      // 在结果报告弹窗打开态触发宿主 onBeforeClose：绝不得误报 FT64773414，也不得伪造 FT64773413
      const ewCalls = await ewPage.evaluate(() => {
        window.__TRIGGER_BEFORE_CLOSE__();
        return window.__HOST_CALLS__.slice();
      });
      assert.equal(ewCalls.filter(c => c.api === 'notifyReady').length, 1);
      assert.equal(ewCalls.find(c => c.api === 'getContext').options.textbookSubjectCode, '19');

      const ewTracks = ewCalls.filter(c => c.api === 'trackEvent');
      const ewBy = (code) => ewTracks.filter(t => t.opCode === code);

      assert.equal(ewBy('FT64773401').length, 1);
      assert.equal(ewBy('FT64773401')[0].fields.d_subject, '19');
      assert.equal(ewBy('FT64773409').length, 1);
      assert.equal(ewBy('FT64773402').length, 4);
      assert.equal(ewBy('FT64773402')[0].fields.i_sub_task_cnt, '0');
      assert.equal(ewBy('FT64773402')[0].fields.i_sub_task_num, '');
      assert.equal(ewBy('FT64773406').length, 1);
      assert.equal(ewBy('FT64773407').length, 1);
      assert.equal(ewBy('FT64773408').length, 1);
      assert.equal(ewBy('FT64773408')[0].fields.i_choice_result, 'true');
      assert.equal(ewBy('FT64773403').length, 1);
      assert.deepEqual(ewBy('FT64773404').map(e => e.fields.i_answer_result), ['false', 'true']);
      assert.equal(ewBy('FT64773412').length, 1);
      assert.equal(ewBy('FT64773413').length, 0);
      assert.equal(ewBy('FT64773414').length, 0);
    } finally {
      await ewPage.close();
    }

    // === C. 预留埋点与协议边界探针：410/411/413(3)/409(step)/教材学科不匹配过滤/任意新码+__proto__/256KiB UTF-8/notifyError/visibilitychange/apiVersion!==1 ===
    const probeHtmlPath = join(tmpProbe, 'step-probe.html');
    const stepHtml = readFileSync(wlRes.outHtmlPath, 'utf8')
      .replace('data-reset-mode="experiment"', 'data-reset-mode="step"')
      .replace('"resetMode":"experiment"', '"resetMode":"step"')
      .replace(
        'global.ExperimentShell.mount({',
        'window.__CAPTURE_API__ = null; var _origMount = global.ExperimentShell.mount; global.ExperimentShell.mount = function(m){ window.__CAPTURE_API__ = _origMount(m); return window.__CAPTURE_API__; }; global.ExperimentShell.mount({'
      );
    writeFileSync(probeHtmlPath, stepHtml, 'utf8');

    const probePage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    probePage.setDefaultTimeout(5000);
    // 故意注入跨学科教材（实验学科 13，教材学科 19）以验证不会混用教材字段
    await probePage.addInitScript(installMockHostScript(), {
      subjectCode: '13',
      textbook: { subjectCode: '19', bookCode: 'wrong-book', bookName: '错学科教材', versionCode: 'v9', gradeCode: '05', phaseCode: '03', source: 'current' }
    });
    try {
      await probePage.goto(toFileUrl(probeHtmlPath), { waitUntil: 'load' });
      await probePage.waitForTimeout(100);

      const probeRes = await probePage.evaluate(() => {
        const api = window.__CAPTURE_API__;
        const bridge = window.TX.bridge;

        // 1. 通用任意新 opCode + __proto__ 普通字段 + 空白 opCode 拦截 + 256 KiB UTF-8 字节上限（中文 3 字节/字）
        const rejectBlankOp = bridge.track('   ', {});
        const protoFields = Object.create(null);
        Object.defineProperty(protoFields, '__proto__', { value: 'plain-field', enumerable: true });
        const allowFutureOp = bridge.track('future-any-code', protoFields);
        const allowUnder256k = bridge.track('big-ok', { payload: '中'.repeat(80000) }); // ~240 KB UTF-8
        const rejectOver256k = bridge.track('big-over', { payload: '中'.repeat(90000) }); // ~270 KB UTF-8 > 262144

        // 2. FT64773410（原理标注 API + 顶栏开关）与 FT64773411（点击步骤）
        api.trackPrincipleAnnotation();
        api.setTopToggles([{ id: 'sw-principle', label: '原理标注', checked: false, trackKind: 'principle' }]);
        document.querySelector('[data-toggle-id="sw-principle"]').click();
        api.trackStepClick(1);

        // 3. resetMode='step' 单步重置 -> FT64773409
        api.reportDirty(true);
        document.getElementById('btnResetStep').click();

        // 4. FT64773413 choice='3'（先交 413 再发 requestClose）
        api.trackSummaryChoice('3');

        // 5. notifyError 仅报一次
        const errFirst = bridge.error('runtime_fatal');
        const errSecond = bridge.error('init_failed');

        // 6. visibilitychange 暂停计时验证
        let fakeNow = 20000;
        const origNow = performance.now.bind(performance);
        performance.now = () => fakeNow;
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        const tHiddenStart = bridge.pageTimer.seconds();
        fakeNow += 6000;
        const tHiddenEnd = bridge.pageTimer.seconds();
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        fakeNow += 4000;
        const tVisibleEnd = bridge.pageTimer.seconds();
        performance.now = origNow;

        const futureCall = window.__HOST_CALLS__.find(c => c.api === 'trackEvent' && c.opCode === 'future-any-code');
        const protoOwnVal = futureCall && Object.getOwnPropertyDescriptor(futureCall.fields, '__proto__')
          ? Object.getOwnPropertyDescriptor(futureCall.fields, '__proto__').value
          : null;

        return {
          rejectBlankOp, allowFutureOp, allowUnder256k, rejectOver256k,
          errFirst, errSecond, tHiddenStart, tHiddenEnd, tVisibleEnd, protoOwnVal,
          calls: window.__HOST_CALLS__.slice()
        };
      });

      assert.equal(probeRes.rejectBlankOp, false);
      assert.equal(probeRes.allowFutureOp, true);
      assert.equal(probeRes.allowUnder256k, true);
      assert.equal(probeRes.rejectOver256k, false);
      assert.equal(probeRes.errFirst, true);
      assert.equal(probeRes.errSecond, false);
      assert.equal(probeRes.tHiddenEnd, probeRes.tHiddenStart);
      assert.equal(probeRes.tVisibleEnd - probeRes.tHiddenEnd, 4);

      const pTracks = probeRes.calls.filter(c => c.api === 'trackEvent');
      const pBy = (c) => pTracks.filter(t => t.opCode === c);

      // 跨学科教材必须被剔除，不得写入 d_book_code；__proto__ 必须作为普通自有属性保留
      assert.equal(pBy('FT64773401')[0].fields.d_subject, '13');
      assert.equal('d_book_code' in pBy('FT64773401')[0].fields, false);
      assert.equal(probeRes.protoOwnVal, 'plain-field');

      assert.equal(pBy('FT64773410').length, 2);
      assert.equal(pBy('FT64773411').length, 1);
      assert.equal(pBy('FT64773411')[0].fields.i_task_num, '2');
      assert.equal(pBy('FT64773409').length, 1);
      assert.equal(pBy('FT64773413').length, 1);
      assert.equal(pBy('FT64773413')[0].fields.i_choice_result, '3');

      const idx413 = probeRes.calls.findIndex(c => c.api === 'trackEvent' && c.opCode === 'FT64773413');
      const idxClose = probeRes.calls.findIndex(c => c.api === 'requestClose');
      assert.ok(idx413 >= 0 && idxClose > idx413);
      assert.equal(probeRes.calls.filter(c => c.api === 'notifyError' && c.code === 'runtime_fatal').length, 1);
    } finally {
      await probePage.close();
    }

    // === D. apiVersion !== 1 不得调用任何宿主方法 ===
    const badVerPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    await badVerPage.addInitScript(installMockHostScript(), { apiVersion: 2 });
    try {
      await badVerPage.goto(toFileUrl(wlRes.outHtmlPath), { waitUntil: 'load' });
      await badVerPage.waitForTimeout(80);
      await badVerPage.click('#btnBack');
      const badVerCheck = await badVerPage.evaluate(() => ({
        calls: window.__HOST_CALLS__.slice(),
        toastText: (document.getElementById('toast') || {}).textContent || ''
      }));
      assert.equal(badVerCheck.calls.length, 0);
      assert.ok(badVerCheck.toastText.includes('当前已是实验首屏页面'));
    } finally {
      await badVerPage.close();
    }

    // === E. 慢上下文（slowContext）：Ready 不等 getContext，早到操作进 FIFO 队列；上下文返回后按 401 -> 402 顺序且全部带齐 15 公共字段 ===
    const slowPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    slowPage.setDefaultTimeout(5000);
    await slowPage.addInitScript(installMockHostScript(), {
      subjectCode: '13',
      expId: 'wl-slow-1',
      expName: '光对鼠妇分布的影响',
      contextDelayMs: 650
    });
    try {
      await slowPage.goto(toFileUrl(wlRes.outHtmlPath), { waitUntil: 'load' });
      await slowPage.waitForTimeout(80);
      await slowPage.evaluate(() => window.__EXPERIMENT_SHELL__.setReducedMotion(true));

      const beforeCtx = await slowPage.evaluate(() => window.__HOST_CALLS__.slice());
      assert.equal(beforeCtx.filter(c => c.api === 'notifyReady').length, 1);
      assert.equal(beforeCtx.filter(c => c.api === 'trackEvent').length, 0);

      // 在 650ms 上下文返回前完成任务1第1步（铺湿土 -> 产生 FT64773402）
      await dragTo(slowPage, '#wlSoilBag', '#wlTray', 0.5, 0.5);
      await slowPage.waitForTimeout(550);

      const slowCalls = await slowPage.evaluate(() => window.__HOST_CALLS__.slice());
      const slowTracks = slowCalls.filter(c => c.api === 'trackEvent');
      assert.deepEqual(slowTracks.map(t => t.opCode), ['FT64773401', 'FT64773402']);
      for (const tr of slowTracks) {
        assert.equal(tr.fields.i_user_id, 'u-1001');
        assert.equal(tr.fields.d_uc_phase_code, '04');
        assert.equal(tr.fields.d_uc_grade_code, '07');
        assert.equal(tr.fields.d_uc_area_code, '340000');
        assert.equal(tr.fields.d_subject, '13');
        assert.equal(tr.fields.i_experiment_id, 'wl-slow-1');
        assert.equal(tr.fields.i_experiment_name, '光对鼠妇分布的影响');
        assert.equal(tr.fields.d_book_code, 'bk-01');
      }
    } finally {
      await slowPage.close();
    }

    // === E2. 上下文尚未返回前宿主提前 onBeforeClose：同步按 401 -> 402 -> 414 冲刷，且绝不伪造用户/实验 ID ===
    const earlyClosePage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    earlyClosePage.setDefaultTimeout(5000);
    await earlyClosePage.addInitScript(installMockHostScript(), {
      subjectCode: '13',
      expId: 'wl-early-close',
      contextDelayMs: 3000
    });
    try {
      await earlyClosePage.goto(toFileUrl(wlRes.outHtmlPath), { waitUntil: 'load' });
      await earlyClosePage.waitForTimeout(80);
      await earlyClosePage.evaluate(() => window.__EXPERIMENT_SHELL__.setReducedMotion(true));
      await dragTo(earlyClosePage, '#wlSoilBag', '#wlTray', 0.5, 0.5);

      const earlyCalls = await earlyClosePage.evaluate(() => {
        window.__TRIGGER_BEFORE_CLOSE__();
        return window.__HOST_CALLS__.slice();
      });
      const earlyTracks = earlyCalls.filter(c => c.api === 'trackEvent');
      assert.deepEqual(earlyTracks.map(t => t.opCode), ['FT64773401', 'FT64773402', 'FT64773414']);
      for (const tr of earlyTracks) {
        assert.equal('i_user_id' in tr.fields, false);
        assert.equal('i_experiment_id' in tr.fields, false);
      }
    } finally {
      await earlyClosePage.close();
    }

    // === F. Ready 后关键渲染/推进异常（lateRuntimeFailure）：必须通过 notifyError('runtime_fatal') 上报宿主且无未捕获异常风暴 ===
    const fatalPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const fatalErrors = [];
    fatalPage.on('pageerror', e => fatalErrors.push(e.message));
    fatalPage.setDefaultTimeout(5000);
    await fatalPage.addInitScript(installMockHostScript(), { subjectCode: '13', expId: 'wl-fatal-1', contextDelayMs: 20 });
    try {
      await fatalPage.goto(toFileUrl(wlRes.outHtmlPath), { waitUntil: 'load' });
      await fatalPage.waitForTimeout(100);
      await fatalPage.evaluate(() => {
        window.__EXPERIMENT_SHELL__.setReducedMotion(true);
        HTMLCanvasElement.prototype.getContext = function () {
          throw new Error('injected canvas context failure');
        };
      });
      await dragTo(fatalPage, '#wlSoilBag', '#wlTray', 0.5, 0.5);
      const fatalCalls = await fatalPage.evaluate(() => window.__HOST_CALLS__.slice());
      assert.equal(fatalCalls.filter(c => c.api === 'notifyReady').length, 1);
      assert.equal(fatalCalls.filter(c => c.api === 'notifyError' && c.code === 'runtime_fatal').length, 1);
      assert.equal(fatalErrors.length, 0);
    } finally {
      await fatalPage.close();
    }

    // === G. 环境不支持（unsupported_environment）：报 unsupported_environment，绝不报 notifyReady，也不误报 FT64773401 / FT64773414 ===
    const unsupPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    unsupPage.setDefaultTimeout(5000);
    await unsupPage.addInitScript(installMockHostScript(), { subjectCode: '13', expId: 'wl-unsup-1', contextDelayMs: 20 });
    await unsupPage.addInitScript(() => {
      try { delete window.PointerEvent; } catch (e) {}
      Object.defineProperty(window, 'PointerEvent', { value: undefined, configurable: true, writable: true });
    });
    try {
      await unsupPage.goto(toFileUrl(wlRes.outHtmlPath), { waitUntil: 'load' });
      await unsupPage.waitForTimeout(140);
      const unsupCalls = await unsupPage.evaluate(() => {
        window.__TRIGGER_BEFORE_CLOSE__();
        return window.__HOST_CALLS__.slice();
      });
      assert.equal(unsupCalls.filter(c => c.api === 'notifyError' && c.code === 'unsupported_environment').length, 1);
      assert.equal(unsupCalls.filter(c => c.api === 'notifyReady').length, 0);
      assert.equal(unsupCalls.filter(c => c.api === 'trackEvent').length, 0);
    } finally {
      await unsupPage.close();
    }

    // 离线虚拟域名拦截器（零端口监听、全离线可跑，精准复现端上 **/assets/** 延迟与失败路由）
    const mimeMap = { '.html': 'text/html; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png' };
    async function mountVirtualOrigin(page, rootDir, opts = {}) {
      await page.route('http://lab.local/**', async (route) => {
        const url = new URL(route.request().url());
        const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.replace(/^\/+/, ''));
        const isAsset = rel.startsWith('assets/');
        if (isAsset && opts.abortAssets) {
          await route.abort('failed');
          return;
        }
        if (isAsset && opts.assetDelayMs) {
          await new Promise(r => setTimeout(r, opts.assetDelayMs));
        }
        const fullPath = resolve(rootDir, rel);
        if (!fullPath.startsWith(resolve(rootDir)) || !existsSync(fullPath)) {
          await route.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' });
          return;
        }
        const ext = fullPath.slice(fullPath.lastIndexOf('.')).toLowerCase();
        await route.fulfill({
          status: 200,
          contentType: mimeMap[ext] || 'application/octet-stream',
          body: readFileSync(fullPath)
        });
      });
    }
    const baseUrl = 'http://lab.local';

    // === H. 异步素材加载完成回调中的必要绘制故障（async-render-failure）：零用户操作也必须立刻上报 runtime_fatal 且无未捕获异常 ===
    const asyncPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const asyncErrors = [];
    asyncPage.on('pageerror', e => asyncErrors.push(e.message));
    asyncPage.setDefaultTimeout(5000);
    await asyncPage.addInitScript(installMockHostScript(), { subjectCode: '13', expId: 'wl-async-1', contextDelayMs: 15 });
    await mountVirtualOrigin(asyncPage, tmpWl, { assetDelayMs: 320 });
    try {
      await asyncPage.goto(`${baseUrl}/index.html`, { waitUntil: 'domcontentloaded' });
      await asyncPage.waitForFunction(() => window.__HOST_CALLS__.some(c => c.api === 'notifyReady'));
      await asyncPage.evaluate(() => {
        HTMLCanvasElement.prototype.getContext = function () {
          throw new Error('injected async sprite renderer failure');
        };
      });
      // 不做任何课程操作，仅等待延迟素材加载完成
      await asyncPage.waitForTimeout(480);
      const asyncCalls = await asyncPage.evaluate(() => window.__HOST_CALLS__.slice());
      assert.equal(asyncCalls.filter(c => c.api === 'notifyReady').length, 1);
      assert.equal(asyncCalls.filter(c => c.api === 'notifyError' && c.code === 'runtime_fatal').length, 1);
      assert.equal(asyncErrors.length, 0);
    } finally {
      await asyncPage.close();
    }

    // === I. 动画帧 RAF 回调中的 Canvas 上下文丢失（getContext 返回 null）：必须上报 runtime_fatal 并自动终止动画循环 ===
    const rafPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const rafErrors = [];
    rafPage.on('pageerror', e => rafErrors.push(e.message));
    rafPage.setDefaultTimeout(5000);
    await rafPage.addInitScript(installMockHostScript(), { subjectCode: '13', expId: 'wl-raf-1', contextDelayMs: 15 });
    await mountVirtualOrigin(rafPage, tmpWl);
    try {
      await rafPage.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
      await rafPage.waitForFunction(() => window.__HOST_CALLS__.some(c => c.api === 'notifyReady'));
      await rafPage.evaluate(() => window.__EXPERIMENT_SHELL__.setReducedMotion(true));
      await dragTo(rafPage, '#wlSoilBag', '#wlTray', 0.5, 0.5);
      await dragTo(rafPage, '#wlBlackBoard', '#wlTray', 0.75, 0.5);
      await rafPage.click('#wlGlassPlate');
      await rafPage.click('#btnFlow');
      await dragTo(rafPage, '#wlDish', '#wlTray', 0.5, 0.5);
      // 恢复真实动画帧模式并启动 600ms 爬行 RAF 动画，期间注入 getContext() => null
      await rafPage.evaluate(() => window.__EXPERIMENT_SHELL__.setReducedMotion(false));
      await rafPage.click('[data-action-id="btn-acclimate"]');
      await rafPage.evaluate(() => {
        HTMLCanvasElement.prototype.getContext = function () { return null; };
      });
      await rafPage.waitForTimeout(220);
      const rafCalls = await rafPage.evaluate(() => window.__HOST_CALLS__.slice());
      assert.equal(rafCalls.filter(c => c.api === 'notifyError' && c.code === 'runtime_fatal').length, 1);
      assert.equal(rafErrors.length, 0);
    } finally {
      await rafPage.close();
    }

    // === J. 首屏初始化必要 Canvas 上下文不可用（init_failed）：报 init_failed，绝不报 notifyReady 或 FT64773401 ===
    const initFailPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    initFailPage.setDefaultTimeout(5000);
    await initFailPage.addInitScript(installMockHostScript(), { subjectCode: '13', expId: 'wl-init-fail', contextDelayMs: 15 });
    await initFailPage.addInitScript(() => {
      HTMLCanvasElement.prototype.getContext = function () { return null; };
    });
    await mountVirtualOrigin(initFailPage, tmpWl);
    try {
      await initFailPage.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
      await initFailPage.waitForTimeout(140);
      const initFailCalls = await initFailPage.evaluate(() => window.__HOST_CALLS__.slice());
      assert.equal(initFailCalls.filter(c => c.api === 'notifyError' && c.code === 'init_failed').length, 1);
      assert.equal(initFailCalls.filter(c => c.api === 'notifyReady').length, 0);
      assert.equal(initFailCalls.filter(c => c.api === 'trackEvent').length, 0);
    } finally {
      await initFailPage.close();
    }

    // === K. 普通素材图片下载失败（imagesFailed）：局部几何降级继续可玩，绝不误报 runtime_fatal（协议 §6） ===
    const imgFailPage = await browser.newPage({ viewport: { width: 960, height: 600 } });
    const imgFailErrors = [];
    imgFailPage.on('pageerror', e => imgFailErrors.push(e.message));
    imgFailPage.setDefaultTimeout(5000);
    await imgFailPage.addInitScript(installMockHostScript(), { subjectCode: '13', expId: 'wl-img-fail', contextDelayMs: 15 });
    await mountVirtualOrigin(imgFailPage, tmpWl, { abortAssets: true });
    try {
      await imgFailPage.goto(`${baseUrl}/index.html`, { waitUntil: 'load' });
      await imgFailPage.waitForTimeout(200);
      const imgFailCalls = await imgFailPage.evaluate(() => window.__HOST_CALLS__.slice());
      assert.equal(imgFailCalls.filter(c => c.api === 'notifyReady').length, 1);
      assert.equal(imgFailCalls.filter(c => c.api === 'notifyError').length, 0);
      assert.equal(imgFailErrors.length, 0);
    } finally {
      await imgFailPage.close();
    }

    // === L. G9 协议门禁正向通过 + 负向防放水验证（篡改异步 onload 绕过故障边界必须被 G9 抓出） ===
    const g9Pass = await runG9(wlRes.outHtmlPath, browser, 'woodlouse-light');
    assert.equal(g9Pass.status, 'PASS', `G9 正向应通过: ${JSON.stringify(g9Pass.issues)}`);

    const badAsyncHtmlPath = join(tmpProbe, 'index.html');
    // 同步拷贝一份 assets/ 供 G9 走外置延迟路由，同时将 loadSprite 与 renderTrayCanvas 改回绕过故障边界的旧写法
    const badHtml = readFileSync(wlRes.outHtmlPath, 'utf8')
      .replace(
        'return api.loadAssetImage(name, onReady);',
        'var img = new Image(); img.onload = function () { if (typeof onReady === "function") onReady(); }; img.src = api.asset(name); return img;'
      )
      .replace(
        'return api.renderCanvas2d(trayCanvas, function (ctx) {',
        'var ctx = trayCanvas.getContext("2d"); (function () {'
      )
      .replace(
        'ctx.fillText(\'鼠妇已放回自然环境\', W / 2, H / 2);\n        ctx.restore();\n      }\n    });',
        'ctx.fillText(\'鼠妇已放回自然环境\', W / 2, H / 2);\n        ctx.restore();\n      }\n    })(); return true;'
      );
    writeFileSync(badAsyncHtmlPath, badHtml, 'utf8');
    // 让 tmpProbe/assets 指向 wlRes 的真实 assets 目录（供 G9 延迟加载触发异步 onload）
    const { cpSync } = await import('node:fs');
    cpSync(join(tmpWl, 'assets'), join(tmpProbe, 'assets'), { recursive: true });
    const g9Fail = await runG9(badAsyncHtmlPath, browser, 'bad-async');
    assert.equal(g9Fail.status, 'FAIL', '绕过故障边界的破损产物必须被 G9 拦下');
    const g9Codes = new Set(g9Fail.issues.map(i => i.code));
    assert.ok(g9Codes.has('G9_RAW_IMAGE'), 'G9 必须检出裸建 new Image');
    assert.ok(g9Codes.has('G9_RAW_CANVAS_CTX'), 'G9 必须检出裸调 canvas.getContext');
    assert.ok(g9Codes.has('G9_ASYNC_RENDER_UNCAUGHT') || g9Codes.has('G9_ASYNC_RENDER_NO_FATAL'), 'G9 必须实测捕获异步素材回调漏报 runtime_fatal');
  } finally {
    await browser.close();
    rmSync(tmpWl, { recursive: true, force: true });
    rmSync(tmpEw, { recursive: true, force: true });
    rmSync(tmpProbe, { recursive: true, force: true });
  }
});

test('一键复核：连续 UX 哨兵必须拦截任务 2 中间态标签重叠（UX_PILL_OVERLAP）并验证拼图板与复核报告生成', async () => {
  const { writeOneClickReviewReport } = await import('../review.mjs');
  const { detectPython3 } = await import('../lib/common.mjs');
  const tmpDir = mkdtempSync(join(tmpdir(), 'tx-ux-audit-neg-'));
  const shotsDir = join(tmpDir, 'shots');
  const auditJsonPath = join(tmpDir, 'runtime-audit.json');
  const uxSheetPath = join(tmpDir, 'ux-review-sheet.png');
  const reviewMdPath = join(tmpDir, 'one-click-review.md');
  try {
    const built = buildExperiment('woodlouse-light', { outDir: tmpDir, externalAssets: true });
    const rawHtml = readFileSync(built.outHtmlPath, 'utf8');
    // 复现旧线上真实缺陷：仅在任务 2 点击「静置适应 2 分钟」后，于 #wlLightBeam 同一位置叠加一个可见胶囊
    const anchor = "state.acclimating = true;";
    assert.ok(rawHtml.includes(anchor), '应找到任务2静置状态切换锚点');
    const injected = rawHtml.replace(
      anchor,
      anchor +
        "var badPill=document.createElement('div');badPill.id='wlInjectedOverlapPill';badPill.className='wl-acclimate-pill';" +
        "badPill.style.cssText='position:absolute;left:'+(lightBeamEl.style.left||'160px')+';top:'+(lightBeamEl.style.top||'12px')+';padding:6px 14px;background:#DBEAFE;color:#1D4ED8;z-index:20;';" +
        "badPill.textContent='模拟中间态重叠胶囊';sceneEl.appendChild(badPill);"
    );
    const badHtmlPath = join(tmpDir, 'index.html');
    writeFileSync(badHtmlPath, injected, 'utf8');

    const verifyScript = resolve(ROOT_DIR, 'resources', 'woodlouse-light', 'verify_woodlouse-light.mjs');
    const run = spawnSync(process.execPath, [verifyScript, badHtmlPath], {
      encoding: 'utf8',
      env: { ...process.env, TX_SHOTS_DIR: shotsDir, TX_AUDIT_JSON: auditJsonPath },
      timeout: 60000
    });

    assert.notEqual(run.status, 0, '注入任务2中间态重叠胶囊后，verify_woodlouse-light 必须失败拦截');
    assert.ok(existsSync(auditJsonPath), '即使失败也必须落盘 runtime-audit.json 供诊断');
    const audit = JSON.parse(readFileSync(auditJsonPath, 'utf8'));
    assert.ok(audit.framesScanned > 20, `应连续巡检多帧，实测 ${audit.framesScanned}`);
    const overlapHit = (audit.uxViolations || []).find(
      v => v.code === 'UX_PILL_OVERLAP' && v.taskId === 'place-woodlice'
    );
    assert.ok(overlapHit, `必须在任务2(place-woodlice)精准捕获 UX_PILL_OVERLAP，实测: ${JSON.stringify(audit.uxViolations)}`);

    // 验证全流程 UX 拼图板生成器（AC-3）与一页复核报告生成器（AC-4）
    const py = detectPython3();
    if (py) {
      const sheetRun = spawnSync(
        py.bin,
        [...py.prefixArgs, resolve(ROOT_DIR, 'tools', 'make-ux-review-sheet.py'), 'woodlouse-light', '--shots-dir', shotsDir, '--out', uxSheetPath, '--audit-json', auditJsonPath],
        { encoding: 'utf8', timeout: 30000 }
      );
      if (sheetRun.status === 0) {
        assert.ok(existsSync(uxSheetPath), '应输出 ux-review-sheet.png');
        const pngBuf = readFileSync(uxSheetPath);
        assert.ok(pngBuf.length > 5000, '拼图板 PNG 体积应有效');
        assert.equal(pngBuf.subarray(0, 4).toString('hex'), '89504e47', '输出必须为合法 PNG 文件头');
      }
    }

    const mdOut = writeOneClickReviewReport(
      'woodlouse-light',
      {
        result: 'FAIL',
        hardPassed: 8,
        hardTotal: 9,
        failed: 1,
        skipped: 0,
        unverified: 0,
        reviewCount: 0,
        pedagogyWarningCount: 0,
        htmlPath: badHtmlPath,
        zipPath: built.zipPath,
        zipBytes: built.zipBytes,
        uxReviewSheetPath: existsSync(uxSheetPath) ? uxSheetPath : null,
        gates: [{ gate: 'G8-单实验通关与性能预算', status: 'FAIL', summary: '检出中间态重叠', issues: [] }],
        shots: []
      },
      audit,
      reviewMdPath
    );
    const mdText = readFileSync(mdOut, 'utf8');
    assert.ok(mdText.includes('UX_PILL_OVERLAP'), '一页复核报告必须展示 UX_PILL_OVERLAP 违规详情');
    assert.ok(mdText.includes('ExperimentHost v1.0'), '一页复核报告必须包含 ExperimentHost v1.0 埋点表');
    assert.ok(mdText.includes('FT64773401'), '一页复核报告必须列出 FT64773401 埋点计数');
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P1+P2 守卫：G8 严禁静默绕过连续 UX 哨兵或漏测报告页 414 + pack-workflow 确定性干净发版', async () => {
  const { runG8 } = await import('../gates/g8-resource-verify-budget.mjs');
  const { packWorkflowRelease } = await import('../pack-workflow.mjs');
  const pw = await loadPlaywright();
  assert.ok(pw, '测试环境应已安装 Playwright');

  const tmpDir = mkdtempSync(join(tmpdir(), 'tx-p1p2-guard-'));
  const browser = await pw.chromium.launch();
  try {
    const built = buildExperiment('woodlouse-light', { outDir: join(tmpDir, 'dist'), externalAssets: true });

    // 1. 仅返回 exit 0 但未接入 verify-harness 的脚本必须被 G8_MISSING_CONTINUOUS_AUDIT 拦下
    const noopScript = join(tmpDir, 'verify_noop.mjs');
    writeFileSync(noopScript, 'process.exit(0);\n', 'utf8');
    const g8NoAudit = await runG8(built.outHtmlPath, browser, 'woodlouse-light', {
      verifyScriptPath: noopScript,
      shotsDir: join(tmpDir, 'shots1'),
      auditJsonPath: join(tmpDir, 'audit1.json')
    });
    assert.equal(g8NoAudit.status, 'FAIL', '未产出 runtime-audit.json 的脚本必须失败');
    assert.ok(
      g8NoAudit.issues.some(i => i.code === 'G8_MISSING_CONTINUOUS_AUDIT'),
      `应报 G8_MISSING_CONTINUOUS_AUDIT，实测: ${JSON.stringify(g8NoAudit.issues)}`
    );

    // 2. 产出 runtime-audit.json 但未测 auditReportClose() 必须被 G8_MISSING_REPORT_CLOSE_AUDIT 拦下
    const partialScript = join(tmpDir, 'verify_partial.mjs');
    writeFileSync(
      partialScript,
      `import { writeFileSync } from 'fs';
writeFileSync(process.env.TX_AUDIT_JSON, JSON.stringify({
  framesScanned: 12,
  maxSafeJitterPx: 0,
  maxBotJitterPx: 0,
  checkpoints: ['initial'],
  uxViolations: [],
  bridge: { notifyReady: 1, notifyError: 0, trackTotal: 3, opCounts: { FT64773401: 1 }, reportCloseTested: false, reportClosePass: false, violations: [] },
  errors: []
}));
`,
      'utf8'
    );
    const g8NoClose = await runG8(built.outHtmlPath, browser, 'woodlouse-light', {
      verifyScriptPath: partialScript,
      shotsDir: join(tmpDir, 'shots2'),
      auditJsonPath: join(tmpDir, 'audit2.json')
    });
    assert.equal(g8NoClose.status, 'FAIL', '未测 auditReportClose 必须失败');
    assert.ok(
      g8NoClose.issues.some(i => i.code === 'G8_MISSING_REPORT_CLOSE_AUDIT'),
      `应报 G8_MISSING_REPORT_CLOSE_AUDIT，实测: ${JSON.stringify(g8NoClose.issues)}`
    );

    // 3. pack-workflow 确定性干净发版（二次打包 SHA-256 一致，零垃圾文件）
    const zip1 = join(tmpDir, 'wf1.zip');
    const zip2 = join(tmpDir, 'wf2.zip');
    const r1 = packWorkflowRelease({ outPath: zip1, dateStamp: '20261216' });
    const r2 = packWorkflowRelease({ outPath: zip2, dateStamp: '20261216' });
    assert.equal(r1.sha256, r2.sha256, 'pack-workflow 二次打包必须字节级确定性一致');
    assert.ok(r1.fileCount > 40, `工作流发布包应包含核心源码与标杆实验，实测 ${r1.fileCount} 文件`);

    const entries = [...readZipBuffer(readFileSync(zip1)).keys()];
    assert.ok(entries.some(e => e.endsWith('/SKILL.md')), '必须包含 SKILL.md');
    assert.ok(entries.some(e => e.endsWith('/tools/review.mjs')), '必须包含 tools/review.mjs');
    assert.ok(entries.some(e => e.endsWith('/tools/lib/verify-harness.mjs')), '必须包含 tools/lib/verify-harness.mjs');
    assert.ok(entries.some(e => e.endsWith('/resources/woodlouse-light/content.json')), '必须包含标杆实验');
    assert.equal(entries.some(e => e.includes('.DS_Store')), false, '严禁混入 .DS_Store');
    assert.equal(entries.some(e => e.includes('/node_modules/')), false, '严禁混入 node_modules');
    assert.equal(entries.some(e => e.includes('/dist/') || e.includes('/reports/')), false, '严禁混入 dist/ 或 reports/');
  } finally {
    await browser.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('JSBridge v1.0 §8 音频与媒体生命周期回归（MEDIA-03/04/06/07/08）', async () => {
  const pw = await loadPlaywright();
  assert.ok(pw, '测试环境应已安装 Playwright');

  const tmpDir = mkdtempSync(join(tmpdir(), 'tx-media-v1-'));
  const browser = await pw.chromium.launch();
  try {
    const built = buildExperiment('woodlouse-light', { outDir: join(tmpDir, 'dist'), externalAssets: true });
    const rawHtml = readFileSync(built.outHtmlPath, 'utf8');

    // 1. MEDIA-08 负向：私造 ExperimentHost.pauseAudio() 必须同时被 G1 与 G9 拦截
    const badAudioBridgePath = join(tmpDir, 'bad-audio.html');
    const badAudioHtml = rawHtml.replace(
      'global.ExperimentShell.mount({',
      'function _illegalBridgeCall(){ if (window.ExperimentHost) window.ExperimentHost.pauseAudio(); } global.ExperimentShell.mount({'
    );
    writeFileSync(badAudioBridgePath, badAudioHtml, 'utf8');
    const g1Bad = runG1(badAudioBridgePath);
    assert.equal(g1Bad.status, 'FAIL', 'G1 必须拦截私造音频桥方法');
    assert.ok(g1Bad.issues.some(i => i.code === 'G1_BRIDGE_UNKNOWN_API'), 'G1 应报 G1_BRIDGE_UNKNOWN_API');
    const g9Bad = await runG9(badAudioBridgePath, browser, 'bad-audio');
    assert.equal(g9Bad.status, 'FAIL', 'G9 必须拦截私造音频桥方法');
    assert.ok(g9Bad.issues.some(i => i.code === 'G9_BRIDGE_UNKNOWN_API'), 'G9 应报 G9_BRIDGE_UNKNOWN_API');

    // 2. MEDIA-03/04/06/07 运行期回归：挂载 api 捕获壳层 registerMedia / safePlayMedia 行为
    const probeHtmlPath = join(tmpDir, 'dist', 'media-probe.html');
    const probeHtml = rawHtml.replace(
      'global.ExperimentShell.mount({',
      'window.__MEDIA_API__ = null; var _origM = global.ExperimentShell.mount; global.ExperimentShell.mount = function(m){ window.__MEDIA_API__ = _origM(m); return window.__MEDIA_API__; }; global.ExperimentShell.mount({'
    );
    writeFileSync(probeHtmlPath, probeHtml, 'utf8');

    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    await page.addInitScript(() => {
      window.__MEDIA_HOST_CALLS__ = [];
      window.__BEFORE_CLOSE_CBS__ = [];
      window.ExperimentHost = {
        apiVersion: 1,
        getContext() {
          window.__MEDIA_HOST_CALLS__.push({ api: 'getContext' });
          return Promise.resolve({
            ok: true,
            data: {
              user: { userId: 'u-m1', phaseCode: '04', gradeCode: '07', areaCode: '340000' },
              experiment: { id: 'exp-m1', name: '媒体验收测试', subjectCode: '13' },
              entry: { tabType: '1', chapterType: '1', chapterTab: 'ch-1' },
              textbook: null
            }
          });
        },
        trackEvent(opCode, fields) {
          window.__MEDIA_HOST_CALLS__.push({ api: 'trackEvent', opCode, fields });
          return Promise.resolve({ ok: true, data: { accepted: true } });
        },
        notifyReady() {
          window.__MEDIA_HOST_CALLS__.push({ api: 'notifyReady' });
          return Promise.resolve({ ok: true, data: { accepted: true } });
        },
        notifyError(code) {
          window.__MEDIA_HOST_CALLS__.push({ api: 'notifyError', code });
          return Promise.resolve({ ok: true, data: { accepted: true } });
        },
        requestClose() {
          window.__MEDIA_HOST_CALLS__.push({ api: 'requestClose' });
          return Promise.resolve({ ok: true, data: { accepted: true } });
        },
        onBeforeClose(cb) {
          window.__BEFORE_CLOSE_CBS__.push(cb);
          return () => {};
        }
      };
    });

    try {
      await page.goto(toFileUrl(probeHtmlPath), { waitUntil: 'load' });
      await page.waitForTimeout(100);

      const res = await page.evaluate(async () => {
        const api = window.__MEDIA_API__;

        // 模拟 HTMLMediaElement 与 WebAudio 控制器
        const fakeAudio = {
          paused: false,
          currentTime: 3.5,
          playCalls: 0,
          pauseCalls: 0,
          play() {
            this.playCalls++;
            return Promise.reject(new Error('NotAllowedError'));
          },
          pause() {
            this.pauseCalls++;
            this.paused = true;
          }
        };
        const fakeWebAudio = {
          paused: false,
          cleaned: false,
          pause() { this.paused = true; },
          cleanup() { this.paused = true; this.cleaned = true; }
        };

        api.registerMedia(fakeAudio);
        api.registerMedia(fakeWebAudio);

        // MEDIA-07: play() 被拒仅局部降级，不触发 runtime_fatal
        let localErrCaught = false;
        const playOk = await api.safePlayMedia(fakeAudio, () => { localErrCaught = true; });

        // MEDIA-04a: 点击返回键触发 requestClose ACK 时，绝不停播、不归零、不清理媒体现场
        document.getElementById('btnBack').click();
        await new Promise(r => setTimeout(r, 30));
        const afterReqClose = {
          audioPaused: fakeAudio.paused,
          audioTime: fakeAudio.currentTime,
          webAudioPaused: fakeWebAudio.paused,
          webAudioCleaned: fakeWebAudio.cleaned,
          reqCloseCnt: window.__MEDIA_HOST_CALLS__.filter(c => c.api === 'requestClose').length
        };

        // MEDIA-06 & MEDIA-03: 切后台隐藏时暂停，返回前台绝不自动误播
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        const afterHide = {
          audioPaused: fakeAudio.paused,
          audioTime: fakeAudio.currentTime,
          webAudioPaused: fakeWebAudio.paused
        };
        const playCallsBeforeShow = fakeAudio.playCalls;
        Object.defineProperty(document, 'hidden', { value: false, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        const afterShow = {
          audioPaused: fakeAudio.paused,
          playCallsDelta: fakeAudio.playCalls - playCallsBeforeShow
        };

        // MEDIA-04b: 最终 onBeforeClose 同步停播、归零、清理 WebAudio 且不阻断 FT64773414
        fakeAudio.paused = false;
        fakeAudio.currentTime = 4.2;
        window.__BEFORE_CLOSE_CBS__.slice().forEach(cb => cb());
        const afterBeforeClose = {
          audioPaused: fakeAudio.paused,
          audioTime: fakeAudio.currentTime,
          webAudioCleaned: fakeWebAudio.cleaned,
          has414: window.__MEDIA_HOST_CALLS__.some(c => c.api === 'trackEvent' && c.opCode === 'FT64773414'),
          errorCalls: window.__MEDIA_HOST_CALLS__.filter(c => c.api === 'notifyError')
        };

        return { playOk, localErrCaught, afterReqClose, afterHide, afterShow, afterBeforeClose };
      });

      assert.equal(res.playOk, false, 'play() 被拒应返回 false');
      assert.equal(res.localErrCaught, true, 'play() 被拒应交由局部 onError 处理');
      assert.equal(res.afterReqClose.reqCloseCnt, 1, '返回键应发起 requestClose');
      assert.equal(res.afterReqClose.audioPaused, false, 'MEDIA-04: requestClose ACK 不得停播音频');
      assert.equal(res.afterReqClose.audioTime, 3.5, 'MEDIA-04: requestClose ACK 不得归零音频进度');
      assert.equal(res.afterReqClose.webAudioCleaned, false, 'MEDIA-04: requestClose ACK 不得提前清理 WebAudio');
      assert.equal(res.afterHide.audioPaused, true, 'MEDIA-06: visibilitychange hidden 应暂停媒体');
      assert.equal(res.afterHide.audioTime, 3.5, 'MEDIA-06: 隐藏暂停应保留进度');
      assert.equal(res.afterHide.webAudioPaused, true, 'MEDIA-06: 隐藏应暂停 WebAudio 控制器');
      assert.equal(res.afterShow.audioPaused, true, 'MEDIA-03/06: 返回前台不得误播已暂停音频');
      assert.equal(res.afterShow.playCallsDelta, 0, 'MEDIA-03/06: 返回前台不得自动调用 play()');
      assert.equal(res.afterBeforeClose.audioPaused, true, 'MEDIA-04: onBeforeClose 必须同步停播');
      assert.equal(res.afterBeforeClose.audioTime, 0, 'MEDIA-04: onBeforeClose 必须归零媒体进度');
      assert.equal(res.afterBeforeClose.webAudioCleaned, true, 'MEDIA-04: onBeforeClose 必须清理 WebAudio');
      assert.equal(res.afterBeforeClose.has414, true, '媒体清理不得阻断 FT64773414 交出');
      assert.equal(res.afterBeforeClose.errorCalls.length, 0, 'MEDIA-07: 可选音频失败绝不得误报 notifyError');
    } finally {
      await page.close();
    }
  } finally {
    await browser.close();
    rmSync(tmpDir, { recursive: true, force: true });
  }
});
