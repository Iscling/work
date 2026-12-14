(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  var EXPANDED_PANEL_WIDTH = 266;
  var COLLAPSED_PANEL_WIDTH = 32;
  var PANEL_ANIM_MS = 320;

  var CHECK_SVG = '<svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">' +
    '<path d="M1.5 4.2L3.1 5.8L6.5 2.4" stroke="#FFFFFF" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var CHOICE_CHECK_SVG = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.4"/>' +
    '<path d="M4.2 7.2L6.1 9.1L9.8 5.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var CHOICE_WRONG_SVG = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.4"/>' +
    '<path d="M4.8 4.8L9.2 9.2M9.2 4.8L4.8 9.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
    '</svg>';

  function formatTrialField(val) {
    if (val === undefined || val === null) return '';
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      return String(val);
    }
    if (Array.isArray(val)) {
      var arrParts = [];
      for (var i = 0; i < val.length; i++) {
        arrParts.push(formatTrialField(val[i]));
      }
      return arrParts.join(' / ');
    }
    if (typeof val === 'object') {
      var keys = Object.keys(val);
      var objParts = [];
      for (var k = 0; k < keys.length; k++) {
        objParts.push(keys[k] + '：' + formatTrialField(val[keys[k]]));
      }
      return objParts.join('，');
    }
    return String(val);
  }

  function cloneTrialEntry(entry) {
    var copy = Object.assign({}, entry);
    if (entry && entry.values && typeof entry.values === 'object') {
      copy.values = Array.isArray(entry.values)
        ? entry.values.slice()
        : Object.assign({}, entry.values);
    }
    return copy;
  }

  function $(id) {
    return document.getElementById(id);
  }

  function removeEl(el) {
    if (el && el.parentNode) {
      el.parentNode.removeChild(el);
    }
  }

  function clearEl(el) {
    while (el && el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }

  function cloneTaskData(t) {
    return {
      id: t.id,
      title: t.title,
      headerDesc: t.headerDesc || '',
      description: t.description || '',
      substeps: Array.isArray(t.substeps) ? t.substeps.map(function (s) {
        return { id: s.id, title: s.title, shortDesc: s.shortDesc || '' };
      }) : null,
      infoBlock: t.infoBlock ? JSON.parse(JSON.stringify(t.infoBlock)) : null,
      tableBlock: t.tableBlock ? JSON.parse(JSON.stringify(t.tableBlock)) : null,
      interaction: t.interaction ? JSON.parse(JSON.stringify(t.interaction)) : null
    };
  }

  // cubic-bezier(0.22, 1, 0.36, 1) 近似缓动（Cr53 零依赖纯数学实现）
  function easeOutCubicPanel(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    var inv = 1 - t;
    return 1 - inv * inv * inv;
  }

  function mount(manifest) {
    var contentNode = $('tx-content-data');
    var embedded = contentNode ? JSON.parse(contentNode.textContent) : null;
    var assetsNode = $('tx-assets-data');
    var embeddedAssets = assetsNode ? JSON.parse(assetsNode.textContent) : {};
    var cfg = manifest || {};
    var meta = cfg.meta || (embedded && embedded.meta) || {};
    var rawTasks = cfg.tasks || (embedded && embedded.tasks) || [];
    var defaultSummary = cfg.summary || (embedded && embedded.summary) || {};
    var stageHooks = cfg.stage || {};

    var resetMode = cfg.resetMode || meta.resetMode;
    if (resetMode !== 'experiment' && resetMode !== 'step' && resetMode !== 'none') {
      throw new Error('ExperimentShell: 必须明确提供合法的 resetMode ("experiment" | "step" | "none")，严禁省略或默认');
    }

    document.documentElement.setAttribute('data-reset-mode', resetMode);

    // 多步骤模式硬门禁：仅当每一个任务都包含 >= 2 个内部步骤时启用
    var isMultiStep = rawTasks.length > 0 && rawTasks.every(function (t) {
      return Array.isArray(t.substeps) && t.substeps.length >= 2;
    });

    var appShell = $('appShell');
    var navTitle = $('navTitle');
    var btnBack = $('btnBack');
    var btnResetExp = $('btnResetExp');
    var btnResetStep = $('btnResetStep');
    var mainLayout = $('mainLayout');
    var taskPanel = $('taskPanel');
    var taskProgressLabel = $('taskProgressLabel');
    var taskHeaderTitle = $('taskHeaderTitle');
    var taskHeaderDesc = $('taskHeaderDesc');
    var taskList = $('taskList');
    var btnCollapse = $('btnCollapse');
    var stageCard = $('stageCard');
    var stageTopBar = $('stageTopBar');
    var contextChip = $('contextChip');
    var contextBadge = $('contextBadge');
    var contextText = $('contextText');
    var topSwitches = $('topSwitches');
    var safeStage = $('safeStage');
    var stageMount = $('stageMount');
    var observerLabelsEl = $('observerLabels');
    var guideHandEl = $('guideHand');
    var stageBottomBar = $('stageBottomBar');
    var centerControls = $('centerControls');
    var toastEl = $('toast');
    var btnFlow = $('btnFlow');
    var btnFlowText = $('btnFlowText');
    var btnFlowArrow = $('btnFlowArrow');
    var resetModal = $('resetModal');
    var btnCancelReset = $('btnCancelReset');
    var btnConfirmReset = $('btnConfirmReset');
    var summaryModal = $('summaryModal');
    var summaryModalTitle = $('summaryModalTitle');
    var summaryLayout = $('summaryLayout');
    var summaryVisual = $('summaryVisual');
    var summaryTeacherImg = $('summaryTeacherImg');
    var summaryCore = $('summaryCore');
    var summaryCards = $('summaryCards');
    var summaryReport = $('summaryReport');
    var summaryCardEl = summaryModal ? summaryModal.querySelector('.summary-card') : null;
    var btnSummaryRestart = $('btnSummaryRestart');
    var btnSummaryClose = $('btnSummaryClose');

    // 设置标题与返回按钮显隐
    var expTitle = cfg.title || meta.title || '任务式互动实验';
    document.title = expTitle;
    navTitle.textContent = expTitle;
    navTitle.setAttribute('title', expTitle);
    if (meta.showBackButton === false) {
      btnBack.classList.add('is-hidden');
    }

    // 多步骤模式属性严格隔离
    if (isMultiStep) {
      taskPanel.setAttribute('data-task-hierarchy', 'multi-step');
    } else {
      taskPanel.removeAttribute('data-task-hierarchy');
    }

    // 三种 resetMode 严格互斥（直接从 DOM 移除非当前模式入口，杜绝隐藏入口）
    if (resetMode === 'experiment') {
      btnResetExp.classList.remove('is-hidden');
      removeEl(btnResetStep);
      btnResetStep = null;
    } else if (resetMode === 'step') {
      removeEl(btnResetExp);
      removeEl(resetModal);
      btnResetExp = null;
      resetModal = null;
      btnResetStep.classList.remove('is-hidden');
    } else {
      removeEl(btnResetExp);
      removeEl(resetModal);
      removeEl(btnResetStep);
      removeEl(btnSummaryRestart);
      btnResetExp = null;
      resetModal = null;
      btnResetStep = null;
      btnSummaryRestart = null;
    }

    // 减少动态效果双轨探测
    var forcedReducedMotion = null;
    function isReducedMotion() {
      if (forcedReducedMotion !== null) return forcedReducedMotion;
      if (document.documentElement.getAttribute('data-reduced-motion') === 'true') return true;
      if (typeof global.matchMedia === 'function') {
        try {
          if (global.matchMedia('(prefers-reduced-motion: reduce)').matches) return true;
        } catch (e) {}
      }
      return false;
    }

    function syncReducedMotionClass() {
      if (isReducedMotion()) {
        document.documentElement.classList.add('is-reduced-motion');
      } else {
        document.documentElement.classList.remove('is-reduced-motion');
      }
    }
    syncReducedMotionClass();

    // 平板去网页感事件拦截 & 键盘聚焦态
    document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    document.addEventListener('dragstart', function (e) { e.preventDefault(); });
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); });
    document.addEventListener('keydown', function (e) {
      if ((e.key === 'Tab') || (e.keyCode === 9)) {
        document.body.classList.add('using-keyboard');
      }
    }, true);
    document.addEventListener('mousedown', function () {
      document.body.classList.remove('using-keyboard');
    }, true);
    document.addEventListener('touchstart', function () {
      document.body.classList.remove('using-keyboard');
    }, true);

    // 内部状态
    var tasks = rawTasks.map(cloneTaskData);
    var currentTaskIdx = 0;
    var taskDone = [];
    var substepDone = [];
    var allCompleted = false;
    var expDirty = false;
    var stepDirty = false;
    var flowState = { visible: false, mode: 'next', disabled: false };
    var currentPanelWidth = EXPANDED_PANEL_WIDTH;
    var isCollapsed = false;
    var panelAnimRaf = 0;
    var isPanelAnimating = false;
    var panelAnimProgress = 1;
    var userPinnedExpanded = false;
    var stageMounted = false;
    var observerSpecs = {};
    var modalStack = [];
    var trialRecords = [];
    var predictionState = null;
    var activeSummaryMode = (defaultSummary && defaultSummary.mode) || 'cards';

    function initProgressArrays() {
      tasks = rawTasks.map(cloneTaskData);
      currentTaskIdx = 0;
      taskDone = [];
      substepDone = [];
      for (var i = 0; i < tasks.length; i++) {
        taskDone.push(false);
        if (isMultiStep) {
          var subArr = [];
          for (var j = 0; j < tasks[i].substeps.length; j++) {
            subArr.push(false);
          }
          substepDone.push(subArr);
        } else {
          substepDone.push([]);
        }
      }
      allCompleted = false;
      expDirty = false;
      stepDirty = false;
      flowState = { visible: false, mode: 'next', disabled: false };
    }
    initProgressArrays();

    function isModalOpen() {
      return modalStack.length > 0;
    }

    function getActiveSubstepIndex(taskIdx) {
      if (!isMultiStep) return -1;
      var arr = substepDone[taskIdx] || [];
      for (var j = 0; j < arr.length; j++) {
        if (!arr[j]) return j;
      }
      return arr.length - 1;
    }

    function isTaskComplete(idx) {
      if (isMultiStep) {
        var arr = substepDone[idx] || [];
        for (var j = 0; j < arr.length; j++) {
          if (!arr[j]) return false;
        }
        return arr.length > 0;
      }
      return !!taskDone[idx];
    }

    function getViewport() {
      var cardRect = stageCard.getBoundingClientRect();
      var safeRectDom = safeStage.getBoundingClientRect();
      return {
        contentWidth: Math.round(cardRect.width),
        contentHeight: Math.round(cardRect.height),
        safeRect: {
          x: Math.round(safeRectDom.left - cardRect.left),
          y: Math.round(safeRectDom.top - cardRect.top),
          width: Math.round(safeRectDom.width),
          height: Math.round(safeRectDom.height)
        },
        isPanelCollapsed: isCollapsed,
        isAnimating: isPanelAnimating,
        animProgress: panelAnimProgress
      };
    }

    // 同步底部信息区（只对当前可见控件做避让，绝不为隐藏控件占位）
    function updateFooter() {
      var barW = stageBottomBar.clientWidth || stageCard.clientWidth || 660;
      toastManager.updateMaxWidth(barW);

      var margin = 24;
      var rightMargin = 32;
      var gap = 12;

      var flowVisible = !btnFlow.classList.contains('is-hidden');
      var flowRect = flowVisible ? btnFlow.getBoundingClientRect() : { width: 0, height: 0 };
      var groupVisible = centerControls.children.length > 0;
      var groupRect = groupVisible ? centerControls.getBoundingClientRect() : { width: 0, height: 0 };
      var toastVisible = !toastEl.classList.contains('is-hidden');
      var toastRect = toastVisible ? toastEl.getBoundingClientRect() : { width: 0, height: 0 };

      var groupBottom = margin;
      var toastBottom = margin;
      var height = margin;
      var leftOfFlow = barW - rightMargin - flowRect.width;

      function collidesFlow(w) {
        return flowVisible && w > 0 && ((barW + w) / 2 + 8) >= leftOfFlow;
      }

      if (flowVisible) {
        height = Math.max(height, rightMargin + flowRect.height + 6);
      }

      if (groupVisible) {
        if (collidesFlow(groupRect.width)) {
          groupBottom = rightMargin + flowRect.height + 6 + gap;
        }
        height = Math.max(height, groupBottom + groupRect.height + 8);
      }

      if (toastVisible) {
        if (collidesFlow(toastRect.width)) {
          toastBottom = Math.max(toastBottom, rightMargin + flowRect.height + 6 + gap);
        }
        if (groupVisible) {
          toastBottom = Math.max(toastBottom, groupBottom + groupRect.height + gap);
        }
        height = Math.max(height, toastBottom + toastRect.height + 8);
      }

      centerControls.style.bottom = groupBottom + 'px';
      toastEl.style.bottom = toastBottom + 'px';
      stageBottomBar.style.height = Math.ceil(height) + 'px';
    }

    var toastManager = TX.createToastManager(toastEl, updateFooter);
    var guideManager = TX.createGuideManager({
      handEl: guideHandEl,
      isReducedMotion: isReducedMotion,
      isBlocked: function () {
        return isModalOpen() || allCompleted || isPanelAnimating || (dragManager && !!dragManager.getState().draggingId);
      }
    });

    var dragManager = TX.createDragManager({
      stageEl: safeStage,
      isReducedMotion: isReducedMotion,
      isModalOpen: isModalOpen,
      onUserActivity: function () {
        guideManager.notifyActivity();
      },
      onDropAccepted: function (dragId, targetId) {
        guideManager.notifyActivity();
        if (typeof stageHooks.onDropAccepted === 'function') {
          stageHooks.onDropAccepted(dragId, targetId);
        }
      },
      onDropRejected: function (dragId, targetId) {
        guideManager.notifyActivity();
        if (typeof stageHooks.onDropRejected === 'function') {
          stageHooks.onDropRejected(dragId, targetId);
        }
      }
    });

    // 全局交互监听 → 重置小手空闲 5 秒计时
    var activityEvents = ['mousedown', 'mousemove', 'touchstart', 'keydown', 'wheel', 'scroll', 'input'];
    for (var ae = 0; ae < activityEvents.length; ae++) {
      global.addEventListener(activityEvents[ae], function () {
        guideManager.notifyActivity();
      }, true);
    }
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        guideManager.cancel();
      } else {
        guideManager.notifyActivity();
      }
    });

    // 非器材观察对象标签渲染（不随对象旋转或缩放，间距钳制在规范范围）
    function renderObserverLabels() {
      var safeRect = safeStage.getBoundingClientRect();
      var keys = Object.keys(observerSpecs);
      clearEl(observerLabelsEl);
      for (var i = 0; i < keys.length; i++) {
        var id = keys[i];
        var spec = observerSpecs[id];
        if (!spec || !spec.text || typeof spec.getObjectVisibleRect !== 'function') continue;
        var objRect = spec.getObjectVisibleRect();
        if (!objRect) continue;

        var label = document.createElement('div');
        label.className = 'observer-label kind-' + (spec.kind === 'note' ? 'note' : 'name');
        label.setAttribute('data-observer-id', id);
        label.textContent = spec.text;
        observerLabelsEl.appendChild(label);

        var maxOff = spec.kind === 'note' ? 16 : 12;
        var off = typeof spec.offsetPx === 'number' ? spec.offsetPx : 10;
        if (off < 8) off = 8;
        if (off > maxOff) off = maxOff;

        var cx = ((objRect.left + objRect.right) / 2) - safeRect.left;
        var placement = spec.placement || 'bottom';
        var topPos;
        if (placement === 'top') {
          topPos = (objRect.top - safeRect.top) - off - label.offsetHeight;
        } else {
          topPos = (objRect.bottom - safeRect.top) + off;
        }
        var halfW = label.offsetWidth / 2;
        if (cx - halfW < 8) cx = halfW + 8;
        if (cx + halfW > safeRect.width - 8) cx = safeRect.width - halfW - 8;
        if (topPos < 4) topPos = 4;
        if (topPos + label.offsetHeight > safeRect.height - 4) {
          topPos = safeRect.height - label.offsetHeight - 4;
        }

        label.style.left = Math.round(cx) + 'px';
        label.style.top = Math.round(topPos) + 'px';
      }
    }

    // 渲染重置按钮状态
    function syncResetControls() {
      if (resetMode === 'experiment' && btnResetExp) {
        btnResetExp.disabled = !expDirty;
      } else if (resetMode === 'step' && btnResetStep) {
        if (stepDirty && !allCompleted) {
          btnResetStep.classList.remove('is-invisible');
        } else {
          btnResetStep.classList.add('is-invisible');
        }
      }
    }

    // 渲染左侧任务面板（三态卡片 + 5 种合法内嵌组合）
    function buildInfoBlockEl(infoBlock) {
      var box = document.createElement('div');
      box.className = 'task-info-block task-card-section';

      if (infoBlock.title) {
        var h = document.createElement('div');
        h.className = 'task-info-title';
        h.textContent = infoBlock.title;
        box.appendChild(h);
      }

      var ul = document.createElement('ul');
      ul.className = 'task-info-list';
      var items = infoBlock.items || [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var li = document.createElement('li');
        if (infoBlock.mode === 'kv' && it.label) {
          li.className = 'task-info-row is-kv';
          var lbl = document.createElement('span');
          lbl.className = 'task-info-label';
          var rawLbl = String(it.label);
          lbl.textContent = (rawLbl.charAt(rawLbl.length - 1) === '：' || rawLbl.charAt(rawLbl.length - 1) === ':')
            ? rawLbl
            : (rawLbl + '：');
          var val = document.createElement('span');
          val.className = 'task-info-val' + (it.tone ? ' tone-' + it.tone : '');
          val.textContent = it.value;
          li.appendChild(lbl);
          li.appendChild(val);
        } else {
          li.className = 'task-info-row';
          li.textContent = (it.label ? it.label + '：' : '') + it.value;
        }
        ul.appendChild(li);
      }
      box.appendChild(ul);
      return box;
    }

    function buildTableBlockEl(tableBlock) {
      var box = document.createElement('div');
      box.className = 'task-table-block task-card-section';

      if (tableBlock.title) {
        var h = document.createElement('div');
        h.className = 'task-table-title';
        h.textContent = tableBlock.title;
        box.appendChild(h);
      }

      var table = document.createElement('table');
      table.className = 'task-table';

      var thead = document.createElement('thead');
      var trHead = document.createElement('tr');
      var cols = tableBlock.columns || [];
      for (var c = 0; c < cols.length; c++) {
        var th = document.createElement('th');
        th.textContent = cols[c].label;
        if (cols[c].align) th.className = 'align-' + cols[c].align;
        trHead.appendChild(th);
      }
      thead.appendChild(trHead);
      table.appendChild(thead);

      var tbody = document.createElement('tbody');
      var rows = tableBlock.rows || [];
      for (var r = 0; r < rows.length; r++) {
        var tr = document.createElement('tr');
        for (var k = 0; k < cols.length; k++) {
          var td = document.createElement('td');
          var cellVal = rows[r][cols[k].key];
          td.textContent = cellVal === undefined || cellVal === null ? '' : String(cellVal);
          if (cols[k].align) td.className = 'align-' + cols[k].align;
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      box.appendChild(table);
      return box;
    }

    function buildSubstepsEl(taskIdx) {
      var task = tasks[taskIdx];
      var ol = document.createElement('ol');
      ol.className = 'substep-list task-card-section';
      var activeSubIdx = getActiveSubstepIndex(taskIdx);

      for (var j = 0; j < task.substeps.length; j++) {
        var sub = task.substeps[j];
        var done = !!substepDone[taskIdx][j];
        var active = !done && j === activeSubIdx;
        var cls = done ? 'is-done' : (active ? 'is-active' : 'is-pending');
        var stateLabel = done ? '已完成' : (active ? '进行中' : '未开始');

        var li = document.createElement('li');
        li.className = 'substep-item ' + cls;
        if (active) li.setAttribute('aria-current', 'step');

        var node = document.createElement('span');
        node.className = 'substep-node';
        node.setAttribute('aria-hidden', 'true');
        if (done) node.innerHTML = CHECK_SVG;

        var text = document.createElement('span');
        text.className = 'substep-text';
        text.textContent = sub.title;

        var sr = document.createElement('span');
        sr.className = 'sr-only';
        sr.textContent = '（' + stateLabel + '）';

        li.appendChild(node);
        li.appendChild(text);
        li.appendChild(sr);
        ol.appendChild(li);
      }
      return ol;
    }

    function renderContextChip() {
      var task = tasks[currentTaskIdx];
      if (!task) return;

      if (isCollapsed) {
        contextChip.className = 'context-chip is-collapsed-detail';
        if (isMultiStep) {
          var subIdx = getActiveSubstepIndex(currentTaskIdx);
          var sub = task.substeps[subIdx];
          contextBadge.textContent = '步骤 ' + (subIdx + 1) + '/' + task.substeps.length;
          contextText.textContent = allCompleted
            ? '全部任务已完成'
            : (sub.title + (sub.shortDesc ? ' · ' + sub.shortDesc : ''));
        } else {
          contextBadge.textContent = '步骤 ' + (currentTaskIdx + 1) + '/' + tasks.length;
          contextText.textContent = allCompleted ? '全部步骤已完成' : task.title;
        }
      } else {
        contextChip.className = 'context-chip';
        if (isMultiStep) {
          contextBadge.textContent = '任务 ' + (currentTaskIdx + 1) + ' ·';
          contextText.textContent = task.title;
        } else {
          contextBadge.textContent = '';
          contextText.textContent = '';
        }
      }
    }

    function renderFlowButton() {
      if (allCompleted) {
        btnFlow.classList.remove('is-hidden');
        btnFlow.disabled = false;
        btnFlowText.textContent = '查看总结';
        btnFlowArrow.classList.add('is-hidden');
        updateFooter();
        return;
      }
      if (!flowState.visible) {
        btnFlow.classList.add('is-hidden');
        updateFooter();
        return;
      }
      btnFlow.classList.remove('is-hidden');
      btnFlow.disabled = !!flowState.disabled;
      var isLast = currentTaskIdx === tasks.length - 1;
      var mode = flowState.mode || (isLast ? 'finish' : 'next');
      btnFlowText.textContent = mode === 'finish' ? '完成' : '下一步';
      if (mode === 'finish') {
        btnFlowArrow.classList.add('is-hidden');
      } else {
        btnFlowArrow.classList.remove('is-hidden');
      }
      updateFooter();
    }

    function scrollActiveCardIntoView() {
      var activeCard = taskList.querySelector('.task-card.is-current');
      if (!activeCard) return;
      var cardTop = activeCard.offsetTop;
      var cardBottom = cardTop + activeCard.offsetHeight;
      var viewTop = taskList.scrollTop;
      var viewBottom = viewTop + taskList.clientHeight;
      if (cardTop < viewTop) {
        taskList.scrollTop = cardTop;
      } else if (cardBottom > viewBottom) {
        taskList.scrollTop = Math.max(0, cardBottom - taskList.clientHeight);
      }
    }

    function renderTaskPanel() {
      var cur = tasks[currentTaskIdx];
      if (!cur) return;

      if (isMultiStep) {
        // 多步骤模式：严格对齐 Figma 左侧顶部结构（无状态胶囊，单行呈现“任务 N / M：任务名称”）
        var multiTitle = allCompleted ? '全部任务已完成' : cur.title;
        taskProgressLabel.textContent = '任务 ' + (currentTaskIdx + 1) + ' / ' + tasks.length;
        if (taskHeaderTitle) {
          taskHeaderTitle.textContent = multiTitle;
          taskHeaderTitle.setAttribute('title', multiTitle);
          taskHeaderTitle.classList.remove('is-hidden');
        }
      } else {
        // 单层模式：严格对齐 Figma 骨架“步骤1/7：准备与标记”同行展示（无状态胶囊）
        var singleTitle = allCompleted ? '已完成' : cur.title;
        taskProgressLabel.textContent = '步骤' + (allCompleted ? tasks.length : (currentTaskIdx + 1)) + '/' + tasks.length;
        if (taskHeaderTitle) {
          taskHeaderTitle.textContent = singleTitle;
          taskHeaderTitle.setAttribute('title', singleTitle);
          taskHeaderTitle.classList.remove('is-hidden');
        }
      }
      taskHeaderDesc.textContent = cur.headerDesc || meta.subtitle || cur.description || '';

      clearEl(taskList);
      for (var i = 0; i < tasks.length; i++) {
        var t = tasks[i];
        var completed = allCompleted || (i < currentTaskIdx) || (i === currentTaskIdx && allCompleted);
        var active = !allCompleted && i === currentTaskIdx;
        var stateCls = active ? 'is-current' : (completed ? 'is-complete' : 'is-idle');
        var tagCls = active ? 'progress' : (completed ? 'complete' : 'idle');
        var tagText = active ? '进行中' : (completed ? '已完成' : '未开始');

        var card = document.createElement('div');
        card.className = 'task-card ' + stateCls;
        card.setAttribute('role', 'listitem');
        card.setAttribute('data-task-id', t.id);
        card.setAttribute('data-task-state', active ? 'current' : (completed ? 'complete' : 'idle'));

        var head = document.createElement('div');
        head.className = 'task-card-head';

        var idxEl = document.createElement('span');
        idxEl.className = 'task-index';
        idxEl.textContent = String(i + 1);

        var titleEl = document.createElement('span');
        titleEl.className = 'task-card-title';
        titleEl.textContent = t.title;

        var tagEl = document.createElement('span');
        tagEl.className = 'state-tag ' + tagCls;
        tagEl.textContent = tagText;

        head.appendChild(idxEl);
        head.appendChild(titleEl);
        head.appendChild(tagEl);
        card.appendChild(head);

        if (active) {
          var body = document.createElement('div');
          body.className = 'task-card-body';

          if (t.description) {
            var p = document.createElement('p');
            p.className = 'task-card-desc task-card-section';
            p.textContent = t.description;
            body.appendChild(p);
          }
          if (t.infoBlock) {
            body.appendChild(buildInfoBlockEl(t.infoBlock));
          }
          if (isMultiStep) {
            body.appendChild(buildSubstepsEl(i));
          }
          if (t.tableBlock) {
            body.appendChild(buildTableBlockEl(t.tableBlock));
          }
          card.appendChild(body);
        }

        taskList.appendChild(card);
      }

      syncResetControls();
      renderContextChip();
      renderFlowButton();
      scrollActiveCardIntoView();
    }

    // === 面板宽度与 320ms 连续联动重排（零 ResizeObserver，零动画结束跳位） ===
    function applyPanelWidth(w) {
      currentPanelWidth = w;
      taskPanel.style.width = Math.round(w) + 'px';
      var layoutStyle = global.getComputedStyle(mainLayout);
      var padLeft = parseFloat(layoutStyle.paddingLeft) || 12;
      btnCollapse.style.left = Math.round(padLeft + w + 5 - 22) + 'px';
      updateFooter();
      renderObserverLabels();
      if (stageMounted && typeof stageHooks.onViewportResize === 'function') {
        stageHooks.onViewportResize(getViewport());
      }
    }

    function setPanelCollapsed(targetCollapsed, instant) {
      if (targetCollapsed === isCollapsed && !isPanelAnimating) {
        applyPanelWidth(targetCollapsed ? COLLAPSED_PANEL_WIDTH : EXPANDED_PANEL_WIDTH);
        return;
      }
      TX.clock.cancelAnimationFrame(panelAnimRaf);
      panelAnimRaf = 0;
      dragManager.cancelActiveDrag();
      guideManager.cancel();

      isCollapsed = targetCollapsed;
      if (isCollapsed) {
        mainLayout.classList.add('is-collapsed');
      } else {
        mainLayout.classList.remove('is-collapsed');
      }
      btnCollapse.setAttribute('aria-expanded', String(!isCollapsed));
      btnCollapse.setAttribute('aria-label', isCollapsed ? '展开任务板块' : '收起任务板块');
      renderContextChip();

      var fromW = currentPanelWidth;
      var toW = isCollapsed ? COLLAPSED_PANEL_WIDTH : EXPANDED_PANEL_WIDTH;

      if (instant || isReducedMotion() || Math.abs(toW - fromW) < 1) {
        isPanelAnimating = false;
        panelAnimProgress = 1;
        applyPanelWidth(toW);
        guideManager.notifyActivity();
        return;
      }

      isPanelAnimating = true;
      panelAnimProgress = 0;
      var start = TX.clock.now();

      function tick(now) {
        var rawT = (now - start) / PANEL_ANIM_MS;
        if (rawT >= 1) {
          isPanelAnimating = false;
          panelAnimProgress = 1;
          panelAnimRaf = 0;
          applyPanelWidth(toW);
          guideManager.notifyActivity();
          return;
        }
        panelAnimProgress = easeOutCubicPanel(rawT);
        var curW = fromW + (toW - fromW) * panelAnimProgress;
        applyPanelWidth(curW);
        panelAnimRaf = TX.clock.requestAnimationFrame(tick);
      }
      panelAnimRaf = TX.clock.requestAnimationFrame(tick);
    }

    btnCollapse.addEventListener('click', function () {
      if (isModalOpen()) return;
      userPinnedExpanded = isCollapsed; // 用户主动展开时记住意图
      setPanelCollapsed(!isCollapsed, false);
    });

    // === 弹窗管理（焦点陷阱 + Esc 关闭 + 精准焦点归位） ===
    function getFocusableButtons(container) {
      var nodes = container.querySelectorAll('button:not(:disabled)');
      var list = [];
      for (var i = 0; i < nodes.length; i++) {
        if (!nodes[i].classList.contains('is-hidden')) {
          list.push(nodes[i]);
        }
      }
      return list;
    }

    function openModal(modalEl, initialFocusEl, triggerEl) {
      if (!modalEl) return;
      for (var i = 0; i < modalStack.length; i++) {
        if (modalStack[i].el === modalEl) return;
      }
      dragManager.cancelActiveDrag();
      guideManager.cancel();
      var lastFocus = triggerEl || document.activeElement;
      modalStack.push({ el: modalEl, lastFocus: lastFocus });
      modalEl.style.zIndex = String(400 + modalStack.length * 10);
      appShell.setAttribute('aria-hidden', 'true');
      modalEl.classList.remove('is-hidden');
      if (initialFocusEl && typeof initialFocusEl.focus === 'function') {
        initialFocusEl.focus();
      }
    }

    function closeModal(modalEl) {
      if (!modalStack.length) return;
      var top = modalStack[modalStack.length - 1];
      if (modalEl && top.el !== modalEl) return;
      modalStack.pop();
      top.el.classList.add('is-hidden');
      top.el.style.zIndex = '';
      if (!modalStack.length) {
        appShell.removeAttribute('aria-hidden');
      }
      if (top.lastFocus && typeof top.lastFocus.focus === 'function' && document.body.contains(top.lastFocus)) {
        top.lastFocus.focus();
      }
      guideManager.notifyActivity();
    }

    function attachModalKeyTrap(modalEl) {
      if (!modalEl) return;
      modalEl.addEventListener('keydown', function (e) {
        var key = e.key || '';
        var code = e.keyCode || 0;
        if (key === 'Escape' || code === 27) {
          e.preventDefault();
          closeModal(modalEl);
          return;
        }
        if (key === 'Tab' || code === 9) {
          var btns = getFocusableButtons(modalEl);
          if (!btns.length) return;
          var first = btns[0];
          var last = btns[btns.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
      });
    }
    attachModalKeyTrap(resetModal);
    attachModalKeyTrap(summaryModal);

    // === 多轮对比试验数据表构造 ===
    function buildTrialsTableBlock(opts) {
      var cfgTbl = opts || {};
      var hasCustomCols = Array.isArray(cfgTbl.columns) && cfgTbl.columns.length > 0;
      var cols = [];
      if (hasCustomCols) {
        for (var ci = 0; ci < cfgTbl.columns.length; ci++) {
          var colDef = cfgTbl.columns[ci];
          cols.push(typeof colDef === 'string' ? { key: colDef, label: colDef } : Object.assign({}, colDef));
        }
      } else {
        cols = [
          { key: 'round', label: '轮次' },
          { key: 'conditions', label: '实验条件' },
          { key: 'result', label: '观察结果' }
        ];
      }

      var rows = [];
      for (var i = 0; i < trialRecords.length; i++) {
        var rec = trialRecords[i];
        if (typeof cfgTbl.mapRow === 'function') {
          rows.push(cfgTbl.mapRow(cloneTrialEntry(rec), i));
        } else if (hasCustomCols) {
          var rowObj = {};
          for (var c = 0; c < cols.length; c++) {
            var key = cols[c].key;
            var val;
            if (rec[key] !== undefined) {
              val = rec[key];
            } else if (rec.values && typeof rec.values === 'object' && rec.values[key] !== undefined) {
              val = rec.values[key];
            } else if (key === 'round') {
              val = rec.label || ('第' + rec.round + '次');
            } else if (key === 'result') {
              val = rec.observations !== undefined ? rec.observations : '';
            } else {
              val = '';
            }
            rowObj[key] = formatTrialField(val);
          }
          rows.push(rowObj);
        } else {
          rows.push({
            round: rec.label || ('第' + rec.round + '次'),
            conditions: formatTrialField(rec.conditions),
            result: formatTrialField(rec.result !== undefined ? rec.result : rec.observations)
          });
        }
      }

      return {
        title: cfgTbl.title !== undefined ? cfgTbl.title : '实验记录汇总',
        columns: cols,
        rows: rows
      };
    }

    // === 渲染完成总结弹窗（兼容 legacy cards 与教研四段式 report 双模式） ===
    function buildReportSection(labelText, extraCls) {
      var sec = document.createElement('div');
      sec.className = 'report-section' + (extraCls ? ' ' + extraCls : '');
      var lbl = document.createElement('div');
      lbl.className = 'report-label';
      lbl.textContent = labelText;
      sec.appendChild(lbl);
      return sec;
    }

    function appendReportContent(parent, val, ordered, addSubClass) {
      if (Array.isArray(val)) {
        var list = document.createElement(ordered ? 'ol' : 'ul');
        list.className = 'report-list' + (addSubClass ? ' report-sub-block' : '');
        for (var i = 0; i < val.length; i++) {
          if (val[i] === undefined || val[i] === null) continue;
          var txt = String(val[i]).trim();
          if (!txt) continue;
          var li = document.createElement('li');
          li.textContent = txt;
          list.appendChild(li);
        }
        if (list.children.length > 0) {
          parent.appendChild(list);
        }
        return;
      }
      if (val !== undefined && val !== null) {
        var str = String(val).trim();
        if (!str) return;
        var p = document.createElement('p');
        p.className = 'report-body' + (addSubClass ? ' report-sub-block' : '');
        p.textContent = str;
        parent.appendChild(p);
      }
    }

    function buildReportTableEl(tableBlock) {
      if (!tableBlock || !Array.isArray(tableBlock.columns) || !tableBlock.columns.length) {
        return null;
      }
      var wrap = document.createElement('div');
      wrap.className = 'report-table-wrap report-sub-block';

      if (tableBlock.title) {
        var titleEl = document.createElement('div');
        titleEl.className = 'report-table-title';
        titleEl.textContent = String(tableBlock.title);
        wrap.appendChild(titleEl);
      }

      var table = document.createElement('table');
      table.className = 'report-table';

      var cols = [];
      for (var c = 0; c < tableBlock.columns.length; c++) {
        var rawCol = tableBlock.columns[c];
        cols.push(typeof rawCol === 'string' ? { key: rawCol, label: rawCol } : rawCol);
      }

      var thead = document.createElement('thead');
      var trHead = document.createElement('tr');
      for (var ch = 0; ch < cols.length; ch++) {
        var th = document.createElement('th');
        th.textContent = cols[ch].label !== undefined ? String(cols[ch].label) : String(cols[ch].key || '');
        if (cols[ch].align) th.className = 'align-' + cols[ch].align;
        trHead.appendChild(th);
      }
      thead.appendChild(trHead);
      table.appendChild(thead);

      var tbody = document.createElement('tbody');
      var rows = Array.isArray(tableBlock.rows) ? tableBlock.rows : [];
      for (var r = 0; r < rows.length; r++) {
        var tr = document.createElement('tr');
        var rowData = rows[r];
        for (var k = 0; k < cols.length; k++) {
          var td = document.createElement('td');
          var cellVal = Array.isArray(rowData)
            ? rowData[k]
            : (rowData ? rowData[cols[k].key] : '');
          td.textContent = cellVal === undefined || cellVal === null ? '' : String(cellVal);
          if (cols[k].align) td.className = 'align-' + cols[k].align;
          tr.appendChild(td);
        }
        tbody.appendChild(tr);
      }
      table.appendChild(tbody);
      wrap.appendChild(table);
      return wrap;
    }

    function buildPredictCompareEl(data) {
      if (!predictionState) return null;
      var predText = predictionState.label !== undefined && predictionState.label !== ''
        ? String(predictionState.label)
        : (predictionState.value !== undefined && predictionState.value !== null
          ? String(predictionState.value)
          : String(predictionState.id || ''));
      if (!predText) return null;
      var row = document.createElement('div');
      row.className = 'report-predict-compare';
      var tag = document.createElement('span');
      tag.className = 'report-predict-tag';
      tag.textContent = '你的猜想：';
      var val = document.createElement('span');
      val.textContent = predText;
      row.appendChild(tag);
      row.appendChild(val);

      var cmpText = data && data.predictionCompareText ? String(data.predictionCompareText) : '';
      var isMatch = null;
      if (data && data.expectedPredictionId !== undefined && data.expectedPredictionId !== null) {
        isMatch = (predictionState.id === data.expectedPredictionId || predictionState.value === data.expectedPredictionId);
        if (!cmpText) {
          cmpText = isMatch ? '与实验观察结果一致' : '与实验观察结果存在差异，应以观察记录为据';
        }
      }
      if (cmpText) {
        var badge = document.createElement('span');
        badge.className = 'report-predict-badge ' + (isMatch === false ? 'is-diff' : 'is-match');
        badge.textContent = cmpText;
        row.appendChild(badge);
      }
      return row;
    }

    function renderSummaryModal(override) {
      var data = Object.assign({}, defaultSummary, override || {});
      var isReport = data.mode === 'report';
      activeSummaryMode = isReport ? 'report' : 'cards';

      var imgSpec = data.teacherImage;
      if (imgSpec && imgSpec.src) {
        summaryTeacherImg.src = imgSpec.src;
        summaryTeacherImg.alt = imgSpec.alt || '老师总结图';
        summaryVisual.classList.remove('is-hidden');
        summaryLayout.classList.add('has-teacher-img');
      } else {
        summaryTeacherImg.removeAttribute('src');
        summaryVisual.classList.add('is-hidden');
        summaryLayout.classList.remove('has-teacher-img');
      }

      if (isReport && summaryReport) {
        summaryModalTitle.textContent = data.title || '实验报告单';
        if (summaryCardEl) summaryCardEl.classList.add('is-report');
        summaryCore.classList.add('is-hidden');
        summaryCards.classList.add('is-hidden');
        summaryReport.classList.remove('is-hidden');
        clearEl(summaryReport);

        var predictCompareInserted = false;

        // 1. 实验名称
        var titleSec = buildReportSection('实验名称', 'is-title');
        var titleBody = document.createElement('div');
        titleBody.className = 'report-body';
        titleBody.textContent = data.experimentName || expTitle;
        titleSec.appendChild(titleBody);
        summaryReport.appendChild(titleSec);

        // 2. 实验目的（如有）与 实验现象（如有）
        if (data.purpose && (!Array.isArray(data.purpose) || data.purpose.length > 0)) {
          var purposeSec = buildReportSection('实验目的', '');
          appendReportContent(purposeSec, data.purpose, false, false);
          summaryReport.appendChild(purposeSec);
        }
        if (data.phenomenon && (!Array.isArray(data.phenomenon) || data.phenomenon.length > 0)) {
          var phenSec = buildReportSection('实验现象', '');
          appendReportContent(phenSec, data.phenomenon, false, false);
          if (data.showPredictionCompare && predictionState && !predictCompareInserted) {
            var cmpPhen = buildPredictCompareEl(data);
            if (cmpPhen) {
              phenSec.appendChild(cmpPhen);
              predictCompareInserted = true;
            }
          }
          summaryReport.appendChild(phenSec);
        }

        // 3. 实验过程与记录（过程文字/步骤列表 + 汇总记录表）
        var recordTableSpec = data.recordTable || null;
        if (!recordTableSpec && data.includeTrialTable && trialRecords.length > 0) {
          recordTableSpec = buildTrialsTableBlock(
            typeof data.includeTrialTable === 'object' ? data.includeTrialTable : {}
          );
        }
        var hasProcess = !!(data.process && (!Array.isArray(data.process) || data.process.length > 0));
        var hasTable = !!(recordTableSpec && Array.isArray(recordTableSpec.columns) && recordTableSpec.columns.length > 0);
        if (hasProcess || hasTable || (data.showPredictionCompare && predictionState && !predictCompareInserted)) {
          var procSec = buildReportSection('实验过程与记录', '');
          if (hasProcess) {
            appendReportContent(procSec, data.process, true, false);
          }
          if (hasTable) {
            var tblEl = buildReportTableEl(recordTableSpec);
            if (tblEl) procSec.appendChild(tblEl);
          }
          if (data.showPredictionCompare && predictionState && !predictCompareInserted) {
            var cmpProc = buildPredictCompareEl(data);
            if (cmpProc) {
              procSec.appendChild(cmpProc);
              predictCompareInserted = true;
            }
          }
          summaryReport.appendChild(procSec);
        }

        // 4. 实验结论（固定置于汇总记录下方）
        var conclusionVal = data.conclusion || data.coreConclusion || '';
        if (conclusionVal && (!Array.isArray(conclusionVal) || conclusionVal.length > 0)) {
          var conclSec = buildReportSection('实验结论', 'is-conclusion');
          appendReportContent(conclSec, conclusionVal, false, false);
          summaryReport.appendChild(conclSec);
        }

        // 5. 注意事项（如有）
        if (data.notes && (!Array.isArray(data.notes) || data.notes.length > 0)) {
          var notesSec = buildReportSection('注意事项', 'is-notes');
          appendReportContent(notesSec, data.notes, false, false);
          summaryReport.appendChild(notesSec);
        }
        return;
      }

      if (summaryCardEl) summaryCardEl.classList.remove('is-report');
      summaryCore.classList.remove('is-hidden');
      summaryCards.classList.remove('is-hidden');
      if (summaryReport) {
        summaryReport.classList.add('is-hidden');
        clearEl(summaryReport);
      }

      summaryModalTitle.textContent = data.title || '实验完成';
      summaryCore.textContent = data.coreConclusion || '';

      clearEl(summaryCards);
      var cards = data.conclusionCards || [];
      summaryCards.className = 'summary-cards' + (cards.length === 3 ? ' count-3' : '');
      for (var i = 0; i < cards.length; i++) {
        var item = document.createElement('div');
        item.className = 'summary-item';
        var h3 = document.createElement('h3');
        h3.className = 'summary-item-title';
        h3.textContent = cards[i].title || ('结论 ' + (i + 1));
        var body = document.createElement('p');
        body.className = 'summary-item-body';
        body.textContent = cards[i].content || '';
        item.appendChild(h3);
        item.appendChild(body);
        summaryCards.appendChild(item);
      }
    }

    // === 重置逻辑 ===
    function performFullReset() {
      dragManager.cancelActiveDrag();
      guideManager.cancel();
      toastManager.clear();
      while (modalStack.length) {
        closeModal(modalStack[modalStack.length - 1].el);
      }
      initProgressArrays();
      trialRecords = [];
      predictionState = null;
      activeSummaryMode = (defaultSummary && defaultSummary.mode) || 'cards';
      clearEl(topSwitches);
      clearEl(centerControls);
      observerSpecs = {};
      clearEl(observerLabelsEl);
      guideManager.resetHistory();
      userPinnedExpanded = false;
      setPanelCollapsed(false, true);
      if (typeof stageHooks.onResetExperiment === 'function') {
        stageHooks.onResetExperiment();
      }
      enterCurrentStep();
    }

    function performStepReset() {
      if (resetMode !== 'step' || !stepDirty || allCompleted) return;
      dragManager.cancelActiveDrag();
      guideManager.cancel();
      toastManager.clear();
      stepDirty = false;
      taskDone[currentTaskIdx] = false;
      if (isMultiStep) {
        for (var j = 0; j < substepDone[currentTaskIdx].length; j++) {
          substepDone[currentTaskIdx][j] = false;
        }
      }
      flowState = { visible: false, mode: 'next', disabled: false };
      clearEl(centerControls);
      if (typeof stageHooks.onResetStep === 'function') {
        var t = tasks[currentTaskIdx];
        var subId = isMultiStep ? t.substeps[0].id : null;
        stageHooks.onResetStep(t.id, subId);
      }
      renderTaskPanel();
      updateFooter();
      guideManager.notifyActivity();
    }

    function enterCurrentStep() {
      dragManager.cancelActiveDrag();
      guideManager.cancel();
      toastManager.clear();
      stepDirty = false;
      flowState = { visible: false, mode: currentTaskIdx === tasks.length - 1 ? 'finish' : 'next', disabled: false };
      clearEl(topSwitches);
      clearEl(centerControls);
      observerSpecs = {};
      clearEl(observerLabelsEl);
      renderTaskPanel();
      var t = tasks[currentTaskIdx];
      var subIdx = isMultiStep ? getActiveSubstepIndex(currentTaskIdx) : -1;
      var subId = (isMultiStep && subIdx >= 0) ? t.substeps[subIdx].id : null;
      if (typeof stageHooks.onStepEnter === 'function') {
        stageHooks.onStepEnter({
          taskId: t.id,
          substepId: subId,
          taskIndex: currentTaskIdx,
          substepIndex: subIdx
        });
      }
      updateFooter();
      renderObserverLabels();
      guideManager.notifyActivity();
    }

    function enterCompletedState(summaryOverride) {
      allCompleted = true;
      dragManager.cancelActiveDrag();
      guideManager.cancel();
      toastManager.clear();
      clearEl(centerControls);
      flowState.visible = false;
      renderTaskPanel();
      renderSummaryModal(summaryOverride);
      openModal(summaryModal, btnSummaryClose, btnFlow);
    }

    // 绑定顶栏与弹窗按钮事件
    btnBack.addEventListener('click', function () {
      if (typeof cfg.onBack === 'function') {
        cfg.onBack();
        return;
      }
      if (global.history && global.history.length > 1) {
        global.history.back();
      } else {
        toastManager.show({ message: '当前已是实验首屏页面', priority: 'hint', tone: 'info' });
      }
    });

    if (btnResetExp && resetModal) {
      btnResetExp.addEventListener('click', function () {
        if (!expDirty) return;
        openModal(resetModal, btnCancelReset, btnResetExp);
      });
      btnCancelReset.addEventListener('click', function () {
        closeModal(resetModal);
      });
      btnConfirmReset.addEventListener('click', function () {
        performFullReset();
      });
    }

    if (btnResetStep) {
      btnResetStep.addEventListener('click', performStepReset);
    }

    if (btnSummaryRestart) {
      btnSummaryRestart.addEventListener('click', function () {
        if (resetMode === 'experiment' && resetModal) {
          openModal(resetModal, btnCancelReset, btnSummaryRestart);
        } else {
          performFullReset();
        }
      });
    }

    btnSummaryClose.addEventListener('click', function () {
      closeModal(summaryModal);
    });

    btnFlow.addEventListener('click', function () {
      if (btnFlow.disabled) return;
      if (allCompleted) {
        openModal(summaryModal, btnSummaryClose, btnFlow);
        return;
      }
      if (!isTaskComplete(currentTaskIdx)) return;
      if (currentTaskIdx < tasks.length - 1) {
        currentTaskIdx++;
        enterCurrentStep();
      } else {
        enterCompletedState();
      }
    });

    // === ShellAPI（最小稳定接口：Stage 仅能通过此 API 与壳交互） ===
    var api = {
      completeSubstep: function (substepId) {
        if (allCompleted) return;
        var t = tasks[currentTaskIdx];
        if (!isMultiStep) {
          taskDone[currentTaskIdx] = true;
        } else {
          var arr = substepDone[currentTaskIdx];
          var targetIdx = -1;
          if (substepId) {
            for (var i = 0; i < t.substeps.length; i++) {
              if (t.substeps[i].id === substepId) { targetIdx = i; break; }
            }
          } else {
            targetIdx = getActiveSubstepIndex(currentTaskIdx);
          }
          if (targetIdx >= 0 && targetIdx < arr.length) {
            // 顺序约束：前面未完成不得跳步
            for (var p = 0; p < targetIdx; p++) {
              if (!arr[p]) return;
            }
            arr[targetIdx] = true;
          }
          if (isTaskComplete(currentTaskIdx)) {
            taskDone[currentTaskIdx] = true;
          }
        }
        renderTaskPanel();
        guideManager.notifyActivity();
      },

      setFlowButton: function (st) {
        if (!st) return;
        flowState.visible = !!st.visible;
        if (st.mode) flowState.mode = st.mode;
        flowState.disabled = !!st.disabled;
        renderFlowButton();
      },

      advanceTask: function () {
        if (allCompleted) return;
        if (!isTaskComplete(currentTaskIdx)) return;
        if (currentTaskIdx < tasks.length - 1) {
          currentTaskIdx++;
          enterCurrentStep();
        } else {
          enterCompletedState();
        }
      },

      updateTaskContent: function (taskId, patch) {
        if (!taskId || !patch) return;
        for (var i = 0; i < tasks.length; i++) {
          if (tasks[i].id === taskId) {
            if (patch.description !== undefined) tasks[i].description = patch.description;
            if (patch.infoBlock !== undefined) tasks[i].infoBlock = patch.infoBlock;
            if (patch.tableBlock !== undefined) tasks[i].tableBlock = patch.tableBlock;
            renderTaskPanel();
            break;
          }
        }
      },

      enterCompletedState: enterCompletedState,

      setTopToggles: function (toggles) {
        clearEl(topSwitches);
        if (!Array.isArray(toggles)) return;
        for (var i = 0; i < toggles.length; i++) {
          (function (tog) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'switch-btn';
            btn.setAttribute('data-toggle-id', tog.id);
            btn.setAttribute('aria-pressed', tog.checked ? 'true' : 'false');
            btn.disabled = !!tog.disabled;
            var stateWord = tog.checked ? (tog.onText || '已开') : (tog.offText || '已关');
            btn.textContent = tog.label + '：' + stateWord;
            btn.addEventListener('click', function () {
              if (btn.disabled || isModalOpen()) return;
              guideManager.notifyActivity();
              if (typeof stageHooks.onToggleChange === 'function') {
                stageHooks.onToggleChange(tog.id, !tog.checked);
              }
            });
            topSwitches.appendChild(btn);
          })(toggles[i]);
        }
      },

      setBottomActions: function (actions, opts) {
        clearEl(centerControls);
        if (!Array.isArray(actions) || !actions.length) {
          updateFooter();
          return;
        }
        var sequential = opts && opts.sequential === true;
        var listToShow = [];

        if (sequential) {
          // 依赖阻断型：按序逐个显示，未轮到不显示、不占位、不可触发
          for (var i = 0; i < actions.length; i++) {
            if (actions[i].visible === false) continue;
            if (!actions[i].completed) {
              listToShow.push(actions[i]);
              break;
            }
          }
        } else {
          for (var j = 0; j < actions.length; j++) {
            if (actions[j].visible !== false && !actions[j].completed) {
              listToShow.push(actions[j]);
            }
          }
        }

        for (var k = 0; k < listToShow.length; k++) {
          (function (act) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn-action kind-' + (act.kind === 'secondary' ? 'secondary' : 'blocking') + (act.selected ? ' is-selected' : '');
            btn.setAttribute('data-action-id', act.id);
            btn.disabled = !!act.disabled;
            btn.textContent = act.label;
            btn.addEventListener('click', function () {
              if (btn.disabled || isModalOpen()) return;
              guideManager.notifyActivity();
              if (typeof stageHooks.onActionClick === 'function') {
                stageHooks.onActionClick(act.id);
              }
            });
            centerControls.appendChild(btn);
          })(listToShow[k]);
        }
        updateFooter();
      },

      setBottomWidget: function (widgetEl) {
        clearEl(centerControls);
        if (widgetEl) {
          centerControls.appendChild(widgetEl);
        }
        updateFooter();
      },

      toast: function (opts) {
        return toastManager.show(opts);
      },

      clearToast: function () {
        toastManager.clear();
      },

      reportDirty: function (isDirty) {
        if (isDirty) {
          expDirty = true;
          stepDirty = true;
        } else {
          stepDirty = false;
        }
        syncResetControls();
      },

      registerDraggable: function (dragCfg) {
        return dragManager.registerDraggable(dragCfg);
      },

      setActiveDropTarget: function (target) {
        dragManager.setActiveDropTarget(target);
      },

      setGuideTarget: function (spec) {
        guideManager.setTarget(spec);
      },

      syncObserverLabel: function (id, spec) {
        if (!spec) {
          delete observerSpecs[id];
        } else {
          observerSpecs[id] = spec;
        }
        renderObserverLabels();
      },

      asset: function (name) {
        if (!name) return '';
        return embeddedAssets && embeddedAssets[name] ? embeddedAssets[name] : '';
      },

      getContent: function () {
        var base;
        try {
          base = embedded ? JSON.parse(JSON.stringify(embedded)) : {};
        } catch (e) {
          base = {};
        }
        if (!base.meta) {
          try {
            base.meta = JSON.parse(JSON.stringify(meta));
          } catch (e2) {
            base.meta = Object.assign({}, meta);
          }
        }
        if (!base.tasks) {
          base.tasks = rawTasks.map(cloneTaskData);
        }
        if (!base.summary) {
          try {
            base.summary = JSON.parse(JSON.stringify(defaultSummary));
          } catch (e3) {
            base.summary = Object.assign({}, defaultSummary);
          }
        }
        return base;
      },

      trials: {
        record: function (entry) {
          if (!entry || typeof entry !== 'object') return null;
          var rec = cloneTrialEntry(entry);
          rec.round = trialRecords.length + 1;
          trialRecords.push(rec);
          return cloneTrialEntry(rec);
        },
        list: function () {
          return trialRecords.map(cloneTrialEntry);
        },
        count: function () {
          return trialRecords.length;
        },
        clear: function () {
          trialRecords = [];
        },
        toTableBlock: function (opts) {
          return buildTrialsTableBlock(opts);
        }
      },

      inquiry: {
        setPrediction: function (pred) {
          if (pred === null || pred === undefined) {
            predictionState = null;
            return null;
          }
          if (typeof pred === 'string' || typeof pred === 'number') {
            var str = String(pred);
            predictionState = { id: str, label: str, value: pred };
          } else if (typeof pred === 'object') {
            var pid = pred.id !== undefined ? String(pred.id)
              : (pred.value !== undefined ? String(pred.value) : '');
            var plabel = pred.label !== undefined ? String(pred.label)
              : (pred.value !== undefined ? String(pred.value) : pid);
            var pval = pred.value !== undefined ? pred.value : (pred.id !== undefined ? pred.id : plabel);
            predictionState = { id: pid, label: plabel, value: pval };
          }
          return predictionState ? Object.assign({}, predictionState) : null;
        },

        getPrediction: function () {
          return predictionState ? Object.assign({}, predictionState) : null;
        },

        renderPredict: function (opts) {
          var cfgInq = opts || {};
          var options = Array.isArray(cfgInq.options) ? cfgInq.options : [];
          var box = document.createElement('div');
          box.className = 'tx-inquiry-box' + (cfgInq.prompt ? '' : ' is-no-prompt');
          box.setAttribute('data-inquiry-kind', 'predict');

          if (cfgInq.prompt) {
            var promptEl = document.createElement('span');
            promptEl.className = 'tx-inquiry-prompt';
            promptEl.textContent = String(cfgInq.prompt);
            box.appendChild(promptEl);
          }

          var group = document.createElement('div');
          group.className = 'tx-choice-group';
          group.setAttribute('role', 'group');
          if (cfgInq.prompt) {
            group.setAttribute('aria-label', String(cfgInq.prompt));
          }

          function setBtnIcon(btnEl, svgMarkup) {
            var iconEl = btnEl.querySelector('.tx-choice-icon');
            if (!svgMarkup) {
              if (iconEl) removeEl(iconEl);
              return;
            }
            if (!iconEl) {
              iconEl = document.createElement('span');
              iconEl.className = 'tx-choice-icon';
              iconEl.setAttribute('aria-hidden', 'true');
              btnEl.insertBefore(iconEl, btnEl.firstChild);
            }
            iconEl.innerHTML = svgMarkup;
          }

          var buttons = [];
          for (var i = 0; i < options.length; i++) {
            (function (opt) {
              var btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'tx-choice-btn';
              btn.setAttribute('data-choice-id', String(opt.id));
              var isInitSelected = cfgInq.selectedId !== undefined && cfgInq.selectedId !== null && String(opt.id) === String(cfgInq.selectedId);
              btn.setAttribute('aria-pressed', isInitSelected ? 'true' : 'false');

              var txt = document.createElement('span');
              txt.textContent = String(opt.label !== undefined ? opt.label : opt.id);
              btn.appendChild(txt);

              if (isInitSelected) {
                btn.classList.add('is-selected');
                setBtnIcon(btn, CHOICE_CHECK_SVG);
                api.inquiry.setPrediction(opt);
              }

              btn.addEventListener('click', function () {
                if (btn.disabled || isModalOpen()) return;
                guideManager.notifyActivity();
                for (var k = 0; k < buttons.length; k++) {
                  buttons[k].classList.remove('is-selected');
                  buttons[k].setAttribute('aria-pressed', 'false');
                  setBtnIcon(buttons[k], '');
                }
                btn.classList.add('is-selected');
                btn.setAttribute('aria-pressed', 'true');
                setBtnIcon(btn, CHOICE_CHECK_SVG);
                api.inquiry.setPrediction(opt);
                updateFooter();
                if (typeof cfgInq.onSelect === 'function') {
                  cfgInq.onSelect(opt);
                }
              });

              buttons.push(btn);
              group.appendChild(btn);
            })(options[i]);
          }

          box.appendChild(group);
          api.setBottomWidget(box);
          return box;
        },

        createCounterGuard: function (opts) {
          var cfgGuard = opts || {};
          var minVal = typeof cfgGuard.min === 'number' ? cfgGuard.min : 0;
          var maxVal = typeof cfgGuard.max === 'number' ? cfgGuard.max : Infinity;
          var initVal = typeof cfgGuard.initial === 'number' ? cfgGuard.initial : minVal;
          if (initVal < minVal) initVal = minVal;
          if (initVal > maxVal) initVal = maxVal;
          var count = initVal;

          function triggerLimit(attempted) {
            var msg = cfgGuard.limitMessage || ('数量不能超过 ' + maxVal);
            api.toast({ message: msg, priority: 'feedback', tone: 'danger' });
            if (typeof cfgGuard.onLimit === 'function') {
              cfgGuard.onLimit(maxVal, attempted);
            }
          }

          return {
            get: function () {
              return count;
            },
            inc: function (step) {
              var delta = typeof step === 'number' ? step : 1;
              var next = count + delta;
              if (next > maxVal) {
                triggerLimit(next);
                return false;
              }
              if (next < minVal) next = minVal;
              var prev = count;
              count = next;
              if (count !== prev && typeof cfgGuard.onChange === 'function') {
                cfgGuard.onChange(count, prev);
              }
              return true;
            },
            dec: function (step) {
              var delta = typeof step === 'number' ? step : 1;
              var next = count - delta;
              if (next < minVal) next = minVal;
              var prev = count;
              count = next;
              if (count !== prev) {
                if (typeof cfgGuard.onChange === 'function') {
                  cfgGuard.onChange(count, prev);
                }
                return true;
              }
              return false;
            },
            set: function (n) {
              var num = Number(n);
              if (isNaN(num)) return false;
              if (num > maxVal) {
                triggerLimit(num);
                return false;
              }
              if (num < minVal) num = minVal;
              var prev = count;
              count = num;
              if (count !== prev && typeof cfgGuard.onChange === 'function') {
                cfgGuard.onChange(count, prev);
              }
              return true;
            },
            reset: function () {
              var prev = count;
              count = initVal;
              if (count !== prev && typeof cfgGuard.onChange === 'function') {
                cfgGuard.onChange(count, prev);
              }
              return count;
            }
          };
        },

        renderEvidenceChoice: function (opts) {
          var cfgEv = opts || {};
          var options = Array.isArray(cfgEv.options) ? cfgEv.options : [];
          var box = document.createElement('div');
          box.className = 'tx-inquiry-box' + (cfgEv.prompt ? '' : ' is-no-prompt');
          box.setAttribute('data-inquiry-kind', 'evidence-choice');

          if (cfgEv.prompt) {
            var promptEl = document.createElement('span');
            promptEl.className = 'tx-inquiry-prompt';
            promptEl.textContent = String(cfgEv.prompt);
            box.appendChild(promptEl);
          }

          var group = document.createElement('div');
          group.className = 'tx-choice-group';
          group.setAttribute('role', 'group');
          if (cfgEv.prompt) {
            group.setAttribute('aria-label', String(cfgEv.prompt));
          }

          function setEvIcon(btnEl, svgMarkup) {
            var iconEl = btnEl.querySelector('.tx-choice-icon');
            if (!svgMarkup) {
              if (iconEl) removeEl(iconEl);
              return;
            }
            if (!iconEl) {
              iconEl = document.createElement('span');
              iconEl.className = 'tx-choice-icon';
              iconEl.setAttribute('aria-hidden', 'true');
              btnEl.insertBefore(iconEl, btnEl.firstChild);
            }
            iconEl.innerHTML = svgMarkup;
          }

          var buttons = [];
          for (var i = 0; i < options.length; i++) {
            (function (opt) {
              var btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'tx-choice-btn';
              btn.setAttribute('data-choice-id', String(opt.id));
              btn.setAttribute('aria-pressed', 'false');

              var txt = document.createElement('span');
              txt.textContent = String(opt.label !== undefined ? opt.label : opt.id);
              btn.appendChild(txt);

              btn.addEventListener('click', function () {
                if (btn.disabled || isModalOpen()) return;
                guideManager.notifyActivity();

                var ctx = {
                  trials: api.trials.list(),
                  prediction: api.inquiry.getPrediction()
                };
                var passed = false;
                var feedback = '';

                if (typeof cfgEv.evaluate === 'function') {
                  var evalRes = cfgEv.evaluate(opt, ctx);
                  if (typeof evalRes === 'boolean') {
                    passed = evalRes;
                    feedback = opt.feedback || (passed ? '分析正确，符合实验证据' : '再结合实验记录想一想');
                  } else if (evalRes && typeof evalRes === 'object') {
                    passed = !!(evalRes.passed !== undefined ? evalRes.passed : evalRes.correct);
                    feedback = evalRes.feedback || evalRes.message || opt.feedback || (passed ? '分析正确，符合实验证据' : '再结合实验记录想一想');
                  }
                } else {
                  passed = !!opt.correct;
                  feedback = opt.feedback || (passed ? '分析正确，符合实验证据' : '再结合实验记录想一想');
                }

                for (var k = 0; k < buttons.length; k++) {
                  buttons[k].classList.remove('is-selected');
                  buttons[k].classList.remove('is-correct');
                  buttons[k].classList.remove('is-wrong');
                  buttons[k].setAttribute('aria-pressed', 'false');
                  setEvIcon(buttons[k], '');
                }

                btn.setAttribute('aria-pressed', 'true');
                if (passed) {
                  btn.classList.add('is-correct');
                  setEvIcon(btn, CHOICE_CHECK_SVG);
                } else {
                  btn.classList.add('is-wrong');
                  setEvIcon(btn, CHOICE_WRONG_SVG);
                }

                if (feedback) {
                  api.toast({
                    message: feedback,
                    priority: 'feedback',
                    tone: passed ? 'success' : 'danger'
                  });
                }

                updateFooter();
                if (typeof cfgEv.onResult === 'function') {
                  cfgEv.onResult({
                    option: opt,
                    passed: passed,
                    feedback: feedback
                  });
                }
              });

              buttons.push(btn);
              group.appendChild(btn);
            })(options[i]);
          }

          box.appendChild(group);
          api.setBottomWidget(box);
          return box;
        }
      },

      isReducedMotion: isReducedMotion,
      getViewport: getViewport,
      now: TX.clock.now,
      after: TX.clock.setTimeout,
      cancelAfter: TX.clock.clearTimeout
    };

    // 窗口缩放与窄屏自适应（760-899px 优先收起左面板释放安全区）
    function handleResize() {
      var w = global.innerWidth || 960;
      if (w < 900 && !isCollapsed && !userPinnedExpanded) {
        setPanelCollapsed(true, true);
      } else if (w >= 900 && isCollapsed && !userPinnedExpanded) {
        setPanelCollapsed(false, true);
      } else {
        applyPanelWidth(isCollapsed ? COLLAPSED_PANEL_WIDTH : EXPANDED_PANEL_WIDTH);
      }
    }
    global.addEventListener('resize', handleResize);

    // 挂载实验舞台并初始化第一步
    if (global.innerWidth < 900) {
      isCollapsed = true;
      currentPanelWidth = COLLAPSED_PANEL_WIDTH;
      mainLayout.classList.add('is-collapsed');
      btnCollapse.setAttribute('aria-expanded', 'false');
      btnCollapse.setAttribute('aria-label', '展开任务板块');
    }
    applyPanelWidth(currentPanelWidth);

    if (typeof stageHooks.mount === 'function') {
      stageHooks.mount(stageMount, api, getViewport());
    }
    stageMounted = true;
    enterCurrentStep();

    // 暴露受控只读遥测与测试虚拟时钟入口
    global.__EXPERIMENT_SHELL__ = {
      clock: TX.clock,
      setReducedMotion: function (flag) {
        forcedReducedMotion = flag === null ? null : !!flag;
        syncReducedMotionClass();
      },
      getState: function () {
        return {
          title: expTitle,
          resetMode: resetMode,
          hierarchyMode: isMultiStep ? 'multi-step' : 'single',
          currentTaskIndex: currentTaskIdx,
          currentTaskId: tasks[currentTaskIdx] ? tasks[currentTaskIdx].id : null,
          currentSubstepIndex: getActiveSubstepIndex(currentTaskIdx),
          taskCount: tasks.length,
          allCompleted: allCompleted,
          expDirty: expDirty,
          stepDirty: stepDirty,
          isCollapsed: isCollapsed,
          isPanelAnimating: isPanelAnimating,
          modalCount: modalStack.length,
          summaryMode: activeSummaryMode,
          trialCount: trialRecords.length,
          trials: trialRecords.map(cloneTrialEntry),
          prediction: predictionState ? Object.assign({}, predictionState) : null,
          toast: toastManager.getState(),
          drag: dragManager.getState(),
          guide: guideManager.getState()
        };
      },
      getViewport: getViewport
    };

    return api;
  }

  global.ExperimentShell = {
    mount: mount
  };
})(window);
