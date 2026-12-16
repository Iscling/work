(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};
  var virtualMode = false;
  var virtualNow = 0;
  var nextId = 1;
  var timers = [];
  var rafQueue = [];
  var errorHandler = null;

  function setErrorHandler(fn) {
    errorHandler = typeof fn === 'function' ? fn : null;
  }

  function invokeSafe(fn, arg, hasArg) {
    if (typeof fn !== 'function') return;
    try {
      return hasArg ? fn(arg) : fn();
    } catch (err) {
      if (typeof errorHandler === 'function') {
        try {
          if (errorHandler(err) === true) return;
        } catch (handlerErr) {}
      }
      throw err;
    }
  }

  function realNow() {
    if (global.performance && typeof global.performance.now === 'function') {
      return global.performance.now();
    }
    return Date.now();
  }

  function now() {
    return virtualMode ? virtualNow : realNow();
  }

  function setTimeoutFn(fn, delay) {
    var ms = typeof delay === 'number' && delay > 0 ? delay : 0;
    if (!virtualMode) {
      return global.setTimeout(function () {
        invokeSafe(fn, undefined, false);
      }, ms);
    }
    var id = nextId++;
    timers.push({ id: id, at: virtualNow + ms, fn: fn, cancelled: false });
    return id;
  }

  function clearTimeoutFn(id) {
    if (!id) return;
    if (!virtualMode) {
      global.clearTimeout(id);
      return;
    }
    for (var i = 0; i < timers.length; i++) {
      if (timers[i].id === id) {
        timers[i].cancelled = true;
        break;
      }
    }
  }

  function rafFn(fn) {
    if (!virtualMode) {
      if (typeof global.requestAnimationFrame === 'function') {
        return global.requestAnimationFrame(function (ts) {
          invokeSafe(fn, ts, true);
        });
      }
      return global.setTimeout(function () {
        invokeSafe(fn, realNow(), true);
      }, 16);
    }
    var id = nextId++;
    rafQueue.push({ id: id, at: virtualNow + 16, fn: fn, cancelled: false });
    return id;
  }

  function cancelRafFn(id) {
    if (!id) return;
    if (!virtualMode) {
      if (typeof global.cancelAnimationFrame === 'function') {
        global.cancelAnimationFrame(id);
      } else {
        global.clearTimeout(id);
      }
      return;
    }
    for (var i = 0; i < rafQueue.length; i++) {
      if (rafQueue[i].id === id) {
        rafQueue[i].cancelled = true;
        break;
      }
    }
  }

  function enableVirtualClock() {
    virtualMode = true;
    virtualNow = 0;
    timers = [];
    rafQueue = [];
  }

  function advance(ms) {
    if (!virtualMode) return;
    var target = virtualNow + (ms > 0 ? ms : 0);
    var guard = 0;
    while (guard < 5000) {
      guard++;
      var nextTimerIdx = -1;
      var nextRafIdx = -1;
      var earliest = target + 1;
      var i;

      for (i = 0; i < timers.length; i++) {
        if (!timers[i].cancelled && timers[i].at <= target && timers[i].at < earliest) {
          earliest = timers[i].at;
          nextTimerIdx = i;
          nextRafIdx = -1;
        }
      }
      for (i = 0; i < rafQueue.length; i++) {
        if (!rafQueue[i].cancelled && rafQueue[i].at <= target && rafQueue[i].at < earliest) {
          earliest = rafQueue[i].at;
          nextRafIdx = i;
          nextTimerIdx = -1;
        }
      }

      if (nextTimerIdx === -1 && nextRafIdx === -1) break;
      virtualNow = earliest;

      if (nextTimerIdx !== -1) {
        var t = timers[nextTimerIdx];
        timers.splice(nextTimerIdx, 1);
        if (!t.cancelled) invokeSafe(t.fn, undefined, false);
      } else if (nextRafIdx !== -1) {
        var r = rafQueue[nextRafIdx];
        rafQueue.splice(nextRafIdx, 1);
        if (!r.cancelled) invokeSafe(r.fn, virtualNow, true);
      }
    }
    virtualNow = target;
  }

  TX.clock = {
    now: now,
    setTimeout: setTimeoutFn,
    clearTimeout: clearTimeoutFn,
    requestAnimationFrame: rafFn,
    cancelAnimationFrame: cancelRafFn,
    setErrorHandler: setErrorHandler,
    enableVirtualClock: enableVirtualClock,
    advance: advance,
    isVirtual: function () { return virtualMode; }
  };
})(window);
