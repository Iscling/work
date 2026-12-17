/**
 * ExperimentHost API v1.0 零依赖参考桥接模块（Chromium 94+ 兼容，UMD/IIFE 双形态）
 *
 * 职责范围（与实验类型及前端框架完全解耦）：
 * 1. 先监听 experimentHostReady 再同步检查 window.ExperimentHost（严格校验 apiVersion === 1，5s 超时独立可玩）
 * 2. 并行拉取 getContext({ textbookSubjectCode })，绝不阻塞 notifyReady()
 * 3. 自动组装 15 个公共字段并执行跨学科教材过滤（绝不伪造 i_user_id / i_experiment_id）
 * 4. 单一 128 条 FIFO 缓冲队列，保证慢上下文或提前关闭时按真实发生顺序提交且带齐公共字段
 * 5. UTF-8 256 KiB 载荷校验 + Object.create(null) 防 __proto__ 原型污染
 * 6. 内置 visibilitychange 前台可见计时器 + H5 媒体生命周期托管（MEDIA-01..08）
 *
 * 典型用法（在实验入口最早期调用 init，确保早到宿主也能带上正确学科编码）：
 *   var bridge = ExperimentBridgeRef.init({
 *     title: '光对鼠妇生活的影响',
 *     subject: 'biology' // 'primary-science' -> '19' | 'biology' -> '13' | 或直接传 subjectCode
 *   });
 *   bridge.ready();
 *   bridge.track('YOUR_OP_CODE', { field_key: 'value' }); // 按对应实验类型 tracking.md 传入字符串字段
 */
