/**
 * 布局夹具：用 Playwright 打开 file:// 页面，量出外壳几何与滚动状态。
 * 基准：960×600（1× CSS px），见 task-experiment-design/references/layout-and-safe-area.md。
 * 只负责"量"，不做判断——判断在 tools/gates/m2-layout.mjs。
 */
import { chromium } from 'playwright';

export const VIEWPORTS = [
  { name: '760', width: 760, height: 540 },
  { name: '960', width: 960, height: 600 },
  { name: '1280', width: 1280, height: 800 },
  { name: '1920', width: 1920, height: 1080 }
];

const ZONE_SELECTORS = {
  nav: '[data-tx-nav]',
  panel: '[data-tx-task-panel]',
  stage: '[data-tx-stage]',
  toast: '[data-tx-toast]',
  title: '.tx-nav-title',
  back: '.tx-nav-back',
  flow: '[data-tx-flow]'
};

/**
 * @param {string} url file:// 绝对地址
 * @param {Array<{name:string,width:number,height:number}>} [viewports]
 * @returns {Promise<Array<object>>}
 */
export async function measureLayout(url, viewports = VIEWPORTS) {
  const browser = await chromium.launch();
  const samples = [];
  try {
    const page = await browser.newPage();
    for (const viewport of viewports) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await page.goto(url, { waitUntil: 'load' });
      samples.push(await readGeometry(page, viewport));
    }
  } finally {
    await browser.close();
  }
  return samples;
}

async function readGeometry(page, viewport) {
  return page.evaluate((input) => {
    const zones = {};
    for (const key of Object.keys(input.selectors)) {
      const el = document.querySelector(input.selectors[key]);
      zones[key] = el ? rectOf(el) : null;
    }
    const root = document.documentElement;
    const main = document.querySelector('.tx-main');
    const mainStyle = main ? getComputedStyle(main) : null;
    return {
      viewport: { width: input.width, height: input.height },
      zones,
      mainContentWidth: main ? main.clientWidth - padX(mainStyle) : 0,
      panelWidth: zones.panel ? zones.panel.width : 0,
      scroll: {
        scrollWidth: root.scrollWidth,
        scrollHeight: root.scrollHeight,
        clientWidth: root.clientWidth,
        clientHeight: root.clientHeight
      },
      bodyOverflow: getComputedStyle(document.body).overflow
    };

    function rectOf(el) {
      const box = el.getBoundingClientRect();
      return {
        x: round(box.left),
        y: round(box.top),
        width: round(box.width),
        height: round(box.height)
      };
    }

    function padX(style) {
      return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
    }

    function round(value) {
      return Math.round(value * 10) / 10;
    }
  }, { width: viewport.width, height: viewport.height, selectors: ZONE_SELECTORS });
}
