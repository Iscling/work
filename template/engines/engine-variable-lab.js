(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  function isPlainObj(val) {
    return !!val && typeof val === 'object' && !Array.isArray(val);
  }

  function cloneShallowObj(obj) {
    var out = {};
    if (!isPlainObj(obj)) return out;
    var keys = Object.keys(obj);
    for (var i = 0; i < keys.length; i++) {
      out[keys[i]] = obj[keys[i]];
    }
    return out;
  }

  function normalizeGroups(groupsInput) {
    var list = [];
    if (Array.isArray(groupsInput)) {
      for (var i = 0; i < groupsInput.length; i++) {
        var item = groupsInput[i];
        if (!isPlainObj(item)) continue;
        var conds = isPlainObj(item.conditions) ? item.conditions : item;
        list.push({
          id: item.id !== undefined ? String(item.id) : ('group-' + (i + 1)),
          label: item.label !== undefined ? String(item.label) : ('第 ' + (i + 1) + ' 组'),
          conditions: cloneShallowObj(conds)
        });
      }
      return list;
    }
    if (isPlainObj(groupsInput)) {
      var gKeys = Object.keys(groupsInput);
      for (var k = 0; k < gKeys.length; k++) {
        var gk = gKeys[k];
        var gv = groupsInput[gk];
        if (!isPlainObj(gv)) continue;
        var gConds = isPlainObj(gv.conditions) ? gv.conditions : gv;
        list.push({
          id: gk,
          label: gv.label !== undefined ? String(gv.label) : gk,
          conditions: cloneShallowObj(gConds)
        });
      }
    }
    return list;
  }

  /**
   * 创建可复用控制变量 / 对比探究 / 动物行为实验族引擎
   * 兼容 Chromium 94+（经典 IIFE，零外部依赖，零动态 style，零 emoji）
   *
   * @param {HTMLElement} stageEl 舞台容器
   * @param {object} api ExperimentShell 提供的 ShellAPI
   * @param {object} [config] 引擎配置
   */
  function createVariableLabEngine(stageEl, api, config) {
    var cfg = isPlainObj(config) ? config : {};
    var variableLabels = cloneShallowObj(cfg.variableLabels);
    var initialDarkSide = cfg.initialDarkSide === 'left' ? 'left' : 'right';

    var state = {
      groups: normalizeGroups(cfg.initialGroups),
      darkSide: initialDarkSide,
      lightSide: initialDarkSide === 'right' ? 'left' : 'right',
      swapped: false,
      swapCount: 0,
      timerRunning: false,
      timerProgress: 0,
      timerValue: 0,
      timerLabel: ''
    };

    var activeTimerId = 0;
    var activeTimerToken = 0;
    var lockedGeometry = {
      boxEl: (cfg.geometryLock && cfg.geometryLock.boxEl) || null,
      handleEl: (cfg.geometryLock && cfg.geometryLock.handleEl) || null,
      boxOriginRect: null,
      handleOriginRect: null
    };
    var managedGuards = [];

    function emitDangerToast(message) {
      if (api && typeof api.toast === 'function' && message) {
        api.toast({
          message: message,
          priority: 'feedback',
          tone: 'danger'
        });
      }
    }

    function captureGeometrySnapshot() {
      if (lockedGeometry.boxEl && typeof lockedGeometry.boxEl.getBoundingClientRect === 'function') {
        var br = lockedGeometry.boxEl.getBoundingClientRect();
        lockedGeometry.boxOriginRect = {
          left: Math.round(br.left),
          top: Math.round(br.top),
          width: Math.round(br.width),
          height: Math.round(br.height)
        };
      }
      if (lockedGeometry.handleEl && typeof lockedGeometry.handleEl.getBoundingClientRect === 'function') {
        var hr = lockedGeometry.handleEl.getBoundingClientRect();
        lockedGeometry.handleOriginRect = {
          left: Math.round(hr.left),
          top: Math.round(hr.top),
          width: Math.round(hr.width),
          height: Math.round(hr.height)
        };
      }
    }

    /**
     * 1. 单一变量控制守卫
     * 校验对照组与实验组条件：有且仅有 1 个自变量不同时返回 valid=true；
     * 若 0 个变量不同或同时改变 >= 2 个变量，返回 valid=false 并默认弹出红色纠偏 Toast。
     */
    function validateVariables(groupsInput, opts) {
      var options = isPlainObj(opts) ? opts : {};
      var groups = groupsInput !== undefined ? normalizeGroups(groupsInput) : state.groups;
      var labelsMap = isPlainObj(options.variableLabels)
        ? Object.assign(cloneShallowObj(variableLabels), options.variableLabels)
        : variableLabels;
      var shouldToast = options.toast !== false;

      if (groups.length < 2) {
        var msgFew = options.fewGroupsMessage || '至少需要设置对照组与实验组两组条件';
        if (shouldToast) emitDangerToast(msgFew);
        return {
          valid: false,
          reason: 'insufficient-groups',
          changedVars: [],
          changedVarLabels: [],
          constantVars: [],
          message: msgFew
        };
      }

      var allKeys = [];
      var keySeen = {};
      var i, j, k;
      for (i = 0; i < groups.length; i++) {
        var gKeys = Object.keys(groups[i].conditions);
        for (j = 0; j < gKeys.length; j++) {
          var key = gKeys[j];
          if (!keySeen[key]) {
            keySeen[key] = true;
            allKeys.push(key);
          }
        }
      }

      var changedVars = [];
      var changedVarLabels = [];
      var constantVars = [];
      for (k = 0; k < allKeys.length; k++) {
        var varKey = allKeys[k];
        var firstVal = groups[0].conditions[varKey];
        var differs = false;
        for (i = 1; i < groups.length; i++) {
          if (groups[i].conditions[varKey] !== firstVal) {
            differs = true;
            break;
          }
        }
        if (differs) {
          changedVars.push(varKey);
          changedVarLabels.push(labelsMap[varKey] || varKey);
        } else {
          constantVars.push(varKey);
        }
      }

      if (changedVars.length === 1) {
        return {
          valid: true,
          reason: 'single-variable',
          changedVars: changedVars,
          changedVarLabels: changedVarLabels,
          constantVars: constantVars,
          message: ''
        };
      }

      if (changedVars.length === 0) {
        var zeroMsg = options.zeroMessage || cfg.zeroVariableMessage || '两组实验条件完全相同，请设置一个对比变量';
        if (shouldToast) emitDangerToast(zeroMsg);
        return {
          valid: false,
          reason: 'none-changed',
          changedVars: changedVars,
          changedVarLabels: changedVarLabels,
          constantVars: constantVars,
          message: zeroMsg
        };
      }

      var multiMsg = options.multiMessage || cfg.multiVariableMessage || '同时改变了多个条件，无法单独判断单一因素的影响';
      if (shouldToast) emitDangerToast(multiMsg);
      return {
        valid: false,
        reason: 'multi-changed',
        changedVars: changedVars,
        changedVarLabels: changedVarLabels,
        constantVars: constantVars,
        message: multiMsg
      };
    }

    function setGroups(groupsInput) {
      state.groups = normalizeGroups(groupsInput);
      return getGroups();
    }

    function getGroups() {
      var out = [];
      for (var i = 0; i < state.groups.length; i++) {
        out.push({
          id: state.groups[i].id,
          label: state.groups[i].label,
          conditions: cloneShallowObj(state.groups[i].conditions)
        });
      }
      return out;
    }

    /**
     * 2. 加速计时器（带显式时间点标签，驱动源强制绑定 api.after / TX.clock）
     * 总等待时长上限钳制在 <= 2500ms（远低于《智慧教育平台》10s 推演上限）
     */
    function stopTimer() {
      activeTimerToken++;
      if (activeTimerId) {
        if (api && typeof api.cancelAfter === 'function') {
          api.cancelAfter(activeTimerId);
        } else if (TX.clock && typeof TX.clock.clearTimeout === 'function') {
          TX.clock.clearTimeout(activeTimerId);
        }
        activeTimerId = 0;
      }
      state.timerRunning = false;
    }

    function scheduleDelay(fn, ms) {
      if (api && typeof api.after === 'function') {
        return api.after(fn, ms);
      }
      if (TX.clock && typeof TX.clock.setTimeout === 'function') {
        return TX.clock.setTimeout(fn, ms);
      }
      return global.setTimeout(fn, ms);
    }

    function startTimer(opts) {
      stopTimer();
      var options = isPlainObj(opts) ? opts : {};
      var totalMinutes = typeof options.totalMinutes === 'number' && options.totalMinutes > 0
        ? options.totalMinutes
        : (typeof options.totalUnits === 'number' && options.totalUnits > 0 ? options.totalUnits : 5);
      var startUnit = typeof options.startUnit === 'number' ? options.startUnit : 0;
      var unitLabel = typeof options.unitLabel === 'string' ? options.unitLabel : '分钟';
      var rawDuration = typeof options.durationMs === 'number' && options.durationMs >= 0 ? options.durationMs : 1500;
      var durationMs = rawDuration > 2500 ? 2500 : rawDuration;
      if (api && typeof api.isReducedMotion === 'function' && api.isReducedMotion()) {
        durationMs = Math.min(durationMs, 160);
      }

      var rawCheckpoints = Array.isArray(options.checkpoints) ? options.checkpoints : [];
      var checkpoints = [];
      for (var c = 0; c < rawCheckpoints.length; c++) {
        var cp = rawCheckpoints[c];
        if (typeof cp === 'number') {
          checkpoints.push({ at: cp, label: null, fired: false });
        } else if (isPlainObj(cp) && typeof cp.at === 'number') {
          checkpoints.push({ at: cp.at, label: cp.label || null, data: cp.data, fired: false });
        }
      }

      var labelEl = options.labelEl || null;
      function formatTimepoint(val) {
        if (typeof options.formatLabel === 'function') {
          return String(options.formatLabel(val, totalMinutes));
        }
        return String(val) + ' ' + unitLabel;
      }

      var steps = typeof options.steps === 'number' && options.steps >= 1
        ? Math.round(options.steps)
        : Math.max(5, Math.min(25, Math.round(durationMs / 80)));
      if (durationMs === 0) steps = 1;
      var stepDelay = durationMs > 0 ? Math.max(16, Math.round(durationMs / steps)) : 0;
      var token = ++activeTimerToken;
      var currentStep = 0;

      state.timerRunning = true;
      state.timerProgress = 0;
      state.timerValue = startUnit;
      state.timerLabel = formatTimepoint(startUnit);
      if (labelEl) labelEl.textContent = state.timerLabel;

      if (typeof options.onTick === 'function') {
        options.onTick({
          elapsedMs: 0,
          durationMs: durationMs,
          progress: 0,
          value: startUnit,
          displayValue: startUnit,
          label: state.timerLabel
        });
      }

      function emitCheckpoints(currentVal, payload) {
        for (var i = 0; i < checkpoints.length; i++) {
          if (!checkpoints[i].fired && currentVal >= checkpoints[i].at) {
            checkpoints[i].fired = true;
            if (typeof options.onCheckpoint === 'function') {
              options.onCheckpoint(checkpoints[i], payload);
            }
          }
        }
      }

      function stepForward() {
        if (token !== activeTimerToken) return;
        currentStep++;
        var progress = currentStep >= steps ? 1 : (currentStep / steps);
        var exactValue = startUnit + (totalMinutes - startUnit) * progress;
        var displayValue = progress >= 1 ? totalMinutes : Math.floor(exactValue);
        var label = formatTimepoint(displayValue);

        state.timerProgress = progress;
        state.timerValue = exactValue;
        state.timerLabel = label;
        if (labelEl) labelEl.textContent = label;

        var payload = {
          elapsedMs: Math.round(durationMs * progress),
          durationMs: durationMs,
          progress: progress,
          value: exactValue,
          displayValue: displayValue,
          label: label
        };

        emitCheckpoints(exactValue, payload);

        if (typeof options.onTick === 'function') {
          options.onTick(payload);
        }

        if (progress >= 1) {
          activeTimerId = 0;
          state.timerRunning = false;
          if (typeof options.onComplete === 'function') {
            options.onComplete({
              value: totalMinutes,
              displayValue: totalMinutes,
              label: formatTimepoint(totalMinutes),
              durationMs: durationMs
            });
          }
          return;
        }

        activeTimerId = scheduleDelay(stepForward, stepDelay);
      }

      activeTimerId = scheduleDelay(stepForward, stepDelay);

      return {
        cancel: stopTimer
      };
    }

    /**
     * 3. 盒盖 / 明暗端对调与物理几何锁定（严防实验盒把手随明暗对调镜像翻转）
     */
    function lockGeometry(geom) {
      if (!isPlainObj(geom)) return;
      if (geom.boxEl) lockedGeometry.boxEl = geom.boxEl;
      if (geom.handleEl) lockedGeometry.handleEl = geom.handleEl;
      captureGeometrySnapshot();
    }

    function getSides() {
      return {
        darkSide: state.darkSide,
        lightSide: state.lightSide,
        swapped: state.swapped,
        swapCount: state.swapCount,
        geometryLocked: true
      };
    }

    function setSides(darkSide, opts) {
      var target = darkSide === 'left' ? 'left' : 'right';
      state.darkSide = target;
      state.lightSide = target === 'right' ? 'left' : 'right';
      state.swapped = state.darkSide !== initialDarkSide;
      if (lockedGeometry.boxEl && lockedGeometry.boxEl.style && lockedGeometry.boxEl.style.transform) {
        // 锁定物理容器不施加水平镜像
        if (/scaleX\s*\(\s*-1\s*\)/i.test(lockedGeometry.boxEl.style.transform)) {
          lockedGeometry.boxEl.style.transform = '';
        }
      }
      var info = getSides();
      var options = isPlainObj(opts) ? opts : {};
      if (typeof options.onSwap === 'function') {
        options.onSwap(info);
      } else if (typeof cfg.onSwap === 'function') {
        cfg.onSwap(info);
      }
      return info;
    }

    function swapSides(opts) {
      state.swapCount++;
      var nextDark = state.darkSide === 'right' ? 'left' : 'right';
      return setSides(nextDark, opts);
    }

    function getZoneForX(relX, width, midRatio) {
      var w = width > 0 ? width : 1;
      var ratio = relX / w;
      var halfBand = (typeof midRatio === 'number' && midRatio > 0 && midRatio < 0.5) ? (midRatio / 2) : 0.08;
      if (ratio >= 0.5 - halfBand && ratio <= 0.5 + halfBand) {
        return 'mid';
      }
      var isRight = ratio > 0.5;
      if (state.darkSide === 'right') {
        return isRight ? 'dark' : 'light';
      }
      return isRight ? 'light' : 'dark';
    }

    /**
     * 4. 集成多轮实验记录 + 计数上限守卫 + 猜想与证据辨析
     */
    function recordTrial(entry) {
      if (!api || !api.trials || typeof api.trials.record !== 'function') return null;
      var payload = isPlainObj(entry) ? cloneShallowObj(entry) : {};
      if (!payload.sides) {
        payload.sides = { darkSide: state.darkSide, lightSide: state.lightSide };
      }
      var rec = api.trials.record(payload);
      if (typeof cfg.onTrialRecorded === 'function') {
        cfg.onTrialRecorded(rec, api.trials.list());
      }
      return rec;
    }

    function getTrials() {
      return (api && api.trials && typeof api.trials.list === 'function') ? api.trials.list() : [];
    }

    function getTrialCount() {
      return (api && api.trials && typeof api.trials.count === 'function') ? api.trials.count() : 0;
    }

    function clearTrials() {
      if (api && api.trials && typeof api.trials.clear === 'function') {
        api.trials.clear();
      }
    }

    function toTableBlock(opts) {
      var options = isPlainObj(opts) ? opts : {};
      var tbl = (api && api.trials && typeof api.trials.toTableBlock === 'function')
        ? api.trials.toTableBlock(options)
        : { title: options.title || '实验记录汇总', columns: options.columns || [], rows: [] };

      if (typeof options.minRows === 'number' && options.minRows > tbl.rows.length) {
        var placeholder = options.placeholderText !== undefined ? options.placeholderText : '待记录';
        var cols = tbl.columns || [];
        var roundKey = options.roundKey || (cols[0] ? cols[0].key : 'round');
        for (var r = tbl.rows.length; r < options.minRows; r++) {
          var blankRow = {};
          for (var c = 0; c < cols.length; c++) {
            var ck = cols[c].key;
            if (ck === roundKey) {
              blankRow[ck] = typeof options.formatRoundLabel === 'function'
                ? options.formatRoundLabel(r + 1)
                : ('第' + (r + 1) + '次');
            } else {
              blankRow[ck] = placeholder;
            }
          }
          tbl.rows.push(blankRow);
        }
      }
      return tbl;
    }

    function syncTrialTable(taskId, opts) {
      if (!taskId || !api || typeof api.updateTaskContent !== 'function') return null;
      var tbl = toTableBlock(opts);
      api.updateTaskContent(taskId, { tableBlock: tbl });
      return tbl;
    }

    function renderPredict(opts) {
      if (!api || !api.inquiry || typeof api.inquiry.renderPredict !== 'function') return null;
      return api.inquiry.renderPredict(opts);
    }

    function getPrediction() {
      return (api && api.inquiry && typeof api.inquiry.getPrediction === 'function')
        ? api.inquiry.getPrediction()
        : null;
    }

    function setPrediction(pred) {
      if (!api || !api.inquiry || typeof api.inquiry.setPrediction !== 'function') return null;
      return api.inquiry.setPrediction(pred);
    }

    function createCounterGuard(opts) {
      if (!api || !api.inquiry || typeof api.inquiry.createCounterGuard !== 'function') return null;
      var guard = api.inquiry.createCounterGuard(opts);
      managedGuards.push(guard);
      return guard;
    }

    /**
     * 多分区共享总量上限计数器（基于 api.inquiry.createCounterGuard 强拦截超限）
     */
    function createZoneCounters(opts) {
      var options = isPlainObj(opts) ? opts : {};
      var zones = Array.isArray(options.zones) && options.zones.length
        ? options.zones.slice()
        : ['light', 'mid', 'dark'];
      var maxTotal = typeof options.max === 'number' ? options.max : 10;
      var counts = {};
      var i;
      for (i = 0; i < zones.length; i++) {
        counts[zones[i]] = 0;
      }

      var totalGuard = createCounterGuard({
        min: 0,
        max: maxTotal,
        initial: 0,
        limitMessage: options.limitMessage || ('总数不能超过 ' + maxTotal),
        onLimit: options.onLimit
      });

      function notifyChange(zoneId) {
        if (typeof options.onChange === 'function') {
          options.onChange({
            zone: zoneId,
            counts: cloneShallowObj(counts),
            total: totalGuard ? totalGuard.get() : 0,
            remaining: maxTotal - (totalGuard ? totalGuard.get() : 0)
          });
        }
      }

      return {
        inc: function (zoneId, step) {
          if (counts[zoneId] === undefined) return false;
          var delta = typeof step === 'number' && step > 0 ? step : 1;
          if (totalGuard && !totalGuard.inc(delta)) {
            return false;
          }
          counts[zoneId] += delta;
          notifyChange(zoneId);
          return true;
        },
        dec: function (zoneId, step) {
          if (counts[zoneId] === undefined) return false;
          var delta = typeof step === 'number' && step > 0 ? step : 1;
          if (counts[zoneId] <= 0) return false;
          var actual = Math.min(delta, counts[zoneId]);
          counts[zoneId] -= actual;
          if (totalGuard) totalGuard.dec(actual);
          notifyChange(zoneId);
          return true;
        },
        set: function (zoneId, val) {
          if (counts[zoneId] === undefined) return false;
          var target = Math.max(0, Math.round(Number(val) || 0));
          var cur = counts[zoneId];
          if (target === cur) return true;
          if (target > cur) {
            return this.inc(zoneId, target - cur);
          }
          return this.dec(zoneId, cur - target);
        },
        get: function (zoneId) {
          return counts[zoneId] !== undefined ? counts[zoneId] : 0;
        },
        getAll: function () {
          return cloneShallowObj(counts);
        },
        getTotal: function () {
          return totalGuard ? totalGuard.get() : 0;
        },
        getMax: function () {
          return maxTotal;
        },
        getRemaining: function () {
          return Math.max(0, maxTotal - (totalGuard ? totalGuard.get() : 0));
        },
        reset: function () {
          for (var j = 0; j < zones.length; j++) {
            counts[zones[j]] = 0;
          }
          if (totalGuard) totalGuard.reset();
          notifyChange(null);
        }
      };
    }

    function renderEvidenceChoice(opts) {
      if (!api || !api.inquiry || typeof api.inquiry.renderEvidenceChoice !== 'function') return null;
      var options = isPlainObj(opts) ? cloneShallowObj(opts) : {};
      // 兼容 onChoose 与 tx-shell 的 onResult 两种回调名
      if (typeof options.onResult !== 'function' && typeof options.onChoose === 'function') {
        options.onResult = options.onChoose;
      }
      return api.inquiry.renderEvidenceChoice(options);
    }

    function reset(opts) {
      var options = isPlainObj(opts) ? opts : {};
      stopTimer();
      state.groups = normalizeGroups(cfg.initialGroups);
      state.darkSide = initialDarkSide;
      state.lightSide = initialDarkSide === 'right' ? 'left' : 'right';
      state.swapped = false;
      state.swapCount = 0;
      state.timerProgress = 0;
      state.timerValue = 0;
      state.timerLabel = '';
      for (var i = 0; i < managedGuards.length; i++) {
        if (managedGuards[i] && typeof managedGuards[i].reset === 'function') {
          managedGuards[i].reset();
        }
      }
      if (options.clearTrials !== false) {
        clearTrials();
      }
    }

    function getState() {
      return {
        groups: getGroups(),
        darkSide: state.darkSide,
        lightSide: state.lightSide,
        swapped: state.swapped,
        swapCount: state.swapCount,
        timerRunning: state.timerRunning,
        timerProgress: state.timerProgress,
        timerValue: state.timerValue,
        timerLabel: state.timerLabel,
        trialCount: getTrialCount(),
        prediction: getPrediction(),
        geometryLock: {
          hasBox: !!lockedGeometry.boxEl,
          hasHandle: !!lockedGeometry.handleEl,
          boxOriginRect: lockedGeometry.boxOriginRect,
          handleOriginRect: lockedGeometry.handleOriginRect
        }
      };
    }

    function destroy() {
      stopTimer();
      managedGuards = [];
      lockedGeometry.boxEl = null;
      lockedGeometry.handleEl = null;
    }

    captureGeometrySnapshot();

    return {
      validateVariables: validateVariables,
      setGroups: setGroups,
      getGroups: getGroups,
      startTimer: startTimer,
      stopTimer: stopTimer,
      isTimerRunning: function () { return state.timerRunning; },
      lockGeometry: lockGeometry,
      getSides: getSides,
      setSides: setSides,
      swapSides: swapSides,
      getZoneForX: getZoneForX,
      recordTrial: recordTrial,
      getTrials: getTrials,
      getTrialCount: getTrialCount,
      clearTrials: clearTrials,
      toTableBlock: toTableBlock,
      syncTrialTable: syncTrialTable,
      renderPredict: renderPredict,
      getPrediction: getPrediction,
      setPrediction: setPrediction,
      createCounterGuard: createCounterGuard,
      createZoneCounters: createZoneCounters,
      renderEvidenceChoice: renderEvidenceChoice,
      reset: reset,
      getState: getState,
      destroy: destroy
    };
  }

  TX.createVariableLabEngine = createVariableLabEngine;
})(window);
