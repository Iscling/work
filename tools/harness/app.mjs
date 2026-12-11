/**
 * 应用夹具：把构建产物用 Chromium 打开，暴露读文本 / 点击 / 取状态的最小接口。
 */
import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';

/**
 * @param {string} htmlPath 构建产物 index.html
 * @param {{viewport?: {width:number,height:number}, reducedMotion?: 'reduce'|'no-preference'}} [options]
 */
export async function openApp(htmlPath, options = {}) {
  const pageOptions = { viewport: options.viewport || { width: 1280, height: 800 } };
  if (options.reducedMotion) pageOptions.reducedMotion = options.reducedMotion;
  const browser = await chromium.launch();
  const page = await browser.newPage(pageOptions);
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(() => {
    window.__TEST__ = { logs: [] };
  });
  await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });

  return {
    page,
    errors,
    close: () => browser.close(),
    text: (selector) => page.evaluate((sel) => {
      const el = document.querySelector(sel);
      return el ? el.textContent.trim() : null;
    }, selector),
    texts: (selector) => page.evaluate((sel) => {
      return Array.prototype.map.call(document.querySelectorAll(sel), (el) => el.textContent.trim());
    }, selector),
    click: (selector) => page.click(selector, { timeout: 5000 }),
    state: () => page.evaluate(() => window.TX.getState()),
    logs: () => page.evaluate(() => (window.__TEST__ ? window.__TEST__.logs : []))
  };
}
