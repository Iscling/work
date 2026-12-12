#!/usr/bin/env node
import { existsSync } from 'fs';
import { toFileUrl, loadPlaywright, makeIssue, printGateResult, resolveDistHtml } from '../lib/common.mjs';

export async function runG6(htmlPath, sharedBrowser) {
  if (!htmlPath || !existsSync(htmlPath)) {
    return {
      gate: 'G6-交互保真与拖拽引导',
      status: 'FAIL',
      summary: '找不到构建产物 HTML',
      issues: [makeIssue('G6_NO_HTML', 'G6', 'html', `文件不存在: ${htmlPath}`, '先运行 build.mjs')]
    };
  }

  const pw = sharedBrowser ? null : await loadPlaywright();
  if (!sharedBrowser && !pw) {
    return { gate: 'G6-交互保真与拖拽引导', status: 'ENV_NOT_READY', summary: '缺少 Playwright', issues: [] };
  }

  const browser = sharedBrowser || await pw.chromium.launch();
  const issues = [];

  try {
    const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
    await page.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
    await page.waitForTimeout(80);

    const audit = await page.evaluate(() => {
      const probs = [];
      const shell = window.__EXPERIMENT_SHELL__;

      // 1. 未完成首步操作时，流程按钮不得直接暴露可点推进
      const flowBtn = document.getElementById('btnFlow');
      if (flowBtn && !flowBtn.classList.contains('is-hidden') && !flowBtn.disabled) {
        probs.push({ code: 'G6_PREMATURE_FLOW', field: '#btnFlow', msg: '冷启动未做任何实验操作时，右下角流程按钮已可点击推进' });
      }

      // 2. 舞台内须存在可交互器材标识 [data-tx-equip] 且归属安全区 #stageMount
      const equips = document.querySelectorAll('#stageMount [data-tx-equip]');
      if (equips.length === 0) {
        probs.push({ code: 'G6_NO_EQUIPMENT', field: '#stageMount', msg: '安全区内未找到任何 [data-tx-equip] 器材节点（防全按钮伪互动）' });
      }

      // 3. 验证引导小手：启用虚拟时钟并由当前步骤已注册目标触发空闲 5 秒检查
      const hand = document.getElementById('guideHand');
      const handStyle = window.getComputedStyle(hand);
      if (handStyle.pointerEvents !== 'none') {
        probs.push({ code: 'G6_HAND_POINTER', field: '#guideHand', msg: '小手引导图必须设置 pointer-events: none 不拦截交互' });
      }
      const handRect = hand.getBoundingClientRect();
      if (Math.abs(handRect.width - 96) > 1.5) {
        probs.push({ code: 'G6_HAND_WIDTH', field: '#guideHand', msg: `小手引导图宽度须固定 96px，实测 ${handRect.width.toFixed(1)}px` });
      }
      if (hand.naturalWidth > 0 && hand.naturalHeight > 0) {
        const expectedH = 96 * (hand.naturalHeight / hand.naturalWidth);
        if (Math.abs(handRect.height - expectedH) > 2) {
          probs.push({ code: 'G6_HAND_RATIO', field: '#guideHand', msg: `小手引导图发生拉伸变形（高 ${handRect.height.toFixed(1)} != ${expectedH.toFixed(1)}）` });
        }
      }

      // 4. 用虚拟时钟驱动：重新设置当前小手或等空闲 5s（通过重建小手管理器测试 5s + 中断 + 单次去重）
      shell.clock.enableVirtualClock();
      let fromCalled = 0;
      const gMgr = window.TX.createGuideManager({
        handEl: hand,
        isReducedMotion: () => false,
        isBlocked: () => false
      });
      const testSpec = {
        targetKey: '__g6_probe__',
        type: 'click',
        ready: true,
        getFromPoint: () => { fromCalled++; return { x: 200, y: 180 }; }
      };
      gMgr.setTarget(testSpec);
      shell.clock.advance(4500);
      if (gMgr.getState().isPlaying) {
        probs.push({ code: 'G6_HAND_EARLY', field: '#guideHand', msg: '小手引导早于空闲 5 秒触发' });
      }
      shell.clock.advance(600);
      if (!gMgr.getState().isPlaying || fromCalled === 0) {
        probs.push({ code: 'G6_HAND_NO_TRIGGER', field: '#guideHand', msg: '空闲满 5 秒后小手引导未触发' });
      }
      // 模拟用户操作中断
      gMgr.notifyActivity();
      if (gMgr.getState().isPlaying) {
        probs.push({ code: 'G6_HAND_NO_CANCEL', field: '#guideHand', msg: '用户操作后小手引导未立即中断' });
      }
      // 中断未播完，再次空闲 5s 应可重播并完整播完（~2s）后不再循环
      shell.clock.advance(5100);
      if (!gMgr.getState().isPlaying) {
        probs.push({ code: 'G6_HAND_NO_REPLAY', field: '#guideHand', msg: '未完整播完被打断后，再次空闲 5s 应允许重播' });
      }
      shell.clock.advance(2200);
      if (gMgr.getState().isPlaying || gMgr.getState().shownKeys.indexOf('__g6_probe__') === -1) {
        probs.push({ code: 'G6_HAND_NO_ONCE', field: '#guideHand', msg: '小手完整演示后未记录一次性完成标记' });
      }
      // 再次空闲 6 秒不得循环播放
      gMgr.notifyActivity();
      shell.clock.advance(6000);
      if (gMgr.getState().isPlaying) {
        probs.push({ code: 'G6_HAND_LOOPED', field: '#guideHand', msg: '同一目标完整演示后非法循环重播' });
      }

      // 5. 测试拖拽引擎边缘接触吸附、未命中回位与 window blur 防卡死清理
      const stageEl = document.getElementById('safeStage');
      let accepted = 0;
      let rejected = 0;
      const box = document.createElement('div');
      box.style.cssText = 'position:absolute;left:20px;top:20px;width:50px;height:50px;';
      stageEl.appendChild(box);

      const dMgr = window.TX.createDragManager({
        stageEl,
        isReducedMotion: () => true,
        isModalOpen: () => false,
        onDropAccepted: () => { accepted++; },
        onDropRejected: () => { rejected++; }
      });
      const unreg = dMgr.registerDraggable({
        id: '__probe_box',
        el: box,
        ariaLabel: '探针',
        getVisibleRect: () => box.getBoundingClientRect()
      });
      const sr = stageEl.getBoundingClientRect();
      dMgr.setActiveDropTarget({
        id: '__probe_tgt',
        acceptDragIds: ['__probe_box'],
        bleedPx: 8,
        getVisibleRect: () => ({ left: sr.left + 200, top: sr.top + 100, right: sr.left + 260, bottom: sr.top + 160 }),
        getSnapPose: () => ({ x: 205, y: 105 })
      });

      // 5a. 未命中回位（拖到 100,100 远离 200,100）
      box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: sr.left + 45, clientY: sr.top + 45 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: sr.left + 100, clientY: sr.top + 100 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: sr.left + 100, clientY: sr.top + 100 }));
      if (rejected !== 1 || Math.abs(parseFloat(box.style.left) - 20) > 1) {
        probs.push({ code: 'G6_DRAG_MISS', field: 'tx-drag', msg: '拖拽未命中时未平滑回位到起始位置' });
      }

      // 5b. 异常中断 blur 防卡死
      box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: sr.left + 45, clientY: sr.top + 45 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: sr.left + 130, clientY: sr.top + 100 }));
      window.dispatchEvent(new Event('blur'));
      if (dMgr.getState().draggingId !== null || box.classList.contains('is-dragging') || Math.abs(parseFloat(box.style.left) - 20) > 1) {
        probs.push({ code: 'G6_DRAG_BLUR_STUCK', field: 'tx-drag', msg: '窗口 blur 中断后拖拽状态未干净复位' });
      }

      // 5c. 仅边缘接触目标出血区（物体右缘 x=196 触碰 200-8=192，指针本身仍在目标外）即吸附命中
      box.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: sr.left + 45, clientY: sr.top + 45 }));
      window.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: sr.left + 171, clientY: sr.top + 125 }));
      window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: sr.left + 171, clientY: sr.top + 125 }));
      if (accepted !== 1 || Math.abs(parseFloat(box.style.left) - 205) > 1) {
        probs.push({ code: 'G6_DRAG_EDGE_SNAP', field: 'tx-drag', msg: '物体可见轮廓边缘接触目标容错区时未触发吸附命中' });
      }

      unreg();
      stageEl.removeChild(box);
      return probs;
    });

    for (const p of audit) {
      issues.push(makeIssue(p.code, 'G6', p.field, p.msg, '检查 drag-and-guidance.md 与器材直操实现'));
    }

    // 6. 真实触控端到端拖拽验证（通过 CDP 模拟真实平板触屏 touchStart/Move/End，防 lostpointercapture 误取消触控拖拽）
    const touchCtx = await browser.newContext({ viewport: { width: 960, height: 600 }, hasTouch: true });
    try {
      const tPage = await touchCtx.newPage();
      const cdp = await touchCtx.newCDPSession(tPage);
      await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true });
      await tPage.goto(toFileUrl(htmlPath), { waitUntil: 'load' });
      await tPage.waitForTimeout(60);

      const boxCoords = await tPage.evaluate(() => {
        const stageEl = document.getElementById('safeStage');
        const box = document.createElement('div');
        box.id = '__g6_touch_probe__';
        box.style.cssText = 'position:absolute;left:24px;top:24px;width:56px;height:56px;z-index:99;';
        stageEl.appendChild(box);
        window.__G6_TOUCH_ACCEPTED__ = 0;
        const sr = stageEl.getBoundingClientRect();
        const mgr = window.TX.createDragManager({
          stageEl,
          isReducedMotion: () => true,
          isModalOpen: () => false,
          onDropAccepted: () => { window.__G6_TOUCH_ACCEPTED__++; }
        });
        mgr.registerDraggable({
          id: '__touch_box',
          el: box,
          ariaLabel: '触控探针',
          getVisibleRect: () => box.getBoundingClientRect()
        });
        mgr.setActiveDropTarget({
          id: '__touch_tgt',
          acceptDragIds: ['__touch_box'],
          bleedPx: 8,
          getVisibleRect: () => ({ left: sr.left + 210, top: sr.top + 110, right: sr.left + 270, bottom: sr.top + 170 }),
          getSnapPose: () => ({ x: 215, y: 115 })
        });
        const br = box.getBoundingClientRect();
        return {
          sx: br.left + br.width / 2,
          sy: br.top + br.height / 2,
          tx: sr.left + 240,
          ty: sr.top + 140
        };
      });

      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: boxCoords.sx, y: boxCoords.sy, id: 1 }]
      });
      for (let i = 1; i <= 5; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{
            x: boxCoords.sx + (boxCoords.tx - boxCoords.sx) * i / 5,
            y: boxCoords.sy + (boxCoords.ty - boxCoords.sy) * i / 5,
            id: 1
          }]
        });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await tPage.waitForTimeout(100);

      const touchAccepted = await tPage.evaluate(() => window.__G6_TOUCH_ACCEPTED__ || 0);
      if (touchAccepted !== 1) {
        issues.push(makeIssue(
          'G6_TOUCH_DRAG_BROKEN',
          'G6',
          'tx-drag(touch)',
          `真实触控拖拽投放未生效（accepted=${touchAccepted}，常见原因为误监听 lostpointercapture 在 touchend 前取消拖拽）`,
          '检查 template/runtime/tx-drag.js 触控生命周期事件处理'
        ));
      }
    } finally {
      await touchCtx.close();
    }

    await page.close();
  } catch (err) {
    issues.push(makeIssue('G6_CRASH', 'G6', 'runtime', `执行异常: ${err.message}`, '检查引导与拖拽脚本'));
  } finally {
    if (!sharedBrowser) await browser.close();
  }

  return {
    gate: 'G6-交互保真与拖拽引导',
    status: issues.length === 0 ? 'PASS' : 'FAIL',
    summary: issues.length === 0 ? '器材直操入口、5s一次性小手引导、边缘接触吸附与异常防卡死全通过' : `发现 ${issues.length} 项交互/引导问题`,
    issues
  };
}

if (process.argv[1] && process.argv[1].endsWith('g6-interaction-drag-guide.mjs')) {
  const asJson = process.argv.includes('--json');
  const targetArg = process.argv.slice(2).find(a => !a.startsWith('--'));
  const htmlPath = resolveDistHtml(targetArg);
  if (!htmlPath) {
    console.error('用法: node tools/gates/g6-interaction-drag-guide.mjs <实验ID或dist/index.html> [--json]');
    process.exit(2);
  }
  const res = await runG6(htmlPath);
  printGateResult(res, asJson);
  process.exit(res.status === 'PASS' ? 0 : res.status === 'ENV_NOT_READY' ? 2 : 1);
}
