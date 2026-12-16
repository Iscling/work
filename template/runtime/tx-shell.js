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
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val);
    if (Array.isArray(val)) return val.map(formatTrialField).join(' / ');
    if (typeof val === 'object') {
      return Object.keys(val).map(function (k) { return k + '：' + formatTrialField(val[k]); }).join('，');
    }
    return String(val);
  }

  function cloneTrialEntry(entry) {
    var copy = Object.assign({}, entry);
    if (entry && entry.values && typeof entry.values === 'object') {
      copy.values = Array.isArray(entry.values) ? entry.values.slice() : Object.assign({}, entry.values);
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

  // cubic-bezier(0.22, 1, 0.36, 1) 近似缓动（零依赖纯数学实现）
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

    // 同步底部信息区（先留稳态 120px 槽位再定安全区，兼容按钮/探究胶囊 + 12px 间距 + Toast，确保零布局抖动；仅极端超高内容按需扩容）
    var RESERVED_BOTTOM_HEIGHT = 120;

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
      var height = RESERVED_BOTTOM_HEIGHT;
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
        height = Math.max(height, groupBottom + groupRect.height + 4);
      }

      if (toastVisible) {
        if (collidesFlow(toastRect.width)) {
          toastBottom = Math.max(toastBottom, rightMargin + flowRect.height + 6 + gap);
        }
        if (groupVisible) {
          toastBottom = Math.max(toastBottom, groupBottom + groupRect.height + gap);
        }
        height = Math.max(height, toastBottom + toastRect.height + 2);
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

    // === 统一运行期故障边界（覆盖必要 Canvas 渲染器、同步交互钩子、异步素材回调、RAF 与定时器；不全局盲目捕获） ===
    var runtimeFatal = false;

    function handleStageFailure() {
      if (stageMounted) {
        runtimeFatal = true;
        if (bridge && typeof bridge.error === 'function') {
          bridge.error('runtime_fatal');
        }
        try {
          if (dragManager) {
            dragManager.cancelActiveDrag();
            dragManager.setActiveDropTarget(null);
          }
        } catch (e) {}
        try {
          if (guideManager) guideManager.cancel();
        } catch (e) {}
        return true;
      }
      if (bridge && typeof bridge.error === 'function') {
        bridge.error('init_failed');
      }
      return false;
    }

    function invokeStageBoundary(fn) {
      if (typeof fn !== 'function') return;
      if (runtimeFatal) return;
      try {
        return fn();
      } catch (err) {
        if (handleStageFailure(err)) {
          return undefined;
        }
        throw err;
      }
    }

    function renderCanvas2d(canvasEl, drawFn, opts) {
      if (!canvasEl || typeof drawFn !== 'function') return false;
      var optional = !!(opts && opts.optional === true);
      if (runtimeFatal && !optional) return false;
      try {
        var ctx = canvasEl.getContext('2d');
        if (!ctx) {
          throw new Error('Required Canvas 2D context unavailable');
        }
        drawFn(ctx);
        return true;
      } catch (err) {
        if (optional) return false;
        if (handleStageFailure(err)) {
          return false;
        }
        throw err;
      }
    }

    function loadManagedImage(src, onReady, onError) {
      var img = new Image();
      img.onload = function () {
        if (runtimeFatal) return;
        if (bridge && typeof bridge.hasError === 'function' && bridge.hasError()) return;
        if (typeof onReady === 'function') {
          invokeStageBoundary(function () {
            onReady(img);
          });
        }
      };
      img.onerror = function (ev) {
        // 单张图片加载失败属于可局部降级事件，交由调用方局部处理，绝不直接判为 runtime_fatal（协议 §6）
        if (typeof onError === 'function') {
          try { onError(ev, img); } catch (e) {}
        }
      };
      if (src) {
        img.src = src;
      }
      return img;
    }

    if (TX.clock && typeof TX.clock.setErrorHandler === 'function') {
      TX.clock.setErrorHandler(handleStageFailure);
    }

    TX.runtime = {
      runBoundary: invokeStageBoundary,
      renderCanvas2d: renderCanvas2d,
      loadImage: loadManagedImage,
      isFatal: function () { return runtimeFatal; }
    };

    var dragManager = TX.createDragManager({
      stageEl: safeStage,
      isReducedMotion: isReducedMotion,
      isModalOpen: isModalOpen,
      onUserActivity: function () {
        guideManager.notifyActivity();
      },
      onDropAccepted: function (dragId, targetId) {
        guideManager.notifyActivity();
        toastManager.clearHint();
        if (typeof stageHooks.onDropAccepted === 'function') {
          invokeStageBoundary(function () {
            stageHooks.onDropAccepted(dragId, targetId);
          });
        }
      },
      onDropRejected: function (dragId, targetId) {
        guideManager.notifyActivity();
        if (typeof stageHooks.onDropRejected === 'function') {
          invokeStageBoundary(function () {
            stageHooks.onDropRejected(dragId, targetId);
          });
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
    // === 标准 H5 媒体生命周期托管（遵循协议 §8 / MEDIA-03/04/06/07，绝不走 Bridge 音频命令） ===
    var managedMedia = [];

    function registerMedia(mediaOrCtrl, opts) {
      if (!mediaOrCtrl) return function () {};
      var entry = {
        target: mediaOrCtrl,
        pauseOnHidden: !(opts && opts.pauseOnHidden === false)
      };
      managedMedia.push(entry);
      return function () {
        var idx = managedMedia.indexOf(entry);
        if (idx >= 0) managedMedia.splice(idx, 1);
      };
    }

    function pauseAllManagedMedia(forClose) {
      var handled = [];
      for (var i = 0; i < managedMedia.length; i++) {
        var item = managedMedia[i];
        var t = item && item.target;
        if (!t) continue;
        handled.push(t);
        if (forClose) {
          if (typeof t.cleanup === 'function') {
            try { t.cleanup(); } catch (e) {}
          } else {
            try { if (typeof t.pause === 'function') t.pause(); } catch (e) {}
            try { if (typeof t.currentTime === 'number') t.currentTime = 0; } catch (e) {}
          }
        } else if (item.pauseOnHidden) {
          try {
            if (typeof t.pause === 'function' && (t.paused === undefined || !t.paused)) {
              t.pause();
            }
          } catch (e) {}
        }
      }
      // 同步覆盖挂载在 appShell 内的原生 <audio>/<video> 元素（未显式 registerMedia 时也兜底托管）
      var domMedia = appShell ? appShell.querySelectorAll('audio, video') : [];
      for (var d = 0; d < domMedia.length; d++) {
        var el = domMedia[d];
        if (handled.indexOf(el) >= 0) continue;
        if (forClose) {
          try { el.pause(); } catch (e) {}
          try { el.currentTime = 0; } catch (e) {}
        } else if (!el.paused) {
          try { el.pause(); } catch (e) {}
        }
      }
    }

    function safePlayMedia(mediaEl, onError) {
      if (!mediaEl || typeof mediaEl.play !== 'function') {
        if (typeof onError === 'function') {
          try { onError(new Error('Invalid media element')); } catch (e) {}
        }
        return Promise.resolve(false);
      }
      try {
        var ret = mediaEl.play();
        if (ret && typeof ret.then === 'function') {
          return ret.then(
            function () { return true; },
            function (err) {
              // 可选音频播放被拒或解码失败仅局部降级，绝不误报 runtime_fatal（协议 §8.2 MEDIA-07）
              if (typeof onError === 'function') {
                try { onError(err); } catch (e) {}
              }
              return false;
            }
          );
        }
        return Promise.resolve(true);
      } catch (err) {
        if (typeof onError === 'function') {
          try { onError(err); } catch (e) {}
        }
        return Promise.resolve(false);
      }
    }

    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        guideManager.cancel();
        pauseAllManagedMedia(false);
      } else {
        // 返回前台绝不自动恢复已暂停/停止的音频，避免误播或叠加音轨（协议 §8.2 MEDIA-03/06）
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
        invokeStageBoundary(function () {
          stageHooks.onViewportResize(getViewport());
        });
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

    // === 渲染完成总结弹窗（支持教研标准实验报告单 summary.report 与传统 conclusionCards 双兼容） ===
    var REPORT_SLOT_ORDER = [
      { key: 'purpose', label: '实验目的' },
      { key: 'process', label: '实验过程' },
      { key: 'phenomenon', label: '实验现象' },
      { key: 'conclusion', label: '实验结论' },
      { key: 'cautions', label: '注意事项' }
    ];

    function buildSummaryCardsData(data) {
      if (data && data.report && typeof data.report === 'object') {
        var list = [];
        for (var r = 0; r < REPORT_SLOT_ORDER.length; r++) {
          var slot = REPORT_SLOT_ORDER[r];
          var val = data.report[slot.key];
          if (typeof val === 'string' && val.replace(/\s+/g, '').length > 0) {
            list.push({ title: slot.label, content: val, reportKey: slot.key });
          }
        }
        if (list.length > 0) return list;
      }
      return Array.isArray(data && data.conclusionCards) ? data.conclusionCards : [];
    }

    function renderSummaryModal(override) {
      var data = Object.assign({}, defaultSummary, override || {});
      summaryModalTitle.textContent = data.title || '实验完成';
      var coreText = data.coreConclusion || '';
      if (coreText) {
        summaryCore.textContent = coreText;
        summaryCore.classList.remove('is-hidden');
      } else {
        summaryCore.textContent = '';
        summaryCore.classList.add('is-hidden');
      }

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

      clearEl(summaryCards);
      var cards = buildSummaryCardsData(data);
      summaryCards.className = 'summary-cards' + (cards.length === 3 ? ' count-3' : '');
      for (var i = 0; i < cards.length; i++) {
        var item = document.createElement('div');
        item.className = 'summary-item';
        if (cards[i].reportKey) {
          item.setAttribute('data-report-key', cards[i].reportKey);
        }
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

    // === 多次实验记录、探究猜想与 JSBridge 埋点状态 ===
    var bridge = TX.bridge || null;
    if (bridge && typeof bridge.configureMeta === 'function') {
      bridge.configureMeta(meta);
    }
    var trialRecords = [];
    var predictionState = null;
    var predictionContext = null;
    var predictionResolved = false;
    var enteredReported = false;
    var completedReported = false;
    var resetOrigin = 'topbar';
    var shownQuizKeys = {};
    var shownPredictKeys = {};

    function bridgeTrack(opCode, fields) {
      if (!bridge || typeof bridge.track !== 'function') return false;
      return bridge.track(opCode, fields);
    }

    function getAchievedTaskCount() {
      var cnt = 0;
      for (var i = 0; i < taskDone.length; i++) {
        if (taskDone[i]) cnt++;
      }
      return cnt;
    }

    function getSubstepStats(taskIdx, explicitSubIdx) {
      var t = tasks[taskIdx];
      if (!isMultiStep || !t || !Array.isArray(t.substeps) || !t.substeps.length) {
        return { subCnt: 0, subDoneCnt: 0, subNum: '', subName: '' };
      }
      var arr = substepDone[taskIdx] || [];
      var doneCnt = 0;
      for (var i = 0; i < arr.length; i++) {
        if (arr[i]) doneCnt++;
      }
      var idx = typeof explicitSubIdx === 'number' ? explicitSubIdx : getActiveSubstepIndex(taskIdx);
      if (idx < 0 || idx >= t.substeps.length) {
        idx = t.substeps.length - 1;
      }
      return {
        subCnt: t.substeps.length,
        subDoneCnt: doneCnt,
        subNum: String(idx + 1),
        subName: String(t.substeps[idx].title || '')
      };
    }

    function buildAchieveTaskInfo() {
      var list = [];
      for (var i = 0; i < tasks.length; i++) {
        var t = tasks[i];
        var subList = [];
        if (isMultiStep && Array.isArray(t.substeps)) {
          for (var s = 0; s < t.substeps.length; s++) {
            subList.push({
              subtask_id: String(t.substeps[s].id || (s + 1)),
              subtask_name: String(t.substeps[s].title || ''),
              subtask_state: (substepDone[i] && substepDone[i][s]) ? '1' : '0'
            });
          }
        }
        list.push({
          task_id: String(t.id || (i + 1)),
          task_num: String(t.title || ''),
          sub_task_info: subList,
          task_state: taskDone[i] ? '1' : '0'
        });
      }
      return JSON.stringify(list);
    }

    function buildTopicContent(title, options) {
      var optLabels = [];
      if (Array.isArray(options)) {
        for (var i = 0; i < options.length; i++) {
          var o = options[i];
          if (typeof o === 'string') {
            optLabels.push(o);
          } else if (o && typeof o === 'object') {
            optLabels.push(String(o.label !== undefined ? o.label : (o.id !== undefined ? o.id : '')));
          }
        }
      }
      return JSON.stringify({
        title_content: String(title || ''),
        option_content: optLabels.join('|')
      });
    }

    function getVisibleSeconds() {
      return bridge && bridge.pageTimer ? String(bridge.pageTimer.seconds()) : '0';
    }

    function reportExperimentEnter() {
      if (enteredReported) return;
      enteredReported = true;
      var t = tasks[currentTaskIdx] || { title: '' };
      bridgeTrack('FT64773401', {
        i_task_cnt: String(tasks.length),
        i_achieve_task_cnt: String(getAchievedTaskCount()),
        i_task_num: String(currentTaskIdx + 1),
        i_task_name: String(t.title || '')
      });
    }

    function resolvePredictionTracking(passedOrExpectedId) {
      if (!predictionContext || predictionResolved) return false;
      var passed = false;
      if (typeof passedOrExpectedId === 'boolean') {
        passed = passedOrExpectedId;
      } else if (passedOrExpectedId !== undefined && passedOrExpectedId !== null) {
        passed = String(predictionContext.choiceId) === String(passedOrExpectedId);
      } else if (predictionContext.expectedId !== undefined && predictionContext.expectedId !== null && predictionContext.expectedId !== '') {
        passed = String(predictionContext.choiceId) === String(predictionContext.expectedId);
      } else {
        return false;
      }
      predictionResolved = true;
      return bridgeTrack('FT64773408', {
        i_task_cnt: String(tasks.length),
        i_achieve_task_cnt: String(getAchievedTaskCount()),
        i_task_num: predictionContext.taskNum,
        i_task_name: predictionContext.taskName,
        i_sub_task_cnt: predictionContext.subCnt,
        i_subtask_num: predictionContext.subNum,
        i_subtask_name: predictionContext.subName,
        i_topic_content: predictionContext.topicContent,
        i_choice_content: predictionContext.choiceContent,
        i_choice_result: passed ? 'true' : 'false'
      });
    }

    function trackResetAction() {
      var t = tasks[currentTaskIdx] || { title: '' };
      var sub = getSubstepStats(currentTaskIdx);
      bridgeTrack('FT64773409', {
        i_task_cnt: String(tasks.length),
        i_achieve_task_cnt: String(getAchievedTaskCount()),
        i_task_num: String(currentTaskIdx + 1),
        i_task_name: String(t.title || ''),
        i_sub_task_cnt: String(sub.subCnt),
        i_sub_task_num: sub.subNum,
        i_sub_task_name: sub.subName
      });
    }

    // 宿主关闭页面前：先同步清理自身媒体与舞台收尾钩子（协议 §8.2 MEDIA-04），再同步交出一次 FT64773414（结果报告页/已完成态及报错态绝不误报 414，也不伪造 413）
    if (bridge && typeof bridge.onWillClose === 'function') {
      bridge.onWillClose(function () {
        pauseAllManagedMedia(true);
        if (typeof stageHooks.onBeforeClose === 'function') {
          try { stageHooks.onBeforeClose(); } catch (e) {}
        }
        if (!stageMounted || allCompleted) return;
        if (typeof bridge.hasError === 'function' && bridge.hasError()) return;
        bridgeTrack('FT64773414', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_achieve_task_info: buildAchieveTaskInfo(),
          i_time_cost: getVisibleSeconds()
        });
      });
    }

    function buildTrialsTableBlock(opts) {
      var cfgTbl = opts || {};
      var hasCustomCols = Array.isArray(cfgTbl.columns) && cfgTbl.columns.length > 0;
      var cols = hasCustomCols
        ? cfgTbl.columns.map(function (c) { return typeof c === 'string' ? { key: c, label: c } : Object.assign({}, c); })
        : [{ key: 'round', label: '轮次' }, { key: 'conditions', label: '实验条件' }, { key: 'result', label: '观察结果' }];
      var rows = [];
      for (var i = 0; i < trialRecords.length; i++) {
        var rec = trialRecords[i];
        if (typeof cfgTbl.mapRow === 'function') {
          rows.push(cfgTbl.mapRow(cloneTrialEntry(rec), i));
        } else if (hasCustomCols) {
          var rowObj = {};
          for (var c = 0; c < cols.length; c++) {
            var key = cols[c].key;
            var val = rec[key] !== undefined ? rec[key]
              : (rec.values && typeof rec.values === 'object' && rec.values[key] !== undefined ? rec.values[key]
              : (key === 'round' ? (rec.label || ('第' + rec.round + '次'))
              : (key === 'result' ? (rec.observations !== undefined ? rec.observations : '') : '')));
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

    // === 重置逻辑 ===
    function performFullReset() {
      dragManager.cancelActiveDrag();
      guideManager.cancel();
      toastManager.clear();
      while (modalStack.length) {
        closeModal(modalStack[modalStack.length - 1].el);
      }
      trialRecords = [];
      predictionState = null;
      predictionContext = null;
      predictionResolved = false;
      completedReported = false;
      shownQuizKeys = {};
      shownPredictKeys = {};
      resetOrigin = 'topbar';
      initProgressArrays();
      clearEl(topSwitches);
      clearEl(centerControls);
      observerSpecs = {};
      clearEl(observerLabelsEl);
      guideManager.resetHistory();
      userPinnedExpanded = false;
      setPanelCollapsed(false, true);
      if (typeof stageHooks.onResetExperiment === 'function') {
        invokeStageBoundary(function () {
          stageHooks.onResetExperiment();
        });
      }
      enterCurrentStep();
    }

    function performStepReset() {
      if (resetMode !== 'step' || !stepDirty || allCompleted) return;
      trackResetAction();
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
      shownQuizKeys = {};
      shownPredictKeys = {};
      flowState = { visible: false, mode: 'next', disabled: false };
      clearEl(centerControls);
      if (typeof stageHooks.onResetStep === 'function') {
        var t = tasks[currentTaskIdx];
        var subId = isMultiStep ? t.substeps[0].id : null;
        invokeStageBoundary(function () {
          stageHooks.onResetStep(t.id, subId);
        });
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
        invokeStageBoundary(function () {
          stageHooks.onStepEnter({
            taskId: t.id,
            substepId: subId,
            taskIndex: currentTaskIdx,
            substepIndex: subIdx
          });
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
      if (predictionContext && !predictionResolved) {
        var fallbackExpected = predictionContext.expectedId || (defaultSummary && defaultSummary.expectedPredictionId);
        if (fallbackExpected !== undefined && fallbackExpected !== null && fallbackExpected !== '') {
          resolvePredictionTracking(fallbackExpected);
        }
      }
      if (!completedReported) {
        completedReported = true;
        bridgeTrack('FT64773412', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_achieve_task_info: buildAchieveTaskInfo(),
          i_time_cost: getVisibleSeconds()
        });
      }
    }

    // 绑定顶栏与弹窗按钮事件
    btnBack.addEventListener('click', function () {
      if (typeof cfg.onBack === 'function') {
        cfg.onBack();
        return;
      }
      // 遵循 ExperimentHost v1.0 §6：主动退出仅调用 requestClose() 交出意图，不伪造 history.back / window.close，不提前清空现场
      if (bridge && bridge.hasHost()) {
        bridge.requestExit();
        return;
      }
      toastManager.show({ message: '当前已是实验首屏页面', priority: 'hint', tone: 'info' });
    });

    if (btnResetExp && resetModal) {
      btnResetExp.addEventListener('click', function () {
        if (!expDirty) return;
        resetOrigin = 'topbar';
        openModal(resetModal, btnCancelReset, btnResetExp);
      });
      btnCancelReset.addEventListener('click', function () {
        resetOrigin = 'topbar';
        closeModal(resetModal);
      });
      btnConfirmReset.addEventListener('click', function () {
        if (resetOrigin !== 'summary') {
          trackResetAction();
        }
        performFullReset();
      });
    }

    if (btnResetStep) {
      btnResetStep.addEventListener('click', performStepReset);
    }

    if (btnSummaryRestart) {
      btnSummaryRestart.addEventListener('click', function () {
        bridgeTrack('FT64773413', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_achieve_task_info: buildAchieveTaskInfo(),
          i_choice_result: '1'
        });
        if (resetMode === 'experiment' && resetModal) {
          resetOrigin = 'summary';
          openModal(resetModal, btnCancelReset, btnSummaryRestart);
        } else {
          performFullReset();
        }
      });
    }

    btnSummaryClose.addEventListener('click', function () {
      bridgeTrack('FT64773413', {
        i_task_cnt: String(tasks.length),
        i_achieve_task_cnt: String(getAchievedTaskCount()),
        i_achieve_task_info: buildAchieveTaskInfo(),
        i_choice_result: '2'
      });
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
        var leavingTask = tasks[currentTaskIdx] || { title: '' };
        var leavingSub = getSubstepStats(currentTaskIdx);
        bridgeTrack('FT64773405', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_task_num: String(currentTaskIdx + 1),
          i_task_name: String(leavingTask.title || ''),
          i_sub_task_cnt: String(leavingSub.subCnt),
          i_sub_achieve_task_cnt: String(leavingSub.subDoneCnt)
        });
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
        var newlyCompleted = false;
        var completedSubIdx = -1;
        if (!isMultiStep) {
          if (!taskDone[currentTaskIdx]) {
            taskDone[currentTaskIdx] = true;
            newlyCompleted = true;
          }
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
            if (!arr[targetIdx]) {
              arr[targetIdx] = true;
              newlyCompleted = true;
              completedSubIdx = targetIdx;
            }
          }
          if (isTaskComplete(currentTaskIdx)) {
            taskDone[currentTaskIdx] = true;
          }
        }
        renderTaskPanel();
        if (newlyCompleted) {
          var subStat = getSubstepStats(currentTaskIdx, completedSubIdx >= 0 ? completedSubIdx : undefined);
          bridgeTrack('FT64773402', {
            i_task_cnt: String(tasks.length),
            i_achieve_task_cnt: String(getAchievedTaskCount()),
            i_task_num: String(currentTaskIdx + 1),
            i_task_name: String(t ? (t.title || '') : ''),
            i_sub_task_cnt: String(subStat.subCnt),
            i_sub_achieve_task_cnt: String(subStat.subDoneCnt),
            i_sub_task_num: subStat.subNum,
            i_sub_task_name: subStat.subName
          });
        }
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
              toastManager.clearHint();
              if (tog.trackKind === 'principle') {
                api.trackPrincipleAnnotation();
              }
              if (typeof stageHooks.onToggleChange === 'function') {
                invokeStageBoundary(function () {
                  stageHooks.onToggleChange(tog.id, !tog.checked);
                });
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
              toastManager.clearHint();
              if (typeof stageHooks.onActionClick === 'function') {
                invokeStageBoundary(function () {
                  stageHooks.onActionClick(act.id);
                });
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
        if (dragCfg && typeof dragCfg.onTap === 'function') {
          var wrappedCfg = Object.assign({}, dragCfg, {
            onTap: function () {
              return invokeStageBoundary(dragCfg.onTap);
            }
          });
          return dragManager.registerDraggable(wrappedCfg);
        }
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
          var predTask = tasks[currentTaskIdx] || { title: '', description: '' };
          var predSub = getSubstepStats(currentTaskIdx);
          var predTitle = cfgInq.prompt || predTask.description || predTask.title || '';
          var predTopic = buildTopicContent(predTitle, options);
          var predShowKey = currentTaskIdx + '|' + predSub.subNum + '|' + predTopic;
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
              var isInitSel = cfgInq.selectedId !== undefined && cfgInq.selectedId !== null && String(opt.id) === String(cfgInq.selectedId);
              btn.setAttribute('aria-pressed', isInitSel ? 'true' : 'false');

              var txt = document.createElement('span');
              txt.textContent = String(opt.label !== undefined ? opt.label : opt.id);
              btn.appendChild(txt);

              if (isInitSel) {
                btn.classList.add('is-selected');
                setBtnIcon(btn, CHOICE_CHECK_SVG);
                api.inquiry.setPrediction(opt);
              }

              btn.addEventListener('click', function () {
                if (btn.disabled || isModalOpen()) return;
                guideManager.notifyActivity();
                toastManager.clearHint();
                for (var k = 0; k < buttons.length; k++) {
                  buttons[k].classList.remove('is-selected');
                  buttons[k].setAttribute('aria-pressed', 'false');
                  setBtnIcon(buttons[k], '');
                }
                btn.classList.add('is-selected');
                btn.setAttribute('aria-pressed', 'true');
                setBtnIcon(btn, CHOICE_CHECK_SVG);
                api.inquiry.setPrediction(opt);
                var choiceLabel = String(opt.label !== undefined ? opt.label : opt.id);
                predictionContext = {
                  taskNum: String(currentTaskIdx + 1),
                  taskName: String(predTask.title || ''),
                  subCnt: String(predSub.subCnt),
                  subNum: predSub.subNum,
                  subName: predSub.subName,
                  topicContent: predTopic,
                  choiceId: String(opt.id !== undefined ? opt.id : choiceLabel),
                  choiceContent: choiceLabel,
                  expectedId: cfgInq.expectedId !== undefined ? cfgInq.expectedId : null
                };
                predictionResolved = false;
                bridgeTrack('FT64773407', {
                  i_task_cnt: String(tasks.length),
                  i_achieve_task_cnt: String(getAchievedTaskCount()),
                  i_task_num: predictionContext.taskNum,
                  i_task_name: predictionContext.taskName,
                  i_sub_task_cnt: predictionContext.subCnt,
                  i_subtask_num: predictionContext.subNum,
                  i_subtask_name: predictionContext.subName,
                  i_topic_content: predictionContext.topicContent,
                  i_choice_content: predictionContext.choiceContent
                });
                updateFooter();
                if (typeof cfgInq.onSelect === 'function') {
                  invokeStageBoundary(function () {
                    cfgInq.onSelect(opt);
                  });
                }
              });

              buttons.push(btn);
              group.appendChild(btn);
            })(options[i]);
          }

          box.appendChild(group);
          api.setBottomWidget(box);
          if (!shownPredictKeys[predShowKey]) {
            shownPredictKeys[predShowKey] = true;
            bridgeTrack('FT64773406', {
              i_task_cnt: String(tasks.length),
              i_achieve_task_cnt: String(getAchievedTaskCount()),
              i_task_num: String(currentTaskIdx + 1),
              i_task_name: String(predTask.title || ''),
              i_sub_task_cnt: String(predSub.subCnt),
              i_subtask_num: predSub.subNum,
              i_subtask_name: predSub.subName,
              i_topic_content: predTopic
            });
          }
          return box;
        },

        resolvePrediction: function (passedOrExpectedId) {
          return resolvePredictionTracking(passedOrExpectedId);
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
            get: function () { return count; },
            inc: function (step) {
              var delta = typeof step === 'number' ? step : 1;
              var next = count + delta;
              if (next > maxVal) { triggerLimit(next); return false; }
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
              if (num > maxVal) { triggerLimit(num); return false; }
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
          var evTask = tasks[currentTaskIdx] || { title: '', description: '' };
          var evSub = getSubstepStats(currentTaskIdx);
          var evTitle = cfgEv.prompt || evTask.description || evTask.title || '';
          var evTopic = buildTopicContent(evTitle, options);
          var evShowKey = currentTaskIdx + '|' + evSub.subNum + '|' + evTopic;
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
                  var evalRes = invokeStageBoundary(function () {
                    return cfgEv.evaluate(opt, ctx);
                  });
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

                bridgeTrack('FT64773404', {
                  i_task_cnt: String(tasks.length),
                  i_achieve_task_cnt: String(getAchievedTaskCount()),
                  i_task_num: String(currentTaskIdx + 1),
                  i_task_name: String(evTask.title || ''),
                  i_sub_task_cnt: String(evSub.subCnt),
                  i_subtask_num: evSub.subNum,
                  i_subtask_name: evSub.subName,
                  i_topic_content: evTopic,
                  i_choice_content: String(opt.label !== undefined ? opt.label : opt.id),
                  i_answer_result: passed ? 'true' : 'false'
                });

                if (passed && cfgEv.keepVisibleOnPass !== true) {
                  // 遵循 controls-and-toast.md §1：阻断型证据辨析通过后立即隐藏底部选项组，再按需显示右下角“下一步”，杜绝碰撞与 56px 垂直抖动
                  clearEl(centerControls);
                }
                updateFooter();
                if (typeof cfgEv.onResult === 'function') {
                  invokeStageBoundary(function () {
                    cfgEv.onResult({
                      option: opt,
                      passed: passed,
                      feedback: feedback
                    });
                  });
                }
              });

              buttons.push(btn);
              group.appendChild(btn);
            })(options[i]);
          }

          box.appendChild(group);
          api.setBottomWidget(box);
          if (!shownQuizKeys[evShowKey]) {
            shownQuizKeys[evShowKey] = true;
            bridgeTrack('FT64773403', {
              i_task_cnt: String(tasks.length),
              i_achieve_task_cnt: String(getAchievedTaskCount()),
              i_task_num: String(currentTaskIdx + 1),
              i_task_name: String(evTask.title || ''),
              i_sub_task_cnt: String(evSub.subCnt),
              i_subtask_num: evSub.subNum,
              i_subtask_name: evSub.subName,
              i_topic_content: evTopic
            });
          }
          return box;
        }
      },

      // 自定义题型/原理标注/步骤点击/弹窗退出标准埋点钩子
      trackQuizShown: function (opts) {
        var cfgQ = opts || {};
        var t = tasks[currentTaskIdx] || { title: '', description: '' };
        var sub = getSubstepStats(currentTaskIdx);
        var topic = buildTopicContent(cfgQ.title || t.description || t.title || '', cfgQ.options || []);
        var showKey = currentTaskIdx + '|' + sub.subNum + '|' + topic;
        if (shownQuizKeys[showKey]) return false;
        shownQuizKeys[showKey] = true;
        return bridgeTrack('FT64773403', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_task_num: String(currentTaskIdx + 1),
          i_task_name: String(t.title || ''),
          i_sub_task_cnt: String(sub.subCnt),
          i_subtask_num: sub.subNum,
          i_subtask_name: sub.subName,
          i_topic_content: topic
        });
      },

      trackQuizAnswer: function (opts) {
        var cfgQ = opts || {};
        var t = tasks[currentTaskIdx] || { title: '', description: '' };
        var sub = getSubstepStats(currentTaskIdx);
        var topic = buildTopicContent(cfgQ.title || t.description || t.title || '', cfgQ.options || []);
        return bridgeTrack('FT64773404', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_task_num: String(currentTaskIdx + 1),
          i_task_name: String(t.title || ''),
          i_sub_task_cnt: String(sub.subCnt),
          i_subtask_num: sub.subNum,
          i_subtask_name: sub.subName,
          i_topic_content: topic,
          i_choice_content: String(cfgQ.choiceLabel !== undefined ? cfgQ.choiceLabel : (cfgQ.choiceContent || '')),
          i_answer_result: cfgQ.passed ? 'true' : 'false'
        });
      },

      trackPrincipleAnnotation: function () {
        var t = tasks[currentTaskIdx] || { title: '' };
        var sub = getSubstepStats(currentTaskIdx);
        return bridgeTrack('FT64773410', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_task_num: String(currentTaskIdx + 1),
          i_task_name: String(t.title || ''),
          i_sub_task_cnt: String(sub.subCnt),
          i_sub_achieve_task_cnt: String(sub.subDoneCnt),
          i_sub_task_num: sub.subNum,
          i_sub_task_name: sub.subName
        });
      },

      trackStepClick: function (taskIndexOrId) {
        var idx = currentTaskIdx;
        if (typeof taskIndexOrId === 'number' && taskIndexOrId >= 0 && taskIndexOrId < tasks.length) {
          idx = taskIndexOrId;
        } else if (typeof taskIndexOrId === 'string') {
          for (var i = 0; i < tasks.length; i++) {
            if (tasks[i].id === taskIndexOrId) { idx = i; break; }
          }
        }
        var t = tasks[idx] || { title: '' };
        var sub = getSubstepStats(idx);
        return bridgeTrack('FT64773411', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_task_num: String(idx + 1),
          i_task_name: String(t.title || ''),
          i_sub_task_cnt: String(sub.subCnt),
          i_sub_achieve_task_cnt: String(sub.subDoneCnt),
          i_sub_task_num: sub.subNum,
          i_sub_task_name: sub.subName
        });
      },

      trackSummaryChoice: function (choiceCode) {
        var code = String(choiceCode || '');
        if (code !== '1' && code !== '2' && code !== '3') return false;
        var ok = bridgeTrack('FT64773413', {
          i_task_cnt: String(tasks.length),
          i_achieve_task_cnt: String(getAchievedTaskCount()),
          i_achieve_task_info: buildAchieveTaskInfo(),
          i_choice_result: code
        });
        if (code === '3' && bridge) {
          bridge.requestExit();
        }
        return ok;
      },

      bridge: bridge,
      registerMedia: registerMedia,
      safePlayMedia: safePlayMedia,
      runBoundary: invokeStageBoundary,
      renderCanvas2d: renderCanvas2d,
      loadAssetImage: function (name, onReady, onError) {
        return loadManagedImage(api.asset(name), onReady, onError);
      },
      isReducedMotion: isReducedMotion,
      getViewport: getViewport,
      now: TX.clock.now,
      after: function (fn, ms) {
        return TX.clock.setTimeout(fn, ms);
      },
      cancelAfter: TX.clock.clearTimeout,
      raf: function (fn) {
        return TX.clock.requestAnimationFrame(fn);
      },
      cancelRaf: TX.clock.cancelAnimationFrame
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

    // Chromium 94 必需能力自检
    if (bridge) {
      var neededApis = ['Promise', 'PointerEvent', 'requestAnimationFrame', 'CustomEvent'];
      var missingApi = false;
      for (var ni = 0; ni < neededApis.length; ni++) {
        if (typeof global[neededApis[ni]] === 'undefined') { missingApi = true; break; }
      }
      if (missingApi) {
        bridge.error('unsupported_environment');
      }
    }

    // 挂载实验舞台并初始化第一步
    if (global.innerWidth < 900) {
      isCollapsed = true;
      currentPanelWidth = COLLAPSED_PANEL_WIDTH;
      mainLayout.classList.add('is-collapsed');
      btnCollapse.setAttribute('aria-expanded', 'false');
      btnCollapse.setAttribute('aria-label', '展开任务板块');
    }
    applyPanelWidth(currentPanelWidth);

    try {
      if (typeof stageHooks.mount === 'function') {
        stageHooks.mount(stageMount, api, getViewport());
      }
      enterCurrentStep();
      stageMounted = true;
    } catch (mountErr) {
      if (bridge) bridge.error('init_failed');
      throw mountErr;
    }

    // 首屏完成装配后立即向宿主声明 notifyReady（不等待 getContext）；
    // 同时立即登记 FT64773401（进入实验）进入 tx-bridge 统一 FIFO 缓冲队列，保证必在后续交互事件之前且随 getContext 落定带齐公共字段；
    // 若首屏已上报 unsupported_environment / init_failed，则不再上报 notifyReady 或 FT64773401。
    if (bridge && !(typeof bridge.hasError === 'function' && bridge.hasError())) {
      var armExperimentEnter = function () {
        if (typeof bridge.hasError === 'function' && bridge.hasError()) return;
        if (bridge.lifecycle.isActive()) {
          reportExperimentEnter();
        } else {
          var unsubEnter = bridge.lifecycle.subscribe(function (isNowActive) {
            if (isNowActive) {
              unsubEnter();
              if (!(typeof bridge.hasError === 'function' && bridge.hasError())) {
                reportExperimentEnter();
              }
            }
          });
        }
      };
      var emitReadyAndEnter = function () {
        if (typeof bridge.hasError === 'function' && bridge.hasError()) return;
        bridge.ready();
        armExperimentEnter();
      };
      if (typeof global.requestAnimationFrame === 'function') {
        global.requestAnimationFrame(emitReadyAndEnter);
      } else {
        emitReadyAndEnter();
      }
    }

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
