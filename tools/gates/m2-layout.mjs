/**
 * M2 · 布局门
 * 按 960×600 基准规范断言：导航 48@y24、面板 266×512@(12,76)、
 * 舞台 660×512@(288,76)、流程按钮 96×32 右下各 32、标题水平居中、页面不出滚动条。
 *
 * 用法：node tools/gates/m2-layout.mjs [htmlPath]
 * 退出码：0 PASS / 1 FAIL / 2 ENV_NOT_READY（Playwright 不可用）
 */
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RULE_ID = 'M2';

const OVERLAP_PAIRS = [
  ['nav', 'panel'],
  ['nav', 'stage'],
  ['panel', 'stage']
];

// toast 是浮层容器，没有提示时宽度为 0 才是正确状态，因此只校验"存在"，不校验尺寸
const SIZED_ZONES = ['nav', 'panel', 'stage'];

/** 规范固定值（CSS px） */
export const SPEC = {
  navTop: 24,
  navHeight: 48,
  gutter: 12,
  columnGap: 10,
  panelWidth: 266,
  stageX: 288,
  touchMin: 44,
  flowWidth: 96,
  flowHeight: 32,
  flowInset: 32,
  titleCenterTolerance: 2
};

/** 面板宽度不随视口缩放（D1 已被 960 固定基准取代） */
export function expectedPanelWidth() {
  return SPEC.panelWidth;
}

/**
 * 由视口推导期望几何。
 * @param {number} width
 * @param {number} height
 */
export function expectedGeometry(width, height) {
  const contentTop = SPEC.navTop + SPEC.navHeight + 4;
  const contentHeight = height - SPEC.navTop - SPEC.navHeight - 4 - SPEC.gutter;
  return {
    nav: { x: 0, y: SPEC.navTop, width: width, height: SPEC.navHeight },
    panel: { x: SPEC.gutter, y: contentTop, width: SPEC.panelWidth, height: contentHeight },
    stage: {
      x: SPEC.stageX,
      y: contentTop,
      width: width - SPEC.stageX - SPEC.gutter,
      height: contentHeight
    }
  };
}

/**
 * @param {Array<object>} samples measureLayout 的输出
 * @returns {Array<object>}
 */
export function assertLayout(samples) {
  const issues = [];
  for (const sample of samples) {
    const at = `视口 ${sample.viewport.width}x${sample.viewport.height}`;
    const expected = expectedGeometry(sample.viewport.width, sample.viewport.height);

    for (const zone of SIZED_ZONES) {
      const rect = sample.zones[zone];
      if (!rect) {
        issues.push(issue(`${at} · ${zone}`, '缺少区域', `补 ${zone} 区的 DOM 节点`));
      } else if (rect.width < 1 || rect.height < 1) {
        issues.push(issue(`${at} · ${zone}`, `区域尺寸为 ${rect.width}x${rect.height}`, '检查该区的 flex 尺寸与 display'));
      }
    }
    if (!sample.zones.toast) {
      issues.push(issue(`${at} · toast`, '缺少 toast 浮层节点', '补 [data-tx-toast] 节点'));
    }

    for (const [a, b] of OVERLAP_PAIRS) {
      const rectA = sample.zones[a];
      const rectB = sample.zones[b];
      if (!rectA || !rectB) continue;
      const area = overlapArea(rectA, rectB);
      if (area > 1) {
        issues.push(
          issue(
            `${at} · ${a}/${b}`,
            `两区重叠 ${Math.round(area)}px²（${describe(rectA)} vs ${describe(rectB)}）`,
            '检查外层 flex 方向、面板 width/margin 与 stage 的 min-width'
          )
        );
      }
    }

    if (sample.scroll.scrollHeight > sample.scroll.clientHeight + 1) {
      issues.push(
        issue(
          `${at} · 纵向`,
          `内容高 ${sample.scroll.scrollHeight} > 视口 ${sample.scroll.clientHeight}`,
          '收紧内容高度或允许内部滚动；body 已 overflow:hidden，溢出内容会被裁掉'
        )
      );
    }
    if (sample.scroll.scrollWidth > sample.scroll.clientWidth + 1) {
      issues.push(
        issue(
          `${at} · 横向`,
          `内容宽 ${sample.scroll.scrollWidth} > 视口 ${sample.scroll.clientWidth}`,
          '检查固定宽度元素，横向出滚动条在学习机上无法操作'
        )
      );
    }

    compareAll(issues, at, 'nav', sample.zones.nav, expected.nav, ['y', 'height']);
    compareAll(issues, at, 'panel', sample.zones.panel, expected.panel, ['x', 'y', 'width', 'height']);
    compareAll(issues, at, 'stage', sample.zones.stage, expected.stage, ['x', 'y', 'width', 'height']);

    // 标题水平居中
    if (sample.zones.title) {
      const titleCenter = sample.zones.title.x + sample.zones.title.width / 2;
      if (Math.abs(titleCenter - sample.viewport.width / 2) > SPEC.titleCenterTolerance) {
        issues.push(
          issue(
            `${at} · title`,
            `标题中心 ${Math.round(titleCenter)}px，偏离视口中线 ${Math.round(sample.viewport.width / 2)}px`,
            '标题使用绝对定位 + translate(-50%,-50%)，不要参与 flex 排布'
          )
        );
      }
    } else {
      issues.push(issue(`${at} · title`, '缺少导航标题', '补 .tx-nav-title 节点'));
    }

    // 返回热区 48×48
    const back = sample.zones.back;
    if (!back) {
      issues.push(issue(`${at} · back`, '缺少返回按钮', '补 .tx-nav-back 节点'));
    } else {
      if (Math.abs(back.width - SPEC.navHeight) > 1 || Math.abs(back.height - SPEC.navHeight) > 1) {
        issues.push(
          issue(`${at} · back`, `热区 ${back.width}x${back.height}px，期望 48×48`, '导航左内边距 24px，热区 48×48')
        );
      }
      if (Math.abs(back.x - SPEC.navTop) > 1) {
        issues.push(issue(`${at} · back`, `热区 x=${back.x}px，期望 24px`, '去掉 .tx-nav-back 的负 margin'));
      }
    }

    // 流程按钮 96×32，右下各 32
    const flow = sample.zones.flow;
    const stage = sample.zones.stage;
    if (!flow) {
      issues.push(issue(`${at} · flow`, '缺少流程按钮', '补 [data-tx-flow] 节点'));
    } else if (stage) {
      if (Math.abs(flow.width - SPEC.flowWidth) > 1 || Math.abs(flow.height - SPEC.flowHeight) > 1) {
        issues.push(
          issue(`${at} · flow`, `按钮 ${flow.width}x${flow.height}px，期望 96×32`, '使用 --task-primary-button-width/height')
        );
      }
      const rightInset = stage.x + stage.width - (flow.x + flow.width);
      const bottomInset = stage.y + stage.height - (flow.y + flow.height);
      if (Math.abs(rightInset - SPEC.flowInset) > 1 || Math.abs(bottomInset - SPEC.flowInset) > 1) {
        issues.push(
          issue(
            `${at} · flow`,
            `右下内边距 ${Math.round(rightInset)}/${Math.round(bottomInset)}px，期望 32/32`,
            '流程按钮 right/bottom 均为 32px'
          )
        );
      }
    }
  }
  return issues;
}

