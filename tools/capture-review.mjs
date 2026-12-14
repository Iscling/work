#!/usr/bin/env node
import { mkdirSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'fs';
import { resolve, join, basename, dirname } from 'path';
import { ROOT_DIR, toFileUrl, loadPlaywright, resolveDistHtml } from './lib/common.mjs';

const VIEWPORT_SHOT_META = {
  '960x600-initial.png': { label: '标准视口初始态（960×600）', badge: 'viewport' },
  '960x600-collapsed.png': { label: '侧栏收起全宽舞台态（960×600）', badge: 'viewport' },
  '1280x800-wide.png': { label: '宽屏学习机视口（1280×800）', badge: 'viewport' },
  '760x600-narrow.png': { label: '窄屏自动收起态（760×600）', badge: 'viewport' }
};

const PEDAGOGICAL_REDLINES = [
  {
    id: '红线 01',
    title: '严禁科学概念、原理与结论错误',
    desc: '核查实验原理、因果方向、专业术语与量纲单位（如 mL 不可误写为 ml）100% 符合课标与教材口径。'
  },
  {
    id: '红线 02',
    title: '严禁错误的器材形制、模型结构或操作方法',
    desc: '如碘液须用棕色滴瓶、显微镜换倍须转动转换器而非掰物镜、酒精灯用量 1/3~2/3 且须用灯帽盖灭。'
  },
  {
    id: '红线 03',
    title: '严禁为追求动画效果篡改真实科学规律',
    desc: '核查现象变化速率方向、显微倒像“偏哪往哪移”及低倍换高倍真实视野裁切等物理/生物规律无作弊。'
  },
  {
    id: '红线 04',
    title: '严禁将条件性科学规律绝对化',
    desc: '核查所有文案无前提条件下未出现“绝对会 / 绝对不会 / 永远不会 / 百分百会 / 一定必然”等武断表述。'
  },
  {
    id: '红线 05',
    title: '严禁将模拟结果冒充真实“实测数据”',
    desc: '虚拟仿真产出的数值须规范表述为“模拟记录 / 观察记录 / 实验记录”，禁止出现“实测数据 / 实测结果”。'
  },
  {
    id: '红线 06',
    title: '严禁忽略关键变量与控制条件',
    desc: '对照/探究实验须明示自变量、因变量与需保持一致的无关变量，支持跨轮次对照与基于实录证据推理。'
  },
  {
    id: '红线 07',
    title: '严禁提前揭示需自主探究的核心答案（反答案前置）',
    desc: '初始界面标题、任务描述、标签与默认值不得剧透探究结论，且不触犯 spoilerKeywords 禁区。'
  },
  {
    id: '红线 08',
    title: '严禁以系统自动演示替代学生自主观察与探究',
    desc: '核心动作须由学生直接点击/拖拽/绘制/调节器材推进，避免退化为“全按钮播放动画”伪互动。'
  },
  {
    id: '红线 09',
    title: '严禁误导危险实验操作（含生物伦理与安全规范）',
    desc: '加热、酸碱试剂、用电安全、尖锐解剖器械与活体生物放归必须正向示范，危险误操作须阻断并安全提示。'
  },
  {
    id: '红线 10',
    title: '未经科学性复核的 AI 生成素材或 3D 模型不得上线',
    desc: '所有写实棚拍精灵图、序列帧、显微视野与三维模型须核对形制与透明抠图边并签署 reviewStatus: "approved"。'
  }
];

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function naturalCompare(a, b) {
  return a.localeCompare(b, 'zh-CN', { numeric: true, sensitivity: 'base' });
}

function extractEmbeddedContent(htmlPath) {
  try {
    const html = readFileSync(htmlPath, 'utf8');
    const m = html.match(/<script\b[^>]*id\s*=\s*["']tx-content-data["'][^>]*>([\s\S]*?)<\/script>/i);
    if (m) return JSON.parse(m[1]);
  } catch (e) {}
  return null;
}

function loadSharedManifest() {
  const p = resolve(ROOT_DIR, 'shared-assets', 'manifest.json');
  if (!existsSync(p)) return null;
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch (e) {
    return null;
  }
}

function lookupSharedMeta(assetRef, manifest) {
  if (!manifest || !manifest.assets || typeof assetRef !== 'string' || !assetRef.startsWith('@shared/')) {
    return null;
  }
  const rel = assetRef.slice('@shared/'.length).replace(/^\/+/, '');
  for (const [k, v] of Object.entries(manifest.assets)) {
    if (v && (v.file === rel || k === rel)) return v;
  }
  return null;
}

function formatGradeBand(gb) {
  const map = {
    'primary-3-6': '小学科学（3–6 年级）',
    'middle-7-9': '初中生物/科学（7–9 年级）',
    'high-10-12': '高中生物（10–12 年级）'
  };
  return map[gb] || gb || '未标注学段';
}

function classifyShot(filename) {
  if (VIEWPORT_SHOT_META[filename]) {
    return { group: 'viewport', ...VIEWPORT_SHOT_META[filename] };
  }
  const stem = filename.replace(/\.png$/i, '');
  if (filename.startsWith('error-')) {
    return { group: 'journey', label: `误操作纠偏 · ${stem.slice('error-'.length)}`, badge: 'error' };
  }
  if (filename.startsWith('summary-')) {
    return { group: 'journey', label: `实验报告/总结 · ${stem.slice('summary-'.length)}`, badge: 'summary' };
  }
  if (filename.startsWith('step-')) {
    return { group: 'journey', label: `步骤实拍 · ${stem.slice('step-'.length)}`, badge: 'step' };
  }
  return { group: 'journey', label: `补充截图 · ${stem}`, badge: 'other' };
}

function renderTextbookRefs(refs) {
  if (!Array.isArray(refs) || refs.length === 0) {
    return '<span class="muted">暂未绑定教材版本映射（可在 content.json meta.textbookRefs 中维护）</span>';
  }
  return '<ul class="ref-list">' + refs.map(r => {
    if (typeof r === 'string') return `<li>${esc(r)}</li>`;
    const parts = [r.version, r.grade, r.term, r.unit, r.chapter].filter(Boolean);
    const idTag = r.studyMachineId ? ` <code class="tag-code">${esc(r.studyMachineId)}</code>` : '';
    return `<li>${esc(parts.join(' · ') || JSON.stringify(r))}${idTag}</li>`;
  }).join('') + '</ul>';
}

function renderSummaryHtml(summary) {
  if (!summary || typeof summary !== 'object') {
    return '<p class="muted">未配置实验总结数据。</p>';
  }
  const mode = summary.mode || (summary.purpose || summary.phenomenon || summary.process ? 'report' : 'cards');
  const blocks = [];
  blocks.push(`<div class="sub-kv"><span class="k">呈现模式</span><span class="v"><span class="pill pill-blue">${esc(mode === 'report' ? 'report（四段式实验报告单）' : 'cards（总结卡片）')}</span></span></div>`);
  if (summary.title) blocks.push(`<div class="sub-kv"><span class="k">弹窗标题</span><span class="v">${esc(summary.title)}</span></div>`);
  if (summary.experimentName) blocks.push(`<div class="sub-kv"><span class="k">实验名称</span><span class="v">${esc(summary.experimentName)}</span></div>`);
  if (summary.purpose) blocks.push(`<div class="sub-kv"><span class="k">一、实验目的</span><span class="v">${esc(summary.purpose)}</span></div>`);
  if (Array.isArray(summary.process) && summary.process.length) {
    blocks.push(
      `<div class="sub-kv"><span class="k">二、实验过程</span><span class="v"><ol class="compact-ol">${
        summary.process.map(p => `<li>${esc(typeof p === 'string' ? p : (p.text || p.title || JSON.stringify(p)))}</li>`).join('')
      }</ol></span></div>`
    );
  } else if (typeof summary.process === 'string' && summary.process.trim()) {
    blocks.push(`<div class="sub-kv"><span class="k">二、实验过程</span><span class="v">${esc(summary.process)}</span></div>`);
  }
  if (summary.phenomenon) blocks.push(`<div class="sub-kv"><span class="k">三、实验现象</span><span class="v">${esc(summary.phenomenon)}</span></div>`);
  if (typeof summary.includeTrialTable === 'boolean') {
    blocks.push(`<div class="sub-kv"><span class="k">嵌入数据记录表</span><span class="v">${summary.includeTrialTable ? '是（自动汇入实验观测表）' : '否'}</span></div>`);
  }
  if (summary.conclusion) blocks.push(`<div class="sub-kv"><span class="k">四、实验结论</span><span class="v strong-text">${esc(summary.conclusion)}</span></div>`);
  if (summary.coreConclusion && summary.coreConclusion !== summary.conclusion) {
    blocks.push(`<div class="sub-kv"><span class="k">核心结论</span><span class="v strong-text">${esc(summary.coreConclusion)}</span></div>`);
  }
  if (Array.isArray(summary.conclusionCards) && summary.conclusionCards.length) {
    blocks.push(
      `<div class="sub-kv"><span class="k">分点结论卡</span><span class="v"><ul class="compact-ul">${
        summary.conclusionCards.map(c => `<li><strong>${esc(c.title)}：</strong>${esc(c.content)}</li>`).join('')
      }</ul></span></div>`
    );
  }
  if (Array.isArray(summary.notes) && summary.notes.length) {
    blocks.push(
      `<div class="sub-kv"><span class="k">注意事项</span><span class="v"><ul class="compact-ul">${
        summary.notes.map(n => `<li>${esc(n)}</li>`).join('')
      }</ul></span></div>`
    );
  }
  if (summary.teacherImage && summary.teacherImage.src) {
    blocks.push(`<div class="sub-kv"><span class="k">定制总结图</span><span class="v"><code>${esc(summary.teacherImage.src)}</code>（alt: ${esc(summary.teacherImage.alt || '')}）</span></div>`);
  }
  return `<div class="summary-preview">${blocks.join('')}</div>`;
}

/**
 * 生成《教研可视化审阅包》 reports/<expId>/review-pack.html
 */
export function generateReviewPack({ expId, htmlPath, shotsDir, orphans = [] }) {
  const reportDir = resolve(ROOT_DIR, 'reports', expId);
  mkdirSync(reportDir, { recursive: true });

  const content = extractEmbeddedContent(htmlPath) || { meta: { id: expId, title: expId }, tasks: [], equipmentAssets: [], summary: {} };
  const meta = content.meta || {};
  const sharedManifest = loadSharedManifest();

  let acceptance = null;
  const acceptancePath = join(reportDir, 'acceptance-report.json');
  if (existsSync(acceptancePath)) {
    try {
      acceptance = JSON.parse(readFileSync(acceptancePath, 'utf8'));
    } catch (e) {}
  }

  // 自动发现 reports/<expId>/shots/ 下所有 .png（含 4 视口与 step-*/error-*/summary-*）
  const pngFiles = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter(f => /\.png$/i.test(f) && !f.startsWith('.')).sort(naturalCompare)
    : [];

  const viewportOrder = ['960x600-initial.png', '960x600-collapsed.png', '1280x800-wide.png', '760x600-narrow.png'];
  const viewportShots = viewportOrder
    .filter(name => pngFiles.includes(name))
    .map(name => ({ file: name, ...classifyShot(name) }));

  const journeyShots = pngFiles
    .filter(name => !viewportOrder.includes(name))
    .map(name => ({ file: name, ...classifyShot(name) }));

  const tasksHtml = (Array.isArray(content.tasks) ? content.tasks : []).map((t, idx) => {
    const subs = Array.isArray(t.substeps) && t.substeps.length
      ? `<ol class="substep-list">${t.substeps.map(s => `<li><strong>${esc(s.title)}</strong>${s.shortDesc ? ` <span class="muted">（折叠提示：${esc(s.shortDesc)}）</span>` : ''}</li>`).join('')}</ol>`
      : '';
    const inter = t.interaction
      ? `<div class="meta-line">交互原语：<code>${esc(t.interaction.kind)}</code>${t.interaction.target ? ` · 目标：<code>${esc(t.interaction.target)}</code>` : ''}${t.interaction.reason ? ` · 举证：${esc(t.interaction.reason)}` : ''}</div>`
      : '';
    const infoHtml = t.infoBlock && Array.isArray(t.infoBlock.items)
      ? `<div class="embed-box"><div class="embed-title">信息块：${esc(t.infoBlock.title || '状态记录')}</div><ul class="compact-ul">${t.infoBlock.items.map(it => `<li>${it.label ? `<strong>${esc(it.label)}：</strong>` : ''}${esc(it.value)}</li>`).join('')}</ul></div>`
      : '';
    const tableHtml = t.tableBlock && Array.isArray(t.tableBlock.columns)
      ? `<div class="embed-box"><div class="embed-title">数据表：${esc(t.tableBlock.title || '记录表')}（${t.tableBlock.columns.map(c => esc(c.label || c.key)).join(' / ')}）</div></div>`
      : '';
    return `
      <div class="task-item">
        <div class="task-head"><span class="step-idx">${idx + 1}</span><strong>${esc(t.title)}</strong><code class="tag-code">${esc(t.id)}</code></div>
        ${t.description ? `<p class="task-desc">${esc(t.description)}</p>` : ''}
        ${inter}
        ${subs}
        ${infoHtml}
        ${tableHtml}
      </div>`;
  }).join('');

  const equipRows = (Array.isArray(content.equipmentAssets) ? content.equipmentAssets : []).map(ea => {
    const isShared = typeof ea.asset === 'string' && ea.asset.startsWith('@shared/');
    const sharedInfo = isShared ? lookupSharedMeta(ea.asset, sharedManifest) : null;
    const status = ea.reviewStatus || (sharedInfo && sharedInfo.reviewStatus) || 'pending';
    const badgeCls = status === 'approved' ? 'pill-green' : status === 'rejected' ? 'pill-red' : 'pill-amber';
    return `
      <tr>
        <td><code>${esc(ea.id)}</code></td>
        <td><strong>${esc(ea.name)}</strong><div class="muted small">${esc(ea.spec)}</div></td>
        <td><code>${esc(ea.perspective || '-')}</code></td>
        <td><span class="pill ${isShared ? 'pill-blue' : 'pill-slate'}">${isShared ? '@shared' : '本地'}</span><div class="small"><code>${esc(ea.asset)}</code></div></td>
        <td><span class="pill ${badgeCls}">${esc(status)}</span></td>
      </tr>`;
  }).join('');

  const spoilerList = Array.isArray(meta.spoilerKeywords) ? meta.spoilerKeywords : [];
  const spoilerHtml = spoilerList.length
    ? spoilerList.map(w => `<span class="pill pill-red">${esc(w)}</span>`).join(' ')
    : '<span class="muted">未配置 spoilerKeywords（若为探究型实验，建议补充核心结论关键词以开启 G9 自动防剧透扫描）</span>';

  const acceptanceHtml = acceptance
    ? `<div class="gate-banner ${acceptance.result === 'PASS' ? 'gate-pass' : acceptance.result === 'PASS_WITH_REVIEW' ? 'gate-warn' : 'gate-fail'}">
        <strong>自动验收状态：${esc(acceptance.result)}</strong>
        <span>硬门 ${esc(acceptance.hardPassed)}/${esc(acceptance.hardTotal)} · 失败 ${esc(acceptance.failed)} · 人审线索 ${esc(acceptance.reviewCount)}</span>
      </div>`
    : '<div class="gate-banner gate-neutral"><strong>自动验收状态：</strong><span>当前审阅包于验收中或独立截图阶段生成（完整门禁明细见同目录 acceptance-report.json）</span></div>';

  const renderShotCard = s => `
    <figure class="shot-card" data-src="./shots/${esc(s.file)}" data-caption="${esc(s.label)} (${esc(s.file)})">
      <div class="shot-head">
        <span class="pill pill-shot-${esc(s.badge)}">${esc(s.badge)}</span>
        <span class="shot-title">${esc(s.label)}</span>
        <code class="shot-file">${esc(s.file)}</code>
      </div>
      <div class="shot-img-wrap">
        <img src="./shots/${esc(s.file)}" alt="${esc(s.label)}" loading="lazy">
      </div>
    </figure>`;

  const orphanHtml = orphans.length
    ? `<section class="panel-card warn-card">
        <h3>孤字 / 末行极短换行嫌疑（${orphans.length} 处）</h3>
        <ul class="compact-ul">${orphans.map(o => `<li><code>${esc(o.text)}</code> <span class="muted">（末行 ${esc(o.lastLinePx)}px @ ${esc(o.fontSize)}px）</span></li>`).join('')}</ul>
      </section>`
    : '';

  const checklistHtml = PEDAGOGICAL_REDLINES.map(item => `
    <label class="check-row">
      <input type="checkbox" class="redline-cb" data-id="${esc(item.id)}">
      <div class="check-body">
        <div class="check-title"><span class="check-code">${esc(item.id)}</span> ${esc(item.title)}</div>
        <div class="check-desc">${esc(item.desc)}</div>
      </div>
    </label>`).join('');

  const engineDisplay = Array.isArray(meta.engine) ? meta.engine.join(', ') : (meta.engine || '无（纯标准壳）');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>教研可视化审阅包 · ${esc(meta.title || expId)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      background: #F4F7FB;
      color: #1A2438;
      line-height: 1.55;
    }
    .topbar {
      background: linear-gradient(135deg, #0F2547 0%, #1E4E8C 100%);
      color: #FFFFFF;
      padding: 20px 28px;
    }
    .topbar-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .topbar h1 { margin: 0; font-size: 22px; font-weight: 700; }
    .topbar-sub { margin: 6px 0 0; font-size: 13px; color: rgba(255,255,255,0.85); }
    .badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
    .badge {
      display: inline-flex; align-items: center; padding: 3px 10px;
      border-radius: 999px; font-size: 12px; font-weight: 600;
      background: rgba(255,255,255,0.16); color: #FFFFFF; border: 1px solid rgba(255,255,255,0.25);
    }
    .header-meta {
      margin-top: 14px;
      padding-top: 12px;
      border-top: 1px solid rgba(255,255,255,0.18);
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 12px;
      font-size: 13px;
    }
    .header-meta .meta-box { background: rgba(255,255,255,0.1); border-radius: 10px; padding: 10px 12px; }
    .header-meta .meta-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.04em; opacity: 0.8; margin-bottom: 4px; }
    .ref-list { margin: 0; padding-left: 18px; }
    .btn-bar { display: flex; gap: 8px; }
    .btn {
      border: 1px solid rgba(255,255,255,0.35); background: rgba(255,255,255,0.14); color: #fff;
      padding: 6px 12px; border-radius: 8px; font-size: 13px; cursor: pointer; font-weight: 600;
    }
    .btn:hover { background: rgba(255,255,255,0.24); }
    .gate-banner {
      margin: 14px 28px 0; padding: 10px 16px; border-radius: 10px;
      display: flex; flex-wrap: wrap; justify-content: space-between; gap: 10px; font-size: 13px;
    }
    .gate-pass { background: #E9F9EF; border: 1px solid #8AD8A7; color: #14532D; }
    .gate-warn { background: #FFF8E6; border: 1px solid #F2C96B; color: #7C4D03; }
    .gate-fail { background: #FDECEC; border: 1px solid #F3A1A1; color: #8A1C1C; }
    .gate-neutral { background: #EDF3FA; border: 1px solid #C8D9EC; color: #2B4568; }
    .layout {
      display: grid;
      grid-template-columns: minmax(380px, 46%) minmax(420px, 54%);
      gap: 20px;
      padding: 18px 28px 36px;
      align-items: start;
    }
    @media (max-width: 1020px) {
      .layout { grid-template-columns: 1fr; }
    }
    .panel-card {
      background: #FFFFFF;
      border: 1px solid #DCE5F0;
      border-radius: 14px;
      padding: 16px 18px;
      margin-bottom: 16px;
      box-shadow: 0 2px 8px rgba(15, 37, 71, 0.04);
    }
    .panel-card h2 {
      margin: 0 0 12px; font-size: 16px; font-weight: 700; color: #0F2547;
      padding-bottom: 8px; border-bottom: 1px solid #EBF1F8;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .panel-card h3 { margin: 0 0 10px; font-size: 14px; color: #243B5E; }
    .warn-card { border-color: #F2C96B; background: #FFFDF5; }
    .muted { color: #64748B; }
    .small { font-size: 12px; }
    .strong-text { font-weight: 700; color: #0F2547; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: #F1F5F9; padding: 1px 5px; border-radius: 4px; font-size: 12px; color: #1E3A5F;
    }
    .tag-code { margin-left: 6px; font-size: 11px; }
    .pill {
      display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600;
    }
    .pill-blue { background: #E6F2FF; color: #165B9E; }
    .pill-green { background: #E7F8EE; color: #166534; }
    .pill-amber { background: #FEF3C7; color: #92400E; }
    .pill-red { background: #FEE2E2; color: #991B1B; }
    .pill-slate { background: #E2E8F0; color: #334155; }
    .pill-shot-viewport { background: #DBEAFE; color: #1D4ED8; }
    .pill-shot-step { background: #DCFCE7; color: #15803D; }
    .pill-shot-error { background: #FEE2E2; color: #B91C1C; }
    .pill-shot-summary { background: #F3E8FF; color: #7E22CE; }
    .pill-shot-other { background: #E2E8F0; color: #334155; }
    .task-item {
      border: 1px solid #E7EEF6; border-radius: 10px; padding: 10px 12px; margin-bottom: 10px; background: #FAFBFD;
    }
    .task-head { display: flex; align-items: center; gap: 6px; font-size: 14px; }
    .step-idx {
      width: 22px; height: 22px; border-radius: 50%; background: #2563EB; color: #fff;
      display: inline-flex; align-items: center; justify-content: center; font-size: 12px; font-weight: 700; flex-shrink: 0;
    }
    .task-desc { margin: 6px 0; font-size: 13px; color: #334155; }
    .meta-line { font-size: 12px; color: #475569; margin: 4px 0; }
    .substep-list { margin: 6px 0 0; padding-left: 20px; font-size: 13px; }
    .embed-box { margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: #FFFBEA; border: 1px solid #F4E3A1; font-size: 12px; }
    .embed-title { font-weight: 700; color: #7C4D03; margin-bottom: 4px; }
    .compact-ul, .compact-ol { margin: 4px 0; padding-left: 18px; font-size: 13px; }
    table.equip-table { width: 100%; border-collapse: collapse; font-size: 12px; }
    table.equip-table th, table.equip-table td {
      border-bottom: 1px solid #E7EEF6; padding: 7px 6px; text-align: left; vertical-align: top;
    }
    table.equip-table th { background: #F8FAFC; color: #475569; font-weight: 600; }
    .summary-preview { display: flex; flex-direction: column; gap: 8px; }
    .sub-kv { display: grid; grid-template-columns: 108px 1fr; gap: 8px; font-size: 13px; border-bottom: 1px dashed #E8EEF5; padding-bottom: 6px; }
    .sub-kv .k { color: #475569; font-weight: 600; }
    .check-row {
      display: flex; align-items: flex-start; gap: 10px; padding: 8px 10px; border-radius: 8px;
      border: 1px solid #E7EEF6; margin-bottom: 8px; cursor: pointer; background: #FFFFFF;
    }
    .check-row:hover { background: #F8FBFF; border-color: #BFDBFE; }
    .check-row input { margin-top: 3px; width: 16px; height: 16px; flex-shrink: 0; }
    .check-row.is-checked { background: #F0FDF4; border-color: #86EFAC; }
    .check-code { font-family: monospace; font-weight: 700; color: #1D4ED8; }
    .check-title { font-size: 13px; font-weight: 700; color: #0F2547; }
    .check-desc { font-size: 12px; color: #475569; margin-top: 2px; }
    .check-progress { font-size: 12px; font-weight: 600; color: #166534; background: #DCFCE7; padding: 2px 10px; border-radius: 999px; }
    .shot-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 14px; }
    .shot-card {
      margin: 0; border: 1px solid #DCE5F0; border-radius: 12px; overflow: hidden;
      background: #FFFFFF; cursor: zoom-in; transition: box-shadow 0.15s ease;
    }
    .shot-card:hover { box-shadow: 0 6px 18px rgba(15, 37, 71, 0.12); }
    .shot-head {
      display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
      padding: 8px 10px; background: #F8FAFC; border-bottom: 1px solid #E7EEF6; font-size: 12px;
    }
    .shot-title { font-weight: 600; color: #1E293B; }
    .shot-file { margin-left: auto; font-size: 11px; }
    .shot-img-wrap { background: #EEF3F9; padding: 6px; }
    .shot-img-wrap img { display: block; width: 100%; height: auto; border-radius: 6px; border: 1px solid #DDE5F0; }
    .lightbox {
      position: fixed; inset: 0; background: rgba(10, 18, 34, 0.86);
      display: none; align-items: center; justify-content: center; flex-direction: column;
      padding: 24px; z-index: 9999;
    }
    .lightbox.open { display: flex; }
    .lightbox img { max-width: 94vw; max-height: 82vh; border-radius: 10px; box-shadow: 0 12px 36px rgba(0,0,0,0.45); background: #fff; }
    .lightbox-cap { color: #F8FAFC; margin-top: 12px; font-size: 14px; }
    @media print {
      body { background: #fff; }
      .btn-bar, .lightbox { display: none !important; }
      .layout { grid-template-columns: 1fr; padding: 10px; }
      .panel-card { break-inside: avoid; box-shadow: none; }
      .shot-card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-row">
      <div>
        <h1>教研可视化审阅包 · ${esc(meta.title || expId)}</h1>
        <p class="topbar-sub">实验 ID：${esc(meta.id || expId)} · 顶栏简介：${esc(meta.subtitle || '未填写')}</p>
      </div>
      <div class="btn-bar">
        <button type="button" class="btn" id="btnCopySummary">复制自查结果</button>
        <button type="button" class="btn" onclick="window.print()">打印 / 导出 PDF</button>
      </div>
    </div>
    <div class="badges">
      <span class="badge">学段：${esc(formatGradeBand(meta.gradeBand))}</span>
      <span class="badge">范式：${esc(meta.paradigm || 'task-standard')}</span>
      <span class="badge">实验族：${esc(meta.archetype || 'custom')}</span>
      <span class="badge">重置策略：${esc(meta.resetMode || '-')}</span>
      <span class="badge">视觉模式：${esc(meta.visualMode || 'photorealistic')}</span>
      <span class="badge">引擎注入：${esc(engineDisplay)}</span>
    </div>
    <div class="header-meta">
      <div class="meta-box">
        <div class="meta-label">核心教学目标（learningGoal）</div>
        <div>${esc(meta.learningGoal || '未填写（建议在 content.json meta.learningGoal 中补充课标目标）')}</div>
      </div>
      <div class="meta-box">
        <div class="meta-label">教材版本与章节映射（textbookRefs）</div>
        <div>${renderTextbookRefs(meta.textbookRefs)}</div>
      </div>
    </div>
  </header>

  ${acceptanceHtml}

  <main class="layout">
    <div class="col-left">
      <section class="panel-card">
        <h2>
          <span>教研 10 条红线自查表（可勾选 / 可打印）</span>
          <span class="check-progress" id="checkProgress">0 / 10</span>
        </h2>
        <div id="redlineList">${checklistHtml}</div>
      </section>

      <section class="panel-card">
        <h2>防剧透关键词禁区（spoilerKeywords）</h2>
        <div>${spoilerHtml}</div>
      </section>

      <section class="panel-card">
        <h2>完整步骤文案与交互映射（共 ${(content.tasks || []).length} 步）</h2>
        ${tasksHtml || '<p class="muted">暂无步骤配置。</p>'}
      </section>

      <section class="panel-card">
        <h2>实验器材与标本清单（共 ${(content.equipmentAssets || []).length} 项）</h2>
        ${equipRows ? `<table class="equip-table">
          <thead><tr><th>ID</th><th>器材名称与形制规格</th><th>视角</th><th>素材来源</th><th>审签</th></tr></thead>
          <tbody>${equipRows}</tbody>
        </table>` : '<p class="muted">未声明 equipmentAssets。</p>'}
      </section>

      <section class="panel-card">
        <h2>实验报告单 / 完成总结完整文案</h2>
        ${renderSummaryHtml(content.summary)}
      </section>
    </div>

    <div class="col-right">
      ${orphanHtml}

      <section class="panel-card">
        <h2>多视口布局巡检截图（${viewportShots.length} 张）</h2>
        <div class="shot-grid">
          ${viewportShots.map(renderShotCard).join('') || '<p class="muted">尚未生成多视口截图。</p>'}
        </div>
      </section>

      <section class="panel-card">
        <h2>全流程步骤 / 纠偏 / 总结实拍帧（${journeyShots.length} 张）</h2>
        ${journeyShots.length
          ? `<div class="shot-grid">${journeyShots.map(renderShotCard).join('')}</div>`
          : '<p class="muted">尚未发现 step-*.png / error-*.png / summary-*.png 步骤实拍帧；请在 resources/' + esc(expId) + '/verify_' + esc(expId) + '.mjs 中调用 captureStep(page, expId, stepName) 留存关键帧。</p>'}
      </section>
    </div>
  </main>

  <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="截图放大预览">
    <img id="lightboxImg" src="" alt="">
    <div class="lightbox-cap" id="lightboxCap"></div>
  </div>

  <script>
    (function () {
      var STORAGE_KEY = 'tx-review-pack:${esc(expId)}';
      var cbs = Array.prototype.slice.call(document.querySelectorAll('.redline-cb'));
      var prog = document.getElementById('checkProgress');
      var saved = {};
      try { saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {}; } catch (e) {}

      function refresh() {
        var done = 0;
        cbs.forEach(function (cb) {
          var row = cb.closest('.check-row');
          if (cb.checked) {
            done++;
            if (row) row.classList.add('is-checked');
          } else if (row) {
            row.classList.remove('is-checked');
          }
          saved[cb.getAttribute('data-id')] = cb.checked;
        });
        if (prog) prog.textContent = done + ' / ' + cbs.length;
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(saved)); } catch (e) {}
      }

      cbs.forEach(function (cb) {
        if (saved[cb.getAttribute('data-id')]) cb.checked = true;
        cb.addEventListener('change', refresh);
      });
      refresh();

      var btnCopy = document.getElementById('btnCopySummary');
      if (btnCopy) {
        btnCopy.addEventListener('click', function () {
          var checked = cbs.filter(function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-id'); });
          var unchecked = cbs.filter(function (c) { return !c.checked; }).map(function (c) { return c.getAttribute('data-id'); });
          var text = '【教研审阅自查】${esc(meta.title || expId)} (${esc(expId)})\\n已通过(' + checked.length + '/' + cbs.length + '): ' + (checked.join(', ') || '无') + '\\n待确认: ' + (unchecked.join(', ') || '无');
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () {
              btnCopy.textContent = '已复制 ✓';
              setTimeout(function () { btnCopy.textContent = '复制自查结果'; }, 1800);
            });
          } else {
            window.prompt('复制以下自查摘要：', text);
          }
        });
      }

      var lb = document.getElementById('lightbox');
      var lbImg = document.getElementById('lightboxImg');
      var lbCap = document.getElementById('lightboxCap');
      document.querySelectorAll('.shot-card').forEach(function (card) {
        card.addEventListener('click', function () {
          lbImg.src = card.getAttribute('data-src');
          lbCap.textContent = card.getAttribute('data-caption') || '';
          lb.classList.add('open');
        });
      });
      lb.addEventListener('click', function () { lb.classList.remove('open'); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') lb.classList.remove('open'); });
    })();
  </script>
</body>
</html>
`;

  const reviewPackPath = join(reportDir, 'review-pack.html');
  writeFileSync(reviewPackPath, html, 'utf8');
  return {
    reviewPackPath,
    allShots: pngFiles.map(f => join(shotsDir, f))
  };
}

/**
 * R1 人审辅助工具：多视口×多状态截图 + 孤字换行扫查 + 《教研可视化审阅包》review-pack.html 生成
 * （REPORT_ONLY，不阻断硬门，但导航报错必非零退出）
 */
export async function runCaptureReview(htmlPath, sharedBrowser, expIdOpt) {
  if (!htmlPath || !existsSync(htmlPath)) {
    throw new Error(`找不到 HTML: ${htmlPath}`);
  }
  const expId = expIdOpt || basename(dirname(htmlPath));
  const outDir = resolve(ROOT_DIR, 'reports', expId, 'shots');
  mkdirSync(outDir, { recursive: true });

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { status: 'ENV_NOT_READY', shots: [], orphans: [], reviewPackPath: null };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const shots = [];
  const orphans = [];
  let reviewPackPath = null;
  let allShots = [];

  try {
    const captureCases = [
      { name: '960x600-initial.png', width: 960, height: 600, action: null },
      { name: '960x600-collapsed.png', width: 960, height: 600, action: 'collapse' },
      { name: '1280x800-wide.png', width: 1280, height: 800, action: null },
      { name: '760x600-narrow.png', width: 760, height: 600, action: null }
    ];

    for (const c of captureCases) {
      const page = await browser.newPage({ viewport: { width: c.width, height: c.height } });
      const errs = [];
      page.on('pageerror', e => errs.push(String(e)));
      await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
      await page.waitForTimeout(100);

      if (c.action === 'collapse') {
        await page.click('#btnCollapse');
        await page.waitForTimeout(400);
      }

      if (c.name === '960x600-initial.png') {
        // 孤字换行扫查（恰 2 行且末行宽度 <= 2.4 * fontSize 的可见纯文本节点）
        const found = await page.evaluate(() => {
          const hits = [];
          const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
          let node;
          while ((node = walker.nextNode())) {
            const text = (node.nodeValue || '').trim();
            if (text.length < 4) continue;
            const parent = node.parentElement;
            if (!parent || parent.classList.contains('sr-only')) continue;
            const st = window.getComputedStyle(parent);
            if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') continue;
            const range = document.createRange();
            range.selectNodeContents(node);
            const rects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
            if (rects.length === 2) {
              const fs = parseFloat(st.fontSize) || 12;
              if (rects[1].width <= fs * 2.4) {
                hits.push({ text: text.slice(0, 32), lastLinePx: Math.round(rects[1].width), fontSize: fs });
              }
            }
          }
          return hits;
        });
        for (const h of found) orphans.push(h);
      }

      if (errs.length) {
        throw new Error(`截图 ${c.name} 时发生脚本报错: ${errs[0]}`);
      }
      const file = join(outDir, c.name);
      await page.screenshot({ path: file });
      shots.push(file);
      await page.close();
    }

    const pack = generateReviewPack({ expId, htmlPath, shotsDir: outDir, orphans });
    reviewPackPath = pack.reviewPackPath;
    allShots = pack.allShots;

    writeFileSync(
      resolve(ROOT_DIR, 'reports', expId, 'review-notes.json'),
      JSON.stringify({ expId, shots, allShots, orphans, reviewPackPath }, null, 2) + '\n',
      'utf8'
    );
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return { status: 'REPORT_ONLY', shots, allShots, orphans, reviewPackPath };
}

if (process.argv[1] && process.argv[1].endsWith('capture-review.mjs')) {
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/capture-review.mjs <实验ID或dist/index.html>');
    process.exit(2);
  }
  try {
    const res = await runCaptureReview(htmlPath);
    if (res.status === 'ENV_NOT_READY') {
      console.error('缺少 Playwright');
      process.exit(2);
    }
    console.log(
      `已输出 ${res.shots.length} 张多视口截图（共发现 ${res.allShots.length} 张全流程截图），` +
      `孤字换行嫌疑 ${res.orphans.length} 处，审阅包: ${res.reviewPackPath}`
    );
    process.exit(0);
  } catch (err) {
    console.error('FAIL capture-review:', err.message);
    process.exit(1);
  }
}
