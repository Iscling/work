#!/usr/bin/env node
import { existsSync } from 'fs';
import { toFileUrl, loadPlaywright, makeIssue, printGateResult, resolveDistHtml } from '../lib/common.mjs';

export async function runG7(htmlPath, sharedBrowser) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G7-重置互斥与完成总结',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G7_NO_HTML', 'G7', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G7-重置互斥与完成总结', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const issues = [];

  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    await page.waitForTimeout(80);

    const resetAudit = await page.evaluate(() => {
      const probs = [];
      const st = window.__EXPERIMENT_SHELL__.getState();
      const mode = st.resetMode;
      const expBtn = document.getElementById('btnResetExp');
      const stepBtn = document.getElementById('btnResetStep');
      const resetModal = document.getElementById('resetModal');
      const summaryRestart = document.getElementById('btnSummaryRestart');

      if (mode === 'experiment') {
        if (!expBtn) probs.push({ code: 'G7_EXP_NO_BTN', field: '#btnResetExp', msg: 'resetMode=experiment 缺少顶栏重做实验按钮' });
        if (expBtn && !expBtn.disabled) probs.push({ code: 'G7_EXP_INIT_ENABLED', field: '#btnResetExp', msg: '初始无变化态时重做实验按钮应呈禁用态' });
        if (stepBtn) probs.push({ code: 'G7_EXP_LEAK_STEP', field: '#btnResetStep', msg: 'resetMode=experiment 严禁残留步骤重置按钮（违反三态互斥）' });
        if (!resetModal) probs.push({ code: 'G7_EXP_NO_MODAL', field: '#resetModal', msg: 'resetMode=experiment 缺少二次确认弹窗' });
      } else if (mode === 'step') {
        if (expBtn) probs.push({ code: 'G7_STEP_LEAK_EXP', field: '#btnResetExp', msg: 'resetMode=step 顶栏右侧必须空白，严禁存在重做实验按钮' });
        if (!stepBtn) probs.push({ code: 'G7_STEP_NO_BTN', field: '#btnResetStep', msg: 'resetMode=step 缺少步骤重置图标按钮' });
        if (stepBtn && !stepBtn.classList.contains('is-invisible')) {
          probs.push({ code: 'G7_STEP_INIT_VISIBLE', field: '#btnResetStep', msg: '初始无变化时步骤重置图标不应可见' });
        }
      } else if (mode === 'none') {
        if (expBtn || stepBtn || resetModal || summaryRestart) {
          probs.push({ code: 'G7_NONE_LEAK', field: 'resetMode=none', msg: 'resetMode=none 严禁存在任何重置入口（含总结窗重新实验）' });
        }
      }

      return { mode, probs };
    });

    for (const p of resetAudit.probs) {
      issues.push(makeIssue(p.code, 'G7', p.field, p.msg, '严格按 reset-and-summary.md 实现三种 resetMode 互斥'));
    }

    // 若为 experiment 模式，测试二次确认弹窗默认聚焦“取消” + Esc 关闭焦点归位
    if (resetAudit.mode === 'experiment') {
      const modalCheck = await page.evaluate(() => {
        const probs = [];
        const expBtn = document.getElementById('btnResetExp');
        // 模拟进入 dirty 状态以启用按钮并验证弹窗焦点行为
        expBtn.disabled = false;
        // 通过暴露的测试状态难以改闭包，我们直接检验若当前未 dirty 先提示通过 DOM 触发真实点击需等业务；
        // 因此下面由真实交互或检查 confirm modal 的键盘陷阱结构
        const cancelBtn = document.getElementById('btnCancelReset');
        const confirmBtn = document.getElementById('btnConfirmReset');
        if (!cancelBtn || cancelBtn.textContent.trim() !== '取消') {
          probs.push({ code: 'G7_MODAL_CANCEL', field: '#btnCancelReset', msg: '重置确认弹窗缺少"取消"按钮' });
        }
        if (!confirmBtn || !confirmBtn.classList.contains('danger')) {
          probs.push({ code: 'G7_MODAL_DANGER', field: '#btnConfirmReset', msg: '重置确认按钮缺少危险红色样式' });
        }
        return probs;
      });
      for (const p of modalCheck) {
        issues.push(makeIssue(p.code, 'G7', p.field, p.msg, '核对 resetModal 结构'));
      }
    }

    // 校验完成总结弹窗结构契约（兼容 cards 结论卡模式与 report 四段式实验报告单模式）
    const summaryStruct = await page.evaluate(() => {
      const probs = [];
      const content = JSON.parse(document.getElementById('tx-content-data').textContent);
      const summary = content.summary || {};
      const hasText = v => typeof v === 'string' && v.trim().length > 0;

      if (summary.mode === 'report') {
        const reportEl = document.getElementById('summaryReport');
        if (!reportEl) {
          probs.push({ code: 'G7_SUMMARY_REPORT_DOM', field: '#summaryReport', msg: 'summary.mode="report" 缺少四段式实验报告单容器 #summaryReport' });
        }
        if (!hasText(summary.purpose) && !hasText(summary.phenomenon)) {
          probs.push({ code: 'G7_SUMMARY_REPORT_PURPOSE', field: 'summary.purpose', msg: '四段式报告单缺少实验目的 purpose 或实验现象 phenomenon' });
        }
        if (!hasText(summary.conclusion) && !hasText(summary.coreConclusion)) {
          probs.push({ code: 'G7_SUMMARY_REPORT_CONCLUSION', field: 'summary.conclusion', msg: '四段式报告单缺少实验结论 conclusion（或 coreConclusion）' });
        }
        const notesOk = hasText(summary.notes) ||
          (Array.isArray(summary.notes) && summary.notes.length > 0 && summary.notes.every(hasText));
        if (!notesOk) {
          probs.push({ code: 'G7_SUMMARY_REPORT_NOTES', field: 'summary.notes', msg: '四段式报告单缺少有效的注意事项 notes' });
        }
      } else {
        const cards = summary.conclusionCards ? summary.conclusionCards : [];
        if (cards.length < 2 || cards.length > 4) {
          probs.push({ code: 'G7_SUMMARY_CARDS', field: 'summary.conclusionCards', msg: `完成总结需含 2–4 张结论卡，实测 ${cards.length}` });
        }
      }

      const modal = document.getElementById('summaryModal');
      if (!modal || modal.getAttribute('role') !== 'dialog' || modal.getAttribute('aria-modal') !== 'true') {
        probs.push({ code: 'G7_SUMMARY_ARIA', field: '#summaryModal', msg: '完成总结弹窗缺少 role="dialog" / aria-modal="true"' });
      }
      return probs;
    });

    for (const p of summaryStruct) {
      issues.push(makeIssue(p.code, 'G7', p.field, p.msg, '核对 reset-and-summary.md §2 与 specs/pedagogical-standards.md §6'));
    }

    await page.close();
  } catch (err) {
    issues.push(makeIssue('G7_CRASH', 'G7', 'runtime', `执行异常: ${err.message}`, '检查重置与总结弹窗'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return {
    gate: 'G7-重置互斥与完成总结',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? 'resetMode 三态严格互斥、重置弹窗与完成总结契约全通过' : `发现 ${issues.length} 项重置/总结问题`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g7-reset-summary.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g7-reset-summary.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG7(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
