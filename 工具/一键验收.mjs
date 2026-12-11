#!/usr/bin/env node
/**
 * 一键验收：静态门禁 → 素材核对 → 运行时门禁 → 按 G 族汇总
 *
 * 用法：
 *   node 工具/一键验收.mjs <资源目录> [--entry index.html] [--profile profiles/junior.json]
 *                          [--shots <截图目录>] [--out <报告目录>] [--manual <人审记录.json>]
 *
 * 默认输出到同级 <资源名>_验收/{reports,shots}；上机包只保留 index.html / lesson.json / assets/。
 *
 * 结果：PASS / PENDING_REVIEW（自动门禁通过、人审未做）/ INCOMPLETE（交付物不全）
 *       / FAIL / ENV_NOT_READY
 * 退出码：0 自动门禁通过（PASS 或 PENDING_REVIEW）；1 有 FAIL；2 交付物不全 / 环境不就绪 / 用法错。
 *
 * 人审记录格式：
 *   { "signedBy": "验收人", "date": "2026-12-09",
 *     "gates": { "G00": { "status": "PASS", "evidence": "..." },
 *                "G20": { "status": "PASS", "evidence": "...",
 *                         "steps": [ { "taskId": "t1", "stepId": "s1", "verdict": "PASS", "note": "" } ] } } }
 * 只认 G00 / G05 / G07 / G17 / G20；缺项按 PENDING_REVIEW 记。
 * G20 的 steps 必须覆盖 lesson.json 的全部步骤，签一次不算通过。
 */
import { execFile } from 'node:child_process';
import { readFile, access, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');

const GATES = [
  ['G00', '规范适用与冲突处理'], ['G01', '导航唯一性与居中'], ['G02', '布局比例与响应式'],
  ['G03', '色彩与排版'], ['G04', '任务板块结构'], ['G05', '多步骤模式'],
  ['G06', '展开收起'], ['G07', '观察对象标签'], ['G08', '复合状态反馈'],
  ['G09', 'Toast 基础'], ['G10', '安全区与居中'], ['G11', '操作组 / 提示 / Toast 避让'],
  ['G12', '按钮分类与流程按钮'], ['G13', '引导手'], ['G14', '推进与操作解耦'],
  ['G15', '拖拽松手'], ['G16', '重置策略'], ['G17', '完成总结'], ['G18', '触控尺寸'],
  ['G19', '器材响应与模型变化'], ['G20', '交互保真逐步骤签字'],
];

function argValue(name) {
  const i = process.argv.indexOf(name);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const target = process.argv[2];
if (!target || target.startsWith('--')) {
  console.error('用法: node 工具/一键验收.mjs <资源目录> [--entry index.html] [--profile profiles/junior.json] [--shots <目录>] [--out <目录>] [--manual <人审记录.json>]');
  process.exit(2);
}

const root = path.resolve(target);
const entry = argValue('--entry') || 'index.html';
const profile = path.resolve(REPO, argValue('--profile') || 'profiles/junior.json');
/* 验收证据与上机包分离：默认写到同级 <资源名>_验收/ */
const acceptDir = path.join(path.dirname(root), path.basename(root) + '_验收');
const shots = path.resolve(argValue('--shots') || path.join(acceptDir, 'shots'));
const outDir = path.resolve(argValue('--out') || path.join(acceptDir, 'reports'));

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

function run(script, args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join(HERE, script), ...args], {
      cwd: REPO, maxBuffer: 64 * 1024 * 1024,
    }, (err, stdout, stderr) => resolve({ code: err ? (err.code ?? 1) : 0, stdout, stderr }));
  });
}

function readJson(file) {
  return readFile(file, 'utf8').then(JSON.parse, () => null);
}

