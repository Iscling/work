(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  var ICON_DANGER = '<svg class="toast-icon" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.4"/>' +
    '<path d="M7 4V7.5M7 9.8V10.1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
    '</svg>';
  var ICON_SUCCESS = '<svg class="toast-icon" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.4"/>' +
    '<path d="M4.4 7.2L6.2 9L9.6 5.4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';
  var ICON_INFO = '<svg class="toast-icon" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.4"/>' +
    '<path d="M7 6.2V10M7 4.2V4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
    '</svg>';

  function createToastManager(el, onLayoutChange) {
    var timerId = 0;
    var activePriority = 0; // 1 = hint, 2 = feedback
    var activeMessage = '';
    var activeTone = 'info';
    var visible = false;

    function clear() {
      TX.clock.clearTimeout(timerId);
      timerId = 0;
      activePriority = 0;
      activeMessage = '';
      visible = false;
      el.className = 'toast is-hidden';
      while (el.firstChild) {
        el.removeChild(el.firstChild);
      }
      if (typeof onLayoutChange === 'function') {
        onLayoutChange();
      }
    }

    function show(opts) {
      if (!opts || !opts.message) return false;
      var msg = String(opts.message).replace(/\s+/g, ' ').trim();
      if (!msg) return false;

      var priority = opts.priority === 'feedback' ? 2 : 1;
      // 反馈优先级高于提示；低优先级不打断高优先级且不补播
      if (visible && activePriority > priority) {
        return false;
      }

      TX.clock.clearTimeout(timerId);
      activePriority = priority;
      activeMessage = msg;
      activeTone = opts.tone || (priority === 2 ? 'info' : 'info');
      visible = true;

      var icon = '';
      if (activeTone === 'danger') {
        icon = ICON_DANGER;
      } else if (activeTone === 'success') {
        icon = ICON_SUCCESS;
      } else if (activeTone === 'warning') {
        icon = ICON_DANGER;
      } else {
        icon = ICON_INFO;
      }

      el.className = 'toast tone-' + activeTone;
      el.innerHTML = icon;
      var span = document.createElement('span');
      span.textContent = msg;
      el.appendChild(span);

      if (typeof onLayoutChange === 'function') {
        onLayoutChange();
      }

      timerId = TX.clock.setTimeout(clear, 3000);
      return true;
    }

    function updateMaxWidth(stageWidth) {
      var avail = Math.max(120, Math.floor(stageWidth - 32));
      var maxW = avail < 620 ? avail : 620;
      el.style.maxWidth = maxW + 'px';
    }

    function clearHint() {
      if (visible && activePriority <= 1) {
        clear();
      }
    }

    function getState() {
      return {
        visible: visible,
        priority: activePriority,
        message: activeMessage,
        tone: activeTone
      };
    }

    return {
      show: show,
      clear: clear,
      clearHint: clearHint,
      updateMaxWidth: updateMaxWidth,
      getState: getState
    };
  }

  TX.createToastManager = createToastManager;
})(window);
