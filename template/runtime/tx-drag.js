(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  function clamp(val, lo, hi) {
    if (val < lo) return lo;
    if (val > hi) return hi;
    return val;
  }

  function rectsIntersect(a, b) {
    return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  }

  function expandRect(r, bleed) {
    return {
      left: r.left - bleed,
      top: r.top - bleed,
      right: r.right + bleed,
      bottom: r.bottom + bleed
    };
  }

  function computeBleed(rect, requested) {
    var w = Math.max(0, rect.right - rect.left);
    var h = Math.max(0, rect.bottom - rect.top);
    var shortSide = w < h ? w : h;
    var base = typeof requested === 'number' ? requested : 8;
    var b = clamp(base, 6, 10);
    if (shortSide > 100) {
      var cap = Math.min(12, Math.floor(shortSide * 0.08));
      if (b > cap && cap >= 6) b = cap;
    }
    return b;
  }

  function createDragManager(options) {
    var stageEl = options.stageEl;
    var isReducedMotion = options.isReducedMotion;
    var isModalOpen = options.isModalOpen;
    var onUserActivity = options.onUserActivity;
    var onDropAccepted = options.onDropAccepted;
    var onDropRejected = options.onDropRejected;

    var registry = {}; // id -> config
    var activeTarget = null;
    var activeDrag = null; // { id, cfg, startX, startY, originLeft, originTop, lastDx, lastDy, moved, inputType, pointerId }
    var activeMotion = null; // { rafId, el, onCancelRestore }
    var selectedId = null; // 点击兜底：先点源，再点目标
    var lastTouchTime = 0;

    function supportsPassive() {
      var supported = false;
      try {
        var opts = Object.defineProperty({}, 'passive', {
          get: function () { supported = true; return true; }
        });
        global.addEventListener('__tx_passive_probe__', null, opts);
        global.removeEventListener('__tx_passive_probe__', null, opts);
      } catch (e) {}
      return supported;
    }

    var captureNonPassive = supportsPassive() ? { capture: true, passive: false } : true;

    function readElPos(el) {
      var left = parseFloat(el.style.left);
      var top = parseFloat(el.style.top);
      if (isNaN(left) || isNaN(top)) {
        var r = el.getBoundingClientRect();
        var sr = stageEl.getBoundingClientRect();
        left = r.left - sr.left;
        top = r.top - sr.top;
      }
      return { x: left, y: top };
    }

    function writeElPos(el, x, y) {
      el.style.left = x + 'px';
      el.style.top = y + 'px';
    }

    function clearSelected() {
      if (selectedId && registry[selectedId]) {
        registry[selectedId].el.classList.remove('is-selected-drag');
      }
      selectedId = null;
    }

    function cancelMotion() {
      if (activeMotion) {
        TX.clock.cancelAnimationFrame(activeMotion.rafId);
        activeMotion = null;
      }
    }

    function animateEl(el, fromX, fromY, toX, toY, durationMs, onDone) {
      cancelMotion();
      var reduced = isReducedMotion();
      if (reduced || durationMs <= 0) {
        writeElPos(el, toX, toY);
        if (typeof onDone === 'function') onDone();
        return;
      }
      var start = TX.clock.now();
      var motion = { rafId: 0, el: el };
      activeMotion = motion;

      function step(now) {
        if (activeMotion !== motion) return;
        var t = clamp((now - start) / durationMs, 0, 1);
        var eased = 1 - Math.pow(1 - t, 3);
        writeElPos(el, fromX + (toX - fromX) * eased, fromY + (toY - fromY) * eased);
        if (t < 1) {
          motion.rafId = TX.clock.requestAnimationFrame(step);
        } else {
          activeMotion = null;
          if (typeof onDone === 'function') onDone();
        }
      }
      motion.rafId = TX.clock.requestAnimationFrame(step);
    }

    function isTargetEligible(dragId) {
      if (!activeTarget) return false;
      if (!activeTarget.acceptDragIds || !activeTarget.acceptDragIds.length) return false;
      return activeTarget.acceptDragIds.indexOf(dragId) !== -1;
    }

    function checkContact(cfg, target) {
      if (!cfg || !target) return false;
      var objRect = cfg.getVisibleRect();
      var tgtRect = target.getVisibleRect();
      if (!objRect || !tgtRect) return false;
      var bleed = computeBleed(tgtRect, target.bleedPx);
      var expanded = expandRect(tgtRect, bleed);
      // 任意边缘接触或部分重叠即算命中
      return rectsIntersect(objRect, expanded);
    }

    function snapAndAccept(cfg, target) {
      clearSelected();
      var from = readElPos(cfg.el);
      var pose = target.getSnapPose(cfg.id);
      var toX = pose && typeof pose.x === 'number' ? pose.x : from.x;
      var toY = pose && typeof pose.y === 'number' ? pose.y : from.y;
      if (!(pose && pose.allowOutside === true) && stageEl) {
        var sr = stageEl.getBoundingClientRect();
        var maxX = Math.max(0, sr.width - cfg.el.offsetWidth);
        var maxY = Math.max(0, sr.height - cfg.el.offsetHeight);
        toX = clamp(toX, 0, maxX);
        toY = clamp(toY, 0, maxY);
      }
      var targetId = target.id;
      animateEl(cfg.el, from.x, from.y, toX, toY, 220, function () {
        if (pose && typeof pose.rotateDeg === 'number') {
          cfg.el.style.transform = 'rotate(' + pose.rotateDeg + 'deg)';
        }
        if (typeof onDropAccepted === 'function') {
          onDropAccepted(cfg.id, targetId);
        }
      });
    }

    function returnToOrigin(cfg, originX, originY, rejected) {
      var from = readElPos(cfg.el);
      if (typeof cfg.onReturnStart === 'function') cfg.onReturnStart();
      animateEl(cfg.el, from.x, from.y, originX, originY, 220, function () {
        if (typeof cfg.onReturnEnd === 'function') cfg.onReturnEnd();
        if (rejected && typeof onDropRejected === 'function') {
          onDropRejected(cfg.id, activeTarget ? activeTarget.id : null);
        }
      });
    }

    function detachGlobalMoveListeners() {
      global.removeEventListener('mousemove', onMouseMove, true);
      global.removeEventListener('mouseup', onMouseUp, true);
      global.removeEventListener('touchmove', onTouchMove, captureNonPassive);
      global.removeEventListener('touchend', onTouchEnd, true);
      global.removeEventListener('touchcancel', onTouchCancel, true);
      global.removeEventListener('pointercancel', onPointerCancel, true);
    }

    function finishDragCleanup(restoreOrigin) {
      if (!activeDrag) return null;
      var d = activeDrag;
      activeDrag = null;
      detachGlobalMoveListeners();
      d.cfg.el.classList.remove('is-dragging');
      if (restoreOrigin) {
        writeElPos(d.cfg.el, d.originLeft, d.originTop);
        if (typeof d.cfg.onReturnEnd === 'function') d.cfg.onReturnEnd();
      }
      return d;
    }

    function cancelActiveDrag() {
      cancelMotion();
      clearSelected();
      finishDragCleanup(true);
    }

    function updateDragPosition(clientX, clientY) {
      if (!activeDrag) return;
      var dx = clientX - activeDrag.startX;
      var dy = clientY - activeDrag.startY;
      if (!activeDrag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      activeDrag.moved = true;
      activeDrag.lastDx = dx;
      activeDrag.lastDy = dy;

      var sr = stageEl.getBoundingClientRect();
      var el = activeDrag.cfg.el;
      var maxX = Math.max(0, sr.width - el.offsetWidth);
      var maxY = Math.max(0, sr.height - el.offsetHeight);
      var nx = clamp(activeDrag.originLeft + dx, 0, maxX);
      var ny = clamp(activeDrag.originTop + dy, 0, maxY);
      writeElPos(el, nx, ny);
      if (typeof activeDrag.cfg.onDragMove === 'function') {
        activeDrag.cfg.onDragMove(nx - activeDrag.originLeft, ny - activeDrag.originTop);
      }
    }

    function completeDragInteraction() {
      var d = finishDragCleanup(false);
      if (!d) return;
      if (!d.moved) {
        if (typeof d.cfg.onTap === 'function') {
          clearSelected();
          d.cfg.onTap();
          return;
        }
        // 点选兜底：轻点选中源器材
        if (selectedId === d.id) {
          clearSelected();
        } else {
          clearSelected();
          if (isTargetEligible(d.id)) {
            selectedId = d.id;
            d.cfg.el.classList.add('is-selected-drag');
          }
        }
        return;
      }

      if (isTargetEligible(d.id) && checkContact(d.cfg, activeTarget)) {
        snapAndAccept(d.cfg, activeTarget);
      } else {
        returnToOrigin(d.cfg, d.originLeft, d.originTop, true);
      }
    }

    function onMouseMove(e) {
      if (!activeDrag || activeDrag.inputType !== 'mouse') return;
      updateDragPosition(e.clientX, e.clientY);
    }

    function onMouseUp() {
      if (!activeDrag || activeDrag.inputType !== 'mouse') return;
      completeDragInteraction();
    }

    function onTouchMove(e) {
      if (!activeDrag || activeDrag.inputType !== 'touch') return;
      if (e.touches && e.touches.length > 1) {
        cancelActiveDrag();
        return;
      }
      if (e.cancelable !== false) e.preventDefault();
      var t = e.changedTouches && e.changedTouches[0];
      if (t) updateDragPosition(t.clientX, t.clientY);
    }

    function onTouchEnd(e) {
      if (!activeDrag || activeDrag.inputType !== 'touch') return;
      var t = e.changedTouches && e.changedTouches[0];
      if (t) updateDragPosition(t.clientX, t.clientY);
      completeDragInteraction();
    }

    function onTouchCancel() {
      if (!activeDrag) return;
      cancelActiveDrag();
    }

    function onPointerCancel() {
      if (!activeDrag) return;
      cancelActiveDrag();
    }

    function startDrag(cfg, inputType, clientX, clientY) {
      if (activeDrag || activeMotion || isModalOpen()) return;
      if (cfg.enabled === false) return;
      if (!isTargetEligible(cfg.id)) return;
      if (typeof onUserActivity === 'function') onUserActivity();

      var pos = readElPos(cfg.el);
      activeDrag = {
        id: cfg.id,
        cfg: cfg,
        startX: clientX,
        startY: clientY,
        originLeft: pos.x,
        originTop: pos.y,
        lastDx: 0,
        lastDy: 0,
        moved: false,
        inputType: inputType
      };
      cfg.el.classList.add('is-dragging');
      if (typeof cfg.onDragStart === 'function') cfg.onDragStart();

      if (inputType === 'mouse') {
        global.addEventListener('mousemove', onMouseMove, true);
        global.addEventListener('mouseup', onMouseUp, true);
      } else {
        global.addEventListener('touchmove', onTouchMove, captureNonPassive);
        global.addEventListener('touchend', onTouchEnd, true);
        global.addEventListener('touchcancel', onTouchCancel, true);
      }
      global.addEventListener('pointercancel', onPointerCancel, true);
    }

    // 舞台点击兜底：已点选源器材 → 点有效目标区域即完成放置
    stageEl.addEventListener('click', function (e) {
      if (!selectedId || activeDrag || activeMotion || isModalOpen()) return;
      var cfg = registry[selectedId];
      if (!cfg || cfg.el.contains(e.target)) return;
      if (!isTargetEligible(selectedId)) {
        clearSelected();
        return;
      }
      var tgtRect = activeTarget.getVisibleRect();
      if (!tgtRect) return;
      var bleed = computeBleed(tgtRect, activeTarget.bleedPx);
      var exp = expandRect(tgtRect, bleed);
      if (e.clientX >= exp.left && e.clientX <= exp.right && e.clientY >= exp.top && e.clientY <= exp.bottom) {
        snapAndAccept(cfg, activeTarget);
      }
    });

    // 全路径防卡死收尾（窗口失焦 / 页面隐藏）
    global.addEventListener('blur', cancelActiveDrag);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) cancelActiveDrag();
    });

    function registerDraggable(cfg) {
      if (!cfg || !cfg.id || !cfg.el) return function () {};
      var el = cfg.el;
      el.style.touchAction = 'none';
      if (cfg.ariaLabel) {
        el.setAttribute('aria-label', cfg.ariaLabel);
      }
      el.setAttribute('data-tx-draggable', cfg.id);
      registry[cfg.id] = cfg;

      function onMouseDown(e) {
        if (e.button !== 0) return;
        if (Date.now() - lastTouchTime < 500) return; // 过滤触控后幽灵 mouse 事件
        startDrag(cfg, 'mouse', e.clientX, e.clientY);
      }

      function onTouchStart(e) {
        lastTouchTime = Date.now();
        if (e.touches && e.touches.length > 1) return;
        if (activeDrag || activeMotion || isModalOpen()) return;
        if (cfg.enabled === false || !isTargetEligible(cfg.id)) return;
        var t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        if (e.cancelable !== false) e.preventDefault();
        startDrag(cfg, 'touch', t.clientX, t.clientY);
      }

      function onKeyDown(e) {
        var key = e.key || '';
        var code = e.keyCode || 0;
        if (key === 'Escape' || code === 27) {
          cancelActiveDrag();
          return;
        }
        if (key === 'Enter' || key === ' ' || code === 13 || code === 32) {
          e.preventDefault();
          if (activeDrag || activeMotion || isModalOpen()) return;
          if (typeof onUserActivity === 'function') onUserActivity();
          if (isTargetEligible(cfg.id)) {
            snapAndAccept(cfg, activeTarget);
          }
        }
      }

      el.addEventListener('mousedown', onMouseDown);
      el.addEventListener('touchstart', onTouchStart, captureNonPassive);
      el.addEventListener('keydown', onKeyDown);

      return function unregister() {
        if (activeDrag && activeDrag.id === cfg.id) cancelActiveDrag();
        if (selectedId === cfg.id) clearSelected();
        el.removeEventListener('mousedown', onMouseDown);
        el.removeEventListener('touchstart', onTouchStart, captureNonPassive);
        el.removeEventListener('keydown', onKeyDown);
        delete registry[cfg.id];
      };
    }

    function setActiveDropTarget(target) {
      activeTarget = target || null;
      if (selectedId && !isTargetEligible(selectedId)) {
        clearSelected();
      }
    }

    function getState() {
      return {
        activeTargetId: activeTarget ? activeTarget.id : null,
        draggingId: activeDrag ? activeDrag.id : null,
        selectedId: selectedId,
        registeredIds: Object.keys(registry)
      };
    }

    return {
      registerDraggable: registerDraggable,
      setActiveDropTarget: setActiveDropTarget,
      cancelActiveDrag: cancelActiveDrag,
      getState: getState
    };
  }

  TX.createDragManager = createDragManager;
})(window);