function compareAll(issues, at, name, actual, expected, keys) {
  if (!actual) return;
  for (const key of keys) {
    if (Math.abs(actual[key] - expected[key]) > 1) {
      issues.push(
        issue(
          `${at} · ${name}`,
          `${key} = ${Math.round(actual[key])}px，期望 ${Math.round(expected[key])}px`,
          '对照 task-experiment-design/references/layout-and-safe-area.md 的固定尺寸'
        )
      );
    }
  }
}

function overlapArea(a, b) {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

function describe(rect) {
  return `${rect.x},${rect.y} ${rect.width}x${rect.height}`;
}

function issue(field, message, fix) {
  return { code: 'LAYOUT_ASSERT_FAILED', ruleId: RULE_ID, field, message, fix };
}

async function loadHarness() {
  try {
    return await import('../harness/layout.mjs');
  } catch (error) {
    return { error };
  }
}

export async function main(args) {
  const htmlPath = resolve(args[0] || 'template/index.html');
  if (!existsSync(htmlPath)) {
    console.error(`[M2] 找不到 ${htmlPath}（ENV_NOT_READY）`);
    return 2;
  }

  const harness = await loadHarness();
  if (harness.error) {
    console.error(`[M2] Playwright 不可用：${harness.error.message}（ENV_NOT_READY）`);
    return 2;
  }

  let samples;
  try {
    samples = await harness.measureLayout(pathToFileURL(htmlPath).href);
  } catch (error) {
    console.error(`[M2] 浏览器启动失败：${error.message}（ENV_NOT_READY）`);
    return 2;
  }

  console.log(`[M2] 布局门 | ${htmlPath} | ${samples.length} 个视口`);
  for (const sample of samples) {
    console.log(
      `  · ${sample.viewport.width}x${sample.viewport.height}  面板 ${Math.round(sample.panelWidth)}px` +
        `  舞台 ${Math.round(sample.zones.stage ? sample.zones.stage.width : 0)}x${Math.round(sample.zones.stage ? sample.zones.stage.height : 0)}`
    );
  }

  const issues = assertLayout(samples);
  for (const item of issues) {
    console.log(`  ✗ ${item.field}  [${item.code}] ${item.message}`);
    console.log(`    修复：${item.fix}`);
  }
  console.log(issues.length ? `RESULT=FAIL（${issues.length} 处）` : 'RESULT=PASS');
  return issues.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
