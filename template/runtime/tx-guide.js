(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  // C9 裁决：guide-hand.png 原图 188×153，缩至 96×78px 后指尖位于 (36, 28)
  var TIP_OFFSET_X = 36;
  var TIP_OFFSET_Y = 28;

  function createGuideManager(options) {
    var handEl = options.handEl;
    var isReducedMotion = options.isReducedMotion;
    var isBlocked = options.isBlocked;

    var currentGuide = null;
    var shownKeys = {};
    var idleTimerId = 0;
    var animRafId = 0;
    var staticTimerId = 0;
    var activePlayKey = null;
    var isPlaying = false;

    function hideHand() {
      handEl.style.opacity = '0';
      handEl.style.transform = 'translate(-999px, -999px)';
    }

    function cancel() {
      TX.clock.clearTimeout(idleTimerId);
      TX.clock.clearTimeout(staticTimerId);
      TX.clock.cancelAnimationFrame(animRafId);
      idleTimerId = 0;
      staticTimerId = 0;
      animRafId = 0;
      activePlayKey = null;
      isPlaying = false;
      hideHand();
    }

    function canRun(spec) {
      if (!spec || !spec.ready || !spec.targetKey) return false;
      if (document.hidden || isBlocked()) return false;
      if (shownKeys[spec.targetKey]) return false;
      return true;
    }

    function play(spec) {
      if (!canRun(spec) || currentGuide !== spec) return;
      var from = spec.getFromPoint ? spec.getFromPoint() : null;
      if (!from) return;

      var to = spec.type === 'drag' && spec.getToPoint ? spec.getToPoint() : null;
      if (spec.type === 'drag' && !to) return;

      activePlayKey = spec.targetKey;
      isPlaying = true;
      var fx = from.x - TIP_OFFSET_X;
      var fy = from.y - TIP_OFFSET_Y;

      if (isReducedMotion()) {
        handEl.style.transform = 'translate(' + fx + 'px, ' + fy + 'px)';
        handEl.style.opacity = '0.95';
        staticTimerId = TX.clock.setTimeout(function () {
          if (activePlayKey === spec.targetKey) {
            shownKeys[spec.targetKey] = true;
            cancel();
          }
        }, 1200);
        return;
      }

      var start = TX.clock.now();
      var duration = spec.type === 'drag' ? 2000 : 1950; // 点击 3×650ms，拖拽 2000ms

      function tick(now) {
        if (activePlayKey !== spec.targetKey || currentGuide !== spec || isBlocked()) {
          cancel();
          return;
        }
        var t = (now - start) / duration;
        if (t >= 1) {
          shownKeys[spec.targetKey] = true;
          cancel();
          return;
        }

        // 每帧重算起点/终点，避免缩放或侧栏联动时错位
        var curFrom = spec.getFromPoint ? spec.getFromPoint() : from;
        if (!curFrom) {
          cancel();
          return;
        }
        var x = curFrom.x - TIP_OFFSET_X;
        var y = curFrom.y - TIP_OFFSET_Y;
        var opacity = 1;

        if (t < 0.1) {
          opacity = t / 0.1;
        } else if (t > 0.88) {
          opacity = Math.max(0, (1 - t) / 0.12);
        }

        if (spec.type === 'click') {
          // 3 次模拟点击脉冲
          var cycle = (t * 3) % 1;
          var press = cycle < 0.5 ? Math.sin(cycle * 2 * Math.PI) : 0;
          y = y + Math.max(0, press) * 7;
        } else {
          var curTo = spec.getToPoint ? spec.getToPoint() : to;
          if (!curTo) {
            cancel();
            return;
          }
          var tx = curTo.x - TIP_OFFSET_X;
          var ty = curTo.y - TIP_OFFSET_Y;
          var moveT = (t - 0.12) / 0.72;
          if (moveT < 0) moveT = 0;
          if (moveT > 1) moveT = 1;
          var eased = moveT * moveT * (3 - 2 * moveT);
          x = x + (tx - x) * eased;
          y = y + (ty - y) * eased;
        }

        handEl.style.transform = 'translate(' + Math.round(x) + 'px, ' + Math.round(y) + 'px)';
        handEl.style.opacity = String(opacity);
        animRafId = TX.clock.requestAnimationFrame(tick);
      }

      animRafId = TX.clock.requestAnimationFrame(tick);
    }

    function schedule() {
      cancel();
      if (!canRun(currentGuide)) return;
      var spec = currentGuide;
      idleTimerId = TX.clock.setTimeout(function () {
        play(spec);
      }, 5000);
    }

    function setTarget(spec) {
      currentGuide = spec || null;
      schedule();
    }

    function notifyActivity() {
      schedule();
    }

    function resetHistory() {
      shownKeys = {};
      schedule();
    }

    function getState() {
      return {
        activeKey: activePlayKey,
        isPlaying: isPlaying,
        targetKey: currentGuide ? currentGuide.targetKey : null,
        shownKeys: Object.keys(shownKeys)
      };
    }

    return {
      setTarget: setTarget,
      notifyActivity: notifyActivity,
      cancel: cancel,
      resetHistory: resetHistory,
      getState: getState
    };
  }

  TX.createGuideManager = createGuideManager;
})(window);
