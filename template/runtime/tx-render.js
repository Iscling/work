/* ============================================================
 * tx-render.js · 外壳渲染与流程编排
 * 只渲染导航 / 任务面板 / 流程按钮 / Toast / 弹窗；舞台内容归模型所有。
 * 内核约束：ES2016 语法、无 ESM、无对象展开、template string 不用于 HTML。
 * ============================================================ */
(function (root) {
  'use strict';

  var TX = root.TX = root.TX || {};
  var doc = root.document;
  var TOAST_DURATION = 3000;
  var PANEL_DURATION = 320;

  /* ---------------- Toast（单条、互斥、反馈优先于提示） ---------------- */

  var toastState = { node: null, timer: null, priority: null };

  /**
   * @param {string} message 必须能单行完整显示（超长文案在内容层压缩）
   * @param {'info'|'success'|'error'|'hint'} [type]
   * @param {'feedback'|'hint'} [priority] 缺省时 success/error 视为反馈、hint 视为提示
   */
  TX.toast = function (message, type, priority) {
    var layer = doc.querySelector('[data-tx-toast]');
    if (!layer) return;
    var level = priority || (type === 'hint' ? 'hint' : 'feedback');
    // 低优先级不打断正在展示的高优先级；被淘汰的消息不延迟补播
    if (toastState.node && level === 'hint' && toastState.priority === 'feedback') return;

    dismissToast();
    var node = doc.createElement('div');
    node.className = 'tx-toast tx-toast--' + (type || 'info');
    node.textContent = message;
    layer.appendChild(node);

    toastState.node = node;
    toastState.priority = level;
    toastState.timer = root.setTimeout(dismissToast, TOAST_DURATION);
  };

  function dismissToast() {
    if (toastState.timer) {
      root.clearTimeout(toastState.timer);
      toastState.timer = null;
    }
    if (toastState.node && toastState.node.parentNode) {
      toastState.node.parentNode.removeChild(toastState.node);
    }
    toastState.node = null;
    toastState.priority = null;
  }

  /* ---------------- 启动 ---------------- */

  TX.boot = function () {
    var content = TX.content;
    if (!content || !content.tasks || content.tasks.length === 0) {
      TX.log('error', 'CONTENT_MISSING', null);
      return null;
    }

    var zones = {
      app: doc.querySelector('[data-tx-app]'),
      nav: doc.querySelector('[data-tx-nav]'),
      panel: doc.querySelector('[data-tx-task-panel]'),
      toggle: doc.querySelector('[data-tx-panel-toggle]'),
      stage: doc.querySelector('[data-tx-stage]'),
      context: doc.querySelector('[data-tx-context]'),
      flow: doc.querySelector('[data-tx-flow]'),
      flowLabel: doc.querySelector('[data-tx-flow-label]'),
      toast: doc.querySelector('[data-tx-toast]'),
      modal: doc.querySelector('[data-tx-modal]'),
      hand: doc.querySelector('[data-tx-guide-hand]')
    };
    if (!zones.app || !zones.nav || !zones.panel || !zones.stage || !zones.toggle || !zones.flow || !zones.modal) {
      TX.log('error', 'RUNTIME_ZONE_MISSING', zones);
      return null;
    }

    var problem = TX.assertModel(root.ExperimentModel);
    if (problem) {
      TX.log('error', 'RUNTIME_MODEL_INVALID', { reason: problem });
      TX.toast(problem, 'error');
      return null;
    }

    var app = TX.createApp(content, zones, root.ExperimentModel);
    app.start();
    TX.app = app;
    return app;
  };

  /* ---------------- 应用 ---------------- */

  TX.createApp = function (content, zones, model) {
    // 多步骤模式门禁：每个任务都至少 2 个内部步骤，否则整体回退基础单层
    var multiStep = content.config.taskHierarchyMode === 'multiStep' && content.tasks.every(function (task) {
      return task.steps.length >= 2;
    });
    var resetMode = content.config.resetMode || 'none';
    if (resetMode !== 'experiment' && resetMode !== 'step' && resetMode !== 'none') {
      TX.log('error', 'RUNTIME_RESET_MODE_INVALID', { resetMode: resetMode });
      resetMode = 'none';
    }

    var targets = [];
    var layoutHandlers = [];
    var layoutFrame = null;
    var modalState = { open: false, kind: null, lastFocus: null };
    var navReset = null;

    var ctx = TX.createContext({
      stage: zones.stage,
      assetsPath: 'assets/',
      prefersReducedMotion: TX.prefersReducedMotion(),
      toast: TX.toast,
      advance: advance,
      complete: advance,
      setDirty: setDirty,
      setTargets: setTargets,
      guide: guide,
      onLayout: onLayout
    });

    function state() {
      return TX.getState();
    }

    function currentTask() {
      return content.tasks[state().taskIndex];
    }

    function currentStep() {
      var task = currentTask();
      return task ? task.steps[state().stepIndex] : null;
    }

    function isLastStep() {
      var task = currentTask();
      if (!task) return true;
      return state().taskIndex === content.tasks.length - 1 && state().stepIndex === task.steps.length - 1;
    }

    /* ---------- 渲染 ---------- */

    function paint() {
      renderNav();
      renderPanel();
      paintStage();
    }

    function start() {
      zones.app.setAttribute('data-task-hierarchy', multiStep ? 'multi-step' : 'single');
      if (ctx.prefersReducedMotion) zones.app.classList.add('is-reduced-motion');
      zones.toggle.addEventListener('click', togglePanel);
      zones.flow.addEventListener('click', onFlow);
      doc.addEventListener('keydown', onModalKeydown, true);
      doc.addEventListener('mousedown', onGuideActivity, true);
      doc.addEventListener('mousemove', onGuideActivity, true);
      doc.addEventListener('touchstart', onGuideActivity, true);
      doc.addEventListener('touchmove', onGuideActivity, true);
      doc.addEventListener('keydown', onGuideActivity, true);
      doc.addEventListener('wheel', onGuideActivity, true);
      root.addEventListener('scroll', onGuideActivity, true);
      doc.addEventListener('pagehide', onGuideCancel);

      TX.transition('entering');
      paint();
      TX.transition('active');
      model.mount(ctx);
      model.enterStep(currentStep(), ctx);
    }

    /* ---------- 导航 ---------- */

    function renderNav() {
      // 导航只创建一次，后续仅同步「重做实验」禁用态，避免抢焦点
      if (zones.nav.childNodes.length > 0) {
        if (navReset) navReset.disabled = !state().dirty;
        return;
      }

      var back = doc.createElement('button');
      back.type = 'button';
      back.className = 'tx-nav-back';
      back.setAttribute('aria-label', '返回');
      var ring = doc.createElement('span');
      ring.className = 'tx-nav-back-ring';
      var arrow = doc.createElement('span');
      arrow.className = 'tx-nav-back-arrow';
      ring.appendChild(arrow);
      back.appendChild(ring);
      back.addEventListener('click', function () {
        if (root.history && typeof root.history.back === 'function') root.history.back();
      });

      var title = doc.createElement('p');
      title.className = 'tx-nav-title';
      title.textContent = content.meta.title;
      title.setAttribute('title', content.meta.title);

      var actions = doc.createElement('div');
      actions.className = 'tx-nav-actions';

      if (resetMode === 'experiment') {
        navReset = doc.createElement('button');
        navReset.type = 'button';
        navReset.className = 'tx-reset-experiment';
        navReset.setAttribute('aria-label', '重做实验');
        navReset.setAttribute('title', '重做实验');
        navReset.disabled = !state().dirty;
        var icon = doc.createElement('span');
        icon.className = 'tx-reset-icon';
        var label = doc.createElement('span');
        label.textContent = '重做实验';
        navReset.appendChild(icon);
        navReset.appendChild(label);
        navReset.addEventListener('click', function () {
          if (navReset.disabled) return;
          openResetConfirm();
        });
        actions.appendChild(navReset);
      }

      zones.nav.appendChild(back);
      zones.nav.appendChild(title);
      zones.nav.appendChild(actions);
    }

    /* ---------- 任务面板 ---------- */

    function renderPanel() {
      clear(zones.panel);
      var inner = doc.createElement('div');
      inner.className = 'tx-panel-inner';

      var head = doc.createElement('div');
      head.className = 'tx-panel-head' + (resetMode === 'step' ? ' has-reset-step' : '');

      var progress = doc.createElement('p');
      progress.className = 'tx-panel-progress';
      progress.textContent = progressText();
      head.appendChild(progress);

      if (multiStep) {
        var taskTitle = doc.createElement('p');
        taskTitle.className = 'tx-panel-title';
        taskTitle.textContent = currentTask() ? currentTask().name : '';
        head.appendChild(taskTitle);
      }

      var desc = doc.createElement('p');
      desc.className = 'tx-panel-desc';
      desc.textContent = currentTask() ? currentTask().description : '';
      head.appendChild(desc);

      if (resetMode === 'step') appendResetStepButton(head);
      inner.appendChild(head);

      var list = doc.createElement('ol');
      list.className = 'tx-card-list';
      if (multiStep) {
        for (var i = 0; i < content.tasks.length; i++) {
          list.appendChild(renderTaskCard(content.tasks[i], i));
        }
      } else {
        var task = content.tasks[0];
        for (var j = 0; j < task.steps.length; j++) {
          list.appendChild(renderStepCard(task.steps[j], j));
        }
      }
      inner.appendChild(list);
      zones.panel.appendChild(inner);
    }

    function progressText() {
      var phase = state().phase;
      if (phase === 'completed') {
        return multiStep
          ? '已完成 · 共 ' + content.tasks.length + ' 个任务'
          : '已完成 · 共 ' + content.tasks[0].steps.length + ' 个步骤';
      }
      if (multiStep) return '任务 ' + (state().taskIndex + 1) + ' / ' + content.tasks.length;
      return '步骤 ' + (state().stepIndex + 1) + ' / ' + content.tasks[0].steps.length;
    }

    function renderTaskCard(task, index) {
      var cardState = cardStateOf(index);
      var card = doc.createElement('li');
      card.className = 'tx-card is-' + cardState;
      card.setAttribute('data-task-id', task.id);

      card.appendChild(cardHead(String(index + 1), task.name, cardState));

      if (cardState === 'active') {
        card.appendChild(taskCardBody(task));
      }
      return card;
    }

    function renderStepCard(step, index) {
      var cardState = stepIndexState(index);
      var card = doc.createElement('li');
      card.className = 'tx-card is-' + cardState;
      card.setAttribute('data-step-id', step.id);

      card.appendChild(cardHead(String(index + 1), step.name, cardState));

      if (cardState === 'active') {
        var body = doc.createElement('div');
        body.className = 'tx-card-body';
        var desc = doc.createElement('p');
        desc.className = 'tx-card-desc';
        desc.textContent = step.hint || '';
        body.appendChild(desc);
        card.appendChild(body);
      }
      return card;
    }

    function cardHead(number, name, cardState) {
      var head = doc.createElement('div');
      head.className = 'tx-card-head';

      var index = doc.createElement('span');
      index.className = 'tx-card-index';
      index.textContent = number;

      var label = doc.createElement('span');
      label.className = 'tx-card-name';
      label.textContent = name;

      var stateLabel = doc.createElement('span');
      stateLabel.className = 'tx-card-state';
      stateLabel.textContent = cardState === 'done' ? '已完成' : cardState === 'active' ? '进行中' : '未开始';

      head.appendChild(index);
      head.appendChild(label);
      head.appendChild(stateLabel);
      return head;
    }

    function cardStateOf(index) {
      var task = content.tasks[index];
      if (state().completedTasks[task.id]) return 'done';
      if (index === state().taskIndex) return 'active';
      return index < state().taskIndex ? 'done' : 'idle';
    }

    function stepIndexState(index) {
      if (index < state().stepIndex) return 'done';
      if (index === state().stepIndex) return 'active';
      return 'idle';
    }

    function taskCardBody(task) {
      var body = doc.createElement('div');
      body.className = 'tx-card-body';

      if (task.description) {
        var desc = doc.createElement('p');
        desc.className = 'tx-card-desc';
        desc.textContent = task.description;
        body.appendChild(desc);
      }

      if (task.steps.length > 1) {
        var list = doc.createElement('ol');
        list.className = 'tx-substeps';
        for (var i = 0; i < task.steps.length; i++) {
          var done = i < state().stepIndex || (i === state().stepIndex && state().stepDone);
          var current = i === state().stepIndex && !state().stepDone;
          var item = doc.createElement('li');
          item.className = 'tx-substep is-' + (done ? 'done' : current ? 'current' : 'idle');
          var dot = doc.createElement('span');
          dot.className = 'tx-substep-dot';
          var name = doc.createElement('span');
          name.className = 'tx-substep-name';
          name.textContent = task.steps[i].name;
          item.appendChild(dot);
          item.appendChild(name);
          list.appendChild(item);
        }
        body.appendChild(list);
      }
      return body;
    }

    function appendResetStepButton(head) {
      var canReset = state().dirty && state().phase === 'active' && !state().stepDone &&
        typeof model.resetStep === 'function';
      var btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = 'tx-panel-reset-step';
      btn.setAttribute('aria-label', '重置当前步骤');
      btn.setAttribute('title', '重置当前步骤');
      btn.disabled = !canReset;
      btn.style.visibility = canReset ? 'visible' : 'hidden';
      var icon = doc.createElement('span');
      icon.className = 'tx-reset-icon';
      btn.appendChild(icon);
      btn.addEventListener('click', function () {
        if (!canReset) return;
        model.resetStep(currentStep(), ctx);
        TX.setState({ stepDone: false });
        paint();
      });
      head.appendChild(btn);
    }

    /* ---------- 舞台浮层 ---------- */

    function paintStage() {
      paintContextChip();

      var showFlow = state().stepDone;
      if (showFlow) {
        zones.flowLabel.textContent = isLastStep() ? '完成' : '下一步';
        zones.flow.classList.add('is-visible');
      } else {
        zones.flow.classList.remove('is-visible');
      }
    }

    function paintContextChip() {
      clear(zones.context);
      if (!state().collapsed) return;
      var step = currentStep();
      if (!step) return;
      var name = doc.createElement('span');
      name.className = 'tx-context-chip-name';
      name.textContent = step.name;
      zones.context.appendChild(name);
      if (step.hint) {
        var desc = doc.createElement('span');
        desc.className = 'tx-context-chip-desc';
        desc.textContent = step.hint;
        zones.context.appendChild(desc);
      }
    }

    /* ---------- 面板展开 / 收起 ---------- */

    function togglePanel() {
      var collapsed = !state().collapsed;
      TX.setState({ collapsed: collapsed });
      setClass(zones.app, 'is-panel-collapsed', collapsed);
      zones.toggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      zones.toggle.setAttribute('aria-label', collapsed ? '展开任务板块' : '收起任务板块');
      paintContextChip();
      runLayout();
    }

    function runLayout() {
      if (layoutFrame) root.cancelAnimationFrame(layoutFrame);
      var duration = ctx.prefersReducedMotion ? 0 : PANEL_DURATION;
      if (duration === 0) {
        notifyLayout();
        return;
      }
      var startTime = null;
      function frame(timestamp) {
        if (startTime === null) startTime = timestamp;
        notifyLayout();
        if (timestamp - startTime < duration) layoutFrame = root.requestAnimationFrame(frame);
        else layoutFrame = null;
      }
      layoutFrame = root.requestAnimationFrame(frame);
    }

    /* ---------- 流程 ---------- */

    /** 当前步骤操作完成：保留最终帧，等待「下一步 / 完成」 */
    function advance() {
      if (state().phase !== 'active' || state().stepDone) return;
      TX.setState({ stepDone: true, dirty: true });
      paint();
    }

    function onFlow() {
      if (modalState.open) return;
      if (state().phase === 'completed') {
        openCompletionModal();
        return;
      }
      if (!state().stepDone) return;
      nextStep();
    }

    function nextStep() {
      var now = state();
      var task = content.tasks[now.taskIndex];
      if (!task) return;

      if (now.stepIndex + 1 < task.steps.length) {
        TX.setState({ stepIndex: now.stepIndex + 1, stepDone: false });
        paint();
        model.enterStep(currentStep(), ctx);
        return;
      }

      markTaskDone(task.id);
      if (now.taskIndex + 1 < content.tasks.length) {
        TX.setState({ taskIndex: now.taskIndex + 1, stepIndex: 0, stepDone: false });
        paint();
        model.enterStep(currentStep(), ctx);
        return;
      }

      complete();
    }

    function markTaskDone(taskId) {
      var done = copyMap(state().completedTasks);
      done[taskId] = true;
      TX.setState({ completedTasks: done });
    }

    function complete() {
      if (state().phase === 'completed') return;
      var done = copyMap(state().completedTasks);
      for (var i = 0; i < content.tasks.length; i++) done[content.tasks[i].id] = true;
      TX.transition('completed');
      TX.setState({ completedTasks: done, stepDone: true });
      paint();
      openCompletionModal();
    }

    function setDirty(value) {
      if (state().dirty === !!value) return;
      TX.setState({ dirty: !!value });
      if (navReset) navReset.disabled = !value;
    }

    /* ---------- 重置 ---------- */

    function reset() {
      dismissToast();
      cancelGuide();
      guideState.played = {};
      TX.transition('reset');
      TX.transition('entering');
      TX.setState({ taskIndex: 0, stepIndex: 0, stepDone: false, dirty: false, collapsed: false, completedTasks: {} });
      setClass(zones.app, 'is-panel-collapsed', false);
      zones.toggle.setAttribute('aria-expanded', 'true');
      zones.toggle.setAttribute('aria-label', '收起任务板块');
      paint();
      TX.transition('active');
      model.reset(ctx);
      model.enterStep(currentStep(), ctx);
      runLayout();
    }

    function openResetConfirm() {
      var dialog = buildModal('重新开始实验？', '当前实验进度和操作结果将被清除。');
      var actions = doc.createElement('div');
      actions.className = 'tx-modal-actions';
      var cancel = button('取消', 'tx-btn tx-btn--ghost', function () {
        closeModal();
      });
      var confirm = button('重做实验', 'tx-btn tx-btn--danger', function () {
        closeModal();
        reset();
      });
      actions.appendChild(cancel);
      actions.appendChild(confirm);
      dialog.appendChild(actions);
      showModal(dialog, 'reset');
      cancel.focus();
    }

    function openCompletionModal() {
      var done = content.completion;
      var dialog = buildModal(done.title, null);

      var body = dialog.querySelector('.tx-modal-body');
      var summary = doc.createElement('div');
      summary.className = 'tx-summary';

      var summaryHead = doc.createElement('div');
      summaryHead.className = 'tx-summary-head';
      var mark = doc.createElement('span');
      mark.className = 'tx-summary-mark';
      var summaryLabel = doc.createElement('p');
      summaryLabel.className = 'tx-summary-label';
      summaryLabel.textContent = '实验结论';
      summaryHead.appendChild(mark);
      summaryHead.appendChild(summaryLabel);
      summary.appendChild(summaryHead);

      if (done.image) {
        var img = doc.createElement('img');
        img.className = 'tx-summary-image';
        img.setAttribute('src', done.image);
        img.setAttribute('alt', done.imageAlt || '');
        summary.appendChild(img);
      }

      var list = doc.createElement('ul');
      list.className = 'tx-summary-list';
      for (var i = 0; i < done.conclusions.length; i++) {
        var item = doc.createElement('li');
        item.className = 'tx-summary-item';
        item.textContent = done.conclusions[i];
        list.appendChild(item);
      }
      summary.appendChild(list);
      body.appendChild(summary);

      var actions = doc.createElement('div');
      actions.className = 'tx-modal-actions';
      var again = button(done.primary, 'tx-btn tx-btn--primary', function () {
        closeModal();
        reset();
      });
      var back = button(done.secondary, 'tx-btn tx-btn--ghost', function () {
        closeModal();
        TX.log('info', 'RUNTIME_SECONDARY', null);
      });
      actions.appendChild(again);
      actions.appendChild(back);
      dialog.appendChild(actions);

      showModal(dialog, 'completion');
      again.focus();
    }

    function buildModal(titleText, descText) {
      var dialog = doc.createElement('div');
      dialog.className = 'tx-modal';
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      dialog.setAttribute('aria-labelledby', 'tx-modal-title');

      var head = doc.createElement('div');
      head.className = 'tx-modal-head';
      var title = doc.createElement('p');
      title.className = 'tx-modal-title';
      title.id = 'tx-modal-title';
      title.textContent = titleText;
      head.appendChild(title);
      if (descText) {
        var desc = doc.createElement('p');
        desc.className = 'tx-modal-desc';
        desc.textContent = descText;
        head.appendChild(desc);
      }
      dialog.appendChild(head);

      var body = doc.createElement('div');
      body.className = 'tx-modal-body';
      dialog.appendChild(body);
      return dialog;
    }

    function showModal(dialog, kind) {
      cancelGuide();
      clear(zones.modal);
      var scrim = doc.createElement('div');
      scrim.className = 'tx-modal-scrim';
      zones.modal.appendChild(scrim);
      zones.modal.appendChild(dialog);
      zones.modal.classList.add('is-open');
      modalState.open = true;
      modalState.kind = kind;
      modalState.lastFocus = doc.activeElement;
    }

    function closeModal() {
      if (!modalState.open) return;
      clear(zones.modal);
      zones.modal.classList.remove('is-open');
      modalState.open = false;
      modalState.kind = null;
      if (zones.flow.classList.contains('is-visible')) zones.flow.focus();
      else if (navReset && !navReset.disabled) navReset.focus();
    }

    function onModalKeydown(event) {
      if (!modalState.open) return;
      if (event.key === 'Escape' || event.key === 'Esc') {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key !== 'Tab') return;
      var dialog = zones.modal.querySelector('.tx-modal');
      if (!dialog) return;
      var focusable = dialog.querySelectorAll('button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (focusable.length === 0) return;
      var first = focusable[0];
      var last = focusable[focusable.length - 1];
      if (event.shiftKey && doc.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && doc.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    /* ---------- 目标与引导 ---------- */

    function setTargets(list) {
      targets = list || [];
      applyTargets();
    }

    function applyTargets() {
      var nodes = zones.stage.querySelectorAll('[data-target]');
      for (var i = 0; i < nodes.length; i++) {
        var id = nodes[i].getAttribute('data-target');
        var hit = false;
        for (var j = 0; j < targets.length; j++) {
          if (targets[j].id === id) hit = true;
        }
        if (hit) nodes[i].classList.add('is-target');
        else nodes[i].classList.remove('is-target');
      }
    }

    /* ---------- 小手引导：空闲 5 秒出现，同目标只完整演示 1 次 ---------- */

    var GUIDE_IDLE = 5000;
    var GUIDE_TAP = 650;
    var GUIDE_STATIC = 1500;
    var guideState = { target: null, timer: null, hideTimer: null, playing: null, played: {} };

    function guide(type, target) {
      var guided = zones.stage.querySelectorAll('.is-guided');
      for (var i = 0; i < guided.length; i++) guided[i].classList.remove('is-guided');
      guideState.target = target || null;
      cancelGuide();
      if (target) {
        var node = zones.stage.querySelector('[data-target="' + target + '"]');
        if (node) node.classList.add('is-guided');
      }
      armGuide();
      TX.log('info', 'RUNTIME_GUIDE', { type: type, target: target });
    }

    function armGuide() {
      clearGuideTimer();
      var target = guideState.target;
      if (!target || guideState.played[target]) return;
      guideState.timer = root.setTimeout(function () {
        guideState.timer = null;
        playGuide(target);
      }, GUIDE_IDLE);
    }

    function clearGuideTimer() {
      if (guideState.timer) {
        root.clearTimeout(guideState.timer);
        guideState.timer = null;
      }
    }

    function playGuide(target) {
      var hand = zones.hand;
      if (!hand) return;
      var node = zones.stage.querySelector('[data-target="' + target + '"]');
      if (!node) return;
      var rect = node.getBoundingClientRect();
      var appRect = zones.app.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      hand.style.left = (rect.left - appRect.left + rect.width / 2) + 'px';
      hand.style.top = (rect.top - appRect.top + rect.height / 2) + 'px';
      hand.classList.add('is-visible');
      guideState.playing = target;
      if (ctx.prefersReducedMotion) {
        guideState.hideTimer = root.setTimeout(finishGuide, GUIDE_STATIC);
        return;
      }
      hand.classList.add('is-playing');
      hand.addEventListener('animationend', onGuideEnd);
    }

    function onGuideEnd() {
      finishGuide();
    }

    function finishGuide() {
      var target = guideState.playing;
      hideGuide();
      if (target) guideState.played[target] = true;
    }

    /** 只隐藏，不计入已演示（用户操作打断后可再次空闲重播） */
    function hideGuide() {
      if (guideState.hideTimer) {
        root.clearTimeout(guideState.hideTimer);
        guideState.hideTimer = null;
      }
      var hand = zones.hand;
      if (hand) {
        hand.removeEventListener('animationend', onGuideEnd);
        hand.classList.remove('is-playing');
        hand.classList.remove('is-visible');
      }
      guideState.playing = null;
    }

    function cancelGuide() {
      clearGuideTimer();
      hideGuide();
    }

    function onGuideActivity() {
      if (!guideState.target && !guideState.playing) return;
      cancelGuide();
      armGuide();
    }

    function onGuideCancel() {
      cancelGuide();
    }

    function onLayout(fn) {
      if (typeof fn !== 'function') return;
      layoutHandlers.push(fn);
      fn();
      root.addEventListener('resize', fn);
    }

    function notifyLayout() {
      for (var i = 0; i < layoutHandlers.length; i++) layoutHandlers[i]();
    }

    function destroy() {
      if (layoutFrame) {
        root.cancelAnimationFrame(layoutFrame);
        layoutFrame = null;
      }
      for (var i = 0; i < layoutHandlers.length; i++) {
        root.removeEventListener('resize', layoutHandlers[i]);
      }
      layoutHandlers = [];
      doc.removeEventListener('keydown', onModalKeydown, true);
      doc.removeEventListener('mousedown', onGuideActivity, true);
      doc.removeEventListener('mousemove', onGuideActivity, true);
      doc.removeEventListener('touchstart', onGuideActivity, true);
      doc.removeEventListener('touchmove', onGuideActivity, true);
      doc.removeEventListener('keydown', onGuideActivity, true);
      doc.removeEventListener('wheel', onGuideActivity, true);
      root.removeEventListener('scroll', onGuideActivity, true);
      doc.removeEventListener('pagehide', onGuideCancel);
      cancelGuide();
      zones.toggle.removeEventListener('click', togglePanel);
      zones.flow.removeEventListener('click', onFlow);
      model.destroy(ctx);
      clear(zones.stage);
      dismissToast();
    }

    return {
      start: start,
      advance: advance,
      complete: complete,
      reset: reset,
      destroy: destroy,
      ctx: ctx,
      isMultiStep: function () { return multiStep; },
      getTargets: function () { return targets; }
    };
  };

  /* ---------------- 工具 ---------------- */

  function button(label, className, onClick) {
    var node = doc.createElement('button');
    node.setAttribute('type', 'button');
    node.className = className;
    node.textContent = label;
    node.addEventListener('click', onClick);
    return node;
  }

  function copyMap(source) {
    var target = {};
    for (var key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) target[key] = source[key];
    }
    return target;
  }

  function setClass(node, name, on) {
    if (on) node.classList.add(name);
    else node.classList.remove(name);
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }
})(typeof window !== 'undefined' ? window : this);
