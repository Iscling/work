/* ============================================================
 * tx-model-api.js · 模型契约与上下文
 * 内核约束：ES2016 语法、无 ESM、无对象展开。
 * ============================================================ */
(function (root) {
  'use strict';

  var TX = root.TX = root.TX || {};

  var REQUIRED_METHODS = ['mount', 'enterStep', 'reset', 'destroy'];

  /**
   * @returns {string|null} 不合格时返回原因，合格返回 null
   */
  TX.assertModel = function (model) {
    if (!model || typeof model !== 'object') {
      return '未找到 window.ExperimentModel';
    }
    for (var i = 0; i < REQUIRED_METHODS.length; i++) {
      if (typeof model[REQUIRED_METHODS[i]] !== 'function') {
        return '模型缺少方法 ' + REQUIRED_METHODS[i] + '()';
      }
    }
    return null;
  };

  /**
   * 模型上下文。模型只通过它触达外壳，不直接改 DOM 状态或调用 store。
   * @param {object} options 由外壳提供的实现
   */
  TX.createContext = function (options) {
    return {
      root: options.stage,
      assets: function (name) {
        return (options.assetsPath || '') + name;
      },
      prefersReducedMotion: !!options.prefersReducedMotion,
      toast: options.toast,
      // 当前步骤的操作已完成：外壳保留最终帧并显示「下一步 / 完成」
      advance: options.advance,
      complete: options.complete,
      // 模型产生可恢复的变化后调用，供 resetMode=experiment 判断按钮是否可用
      setDirty: options.setDirty,
      setTargets: options.setTargets,
      guide: options.guide,
      onLayout: options.onLayout
    };
  };
})(typeof window !== 'undefined' ? window : this);
