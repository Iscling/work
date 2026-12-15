(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  // Android 宿主 JSBridge 传输协议集中配置区：
  // 当前暂复用趣味实验 Bridge v1 通道；后续 App 升级小科/生物专属 JSBridge 协议时，仅需修改此处映射即可全仓生效。
  var TRANSPORT_CONFIG = {
    contractVersion: 1,
    transportGlobal: 'nbLabFunTransport',
    bindGlobal: '__nbLabFunBind',
    helloType: 'nbLabFunHello',
    readyEvent: 'nbLabFunReady',
    errorEvent: 'nbLabFunError',
    exitEvent: 'exitRequested',
    trackEvent: 'nbLabTrack',
    lifecycleEvent: 'nbLabLifecycle',
    hostLifecycleGlobal: 'nbLabHostLifecycle',
    willCloseEvent: 'nbLabWillClose'
  };

  var ERROR_CODES = {
    init_failed: true,
    critical_asset_failed: true,
    runtime_fatal: true,
    unsupported_environment: true
  };

  // 小学科学&生物实验页面 14 个埋点操作码白名单（FT64773401 - FT64773414）
  var OP_CODES = {};
  for (var idx = 1; idx <= 14; idx++) {
    OP_CODES['FT647734' + (idx < 10 ? '0' + idx : String(idx))] = true;
  }

  // 单字段长度上限：i_achieve_task_info 含全部任务与子任务 JSON 结构，放宽至 4096；其余字段 1024；总载荷 <= 16KB
  var MAX_FIELD_KEYS = 32;
  var DEFAULT_FIELD_MAX_LEN = 1024;
  var LONG_FIELD_LIMITS = {
    i_achieve_task_info: 4096
  };
  var MAX_DETAIL_BYTES = 16 * 1024;

  function createBridge(target, page) {
    target = target || global;
    page = page || document;

    var state = 'pending';
    var errorSent = false;
    var exitSent = false;
    var willCloseSent = false;
    var hostState;
    var active;
    var activeListeners = [];
    var willCloseCallbacks = [];

    var transport = target[TRANSPORT_CONFIG.transportGlobal];
    var hasHostTransport = !!(transport && typeof transport.postMessage === 'function');

    if (hasHostTransport && typeof target[TRANSPORT_CONFIG.bindGlobal] !== 'function') {
      if (!target[TRANSPORT_CONFIG.hostLifecycleGlobal]) {
        target[TRANSPORT_CONFIG.hostLifecycleGlobal] = { state: 'background' };
      }
      var token = null;
      var bindingOrder = 0;
      var pending = [];

      function forward(type, detail) {
        var item = { type: type, detail: detail };
        if (!token) {
          if (type === TRANSPORT_CONFIG.trackEvent) {
            var trackCount = 0;
            for (var p = 0; p < pending.length; p++) {
              if (pending[p].type === type) trackCount++;
            }
            if (trackCount < 64) pending.push(item);
          } else {
            var exists = false;
            for (var q = 0; q < pending.length; q++) {
              if (pending[q].type === type) { exists = true; break; }
            }
            if (!exists) pending.push(item);
          }
          return;
        }
        try {
          transport.postMessage(JSON.stringify({ token: token, type: item.type, detail: item.detail }));
        } catch (e) { /* 无宿主或通道异常时不阻断实验 */ }
      }

      var forwardTypes = [
        TRANSPORT_CONFIG.readyEvent,
        TRANSPORT_CONFIG.errorEvent,
        TRANSPORT_CONFIG.exitEvent,
        TRANSPORT_CONFIG.trackEvent
      ];
      for (var fi = 0; fi < forwardTypes.length; fi++) {
        (function (evtType) {
          target.addEventListener(evtType, function (event) {
            forward(evtType, event && event.detail !== undefined ? event.detail : null);
          });
        })(forwardTypes[fi]);
      }

      target[TRANSPORT_CONFIG.bindGlobal] = function (value, order) {
        if (typeof value !== 'string' || !value || !Number.isSafeInteger(order) || order <= bindingOrder) {
          return false;
        }
        bindingOrder = order;
        token = value;
        var queued = pending;
        pending = [];
        for (var qi = 0; qi < queued.length; qi++) {
          forward(queued[qi].type, queued[qi].detail);
        }
        return true;
      };

      try {
        transport.postMessage(JSON.stringify({ type: TRANSPORT_CONFIG.helloType }));
      } catch (e) { /* 提交后仍可由宿主主动绑定 */ }
    }

    function updateActive() {
      var next = hostState !== 'background' && !page.hidden;
      if (active === next) return;
      active = next;
      var list = activeListeners.slice();
      for (var i = 0; i < list.length; i++) {
        try { list[i](next); } catch (e) { /* 单个监听异常不阻断其他订阅方 */ }
      }
    }

    function acceptLifecycle(detail) {
      if (!detail || (detail.state !== 'background' && detail.state !== 'foreground')) return;
      hostState = detail.state;
      updateActive();
    }

    target.addEventListener(TRANSPORT_CONFIG.lifecycleEvent, function (event) {
      acceptLifecycle(event ? event.detail : null);
    });
    page.addEventListener('visibilitychange', updateActive);
    acceptLifecycle(target[TRANSPORT_CONFIG.hostLifecycleGlobal]);
    updateActive();

    var lifecycle = Object.freeze({
      isActive: function () { return !!active; },
      subscribe: function (listener) {
        if (typeof listener !== 'function') return function () {};
        activeListeners.push(listener);
        return function () {
          var pos = activeListeners.indexOf(listener);
          if (pos >= 0) activeListeners.splice(pos, 1);
        };
      }
    });

    // 可见前景计时器：仅在页面可见且宿主非后台期间累计秒数
    var accumulated = 0;
    var since = active ? (target.performance ? target.performance.now() : Date.now()) : null;
    lifecycle.subscribe(function (isNowActive) {
      var now = target.performance ? target.performance.now() : Date.now();
      if (isNowActive && since === null) since = now;
      if (!isNowActive && since !== null) {
        accumulated += now - since;
        since = null;
      }
    });

    var pageTimer = Object.freeze({
      seconds: function () {
        var now = target.performance ? target.performance.now() : Date.now();
        var elapsed = since === null ? 0 : (now - since);
        return Math.max(0, Math.round((accumulated + elapsed) / 1000));
      }
    });

    target.addEventListener(TRANSPORT_CONFIG.willCloseEvent, function () {
      if (willCloseSent) return;
      willCloseSent = true;
      var cbs = willCloseCallbacks.slice();
      for (var i = 0; i < cbs.length; i++) {
        try { cbs[i](); } catch (e) { /* 其余退出回调仍须交出 */ }
      }
    });

    function emit(type, detail) {
      try {
        var evt = detail === undefined
          ? new CustomEvent(type)
          : new CustomEvent(type, { detail: detail });
        target.dispatchEvent(evt);
        return true;
      } catch (e) {
        return false;
      }
    }

    return Object.freeze({
      config: Object.freeze(Object.assign({}, TRANSPORT_CONFIG)),
      hasHost: function () {
        return !!(target[TRANSPORT_CONFIG.transportGlobal] && typeof target[TRANSPORT_CONFIG.transportGlobal].postMessage === 'function');
      },
      ready: function () {
        if (state !== 'pending') return false;
        state = 'ready';
        return emit(TRANSPORT_CONFIG.readyEvent, { contractVersion: TRANSPORT_CONFIG.contractVersion });
      },
      error: function (code) {
        if (!ERROR_CODES[code] || errorSent) return false;
        errorSent = true;
        state = 'failed';
        return emit(TRANSPORT_CONFIG.errorEvent, { contractVersion: TRANSPORT_CONFIG.contractVersion, code: code });
      },
      track: function (opCode, fields) {
        if (!OP_CODES[opCode]) return false;
        var source = fields === undefined ? {} : fields;
        if (!source || typeof source !== 'object' || Array.isArray(source)) return false;
        var keys = Object.keys(source);
        if (keys.length > MAX_FIELD_KEYS) return false;
        var asStrings = {};
        for (var i = 0; i < keys.length; i++) {
          var key = keys[i];
          var val = source[key];
          if (key.length > DEFAULT_FIELD_MAX_LEN || val === null || val === undefined || typeof val === 'object') {
            return false;
          }
          var text = String(val);
          var maxLen = LONG_FIELD_LIMITS[key] || DEFAULT_FIELD_MAX_LEN;
          if (text.length > maxLen) return false;
          asStrings[key] = text;
        }
        var detail = { opCode: opCode, fields: asStrings };
        if (JSON.stringify(detail).length > MAX_DETAIL_BYTES) return false;
        return emit(TRANSPORT_CONFIG.trackEvent, detail);
      },
      requestExit: function () {
        if (exitSent) return false;
        exitSent = true;
        return emit(TRANSPORT_CONFIG.exitEvent);
      },
      onWillClose: function (callback) {
        if (typeof callback !== 'function' || willCloseSent) return false;
        willCloseCallbacks.push(callback);
        return true;
      },
      lifecycle: lifecycle,
      pageTimer: pageTimer
    });
  }

  var bridge = createBridge(global, document);
  TX.bridge = bridge;
  global.NBLabScienceBridge = bridge;
})(window);