(function (root, factory) {
  var win = typeof window !== 'undefined' ? window : root;
  var api = factory(win);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (win && typeof win === 'object') {
    win.ExperimentBridgeRef = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (global) {
  'use strict';

  var EXPECTED_API_VERSION = 1;
  var HOST_WAIT_TIMEOUT_MS = 5000;
  var CONTEXT_WAIT_TIMEOUT_MS = 5000;
  var MAX_TRACK_UTF8_BYTES = 262144; // 256 KiB
  var MAX_PENDING_TRACKS = 128;

  var ERROR_CODES = {
    init_failed: true,
    critical_asset_failed: true,
    runtime_fatal: true,
    unsupported_environment: true
  };

  var SUBJECT_CODE_MAP = {
    'primary-science': '19',
    science: '19',
    biology: '13'
  };

  function toText(val) {
    return val === null || val === undefined ? '' : String(val);
  }

  function setOwnString(dict, key, value) {
    Object.defineProperty(dict, key, {
      value: value,
      enumerable: true,
      writable: true,
      configurable: true
    });
  }

  function utf8ByteLength(str) {
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(str).length;
    }
    var bytes = 0;
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code <= 0x7F) bytes += 1;
      else if (code <= 0x7FF) bytes += 2;
      else if (code >= 0xD800 && code <= 0xDBFF && i + 1 < str.length) {
        bytes += 4;
        i++;
      } else bytes += 3;
    }
    return bytes;
  }

  function cloneOwnFieldsSnapshot(ownFields) {
    if (ownFields === undefined) return Object.create(null);
    if (!ownFields || typeof ownFields !== 'object' || Array.isArray(ownFields)) return null;
    var snap = Object.create(null);
    var keys = Object.keys(ownFields);
    for (var i = 0; i < keys.length; i++) {
      var key = keys[i];
      var val = ownFields[key];
      if (val === null || val === undefined || typeof val === 'object') return null;
      setOwnString(snap, key, String(val));
    }
    return snap;
  }

  function resolveSubjectCode(options) {
    if (!options || typeof options !== 'object') return null;
    if (typeof options.subjectCode === 'string' && /^\S+$/.test(options.subjectCode)) {
      return options.subjectCode;
    }
    if (typeof options.subject === 'string' && SUBJECT_CODE_MAP[options.subject]) {
      return SUBJECT_CODE_MAP[options.subject];
    }
    return null;
  }

  function createBridge(options, targetWin, targetDoc) {
    var target = targetWin || global;
    var page = targetDoc || (target && target.document) || null;
    var opts = options || {};

    var metaFallback = {
      title: typeof opts.title === 'string' ? opts.title : '',
      subjectCode: resolveSubjectCode(opts),
      textbookSubjectCode: typeof opts.textbookSubjectCode === 'string' && /^\S+$/.test(opts.textbookSubjectCode)
        ? opts.textbookSubjectCode
        : null
    };

    var host = null;
    var hostSettled = false;
    var hostWaitTimer = 0;
    var context = null;
    var contextRequested = false;
    var contextSettled = false;
    var contextWaitTimer = 0;
    var contextCallbacks = [];

    var pageReady = false;
    var readySent = false;
    var errorSent = false;
    var pendingErrorCode = null;
    var beforeCloseFired = false;
    var beforeCloseCallbacks = [];
    var hostUnsubscribeBeforeClose = null;
    var pendingTracks = [];

    // === H5 媒体生命周期托管（协议 §8 / MEDIA-01..08） ===
    var managedMedia = [];

    function registerMedia(mediaOrCtrl, mediaOpts) {
      if (!mediaOrCtrl) return function () {};
      var entry = {
        target: mediaOrCtrl,
        pauseOnHidden: !(mediaOpts && mediaOpts.pauseOnHidden === false)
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
        var m = item && item.target;
        if (!m) continue;
        handled.push(m);
        if (forClose) {
          if (typeof m.cleanup === 'function') {
            try { m.cleanup(); } catch (e) {}
          } else {
            try { if (typeof m.pause === 'function') m.pause(); } catch (e) {}
            try { if (typeof m.currentTime === 'number') m.currentTime = 0; } catch (e) {}
          }
        } else if (item.pauseOnHidden) {
          try {
            if (typeof m.pause === 'function' && (m.paused === undefined || !m.paused)) {
              m.pause();
            }
          } catch (e) {}
        }
      }
      if (page && typeof page.querySelectorAll === 'function') {
        var domMedia = page.querySelectorAll('audio, video');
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

    // === visibilitychange 可见计时与隐藏自动停播 ===
    var active = page ? !page.hidden : true;
    var visibilityListeners = [];
    var accumulatedMs = 0;
    var visibleSince = active ? (target.performance ? target.performance.now() : Date.now()) : null;

    function handleVisibilityChange() {
      if (!page) return;
      var next = !page.hidden;
      if (active === next) return;
      var now = target.performance ? target.performance.now() : Date.now();
      if (next && visibleSince === null) visibleSince = now;
      if (!next && visibleSince !== null) {
        accumulatedMs += now - visibleSince;
        visibleSince = null;
      }
      active = next;
      if (!next) {
        // 切后台/隐藏时暂停自身媒体，回前台绝不自动误播（MEDIA-03/06）
        pauseAllManagedMedia(false);
      }
      var list = visibilityListeners.slice();
      for (var i = 0; i < list.length; i++) {
        try { list[i](next); } catch (e) {}
      }
    }
    if (page && typeof page.addEventListener === 'function') {
      page.addEventListener('visibilitychange', handleVisibilityChange);
    }

    function getVisibleSeconds() {
      var now = target.performance ? target.performance.now() : Date.now();
      var elapsed = visibleSince === null ? 0 : (now - visibleSince);
      return Math.max(0, Math.round((accumulatedMs + elapsed) / 1000));
    }

    // === 15 个公共字段组装与跨学科教材过滤 ===
    function buildContextFields() {
      var fields = Object.create(null);
      if (!context) return fields;
      var user = context.user || {};
      var exp = context.experiment || {};
      var entry = context.entry || {};
      var book = context.textbook || null;

      setOwnString(fields, 'i_user_id', toText(user.userId));
      setOwnString(fields, 'd_uc_phase_code', toText(user.phaseCode));
      setOwnString(fields, 'd_uc_grade_code', toText(user.gradeCode));
      setOwnString(fields, 'd_uc_area_code', toText(user.areaCode));

      var effectiveSubject = exp.subjectCode || metaFallback.subjectCode || null;
      setOwnString(fields, 'i_experiment_id', toText(exp.id));
      setOwnString(fields, 'i_experiment_name', toText(exp.name || metaFallback.title));
      setOwnString(fields, 'd_subject', toText(effectiveSubject));

      setOwnString(fields, 'i_tab_type', toText(entry.tabType));
      setOwnString(fields, 'i_chapter_type', toText(entry.chapterType));
      setOwnString(fields, 'i_chapter_tab', toText(entry.chapterTab));

      // 教材必须与最终采用的实验学科匹配，跨学科或学科未知时整组省略 5 个教材字段
      if (book && effectiveSubject && book.subjectCode === effectiveSubject) {
        setOwnString(fields, 'd_version_code', toText(book.versionCode));
        setOwnString(fields, 'd_book_code', toText(book.bookCode));
        setOwnString(fields, 'd_book_name', toText(book.bookName));
        setOwnString(fields, 'i_gradecode', toText(book.gradeCode));
        setOwnString(fields, 'i_phasecode', toText(book.phaseCode));
      }
      return fields;
    }

    function assembleTrackPayload(opCode, ownSnap) {
      var merged = buildContextFields();
      var keys = Object.keys(ownSnap);
      for (var i = 0; i < keys.length; i++) {
        setOwnString(merged, keys[i], ownSnap[keys[i]]);
      }
      var serialized = JSON.stringify({ opCode: opCode, fields: merged });
      if (utf8ByteLength(serialized) > MAX_TRACK_UTF8_BYTES) return null;
      return merged;
    }

    function dispatchToHost(opCode, fields) {
      if (!host) return false;
      try {
        var p = host.trackEvent(opCode, fields);
        if (p && typeof p.catch === 'function') p.catch(function () {});
        return true;
      } catch (e) {
        return false;
      }
    }

    function flushPendingTracks() {
      if (!pendingTracks.length) return;
      var queued = pendingTracks.slice();
      pendingTracks = [];
      if (!host) return;
      for (var i = 0; i < queued.length; i++) {
        var fields = assembleTrackPayload(queued[i].opCode, queued[i].ownSnap);
        if (fields) dispatchToHost(queued[i].opCode, fields);
      }
    }

    function settleContext() {
      if (contextSettled) return;
      contextSettled = true;
      if (contextWaitTimer) {
        target.clearTimeout(contextWaitTimer);
        contextWaitTimer = 0;
      }
      flushPendingTracks();
      var cbs = contextCallbacks.slice();
      contextCallbacks = [];
      for (var i = 0; i < cbs.length; i++) {
        try { cbs[i](context); } catch (e) {}
      }
    }

    function flushPendingLifecycleSignals() {
      if (!host) return;
      if (errorSent && pendingErrorCode) {
        var errCode = pendingErrorCode;
        pendingErrorCode = null;
        try {
          var pe = host.notifyError(errCode);
          if (pe && typeof pe.catch === 'function') pe.catch(function () {});
        } catch (e) {}
      } else if (pageReady && !readySent && !errorSent) {
        readySent = true;
        try {
          var pr = host.notifyReady();
          if (pr && typeof pr.catch === 'function') pr.catch(function () {});
        } catch (e) {}
      }
    }

    function requestContextFromHost() {
      if (!host || contextRequested) return;
      contextRequested = true;
      var querySubject = metaFallback.textbookSubjectCode || metaFallback.subjectCode;
      var reqOpts = querySubject ? { textbookSubjectCode: querySubject } : {};
      contextWaitTimer = target.setTimeout(function () {
        contextWaitTimer = 0;
        settleContext();
      }, CONTEXT_WAIT_TIMEOUT_MS);
      try {
        var p = host.getContext(reqOpts);
        if (p && typeof p.then === 'function') {
          p.then(function (result) {
            if (!contextSettled && result && result.ok && result.data) {
              context = result.data;
            }
            settleContext();
          }, function () {
            settleContext();
          });
        } else {
          settleContext();
        }
      } catch (e) {
        settleContext();
      }
    }

    function attachHost(candidate) {
      if (hostSettled) return;
      hostSettled = true;
      if (hostWaitTimer) {
        target.clearTimeout(hostWaitTimer);
        hostWaitTimer = 0;
      }
      if (typeof target.removeEventListener === 'function') {
        target.removeEventListener('experimentHostReady', checkHost);
      }

      if (!candidate || candidate.apiVersion !== EXPECTED_API_VERSION) {
        host = null;
        settleContext();
        return;
      }

      host = candidate;

      try {
        hostUnsubscribeBeforeClose = host.onBeforeClose(function () {
          if (beforeCloseFired) return;
          beforeCloseFired = true;
          // 先同步清理媒体（MEDIA-04），再冲刷队列与执行业务离开日志
          pauseAllManagedMedia(true);
          if (!contextSettled) settleContext();
          var cbs = beforeCloseCallbacks.slice();
          for (var i = 0; i < cbs.length; i++) {
            try { cbs[i](); } catch (e) {}
          }
        });
        if (typeof hostUnsubscribeBeforeClose === 'function' && typeof target.addEventListener === 'function') {
          target.addEventListener('pagehide', function () {
            try { hostUnsubscribeBeforeClose(); } catch (e) {}
          }, { once: true });
        }
      } catch (e) {}

      flushPendingLifecycleSignals();
      requestContextFromHost();
    }

    function checkHost() {
      var candidate = target.ExperimentHost;
      if (!candidate) return;
      attachHost(candidate.apiVersion === EXPECTED_API_VERSION ? candidate : null);
    }

    // 先监听 experimentHostReady，再同步检查 window.ExperimentHost（兼顾早到与晚到，5s 超时）
    hostWaitTimer = target.setTimeout(function () {
      hostWaitTimer = 0;
      attachHost(null);
    }, HOST_WAIT_TIMEOUT_MS);
    if (typeof target.addEventListener === 'function') {
      target.addEventListener('experimentHostReady', checkHost);
    }
    checkHost();

    return Object.freeze({
      apiVersion: EXPECTED_API_VERSION,
      hasHost: function () { return !!host; },
      hasError: function () { return !!errorSent; },
      getContext: function () { return context; },
      whenContextSettled: function (callback) {
        if (typeof callback !== 'function') return;
        if (contextSettled) callback(context);
        else contextCallbacks.push(callback);
      },
      configureMeta: function (nextMeta) {
        if (!nextMeta || typeof nextMeta !== 'object') return;
        if (typeof nextMeta.title === 'string') metaFallback.title = nextMeta.title;
        var nextSub = resolveSubjectCode(nextMeta);
        if (nextSub) metaFallback.subjectCode = nextSub;
        if (typeof nextMeta.textbookSubjectCode === 'string' && /^\S+$/.test(nextMeta.textbookSubjectCode)) {
          metaFallback.textbookSubjectCode = nextMeta.textbookSubjectCode;
        }
      },
      checkEnvironment: function () {
        var required = ['Promise', 'PointerEvent', 'requestAnimationFrame', 'CustomEvent'];
        for (var i = 0; i < required.length; i++) {
          if (typeof target[required[i]] === 'undefined') return false;
        }
        return true;
      },
      ready: function () {
        if (pageReady || errorSent) return false;
        pageReady = true;
        if (host && !readySent) {
          readySent = true;
          try {
            var pr = host.notifyReady();
            if (pr && typeof pr.catch === 'function') pr.catch(function () {});
          } catch (e) {}
        }
        return true;
      },
      error: function (code) {
        if (!ERROR_CODES[code] || errorSent) return false;
        errorSent = true;
        if (host) {
          try {
            var pe = host.notifyError(code);
            if (pe && typeof pe.catch === 'function') pe.catch(function () {});
          } catch (e) {}
        } else if (!hostSettled) {
          pendingErrorCode = code;
        }
        return true;
      },
      track: function (opCode, ownFields) {
        if (typeof opCode !== 'string' || !/\S/.test(opCode)) return false;
        var ownSnap = cloneOwnFieldsSnapshot(ownFields);
        if (!ownSnap) return false;
        var probeFields = assembleTrackPayload(opCode, ownSnap);
        if (!probeFields) return false;

        if (host && contextSettled) {
          return dispatchToHost(opCode, probeFields);
        }
        if (!contextSettled && pendingTracks.length < MAX_PENDING_TRACKS) {
          pendingTracks.push({ opCode: opCode, ownSnap: ownSnap });
          return true;
        }
        return false;
      },
      requestClose: function () {
        if (!host) return false;
        try {
          var pc = host.requestClose();
          if (pc && typeof pc.catch === 'function') pc.catch(function () {});
          return true;
        } catch (e) {
          return false;
        }
      },
      onBeforeClose: function (callback) {
        if (typeof callback !== 'function' || beforeCloseFired) return function () {};
        beforeCloseCallbacks.push(callback);
        return function () {
          var pos = beforeCloseCallbacks.indexOf(callback);
          if (pos >= 0) beforeCloseCallbacks.splice(pos, 1);
        };
      },
      registerMedia: registerMedia,
      safePlayMedia: safePlayMedia,
      pauseAllMedia: function () { pauseAllManagedMedia(false); },
      stopAllMedia: function () { pauseAllManagedMedia(true); },
      isVisible: function () { return !!active; },
      onVisibilityChange: function (listener) {
        if (typeof listener !== 'function') return function () {};
        visibilityListeners.push(listener);
        return function () {
          var pos = visibilityListeners.indexOf(listener);
          if (pos >= 0) visibilityListeners.splice(pos, 1);
        };
      },
      getVisibleSeconds: getVisibleSeconds
    });
  }

  var singleton = null;

  return Object.freeze({
    init: function (options) {
      if (!singleton) {
        if ((!options || (!options.subject && !options.subjectCode && !options.textbookSubjectCode)) &&
            typeof console !== 'undefined' && typeof console.warn === 'function') {
          console.warn('[ExperimentBridgeRef] 建议在首次 init() 时传入 subject 或 subjectCode，避免早到宿主调用 getContext 时缺少教材查询学科');
        }
        singleton = createBridge(options);
      } else if (options) {
        singleton.configureMeta(options);
      }
      return singleton;
    },
    getInstance: function () {
      return singleton;
    },
    createBridge: createBridge
  });
});
