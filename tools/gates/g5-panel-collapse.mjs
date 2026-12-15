#!/usr/bin/env node
import { existsSync } from 'fs';
import { toFileUrl, loadPlaywright, makeIssue, printGateResult, resolveDistHtml } from '../lib/common.mjs';

export async function runG5(htmlPath, sharedBrowser) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G5-任务面板与侧栏连续性',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G5_NO_HTML', 'G5', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G5-任务面板与侧栏连续性', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const issues = [];

  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    await page.waitForTimeout(80);

    // 1. 检查面板三态、唯一展开卡、折叠卡 40px 与多步骤模式隔离
    const panelAudit = await page.evaluate(() => {
      const probs = [];
      const st = window.__EXPERIMENT_SHELL__.getState();
      const panel = document.getElementById('taskPanel');
      const cards = Array.from(document.querySelectorAll('#taskList .task-card'));
      const currentCards = cards.filter(c => c.classList.contains('is-current'));
      const collapsedCards = cards.filter(c => c.classList.contains('is-complete') || c.classList.contains('is-idle'));

      if (currentCards.length !== 1) {
        probs.push({ code: 'G5_ACTIVE_CARD_COUNT', field: '#taskList', msg: `初始态进行中展开卡片数应为 1，实测 ${currentCards.length}` });
      }
      if (currentCards.length === 1) {
        const bw = window.getComputedStyle(currentCards[0]).borderTopWidth;
        if (bw !== '2px') {
          probs.push({ code: 'G5_ACTIVE_BORDER', field: '.task-card.is-current', msg: `进行中卡片描边应为 2px，实测 ${bw}` });
        }
      }
      for (const cc of collapsedCards) {
        const h = cc.getBoundingClientRect().height;
        if (Math.abs(h - 40) > 1.5) {
          probs.push({ code: 'G5_COLLAPSED_HEIGHT', field: '.task-card', msg: `折叠态卡片高度应为 40px，实测 ${h.toFixed(1)}px` });
          break;
        }
      }

      // 多步骤模式严格隔离校验 + Figma 左侧面板全量高保真校验（C11/C12）
      const headerEl = document.getElementById('taskHeader');
      const progEl = document.getElementById('taskProgressLabel');
      const sepEl = document.getElementById('taskHeaderSep');
      const headerTitleEl = document.getElementById('taskHeaderTitle');
      const progText = progEl ? progEl.textContent.trim() : '';
      const sepText = sepEl ? sepEl.textContent.trim() : '';
      const headerTitleText = headerTitleEl ? headerTitleEl.textContent.trim() : '';
      const subNodes = document.querySelectorAll('.substep-list, .substep-item');

      // 1) 左侧头部严禁出现状态标签胶囊（对齐 Figma 原稿，状态胶囊仅在步骤卡片上出现）
      if (headerEl && headerEl.querySelector('.state-tag')) {
        probs.push({ code: 'G5_HEADER_STATE_FORBIDDEN', field: '#taskHeader', msg: '左侧头部进度栏不得放置状态胶囊（进行中/已完成仅可出现在步骤卡片右侧）' });
      }
      // 2) 进度与标题必须存在且严格同一行
      if (!headerTitleEl || !headerTitleText || headerTitleEl.classList.contains('is-hidden')) {
        probs.push({ code: 'G5_HEADER_TITLE_MISSING', field: '#taskHeaderTitle', msg: '左侧头部缺少当前步骤/任务标题（按 C11 须与进度同行展示）' });
      } else if (progEl) {
        const pr = progEl.getBoundingClientRect();
        const tr = headerTitleEl.getBoundingClientRect();
        if (Math.abs(pr.top - tr.top) > 3 || pr.height > 22 || tr.height > 22) {
          probs.push({
            code: 'G5_HEADER_NOT_SINGLE_LINE',
            field: '#taskHeaderTop',
            msg: `左侧头部进度与标题未在同一行（progTop=${pr.top.toFixed(1)}, titleTop=${tr.top.toFixed(1)}, titleH=${tr.height.toFixed(1)}）`
          });
        }
      }
      // 3) 卡片状态标签必须为 Figma 斜叶不对称圆角（2px 8px 2px 8px）
      const badgeEl = document.querySelector('#taskList .state-tag.progress, #taskList .state-tag.complete');
      if (badgeEl) {
        const bs = window.getComputedStyle(badgeEl);
        if (bs.borderTopLeftRadius !== '2px' || bs.borderTopRightRadius !== '8px' ||
            bs.borderBottomRightRadius !== '2px' || bs.borderBottomLeftRadius !== '8px') {
          probs.push({
            code: 'G5_STATE_TAG_RADIUS',
            field: '.state-tag',
            msg: `步骤状态标签圆角须为 Figma 斜叶形 2px 8px 2px 8px，实测 ${bs.borderTopLeftRadius} ${bs.borderTopRightRadius} ${bs.borderBottomRightRadius} ${bs.borderBottomLeftRadius}`
          });
        }
      }
      // 4) 进行中卡片内容区左右内边距 12px，净宽严格 214px 齐平
      const curBody = document.querySelector('#taskList .task-card.is-current .task-card-body');
      if (curBody) {
        const bcs = window.getComputedStyle(curBody);
        const innerW = curBody.clientWidth - parseFloat(bcs.paddingLeft) - parseFloat(bcs.paddingRight);
        if (Math.abs(innerW - 214) > 1.5) {
          probs.push({ code: 'G5_CURRENT_CARD_WIDTH', field: '.task-card-body', msg: `进行中卡片内容净宽应为 214px，实测 ${innerW.toFixed(1)}px` });
        }
      }

      if (st.hierarchyMode === 'multi-step') {
        if (panel.getAttribute('data-task-hierarchy') !== 'multi-step') {
          probs.push({ code: 'G5_MULTI_ATTR', field: '#taskPanel', msg: '多步骤模式缺少 data-task-hierarchy="multi-step"' });
        }
        if (!/^任务\s+\d+\s*\/\s*\d+$/.test(progText)) {
          probs.push({ code: 'G5_MULTI_LABEL', field: '#taskProgressLabel', msg: `多步骤头部进度文案须为"任务 N / 总数"，实测 "${progText}"` });
        }
        if (subNodes.length === 0) {
          probs.push({ code: 'G5_MULTI_SUBSTEPS', field: '.substep-list', msg: '多步骤模式当前卡未渲染二级步骤条' });
        } else {
          const firstSub = document.querySelector('.substep-item:not(:last-child)');
          if (firstSub) {
            const ls = window.getComputedStyle(firstSub, '::before');
            if (ls.borderLeftStyle !== 'dashed') {
              probs.push({ code: 'G5_SUBSTEP_LINE_STYLE', field: '.substep-item::before', msg: `二级步骤纵向连接线须为虚线（dashed），实测 "${ls.borderLeftStyle}"` });
            }
          }
        }
      } else {
        if (panel.hasAttribute('data-task-hierarchy')) {
          probs.push({ code: 'G5_SINGLE_LEAK_ATTR', field: '#taskPanel', msg: '单层模式泄漏了 data-task-hierarchy 属性' });
        }
        if (subNodes.length > 0) {
          probs.push({ code: 'G5_SINGLE_LEAK_DOM', field: '.substep-list', msg: '单层模式残留了二级步骤 DOM' });
        }
        if (/^任务\s+\d+\s*\/\s*\d+/.test(progText)) {
          probs.push({ code: 'G5_SINGLE_LEAK_TEXT', field: '#taskProgressLabel', msg: `单层模式残留了多步骤文案 "${progText}"` });
        }
        const combinedSingle = `${progText}${sepText}${headerTitleText}`;
        if (!/^步骤\d+\/\d+[：:]\s*\S+/.test(combinedSingle)) {
          probs.push({ code: 'G5_HEADER_TITLE_MISSING', field: '#taskProgressLabel', msg: `单层模式左侧头部须同行展示“步骤N/M：步骤标题”，实测 "${combinedSingle}"` });
        }
      }

      return probs;
    });

    for (const p of panelAudit) {
      issues.push(makeIssue(p.code, 'G5', p.field, p.msg, '检查 task-panel-and-content.md 与 multi-step-mode.md'));
    }

    // 2. 侧栏 320ms 收起/展开连续重排、对象尺寸不变、左上角上下文补偿与进度不丢失
    const beforeCollapse = await page.evaluate(() => {
      const subj = document.querySelector('[data-tx-subject]');
      const sr = subj ? subj.getBoundingClientRect() : null;
      const st = window.__EXPERIMENT_SHELL__.getState();
      return {
        taskIdx: st.currentTaskIndex,
        subIdx: st.currentSubstepIndex,
        subjSize: sr ? { w: sr.width, h: sr.height } : null
      };
    });

    await page.click('#btnCollapse');
    // 在动画进行中采样（约 160ms）及结束后（380ms、480ms 检查无跳位）
    await page.waitForTimeout(160);
    const midCollapse = await page.evaluate(() => {
      const subj = document.querySelector('[data-tx-subject]');
      const sr = subj ? subj.getBoundingClientRect() : null;
      return sr ? { w: sr.width, h: sr.height, x: sr.left } : null;
    });
    await page.waitForTimeout(240);
    const afterCollapse1 = await page.evaluate(() => {
      const subj = document.querySelector('[data-tx-subject]');
      const sr = subj ? subj.getBoundingClientRect() : null;
      const chip = document.getElementById('contextChip');
      const badge = document.getElementById('contextBadge').textContent.trim();
      const txt = document.getElementById('contextText').textContent.trim();
      const panelW = document.getElementById('taskPanel').getBoundingClientRect().width;
      const st = window.__EXPERIMENT_SHELL__.getState();
      return {
        panelW,
        isCollapsed: st.isCollapsed,
        taskIdx: st.currentTaskIndex,
        subIdx: st.currentSubstepIndex,
        chipVisible: chip.classList.contains('is-collapsed-detail') && (badge.length > 0 || txt.length > 0),
        chipFull: `${badge} ${txt}`.trim(),
        subj: sr ? { w: sr.width, h: sr.height, x: sr.left } : null
      };
    });
    await page.waitForTimeout(100);
    const afterCollapse2 = await page.evaluate(() => {
      const subj = document.querySelector('[data-tx-subject]');
      const sr = subj ? subj.getBoundingClientRect() : null;
      return sr ? { x: sr.left } : null;
    });

    if (!afterCollapse1.isCollapsed || afterCollapse1.panelW < 28 || afterCollapse1.panelW > 36) {
      issues.push(makeIssue('G5_COLLAPSE_RAIL', 'G5', '#taskPanel', `收起后控制轨道宽度应在 28–36px，实测 ${afterCollapse1.panelW.toFixed(1)}px`, '修正收起轨道宽度'));
    }
    if (!afterCollapse1.chipVisible) {
      issues.push(makeIssue('G5_COLLAPSE_CONTEXT', 'G5', '#contextChip', '收起后操作区左上角未展示当前最细粒度步骤信息', '核对 renderContextChip'));
    }
    if (afterCollapse1.taskIdx !== beforeCollapse.taskIdx || afterCollapse1.subIdx !== beforeCollapse.subIdx) {
      issues.push(makeIssue('G5_COLLAPSE_RESET_STATE', 'G5', '#btnCollapse', '收起任务板块导致实验进度被重置', '严禁在展开/收起时重置进度'));
    }
    if (beforeCollapse.subjSize && afterCollapse1.subj) {
      const dw = Math.abs(afterCollapse1.subj.w - beforeCollapse.subjSize.w);
      const dh = Math.abs(afterCollapse1.subj.h - beforeCollapse.subjSize.h);
      if (dw > 1.5 || dh > 1.5) {
        issues.push(makeIssue('G5_SUBJECT_SCALE', 'G5', '[data-tx-subject]', `侧栏收起导致实验主体尺寸发生变化 (Δw=${dw.toFixed(1)}, Δh=${dh.toFixed(1)})`, '展开/收起时必须保持实验对象视觉大小不变'));
      }
      if (midCollapse && (Math.abs(midCollapse.w - beforeCollapse.subjSize.w) > 1.5)) {
        issues.push(makeIssue('G5_SUBJECT_MID_SCALE', 'G5', '[data-tx-subject]', '侧栏动画中实验主体发生缩放形变', '保持固定像素尺寸，仅重算位置'));
      }
      if (afterCollapse2 && Math.abs(afterCollapse2.x - afterCollapse1.subj.x) > 1.5) {
        issues.push(makeIssue('G5_SUBJECT_JUMP', 'G5', '[data-tx-subject]', '侧栏动画结束后实验对象出现瞬间跳位', '使用 rAF 同源连续重排'));
      }
    }

    // 再次展开恢复检查
    await page.click('#btnCollapse');
    await page.waitForTimeout(380);
    const afterExpand = await page.evaluate(() => ({
      panelW: document.getElementById('taskPanel').getBoundingClientRect().width,
      isCollapsed: window.__EXPERIMENT_SHELL__.getState().isCollapsed
    }));
    if (afterExpand.isCollapsed || Math.abs(afterExpand.panelW - 266) > 1.5) {
      issues.push(makeIssue('G5_EXPAND_FAIL', 'G5', '#taskPanel', `再次展开后左栏未恢复 266px (实测 ${afterExpand.panelW.toFixed(1)}px)`, '检查 setPanelCollapsed'));
    }

    await page.close();
  } catch (err) {
    issues.push(makeIssue('G5_CRASH', 'G5', 'runtime', `执行异常: ${err.message}`, '检查面板与侧栏动画'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return {
    gate: 'G5-任务面板与侧栏连续性',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? '卡片三态、多步骤隔离、320ms 无跳位收起与上下文补偿全通过' : `发现 ${issues.length} 项面板/侧栏问题`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g5-panel-collapse.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g5-panel-collapse.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG5(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
