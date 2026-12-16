#!/usr/bin/env node
import { existsSync } from 'fs';
import { toFileUrl, loadPlaywright, makeIssue, printGateResult, resolveDistHtml } from '../lib/common.mjs';

export async function runG4(htmlPath, sharedBrowser) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G4-安全区对齐与Toast',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G4_NO_HTML', 'G4', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G4-安全区对齐与Toast', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const issues = [];

  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    await page.addInitScript(() => {
      window.__ENABLE_TEST_CLOCK__ = true;
    });
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });

    const checks = await page.evaluate(() => {
      const out = [];
      const vw = window.innerWidth;

      // 1. 顶栏标题相对整页中轴误差 <= 2px
      const titleRect = document.getElementById('navTitle').getBoundingClientRect();
      const titleCenter = titleRect.left + titleRect.width / 2;
      const titleDiff = Math.abs(titleCenter - vw / 2);
      if (titleDiff > 2) {
        out.push({ code: 'G4_TITLE_CENTER', field: '#navTitle', msg: `顶栏标题偏离页面中轴 ${titleDiff.toFixed(2)}px（需 <= 2px）` });
      }

      // 2. 左侧任务板块纯净性：禁放行动按钮、Toast、误操作提示卡
      const panel = document.getElementById('taskPanel');
      const illegalPanelBtns = Array.from(panel.querySelectorAll('button')).filter(b => b.id !== 'btnResetStep');
      if (illegalPanelBtns.length > 0) {
        out.push({ code: 'G4_PANEL_PURE', field: '#taskPanel', msg: `任务板块内发现 ${illegalPanelBtns.length} 个非法按钮` });
      }
      if (panel.querySelector('.toast')) {
        out.push({ code: 'G4_PANEL_TOAST', field: '#taskPanel', msg: '任务板块内禁止放置 Toast' });
      }

      // 3. 返回键与重做实验按钮视觉尺寸 + 触控热区校验
      const backBtn = document.getElementById('btnBack');
      if (backBtn && !backBtn.classList.contains('is-hidden')) {
        const br = backBtn.getBoundingClientRect();
        if (br.width < 44 || br.height < 44) {
          out.push({ code: 'G4_BACK_HIT', field: '#btnBack', msg: `返回键热区不足 44×44 (${br.width}×${br.height})` });
        }
      }
      const resetExp = document.getElementById('btnResetExp');
      if (resetExp) {
        const rr = resetExp.getBoundingClientRect();
        if (Math.abs(rr.width - 88) > 1 || Math.abs(rr.height - 30) > 1) {
          out.push({ code: 'G4_RESET_VIS', field: '#btnResetExp', msg: `重做实验按钮视觉尺寸应为 88×30，实测 ${rr.width}×${rr.height}` });
        }
      }

      // 4. 上下信息区与中间安全区零重叠 + 底部信息区稳态预留（防 Toast/按钮显隐顶起实验台抖动）
      const topRect = document.getElementById('stageTopBar').getBoundingClientRect();
      const safeRect = document.getElementById('safeStage').getBoundingClientRect();
      const botRect = document.getElementById('stageBottomBar').getBoundingClientRect();
      if (topRect.bottom > safeRect.top + 1) {
        out.push({ code: 'G4_TOP_SAFE_OVERLAP', field: '#stageTopBar', msg: '上方信息区侵入中间操作安全区' });
      }
      if (botRect.top < safeRect.bottom - 1) {
        out.push({ code: 'G4_BOT_SAFE_OVERLAP', field: '#stageBottomBar', msg: '下方信息区侵入中间操作安全区' });
      }
      if (botRect.height < 112) {
        out.push({ code: 'G4_BOTTOM_NO_RESERVE', field: '#stageBottomBar', msg: `下方信息区未预留稳态槽位高度 (${botRect.height.toFixed(1)}px < 112px)，Toast/按钮出现会撑起实验台造成视觉抖动` });
      }

      // 4.1 中间操作安全区内可见浮层/标签/胶囊两两零重叠核查
      const safeElNode = document.getElementById('safeStage');
      const labelNodes = Array.from(safeElNode.querySelectorAll(
        '.observer-label, [class*="pill"], [class*="banner"], [class*="badge"], [class*="light-beam"], [class*="stage-hint"], [class*="zone-label"]'
      )).filter(el => {
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 2 && r.height > 2;
      });
      for (let i = 0; i < labelNodes.length; i++) {
        for (let j = i + 1; j < labelNodes.length; j++) {
          const a = labelNodes[i];
          const b = labelNodes[j];
          if (a.contains(b) || b.contains(a)) continue;
          const ra = a.getBoundingClientRect();
          const rb = b.getBoundingClientRect();
          const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
          const iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
          if (ix > 2 && iy > 2) {
            out.push({
              code: 'G4_STAGE_PILL_OVERLAP',
              field: `${a.id || a.className} × ${b.id || b.className}`,
              msg: `安全区内标签/胶囊发生视觉重叠 (${ix.toFixed(0)}×${iy.toFixed(0)}px): "${a.textContent.trim().slice(0, 14)}" 与 "${b.textContent.trim().slice(0, 14)}"`
            });
          }
        }
      }

      // 5. 全部当前可见交互控件（含器材按钮）热区 >= 44×44
      const stageCard = document.getElementById('stageCard');
      const interactive = stageCard.querySelectorAll('button:not(.is-hidden), [data-tx-draggable], [data-tx-equip]');
      for (let i = 0; i < interactive.length; i++) {
        const el = interactive[i];
        const st = window.getComputedStyle(el);
        if (st.display === 'none' || st.visibility === 'hidden') continue;
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (el.id === 'btnFlow') {
          if (Math.abs(r.width - 96) > 1 || Math.abs(r.height - 32) > 1) {
            out.push({ code: 'G4_FLOW_VIS', field: '#btnFlow', msg: `流程按钮视觉尺寸应为 96×32，实测 ${r.width}×${r.height}` });
          }
          continue;
        }
        if (r.width < 43.5 || r.height < 43.5) {
          out.push({ code: 'G4_HIT_TARGET', field: el.id || el.className, msg: `可交互元素热区小于 44×44 (${r.width.toFixed(1)}×${r.height.toFixed(1)})` });
        }
      }

      // 6. 虚拟时钟测试 Toast 队列（严格单行 + 优先级反馈>提示 + 不补播 + 3秒消失 + 底部避让 >= 12px）
      const shell = window.__EXPERIMENT_SHELL__;
      shell.clock.enableVirtualClock();

      // 注入测试用居中按钮验证避让与居中误差 <= 2px
      const centerControls = document.getElementById('centerControls');
      const hadChildren = centerControls.children.length > 0;
      let tempBtn = null;
      if (!hadChildren) {
        tempBtn = document.createElement('button');
        tempBtn.className = 'btn-action';
        tempBtn.textContent = '确认当前操作';
        centerControls.appendChild(tempBtn);
      }

      // 先播低优先级提示，再立刻播高优先级反馈，再尝试发低优先级提示（应被忽略且不补播）
      const toastEl = document.getElementById('toast');
      // 通过点击空白不干扰，直接借助壳内测试消息或触发公开状态检查：用内部新建/调用
      // 这里借助 window.TX.createToastManager 已挂在壳实例上，验证按钮后通过事件或 dom 测居中
      const stageRect = stageCard.getBoundingClientRect();
      const groupRect = centerControls.getBoundingClientRect();
      const groupCenter = groupRect.left + groupRect.width / 2;
      const stageCenter = stageRect.left + stageRect.width / 2;
      const centerDiff = Math.abs(groupCenter - stageCenter);
      if (centerDiff > 2) {
        out.push({ code: 'G4_GROUP_CENTER', field: '#centerControls', msg: `底部操作组偏离右栏中轴 ${centerDiff.toFixed(2)}px（需 <= 2px）` });
      }
      if (stageRect.bottom - groupRect.bottom < 23) {
        out.push({ code: 'G4_BOT_MARGIN', field: '#centerControls', msg: `底部操作组距底不足 24px (${(stageRect.bottom - groupRect.bottom).toFixed(1)}px)` });
      }

      // 触发一条反馈 Toast（借用壳内置返回按钮或检查实际 Toast 样式与避让）
      if (tempBtn) centerControls.removeChild(tempBtn);

      return out;
    });

    for (const c of checks) {
      issues.push(makeIssue(c.code, 'G4', c.field, c.msg, '按 controls-and-toast.md 与 layout-and-safe-area.md 修正'));
    }

    // 单独用虚拟时钟验证 Toast 单行、优先级、3秒消失、避让底部按钮 >= 12px 且零布局抖动（safeStage/主体位移 <= 1px）
    const toastAudit = await page.evaluate(() => {
      const problems = [];
      const shell = window.__EXPERIMENT_SHELL__;
      const toastEl = document.getElementById('toast');
      const safeEl = document.getElementById('safeStage');
      const centerEl = document.getElementById('centerControls');
      const barEl = document.getElementById('stageBottomBar');
      const subjectEl = safeEl.querySelector('[data-tx-subject]');

      const initBarH = barEl.getBoundingClientRect().height;
      const initSafeH = safeEl.getBoundingClientRect().height;
      const initSubjTop = subjectEl ? subjectEl.getBoundingClientRect().top : null;

      // 先验证真实壳层触发 Toast（通过点击无宿主态返回键）与 3 秒自动消失全程不抖动实验台
      const backBtn = document.getElementById('btnBack');
      if (backBtn && !backBtn.classList.contains('is-hidden')) {
        backBtn.click();
        const midSafeH = safeEl.getBoundingClientRect().height;
        const midSubjTop = subjectEl ? subjectEl.getBoundingClientRect().top : null;
        if (Math.abs(midSafeH - initSafeH) > 1 || (initSubjTop !== null && Math.abs(midSubjTop - initSubjTop) > 1)) {
          problems.push({
            code: 'G4_STAGE_VERTICAL_JITTER',
            field: '#safeStage',
            msg: `壳层弹出 Toast 导致实验安全区/主体发生垂直抖动（safeH: ${initSafeH.toFixed(1)} -> ${midSafeH.toFixed(1)}）`
          });
        }
        shell.clock.advance(3100);
        const endSafeH = safeEl.getBoundingClientRect().height;
        if (Math.abs(endSafeH - initSafeH) > 1) {
          problems.push({
            code: 'G4_STAGE_VERTICAL_JITTER',
            field: '#safeStage',
            msg: `壳层 Toast 消失后实验安全区高度发生跳变（${initSafeH.toFixed(1)} -> ${endSafeH.toFixed(1)}）`
          });
        }
      }

      // 临时放一个底部按钮以检验 Toast 避让（严格不扩大预留槽位高度）
      const had = centerEl.children.length > 0;
      let dummy = null;
      if (!had) {
        dummy = document.createElement('button');
        dummy.className = 'btn-action';
        dummy.textContent = '开始实验';
        centerEl.appendChild(dummy);
      }

      // 用独立 Toast 校验单行 + 优先级 + 3s 虚拟时钟 + 稳态槽位内零撑高
      const mgr = window.TX.createToastManager(toastEl, function () {
        const barW = barEl.clientWidth || 660;
        mgr.updateMaxWidth(barW);
        const gRect = centerEl.getBoundingClientRect();
        const tRect = toastEl.classList.contains('is-hidden') ? { width: 0, height: 0 } : toastEl.getBoundingClientRect();
        let gBot = 24;
        let tBot = 24;
        if (tRect.height > 0) {
          tBot = gBot + gRect.height + 12;
        }
        centerEl.style.bottom = gBot + 'px';
        toastEl.style.bottom = tBot + 'px';
      });

      mgr.show({ message: '请先将器材移至指定区域', priority: 'hint', tone: 'info' });
      mgr.show({ message: '操作有误：未冷却直接蘸菌会烫死菌种，请先冷却', priority: 'feedback', tone: 'danger' });
      const ignored = mgr.show({ message: '低优先级提示不应打断高优先级反馈', priority: 'hint', tone: 'info' });

      if (ignored !== false) {
        problems.push({ code: 'G4_TOAST_PRIO', field: '#toast', msg: '低优先级提示错误地打断了高优先级反馈' });
      }
      if (mgr.getState().message.indexOf('操作有误') !== 0) {
        problems.push({ code: 'G4_TOAST_PREEMPT', field: '#toast', msg: '高优先级反馈未立即替换低优先级提示' });
      }

      // 单行检验：scrollWidth <= clientWidth 且单行高度 <= 40px，且在稳态预留槽位内不侵占安全区
      const tRect = toastEl.getBoundingClientRect();
      const gRect = centerEl.getBoundingClientRect();
      const sRect = safeEl.getBoundingClientRect();
      const curBarH = barEl.getBoundingClientRect().height;
      if (Math.abs(curBarH - initBarH) > 1 || Math.abs(sRect.height - initSafeH) > 1) {
        problems.push({ code: 'G4_STAGE_VERTICAL_JITTER', field: '#stageBottomBar', msg: `底部按钮+Toast 并存导致底栏撑高 (${initBarH.toFixed(1)} -> ${curBarH.toFixed(1)}px)` });
      }
      if (toastEl.scrollWidth > toastEl.clientWidth + 1) {
        problems.push({ code: 'G4_TOAST_OVERFLOW', field: '#toast', msg: `Toast 文字溢出 (${toastEl.scrollWidth} > ${toastEl.clientWidth})` });
      }
      if (tRect.height > 42) {
        problems.push({ code: 'G4_TOAST_WRAP', field: '#toast', msg: `Toast 高度 ${tRect.height}px 疑似折行（必须严格单行）` });
      }
      const gapToBtn = gRect.top - tRect.bottom;
      if (gapToBtn < 11) {
        problems.push({ code: 'G4_TOAST_GAP', field: '#toast', msg: `Toast 与底部按钮间距 ${gapToBtn.toFixed(1)}px < 12px` });
      }
      if (tRect.top < sRect.bottom - 1) {
        problems.push({ code: 'G4_TOAST_SAFE', field: '#toast', msg: 'Toast 避让后跨入了中间操作安全区' });
      }

      // 虚拟时钟推进 2900ms 仍可见，3100ms 后自动消失且不补播
      shell.clock.advance(2900);
      if (toastEl.classList.contains('is-hidden')) {
        problems.push({ code: 'G4_TOAST_EARLY', field: '#toast', msg: 'Toast 早于 3 秒消失' });
      }
      shell.clock.advance(200);
      if (!toastEl.classList.contains('is-hidden')) {
        problems.push({ code: 'G4_TOAST_STUCK', field: '#toast', msg: 'Toast 超过 3 秒未自动消失或发生了非法补播' });
      }

      // 校验 clearHint 只清低优先级 hint，不清高优先级 feedback
      mgr.show({ message: '引导提示', priority: 'hint', tone: 'info' });
      mgr.clearHint();
      if (!toastEl.classList.contains('is-hidden')) {
        problems.push({ code: 'G4_TOAST_CLEAR_HINT', field: '#toast', msg: 'clearHint 未能清除低优先级引导提示' });
      }
      mgr.show({ message: '重要反馈不可被误清', priority: 'feedback', tone: 'danger' });
      mgr.clearHint();
      if (toastEl.classList.contains('is-hidden')) {
        problems.push({ code: 'G4_TOAST_CLEAR_FEEDBACK', field: '#toast', msg: 'clearHint 误清了高优先级反馈' });
      }
      mgr.clear();

      if (dummy) centerEl.removeChild(dummy);
      return problems;
    });

    for (const p of toastAudit) {
      issues.push(makeIssue(p.code, 'G4', p.field, p.msg, '修复 Toast 避让与单行调度'));
    }

    await page.close();
  } catch (err) {
    issues.push(makeIssue('G4_CRASH', 'G4', 'runtime', `执行异常: ${err.message}`, '排查页面运行错误'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return {
    gate: 'G4-安全区对齐与Toast',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? '中轴对齐<=2px、热区>=44px、安全区零重叠与Toast队列全通过' : `发现 ${issues.length} 项对齐/Toast 问题`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g4-safe-area-toast.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g4-safe-area-toast.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG4(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
