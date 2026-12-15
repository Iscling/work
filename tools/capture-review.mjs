#!/usr/bin/env node
import { mkdirSync, existsSync, writeFileSync } from 'fs';
import { resolve, join, basename, dirname } from 'path';
import { ROOT_DIR, toFileUrl, loadPlaywright, resolveDistHtml } from './lib/common.mjs';

/**
 * R1 人审辅助工具：多视口×多状态截图 + 孤字换行扫查（REPORT_ONLY，不阻断硬门，但导航报错必非零退出）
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
    return { status: 'ENV_NOT_READY', shots: [], orphans: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const shots = [];
  const orphans = [];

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

    writeFileSync(
      resolve(ROOT_DIR, 'reports', expId, 'review-notes.json'),
      JSON.stringify({ expId, shots, orphans }, null, 2) + '\n',
      'utf8'
    );
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return { status: 'REPORT_ONLY', shots, orphans };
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
    console.log(`已输出 ${res.shots.length} 张人审截图，孤字换行嫌疑 ${res.orphans.length} 处`);
    process.exit(0);
  } catch (err) {
    console.error('FAIL capture-review:', err.message);
    process.exit(1);
  }
}
