/* ============================================================
 * sample-model.js · 最小可用模型（也是模型契约的活文档）
 * 资源目录下提供 model.js 时会被替换；没有则用这份兜底。
 * 契约：window.ExperimentModel = { mount, enterStep, reset, destroy }
 * ============================================================ */
(function (root) {
  'use strict';

  var doc = root.document;

  root.ExperimentModel = {
    node: null,
    action: null,
    status: null,

    mount: function (ctx) {
      var box = doc.createElement('div');
      box.className = 'tx-model';

      var tip = doc.createElement('p');
      tip.className = 'tx-model-tip';
      tip.textContent = '点击按钮完成当前步骤';

      var action = doc.createElement('button');
      action.setAttribute('type', 'button');
      action.setAttribute('data-target', 'action');
      action.className = 'tx-btn tx-btn--primary tx-model-action';
      action.addEventListener('click', function () {
        ctx.advance();
      });

      var status = doc.createElement('p');
      status.className = 'tx-model-status';

      box.appendChild(tip);
      box.appendChild(action);
      box.appendChild(status);
      ctx.root.appendChild(box);

      this.node = box;
      this.action = action;
      this.status = status;
      ctx.setTargets([{ id: 'action' }]);
    },

    enterStep: function (step, ctx) {
      if (!step) return;
      this.action.textContent = step.name;
      this.status.textContent = step.hint;
      ctx.guide('click', 'action');
    },

    reset: function () {
      if (this.status) this.status.textContent = '';
    },

    destroy: function () {
      this.node = null;
      this.action = null;
      this.status = null;
    }
  };
})(typeof window !== 'undefined' ? window : this);