async function main() {
  if (!(await exists(root))) { console.error(`目录不存在: ${root}`); process.exit(2); }
  if (!(await exists(path.join(root, entry)))) { console.error(`缺少 ${entry}`); process.exit(2); }
  await mkdir(outDir, { recursive: true });

  const verifyOut = path.join(outDir, 'verify-report.json');
  const runtimeOut = path.join(outDir, 'runtime-report.json');

  /* ---------- 1. 静态 ---------- */
  const stat = await run('verify.mjs', [root, '--entry', entry, '--out', verifyOut]);
  const staticReport = await readJson(verifyOut);

  /* ---------- 2. 素材 ---------- */
  let assets;
  if (await exists(path.join(root, 'assets'))) {
    const r = await run('素材核对.mjs', [root, '--poster']);
    assets = { status: r.code === 0 ? 'PASS' : 'FAIL', note: (r.stdout + r.stderr).trim().split('\n').slice(-3).join(' / ') };
  } else {
    assets = { status: 'SKIP', note: '无 assets/ 目录' };
  }

  /* ---------- 3. 运行时 ---------- */
  const rt = await run('运行时门禁.mjs', [root, '--entry', entry, '--profile', profile,
    '--shots', shots, '--out', runtimeOut]);
  const runtimeReport = await readJson(runtimeOut);

  /* ---------- 4. 人审 ---------- */
  const manualPath = argValue('--manual');
  const manualFile = manualPath ? await readJson(path.resolve(manualPath)) : null;
  const manualGates = (manualFile && manualFile.gates) || {};
  /* G20 是逐步骤签字：签一次不算，必须覆盖全部步骤 */
  let g20Miss = null;
  if (manualGates.G20 && manualGates.G20.status === 'PASS') {
    const lesson = await readJson(path.join(root, 'lesson.json'));
    if (lesson) {
      const all = [];
      for (const t of lesson.tasks || []) for (const s of t.steps || []) all.push(t.id + ':' + s.id);
      const signed = new Set((manualGates.G20.steps || []).map((s) => s.taskId + ':' + s.stepId));
      const missing = all.filter((k) => !signed.has(k));
      if (missing.length) g20Miss = `G20 逐步骤签字缺 ${missing.length}/${all.length} 步：${missing.join('、')}`;
    }
  }

  /* ---------- 5. 按 G 族汇总 ---------- */
  const runtimeGates = new Map((runtimeReport?.gates || []).map((g) => [g.id, g]));
  const gates = GATES.map(([id, name]) => {
    if (['G00', 'G05', 'G07', 'G17', 'G20'].includes(id)) {
      if (id === 'G20' && g20Miss) return { id, name, status: 'PENDING_REVIEW', evidence: g20Miss };
      const m = manualGates[id];
      return m
        ? { id, name, status: m.status || 'PASS', evidence: m.evidence || '人审记录' }
        : { id, name, status: 'PENDING_REVIEW', evidence: '人审未做' };
    }
    const g = runtimeGates.get(id);
    return g ? { id, name, status: g.status, evidence: g.evidence }
      : { id, name, status: 'INCOMPLETE', evidence: '运行时门禁未产出该门禁' };
  });

  /* 缺 lesson.json 是交付物不全（05 §5），记 INCOMPLETE，不按 S2 FAIL 处理 */
  const missingContract = !(await exists(path.join(root, 'lesson.json')));
  const staticFails = (staticReport?.gates || [])
    .filter((g) => g.status === 'FAIL' && !(g.id === 'S2' && /缺少 lesson\.json/.test(g.evidence)))
    .map((g) => `${g.id} ${g.evidence}`);
  const gateFails = gates.filter((g) => g.status === 'FAIL').map((g) => `${g.id} ${g.evidence}`);

  /* 运行时退出码 2 现在同时表示 INCOMPLETE（如 1.0.0 无器材绑定），
     与 ENV_NOT_READY 分开：先看报告结论，再看出码。 */
  const rtIncomplete = runtimeReport?.runtimeResult === 'INCOMPLETE';
  const incompleteGates = gates.filter((g) => g.status === 'INCOMPLETE');
  let result;
  if (rt.code === 2 && !rtIncomplete) result = 'ENV_NOT_READY';
  else if (stat.code === 2) result = 'ENV_NOT_READY';
  else if (staticFails.length || gateFails.length || assets.status === 'FAIL') result = 'FAIL';
  else if (missingContract || rtIncomplete || incompleteGates.length) result = 'INCOMPLETE';
  else if (gates.some((g) => g.status === 'PENDING_REVIEW')) result = 'PENDING_REVIEW';
  else result = 'PASS';

  const counts = gates.reduce((acc, g) => {
    const k = g.status === 'PASS' ? 'pass' : g.status === 'FAIL' ? 'fail'
      : g.status === 'PENDING_REVIEW' ? 'pending' : 'notRun';
    acc[k] += 1;
    return acc;
  }, { pass: 0, fail: 0, pending: 0, notRun: 0 });

  const report = {
    resource: path.basename(root),
    entry,
    generatedAt: new Date().toISOString(),
    result,
    resultReason: {
      FAIL: staticFails.concat(gateFails).join('；') || '素材核对未通过',
      INCOMPLETE: missingContract
        ? '缺少 lesson.json（交付物不全，见 05 §5）'
        : ('门禁未跑完：' + (incompleteGates.map((g) => g.id).join('、') || '运行时门禁') + '（需补证或转人审）'),
      ENV_NOT_READY: '脚本依赖缺失或入口不可用，无法判定',
      PENDING_REVIEW: '自动门禁已通过，人审门禁（G00/G05/G07/G17/G20）未做或签字未覆盖全部步骤',
      PASS: '全部门禁通过',
    }[result],
    counts,
    gates,
    layers: {
      static: { code: stat.code, result: staticReport?.staticResult || null, report: verifyOut,
        gates: (staticReport?.gates || []).map((g) => ({ id: g.id, status: g.status })) },
      assets,
      runtime: { code: rt.code, result: runtimeReport?.runtimeResult || null, report: runtimeOut,
        shots: runtimeReport?.shots?.length || 0, pageErrors: runtimeReport?.pageErrors || [] },
      manual: manualFile ? { signedBy: manualFile.signedBy, date: manualFile.date } : null,
    },
  };

  const outPath = path.join(outDir, 'acceptance-report.json');
  await writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');

  for (const g of gates) console.log(`${g.status.padEnd(15)} ${g.id} ${g.name} — ${g.evidence}`);
  console.log(`\n静态 ${report.layers.static.result || stat.code}${missingContract ? '（S2 缺 lesson.json，按 INCOMPLETE 计）' : ''}；素材 ${assets.status}；运行时 ${report.layers.runtime.result || rt.code}`);
  console.log(`G 族 ${gates.length}：PASS ${counts.pass} / FAIL ${counts.fail} / 待审 ${counts.pending} / 未执行 ${counts.notRun}`);
  console.log(`验收结论：${result}（${report.resultReason}）`);
  console.log(`报告：${outPath}`);

  if (result === 'FAIL') process.exit(1);
  if (result === 'INCOMPLETE' || result === 'ENV_NOT_READY') process.exit(2);
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(2); });
