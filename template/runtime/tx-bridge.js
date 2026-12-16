(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  // 小学科学与生物实验 JSBridge API v1.0 资产侧适配层
  // 严格遵循 specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md：
  // - 宿主公开对象固定为 window.ExperimentHost（apiVersion === 1），资产绝不创建/替换/伪造宿主对象
  // - 不兼容旧趣味 Bridge，不自动降级，普通浏览器等待 5 秒后按无宿主能力独立运行
  // - H5 通过 getContext() 获取上下文并自行组装全部公共字段，再通过 trackEvent(opCode, fields) 原样交出
  // - 所有埋点在宿主/上下文尚未落定前统一进入单一 FIFO 队列保留发生顺序与业务快照；
  //   上下文返回、失败、超时或 onBeforeClose 触发时按发生顺序一次性组装并同步交出，绝不阻塞 Ready 与课程操作。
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

  function createBridge(target, page) {
    target = target || global;
    page = page || document;

    var host = null;
    var hostSettled = false;
    var hostWaitTimer = 0;
    var context = null;
    var contextRequested = false;
    var contextSettled = false;
    var contextWaitTimer = 0;
    var contextCallbacks = [];

    var metaFallback = {
      title: '',
      subjectCode: null
    };

    // #tx-content-data 在脚本前已落盘，提前读取学科/标题元数据，确保早到 ExperimentHost 也能带上正确的 textbookSubjectCode
    try {
      var contentNode = page.getElementById('tx-content-data');
      if (contentNode && contentNode.textContent) {
        var parsedMeta = (JSON.parse(contentNode.textContent) || {}).meta;
        if (parsedMeta) {
          if (typeof parsedMeta.title === 'string') metaFallback.title = parsedMeta.title;
          if (typeof parsedMeta.subject === 'string' && SUBJECT_CODE_MAP[parsedMeta.subject]) {
            metaFallback.subjectCode = SUBJECT_CODE_MAP[parsedMeta.subject];
          }
        }
      }
    } catch (e) {}

    var pageReady = false;
    var readySent = false;
    var errorSent = false;
    var pendingErrorCode = null;
    var beforeCloseFired = false;
    var beforeCloseCallbacks = [];
    var hostUnsubscribeBeforeClose = null;
    var pendingTracks = [];

    // 标准 visibilitychange 驱动可见前景时长计时（符合协议 §8）
    var active = !page.hidden;
    var activeListeners = [];
    var accumulated = 0;
    var since = active ? (target.performance ? target.performance.now() : Date.now()) : null;

    function handleVisibility() {
      var next = !page.hidden;
      if (active === next) return;
      var now = target.performance ? target.performance.now() : Date.now();
      if (next && since === null) since = now;
      if (!next && since !== null) {
        accumulated += now - since;
        since = null;
      }
      active = next;
      var list = activeListeners.slice();
      for (var i = 0; i < list.length; i++) {
        try { list[i](next); } catch (e) { /* 单个监听异常不阻断其他订阅方 */ }
      }
    }
    page.addEventListener('visibilitychange', handleVisibility);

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

    var pageTimer = Object.freeze({
      seconds: function () {
        var now = target.performance ? target.performance.now() : Date.now();
        var elapsed = since === null ? 0 : (now - since);
        return Math.max(0, Math.round((accumulated + elapsed) / 1000));
      }
    });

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

      // 宿主已提供的实验身份优先；名称缺失可用资源发布元数据补充，但严禁编造实验 ID
      var effectiveSubject = exp.subjectCode || metaFallback.subjectCode || null;
      setOwnString(fields, 'i_experiment_id', toText(exp.id));
      setOwnString(fields, 'i_experiment_name', toText(exp.name || metaFallback.title));
      setOwnString(fields, 'd_subject', toText(effectiveSubject));

      setOwnString(fields, 'i_tab_type', toText(entry.tabType));
      setOwnString(fields, 'i_chapter_type', toText(entry.chapterType));
      setOwnString(fields, 'i_chapter_tab', toText(entry.chapterTab));

      // 教材必须与最终采用的实验学科匹配，绝不混用不同学科教材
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
        var key = keys[i];
        setOwnString(merged, key, ownSnap[key]);
      }
      var serialized = JSON.stringify({ opCode: opCode, fields: merged });
      if (utf8ByteLength(serialized) > MAX_TRACK_UTF8_BYTES) return null;
      return merged;
    }

    function dispatchToHost(opCode, fields) {
      if (!host) return false;
      try {
        // 调用时同步发起投递，不依赖调用方 await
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
      // 先按严格 FIFO 发生顺序冲刷已缓冲日志，保证 FT64773401 必在后续交互事件之前且全部带齐公共字段
      flushPendingTracks();
      var cbs = contextCallbacks.slice();
      contextCallbacks = [];
      for (var i = 0; i < cbs.length; i++) {
        try { cbs[i](context); } catch (e) { /* 回调异常不阻断后续执行 */ }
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
      var opts = metaFallback.subjectCode
        ? { textbookSubjectCode: metaFallback.subjectCode }
        : {};
      contextWaitTimer = target.setTimeout(function () {
        contextWaitTimer = 0;
        settleContext();
      }, CONTEXT_WAIT_TIMEOUT_MS);
      try {
        var p = host.getContext(opts);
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
      target.removeEventListener('experimentHostReady', checkHost);

      if (!candidate || candidate.apiVersion !== EXPECTED_API_VERSION) {
        host = null;
        settleContext();
        return;
      }

      host = candidate;

      // 立即注册关闭前同步回调，并在 pagehide 自动退订
      try {
        hostUnsubscribeBeforeClose = host.onBeforeClose(function () {
          if (beforeCloseFired) return;
          beforeCloseFired = true;
          // 若上下文尚未返回即提前关闭：立刻降级落定并按发生顺序同步交出缓冲日志（绝不伪造身份），再执行关闭回调
          if (!contextSettled) {
            settleContext();
          }
          var cbs = beforeCloseCallbacks.slice();
          for (var i = 0; i < cbs.length; i++) {
            try { cbs[i](); } catch (e) { /* 单个回调抛错不阻断其余退出日志 */ }
          }
        });
        if (typeof hostUnsubscribeBeforeClose === 'function') {
          target.addEventListener('pagehide', function () {
            try { hostUnsubscribeBeforeClose(); } catch (e) {}
          }, { once: true });
        }
      } catch (e) {}

      // Ready 与 getContext 并行，绝不把 getContext 作为 notifyReady 前提（协议 §7）；
      // 缓冲埋点则等待 getContext 落定后再统一按 FIFO 组装冲刷，确保早到动作不缺公共字段且不乱序。
      flushPendingLifecycleSignals();
      requestContextFromHost();
    }

    function checkHost() {
      var candidate = target.ExperimentHost;
      if (!candidate) return;
      if (candidate.apiVersion === EXPECTED_API_VERSION) {
        attachHost(candidate);
      } else {
        // apiVersion !== 1 时本版资产不调用该对象（协议 §2）
        attachHost(null);
      }
    }

    // 先注册 experimentHostReady 监听，再同步检查 window.ExperimentHost（兼顾早到与晚到，5 秒超时）
    hostWaitTimer = target.setTimeout(function () {
      hostWaitTimer = 0;
      attachHost(null);
    }, HOST_WAIT_TIMEOUT_MS);
    target.addEventListener('experimentHostReady', checkHost);
    checkHost();

    return Object.freeze({
      apiVersion: EXPECTED_API_VERSION,
      hasHost: function () {
        return !!host;
      },
      hasError: function () {
        return !!errorSent;
      },
      configureMeta: function (meta) {
        if (!meta || typeof meta !== 'object') return;
        if (typeof meta.title === 'string') metaFallback.title = meta.title;
        if (typeof meta.subject === 'string' && SUBJECT_CODE_MAP[meta.subject]) {
          metaFallback.subjectCode = SUBJECT_CODE_MAP[meta.subject];
        }
      },
      getContext: function () {
        return context;
      },
      whenContextSettled: function (callback) {
        if (typeof callback !== 'function') return;
        if (contextSettled) {
          callback(context);
        } else {
          contextCallbacks.push(callback);
        }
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
      requestExit: function () {
        if (!host) return false;
        try {
          var pc = host.requestClose();
          if (pc && typeof pc.catch === 'function') pc.catch(function () {});
          return true;
        } catch (e) {
          return false;
        }
      },
      onWillClose: function (callback) {
        if (typeof callback !== 'function' || beforeCloseFired) return function () {};
        beforeCloseCallbacks.push(callback);
        return function () {
          var pos = beforeCloseCallbacks.indexOf(callback);
          if (pos >= 0) beforeCloseCallbacks.splice(pos, 1);
        };
      },
      lifecycle: lifecycle,
      pageTimer: pageTimer
    });
  }

  TX.bridge = createBridge(global, document);
})(window);
