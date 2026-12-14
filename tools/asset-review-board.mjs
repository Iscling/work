#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'fs';
import { resolve, join, extname, relative, dirname, sep } from 'path';
import { ROOT_DIR } from './lib/common.mjs';

const MIME_BY_EXT = {
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json'
};

function esc(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * 零依赖读取常见图片文件像素尺寸（支持 PNG / WebP VP8/VP8L/VP8X / JPEG / SVG）
 */
export function readImageDimensions(filePath) {
  try {
    const ext = extname(filePath).toLowerCase();
    const buf = readFileSync(filePath);

    if (ext === '.png' && buf.length >= 24 && buf.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) {
      return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    }

    if (ext === '.webp' && buf.length >= 30 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      const chunk = buf.toString('ascii', 12, 16);
      if (chunk === 'VP8X' && buf.length >= 30) {
        const w = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
        const h = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
        return { width: w, height: h };
      }
      if (chunk === 'VP8L' && buf.length >= 25 && buf[20] === 0x2F) {
        const bits = buf.readUInt32LE(21);
        return { width: (bits & 0x3FFF) + 1, height: ((bits >> 14) & 0x3FFF) + 1 };
      }
      if (chunk === 'VP8 ' && buf.length >= 30 && buf[23] === 0x9D && buf[24] === 0x01 && buf[25] === 0x2A) {
        return { width: buf.readUInt16LE(26) & 0x3FFF, height: buf.readUInt16LE(28) & 0x3FFF };
      }
    }

    if ((ext === '.jpg' || ext === '.jpeg') && buf.length >= 4 && buf[0] === 0xFF && buf[1] === 0xD8) {
      let offset = 2;
      while (offset + 9 < buf.length) {
        if (buf[offset] !== 0xFF) { offset++; continue; }
        let marker = buf[offset + 1];
        while (marker === 0xFF && offset + 2 < buf.length) {
          offset++;
          marker = buf[offset + 1];
        }
        if (marker === 0xD9 || marker === 0xDA) break;
        const segLen = buf.readUInt16BE(offset + 2);
        const isSof = (
          (marker >= 0xC0 && marker <= 0xC3) ||
          (marker >= 0xC5 && marker <= 0xC7) ||
          (marker >= 0xC9 && marker <= 0xCB) ||
          (marker >= 0xCD && marker <= 0xCF)
        );
        if (isSof && offset + 9 <= buf.length) {
          return { width: buf.readUInt16BE(offset + 7), height: buf.readUInt16BE(offset + 5) };
        }
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }

    if (ext === '.svg') {
      const text = buf.toString('utf8', 0, Math.min(buf.length, 4096));
      const wm = text.match(/\bwidth\s*=\s*["']\s*([0-9.]+)/i);
      const hm = text.match(/\bheight\s*=\s*["']\s*([0-9.]+)/i);
      if (wm && hm) return { width: Math.round(parseFloat(wm[1])), height: Math.round(parseFloat(hm[1])) };
      const vb = text.match(/\bviewBox\s*=\s*["']\s*[-0-9.]+\s+[-0-9.]+\s+([0-9.]+)\s+([0-9.]+)/i);
      if (vb) return { width: Math.round(parseFloat(vb[1])), height: Math.round(parseFloat(vb[2])) };
    }
  } catch (e) {}
  return null;
}

function loadSharedManifest() {
  const manifestPath = resolve(ROOT_DIR, 'shared-assets', 'manifest.json');
  if (!existsSync(manifestPath)) return { assets: {} };
  try {
    return JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (e) {
    return { assets: {} };
  }
}

function findSharedManifestEntry(manifest, relPath, itemId) {
  if (!manifest || !manifest.assets) return null;
  for (const [k, v] of Object.entries(manifest.assets)) {
    if (!v || typeof v !== 'object') continue;
    if (v.file === relPath || k === relPath || v.id === itemId || k === itemId) return v;
  }
  return null;
}

function formatPhysicalMm(pm) {
  if (!pm) return '未标注';
  if (typeof pm === 'string' || typeof pm === 'number') return `${pm} mm`;
  if (typeof pm === 'object') {
    const parts = [];
    if (pm.width != null) parts.push(`宽 ${pm.width}`);
    if (pm.height != null) parts.push(`高 ${pm.height}`);
    if (pm.diameter != null) parts.push(`直径 ${pm.diameter}`);
    if (pm.length != null) parts.push(`长 ${pm.length}`);
    if (pm.depth != null) parts.push(`深 ${pm.depth}`);
    return parts.length ? `${parts.join(' × ')} mm` : JSON.stringify(pm);
  }
  return String(pm);
}

/**
 * 生成《素材科学性预审看板》 reports/<expId>/asset-review.html
 */
export function generateAssetReviewBoard(expId) {
  const contentPath = resolve(ROOT_DIR, 'resources', expId, 'content.json');
  if (!existsSync(contentPath)) {
    throw new Error(`找不到实验配置文件: ${contentPath}`);
  }

  const content = JSON.parse(readFileSync(contentPath, 'utf8'));
  const meta = content.meta || {};
  const manifest = loadSharedManifest();
  const sharedRoot = resolve(ROOT_DIR, 'shared-assets');
  const localAssetsRoot = resolve(ROOT_DIR, 'resources', expId, 'assets');
  const reportDir = resolve(ROOT_DIR, 'reports', expId);
  mkdirSync(reportDir, { recursive: true });
  const outHtmlPath = join(reportDir, 'asset-review.html');

  const rawItems = Array.isArray(content.equipmentAssets) ? content.equipmentAssets : [];
  const items = rawItems.map(ea => {
    const assetRef = String(ea.asset || '');
    const isShared = assetRef.startsWith('@shared/');
    let filePath = null;
    let sharedEntry = null;

    if (isShared) {
      const rel = assetRef.slice('@shared/'.length).replace(/^\/+/, '');
      const candidate = resolve(sharedRoot, rel);
      if (candidate.startsWith(sharedRoot + sep)) {
        filePath = candidate;
      }
      sharedEntry = findSharedManifestEntry(manifest, rel, ea.id);
    } else if (assetRef) {
      const rel = assetRef.replace(/^\/+/, '');
      const candidate = resolve(localAssetsRoot, rel);
      if (candidate.startsWith(localAssetsRoot + sep)) {
        filePath = candidate;
      }
    }

    const exists = Boolean(filePath && existsSync(filePath) && statSync(filePath).isFile());
    const bytes = exists ? statSync(filePath).size : 0;
    const ext = filePath ? extname(filePath).toLowerCase() : '';
    const mime = MIME_BY_EXT[ext] || null;
    const isRaster = Boolean(mime && mime.startsWith('image/'));
    const dims = exists && isRaster ? readImageDimensions(filePath) : null;

    let turntableMeta = null;
    if (exists && existsSync(filePath + '.meta.json')) {
      try {
        turntableMeta = JSON.parse(readFileSync(filePath + '.meta.json', 'utf8'));
      } catch (e) {}
    }

    // 自包含内嵌 data URI（<= 2MB 栅格图直接内嵌，确保单独发送 HTML 文件也能完整看图）
    let previewSrc = null;
    if (exists && isRaster) {
      if (bytes <= 2 * 1024 * 1024) {
        previewSrc = `data:${mime};base64,${readFileSync(filePath).toString('base64')}`;
      } else {
        previewSrc = relative(dirname(outHtmlPath), filePath).split(sep).join('/');
      }
    }

    const reviewStatus = !exists
      ? 'missing'
      : (ea.reviewStatus || (sharedEntry && sharedEntry.reviewStatus) || 'pending');
    const reviewedBy = ea.reviewedBy || (sharedEntry && sharedEntry.reviewedBy) || null;
    const reviewedAt = ea.reviewedAt || (sharedEntry && sharedEntry.reviewedAt) || null;
    const physicalMm = ea.physicalMm !== undefined ? ea.physicalMm : (sharedEntry ? sharedEntry.physicalMm : null);

    return {
      id: ea.id || '(未命名)',
      name: ea.name || '(未命名器材)',
      spec: ea.spec || '',
      asset: assetRef,
      perspective: ea.perspective || (sharedEntry && sharedEntry.perspective) || '未声明',
      physicalMm,
      source: isShared ? '@shared' : 'local',
      filePath,
      exists,
      bytes,
      kb: bytes / 1024,
      dims,
      isRaster,
      ext,
      previewSrc,
      turntableMeta,
      reviewStatus,
      reviewedBy,
      reviewedAt
    };
  });

  const totalCount = items.length;
  const sharedCount = items.filter(i => i.source === '@shared').length;
  const localCount = items.filter(i => i.source === 'local').length;
  const approvedCount = items.filter(i => i.reviewStatus === 'approved').length;
  const pendingCount = items.filter(i => i.reviewStatus === 'pending').length;
  const missingCount = items.filter(i => i.reviewStatus === 'missing').length;
  const totalKb = items.reduce((acc, i) => acc + i.kb, 0);

  const uniquePerspectives = Array.from(new Set(items.map(i => i.perspective).filter(p => p && p !== '未声明')));
  const perspectiveWarn = uniquePerspectives.length > 1
    ? `检测到多个视角混用（${uniquePerspectives.join(' / ')}）— 请确认是否为合理的场景切换（如台面 + 显微视野），同台面器材须保持统一拍摄视角！`
    : null;

  const cardsHtml = items.map(item => {
    const statusBadge = item.reviewStatus === 'approved'
      ? '<span class="pill pill-green">approved · 已签核</span>'
      : item.reviewStatus === 'missing'
        ? '<span class="pill pill-red">missing · 文件缺失</span>'
        : '<span class="pill pill-amber">pending · 待教研预审</span>';

    const sourceBadge = item.source === '@shared'
      ? '<span class="pill pill-blue">@shared 共享库</span>'
      : '<span class="pill pill-slate">本地实验素材</span>';

    const sizeWarn = item.exists && item.kb > 120
      ? ' <span class="pill pill-amber">偏大(&gt;120KB)</span>'
      : '';

    const dimText = item.dims
      ? `${item.dims.width} × ${item.dims.height} px`
      : (item.ext === '.glb' || item.ext === '.gltf' ? '3D 模型资产' : (item.exists ? '未知尺寸' : '-'));

    const ttNote = item.turntableMeta
      ? `<div class="meta-chip">序列帧：${esc(item.turntableMeta.frameCount)} 帧 @ ${esc(item.turntableMeta.frameWidth)}×${esc(item.turntableMeta.frameHeight)}px</div>`
      : '';

    const previewHtml = item.previewSrc
      ? `<div class="dual-preview">
          <div class="preview-pane pane-white">
            <div class="pane-label">纯白舞台底 (#FFFFFF)</div>
            <div class="pane-stage"><img src="${item.previewSrc}" alt="${esc(item.name)}"></div>
          </div>
          <div class="preview-pane pane-checker">
            <div class="pane-label">透明棋盘格（查白边/残底/抠图瑕疵）</div>
            <div class="pane-stage"><img src="${item.previewSrc}" alt="${esc(item.name)}"></div>
          </div>
        </div>`
      : `<div class="missing-box">${item.exists ? `非图片资产（${esc(item.ext)}），请在 WebGL2 预览器中核查模型拓扑与材质。` : `未找到素材文件：<code>${esc(item.filePath || item.asset)}</code>`}</div>`;

    return `
      <article class="asset-card ${item.reviewStatus === 'missing' ? 'is-missing' : ''}">
        <div class="card-head">
          <div class="head-left">
            <h3>${esc(item.name)}</h3>
            <code class="id-code">${esc(item.id)}</code>
          </div>
          <div class="head-right">
            ${sourceBadge}
            ${statusBadge}
          </div>
        </div>
        ${previewHtml}
        <div class="card-body">
          <p class="spec-text">${esc(item.spec || '未填写形制规格说明')}</p>
          ${ttNote}
          <div class="meta-grid">
            <div><span class="k">素材路径</span><code>${esc(item.asset)}</code></div>
            <div><span class="k">拍摄视角</span><code>${esc(item.perspective)}</code></div>
            <div><span class="k">真实物理尺寸</span><span>${esc(formatPhysicalMm(item.physicalMm))}</span></div>
            <div><span class="k">像素尺寸</span><span>${esc(dimText)}</span></div>
            <div><span class="k">文件体积</span><span>${item.exists ? item.kb.toFixed(1) + ' KB' : '-'}${sizeWarn}</span></div>
            <div><span class="k">签核记录</span><span>${item.reviewedBy ? `${esc(item.reviewedBy)} (${esc(item.reviewedAt || '-')})` : '尚未记录签核人'}</span></div>
          </div>
          <label class="signoff-bar">
            <input type="checkbox" class="asset-cb" data-id="${esc(item.id)}" ${item.reviewStatus === 'approved' ? 'checked' : ''}>
            <span>科学形制、材质比例与透明抠图边均合格（Stage 1.5 预审通过）</span>
          </label>
        </div>
      </article>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>素材科学性预审看板 · ${esc(meta.title || expId)}</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
      background: #F3F6FA;
      color: #182235;
      line-height: 1.5;
    }
    .header {
      background: linear-gradient(135deg, #13294B 0%, #1F5799 100%);
      color: #FFFFFF;
      padding: 20px 28px;
    }
    .header-row {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    }
    .header h1 { margin: 0; font-size: 21px; }
    .header-sub { margin: 4px 0 0; font-size: 13px; color: rgba(255,255,255,0.85); }
    .stats {
      display: flex; flex-wrap: wrap; gap: 10px; margin-top: 14px;
    }
    .stat-pill {
      background: rgba(255,255,255,0.14); border: 1px solid rgba(255,255,255,0.25);
      border-radius: 10px; padding: 6px 12px; font-size: 13px;
    }
    .stat-pill strong { font-size: 15px; margin-right: 4px; }
    .btn-bar { display: flex; gap: 8px; }
    .btn {
      border: 1px solid rgba(255,255,255,0.35); background: rgba(255,255,255,0.16); color: #FFFFFF;
      padding: 6px 12px; border-radius: 8px; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .btn:hover { background: rgba(255,255,255,0.26); }
    .alert {
      margin: 14px 28px 0; padding: 10px 14px; border-radius: 10px; font-size: 13px;
      background: #FFF7E0; border: 1px solid #F2C96B; color: #7C4D03;
    }
    .alert-danger {
      background: #FDECEC; border-color: #F3A1A1; color: #8A1C1C;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(520px, 1fr));
      gap: 18px;
      padding: 18px 28px 36px;
    }
    @media (max-width: 600px) {
      .grid { grid-template-columns: 1fr; padding: 14px; }
    }
    .asset-card {
      background: #FFFFFF; border: 1px solid #DCE5F0; border-radius: 14px; overflow: hidden;
      box-shadow: 0 2px 8px rgba(19, 41, 75, 0.05);
      display: flex; flex-direction: column;
    }
    .asset-card.is-missing { border-color: #F3A1A1; }
    .card-head {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px;
      padding: 12px 16px; background: #F8FAFC; border-bottom: 1px solid #E8EEF5;
    }
    .head-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .head-left h3 { margin: 0; font-size: 15px; color: #0F2547; }
    .head-right { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
    code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      background: #EEF3F9; padding: 1px 6px; border-radius: 4px; font-size: 12px; color: #1E3A5F;
    }
    .pill {
      display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11px; font-weight: 700;
    }
    .pill-green { background: #DCFCE7; color: #166534; }
    .pill-amber { background: #FEF3C7; color: #92400E; }
    .pill-red { background: #FEE2E2; color: #991B1B; }
    .pill-blue { background: #DBEAFE; color: #1D4ED8; }
    .pill-slate { background: #E2E8F0; color: #334155; }
    .dual-preview {
      display: grid; grid-template-columns: 1fr 1fr; gap: 1px; background: #DCE5F0; border-bottom: 1px solid #E8EEF5;
    }
    .preview-pane { display: flex; flex-direction: column; }
    .pane-label {
      font-size: 11px; color: #475569; padding: 5px 10px; background: #F8FAFC; border-bottom: 1px solid #EDF2F7;
      font-weight: 600;
    }
    .pane-stage {
      height: 220px; display: flex; align-items: center; justify-content: center; padding: 14px;
    }
    .pane-white .pane-stage { background: #FFFFFF; }
    .pane-checker .pane-stage {
      background-color: #E2E8F0;
      background-image:
        linear-gradient(45deg, #CBD5E1 25%, transparent 25%),
        linear-gradient(-45deg, #CBD5E1 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, #CBD5E1 75%),
        linear-gradient(-45deg, transparent 75%, #CBD5E1 75%);
      background-size: 16px 16px;
      background-position: 0 0, 0 8px, 8px -8px, -8px 0;
    }
    .pane-stage img {
      max-width: 100%; max-height: 100%; object-fit: contain; display: block;
    }
    .missing-box {
      padding: 28px 16px; text-align: center; background: #FFF5F5; color: #991B1B; font-size: 13px;
      border-bottom: 1px solid #F3D1D1;
    }
    .card-body { padding: 14px 16px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
    .spec-text { margin: 0; font-size: 13px; color: #334155; }
    .meta-chip {
      display: inline-block; align-self: flex-start; font-size: 12px; font-weight: 600;
      background: #EEF2FF; color: #3730A3; padding: 3px 10px; border-radius: 6px;
    }
    .meta-grid {
      display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 12px; font-size: 12px;
      background: #F8FAFC; padding: 10px 12px; border-radius: 8px; border: 1px solid #EDF2F7;
    }
    .meta-grid .k { display: block; color: #64748B; font-size: 11px; margin-bottom: 2px; }
    .signoff-bar {
      margin-top: auto; display: flex; align-items: center; gap: 8px;
      padding: 8px 10px; border-radius: 8px; border: 1px solid #DCE5F0; background: #FAFBFD;
      font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .signoff-bar.is-ok { background: #F0FDF4; border-color: #86EFAC; color: #166534; }
    .signoff-bar input { width: 16px; height: 16px; }
    @media print {
      .btn-bar { display: none; }
      .grid { grid-template-columns: 1fr; }
      .asset-card { break-inside: avoid; }
    }
  </style>
</head>
<body>
  <header class="header">
    <div class="header-row">
      <div>
        <h1>素材科学性预审看板（Stage 1.5） · ${esc(meta.title || expId)}</h1>
        <p class="header-sub">实验 ID：${esc(expId)} · 在编写舞台交互代码前，对照纯白舞台底与透明棋盘格逐项签核科学形制与抠图精度</p>
      </div>
      <div class="btn-bar">
        <button type="button" class="btn" id="btnCopySignoff">复制预审签核单</button>
        <button type="button" class="btn" onclick="window.print()">打印预审单</button>
      </div>
    </div>
    <div class="stats">
      <div class="stat-pill"><strong>${totalCount}</strong>项器材</div>
      <div class="stat-pill"><strong>${sharedCount}</strong>项复用 @shared</div>
      <div class="stat-pill"><strong>${localCount}</strong>项本地生成</div>
      <div class="stat-pill"><strong>${approvedCount}</strong>approved</div>
      <div class="stat-pill"><strong>${pendingCount}</strong>pending</div>
      <div class="stat-pill"><strong>${missingCount}</strong>missing</div>
      <div class="stat-pill">总素材体积 <strong>${totalKb.toFixed(1)} KB</strong></div>
      <div class="stat-pill">勾选进度 <strong id="checkedStat">0 / ${totalCount}</strong></div>
    </div>
  </header>

  ${missingCount > 0 ? `<div class="alert alert-danger"><strong>警告：</strong>存在 ${missingCount} 项声明的素材文件尚未落盘，请补全后再进入 Stage 2 与构建！</div>` : ''}
  ${perspectiveWarn ? `<div class="alert"><strong>视角一致性提醒：</strong>${esc(perspectiveWarn)}</div>` : ''}

  <main class="grid">
    ${cardsHtml || '<div class="alert">content.json 中尚未声明任何 equipmentAssets。</div>'}
  </main>

  <script>
    (function () {
      var KEY = 'tx-asset-board:${esc(expId)}';
      var cbs = Array.prototype.slice.call(document.querySelectorAll('.asset-cb'));
      var stat = document.getElementById('checkedStat');
      var saved = {};
      try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) {}

      function refresh() {
        var n = 0;
        cbs.forEach(function (cb) {
          var bar = cb.closest('.signoff-bar');
          if (cb.checked) { n++; if (bar) bar.classList.add('is-ok'); }
          else if (bar) bar.classList.remove('is-ok');
          saved[cb.getAttribute('data-id')] = cb.checked;
        });
        if (stat) stat.textContent = n + ' / ' + cbs.length;
        try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) {}
      }

      cbs.forEach(function (cb) {
        var id = cb.getAttribute('data-id');
        if (typeof saved[id] === 'boolean') cb.checked = saved[id];
        cb.addEventListener('change', refresh);
      });
      refresh();

      var btn = document.getElementById('btnCopySignoff');
      if (btn) {
        btn.addEventListener('click', function () {
          var okIds = cbs.filter(function (c) { return c.checked; }).map(function (c) { return c.getAttribute('data-id'); });
          var todoIds = cbs.filter(function (c) { return !c.checked; }).map(function (c) { return c.getAttribute('data-id'); });
          var txt = '【Stage 1.5 素材预审签核】${esc(meta.title || expId)} (${esc(expId)})\\n通过(' + okIds.length + '/' + cbs.length + '): ' + (okIds.join(', ') || '无') + '\\n待修改: ' + (todoIds.join(', ') || '无');
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(txt).then(function () {
              btn.textContent = '已复制 ✓';
              setTimeout(function () { btn.textContent = '复制预审签核单'; }, 1800);
            });
          } else {
            window.prompt('复制预审签核单：', txt);
          }
        });
      }
    })();
  </script>
</body>
</html>
`;

  writeFileSync(outHtmlPath, html, 'utf8');
  return {
    expId,
    outHtmlPath,
    totalCount,
    sharedCount,
    localCount,
    approvedCount,
    pendingCount,
    missingCount,
    totalKb: Number(totalKb.toFixed(1))
  };
}

if (process.argv[1] && process.argv[1].endsWith('asset-review-board.mjs')) {
  const expId = process.argv.slice(2).find(a => !a.startsWith('--'));
  if (!expId) {
    console.error('用法: node tools/asset-review-board.mjs <experiment-id>');
    process.exit(2);
  }
  try {
    const res = generateAssetReviewBoard(expId);
    console.log(
      `素材预审看板已生成: ${res.outHtmlPath} (共 ${res.totalCount} 项: @shared ${res.sharedCount}, 本地 ${res.localCount}, ` +
      `approved ${res.approvedCount}, pending ${res.pendingCount}, missing ${res.missingCount}, 总计 ${res.totalKb} KB)`
    );
    process.exit(res.missingCount > 0 ? 1 : 0);
  } catch (err) {
    console.error('生成素材预审看板失败:', err.message);
    process.exit(1);
  }
}
