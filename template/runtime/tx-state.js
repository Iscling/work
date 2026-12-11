/* ============================================================
 * tx-state.js · 纯状态机（无 DOM，可在 Node vm 中直接测）
 * 内核基线：ES2016 script，IIFE 挂 window.TX。
 * ============================================================ */
(function (root) {
  'use strict';

  var TX = root.TX || (root.TX = {});

  /**
   * 合法迁移表。`active -> active` 表示同阶段内切换步骤；
   * `active -> reset` 表示实验中途「重做实验」。
   */
  var TRANSITIONS = {
    idle: ['entering'],
    entering: ['active'],
    active: ['active', 'completed', 'reset'],
    completed: ['reset'],
    reset: ['entering']
  };

  var INITIAL_STATE = {
    phase: 'idle',
    taskIndex: 0,
    stepIndex: 0,
    collapsed: false,
    stepDone: false,
    dirty: false,
    completedTasks: {}
  };

  function cloneInitial() {
    return {
      phase: INITIAL_STATE.phase,
      taskIndex: INITIAL_STATE.taskIndex,
      stepIndex: INITIAL_STATE.stepIndex,
      collapsed: INITIAL_STATE.collapsed,
      stepDone: INITIAL_STATE.stepDone,
      dirty: INITIAL_STATE.dirty,
      completedTasks: {}
    };
  }

  function makeError(code, message) {
    var error = new Error(message);
    error.code = code;
    return error;
  }

  /**
   * @param {object} [seed] 初始状态覆盖
   * @returns {{get:Function,setState:Function,transition:Function,subscribe:Function,reset:Function}}
   */
  function createStore(seed) {
    var state = cloneInitial();
    var listeners = [];

    if (seed) {
      for (var key in seed) {
        if (Object.prototype.hasOwnProperty.call(seed, key)) state[key] = seed[key];
      }
    }

    function get() {
      return state;
    }

    function notify(changedKeys) {
      var prev = null;
      for (var i = 0; i < listeners.length; i += 1) {
        listeners[i](state, prev, changedKeys);
      }
    }

    function setState(patch) {
      if (!patch || typeof patch !== 'object') return state;

      var changedKeys = [];
      for (var key in patch) {
        if (!Object.prototype.hasOwnProperty.call(patch, key)) continue;
        if (state[key] !== patch[key]) {
          state[key] = patch[key];
          changedKeys.push(key);
        }
      }

      if (changedKeys.length > 0) notify(changedKeys);
      return state;
    }

    function transition(nextPhase) {
      var allowed = TRANSITIONS[state.phase] || [];
      if (allowed.indexOf(nextPhase) === -1) {
        throw makeError(
          'RUNTIME_INVALID_TRANSITION',
          '非法阶段迁移：' + state.phase + ' -> ' + nextPhase
        );
      }
      state.phase = nextPhase;
      notify(['phase']);
      return state;
    }

    function subscribe(listener) {
      if (typeof listener !== 'function') return function () {};
      listeners.push(listener);
      return function unsubscribe() {
        var index = listeners.indexOf(listener);
        if (index !== -1) listeners.splice(index, 1);
      };
    }

    function reset() {
      state.phase = 'reset';
      state.taskIndex = 0;
      state.stepIndex = 0;
      state.collapsed = false;
      state.stepDone = false;
      state.dirty = false;
      state.completedTasks = {};
      notify(['phase', 'taskIndex', 'stepIndex', 'collapsed', 'stepDone', 'dirty', 'completedTasks']);
      return state;
    }

    return {
      get: get,
      setState: setState,
      transition: transition,
      subscribe: subscribe,
      reset: reset
    };
  }

  TX.TRANSITIONS = TRANSITIONS;
  TX.createStore = createStore;
})(typeof window !== 'undefined' ? window : this);
