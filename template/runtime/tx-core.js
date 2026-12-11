/* ============================================================
 * tx-core.js · TX 命名空间 + 全局 store + 日志
 * 依赖：tx-state.js（须先加载）
 * 内核基线：ES2016 script。
 * ============================================================ */
(function (root) {
  'use strict';

  var TX = root.TX || (root.TX = {});

  if (typeof TX.createStore !== 'function') {
    throw new Error('[TX] tx-state.js 必须先于 tx-core.js 加载');
  }

  var store = TX.createStore();

  TX.content = root.__CONTENT__ || null;
  TX.getState = store.get;
  TX.setState = store.setState;
  TX.transition = store.transition;
  TX.subscribe = store.subscribe;
  TX.reset = store.reset;

  /**
   * 统一日志：生产静默，门禁环境写 __TEST__.logs。
   * @param {string} level info|warn|error
   * @param {string} code  四类前缀：CONTENT_ / LAYOUT_ / RUNTIME_ / ENV_
   * @param {object} [data]
   */
  TX.log = function (level, code, data) {
    if (root.__TEST__ && root.__TEST__.logs) {
      root.__TEST__.logs.push({ level: level, code: code, data: data || null });
    }
  };

  /** 减少动效：媒体查询需 Chromium 74+，改用 matchMedia（Chromium 53 可用） */
  TX.prefersReducedMotion = function () {
    if (!root.matchMedia) return false;
    return root.matchMedia('(prefers-reduced-motion: reduce)').matches;
  };
})(typeof window !== 'undefined' ? window : this);
