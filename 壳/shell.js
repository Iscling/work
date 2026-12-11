/* 任务式实验 · 壳逻辑
 * ES2015 上限：不使用 ?. / ??，不使用 ES2016+ 语法。
 * 职责：加载 lesson.json、渲染外壳、驱动状态机、Toast 优先级、引导手、重置、拖拽松手。
 * 具体实验内容通过 Lab.mount(fn) 挂载，壳不写死学科逻辑。
 */
(function () {
  'use strict';

  var DEMO = {
    schemaVersion: '1.0.0',
    resourceId: 'demo-colony',
    ageBand: 'junior',
    meta: {
      title: '培养并观察细菌菌落',
      subject: '生物',
      grade: '七年级',
      durationMin: 15,
      objectives: [{ type: 'operation', text: '能完成培养皿放置与染色', evidence: '独立完成两步操作' }],
      coreConclusion: '细菌菌落有固定的形态特征。'
    },
    layout: { resetMode: 'step', taskHierarchyMode: 'single' },
    tasks: [
      {
        id: 't1', name: '准备培养基', desc: '把培养皿放到观察台，再滴加染色液。',
        steps: [
          { id: 's1', name: '放置培养皿', instruction: '拖动培养皿到观察台中央。', interaction: { type: 'drag_drop', guide: 'drag' }, success: { evidence: '培养皿已就位', toast: '放置正确' } },
          { id: 's2', name: '滴加染色液', instruction: '点击滴管，滴加一滴染色液。', interaction: { type: 'click_hotspot', guide: 'click' }, success: { evidence: '染色液已滴加', toast: '操作成功' } }
        ]
      },
      {
        id: 't2', name: '观察菌落', desc: '在显微镜下观察菌落形态并记录。',
        steps: [
          { id: 's1', name: '调节焦距', instruction: '转动粗准焦螺旋，直到看到清晰菌落。', interaction: { type: 'click_hotspot', guide: 'click' }, success: { evidence: '菌落清晰可见', toast: '已对准焦距' } }
        ]
      }
    ],
    summary: {
      title: '实验完成',
      cards: [
        { title: '菌落形态', text: '菌落呈圆形、边缘整齐。' },
        { title: '操作要点', text: '先放置培养皿，再滴加染色液。' }
      ],
      actions: ['重新实验', '返回/继续']
    }
  };

  var app = document.getElementById('app');
  var stage = document.getElementById('stage');
  var taskPanel = document.getElementById('taskPanel');
  var navTitle = document.getElementById('navTitle');
  var taskProgress = document.getElementById('taskProgress');
  var taskState = document.getElementById('taskState');
  var taskName = document.getElementById('taskName');
  var taskDesc = document.getElementById('taskDesc');
  var taskSteps = document.getElementById('taskSteps');
  var contextChip = document.getElementById('contextChip');
  var lab = document.getElementById('lab');
  var labContent = document.getElementById('labContent');
  var toast = document.getElementById('toast');
  var flowBtn = document.getElementById('flowBtn');
  var collapseHandle = document.getElementById('collapseHandle');
  var resetExperiment = document.getElementById('resetExperiment');
  var resetStep = document.getElementById('resetStep');
  var guide = document.getElementById('guide');
  var summaryModal = document.getElementById('summaryModal');
  var summaryTitle = document.getElementById('summaryTitle');
  var summaryCards = document.getElementById('summaryCards');
  var resetModal = document.getElementById('resetModal');

  var state = {
    lesson: DEMO,
    taskIndex: 0,
    stepIndex: 0,
    done: {},
    touched: {},
    guideShown: {},
    toastTimer: null,
    toastLevel: 0,
    guideTimer: null,
    guideTimers: [],
    mounted: null
  };

  function key() {
    return state.taskIndex + '-' + state.stepIndex;
  }

  function currentTask() {
    return state.lesson.tasks[state.taskIndex];
  }

  function currentStep() {
    return currentTask().steps[state.stepIndex];
  }

  function isLastStep() {
    var tasks = state.lesson.tasks;
    var task = tasks[state.taskIndex];
    return state.taskIndex === tasks.length - 1 && state.stepIndex === task.steps.length - 1;
  }

  function taskDone(taskIndex) {
    var steps = state.lesson.tasks[taskIndex].steps;
    for (var i = 0; i < steps.length; i++) {
      if (!state.done[taskIndex + '-' + i]) return false;
    }
    return true;
  }

  /* ---------- 渲染 ---------- */
  function render() {
    var lesson = state.lesson;
    var task = currentTask();
    var step = currentStep();

    app.setAttribute('data-reset-mode', lesson.layout.resetMode);
    app.setAttribute('data-task-mode', lesson.layout.taskHierarchyMode);
    navTitle.textContent = lesson.meta.title;

    resetExperiment.hidden = lesson.layout.resetMode !== 'experiment';
    resetExperiment.disabled = !anyProgress();

    var multi = lesson.layout.taskHierarchyMode === 'multiStep';
    /* 单任务资源不显示任务编号（G04）：多步骤模式下退化为步骤进度 */
    var showTaskNo = multi && lesson.tasks.length > 1;
    taskProgress.textContent = showTaskNo
      ? '任务 ' + (state.taskIndex + 1) + ' / ' + lesson.tasks.length
      : '步骤 ' + (state.stepIndex + 1) + ' / ' + task.steps.length;

    var done = taskDone(state.taskIndex);
    taskState.textContent = done ? '已完成' : '进行中';
    taskState.setAttribute('data-state', done ? 'done' : 'active');

    taskName.textContent = task.name;
    taskDesc.textContent = task.desc;

    resetStep.hidden = lesson.layout.resetMode !== 'step' || !state.touched[key()];

    if (multi) {
      var html = '<ol class="step-list">';
      for (var i = 0; i < task.steps.length; i++) {
        var s = task.steps[i];
        var st = state.done[state.taskIndex + '-' + i] ? 'done' : (i === state.stepIndex ? 'current' : 'todo');
        html += '<li class="step-item" data-state="' + st + '">' +
          '<span class="step-node" aria-hidden="true"></span>' +
          '<span class="step-label">' + escapeHtml(s.name) + '</span></li>';
      }
      html += '</ol>';
      taskSteps.innerHTML = html;
    } else {
      taskSteps.textContent = step.instruction;
    }

    if (app.getAttribute('data-collapsed') === 'true') {
      contextChip.hidden = false;
      contextChip.textContent = multi
        ? task.name + ' · ' + step.name
        : '步骤 ' + (state.stepIndex + 1) + ' · ' + step.name;
    } else {
      contextChip.hidden = true;
    }

    flowBtn.textContent = isLastStep() ? '完成' : '下一步';
    /* 完成前不显示「下一步」，也不显示禁用态（G14 段 A；模板/02 §3.3） */
    flowBtn.hidden = !state.done[key()];

    renderLab(task, step);
    scheduleGuide();
  }

  function renderLab(task, step) {
    if (state.mounted) {
      state.mounted(labContent, task, step);
      return;
    }
    labContent.innerHTML =
      '<div class="demo">' +
      '<div class="drop-target" id="dropTarget">观察台</div>' +
      '<div class="draggable" id="draggable" data-guide-target>培养皿</div>' +
      '</div>';
    var source = document.getElementById('draggable');
    var target = document.getElementById('dropTarget');
    if (source && target) {
      bindDrag(source, target, function (hit) {
        showToast(hit ? '放置正确' : '没有放到观察台上', hit ? 2 : 2);
        /* 不整页重渲染：重渲染会重建器材节点、丢掉刚吸附的位置（G15） */
        if (hit) completeStep();
      });
    }
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function anyProgress() {
    for (var k in state.done) {
      if (Object.prototype.hasOwnProperty.call(state.done, k) && state.done[k]) return true;
    }
    return false;
  }

  /* ---------- 流程 ---------- */
  /* 操作成功时由资源调用：标记本步骤完成并放行「下一步」。
     只更新进度相关节点，不重建器材（重建会丢吸附位置与动画）。 */
  function completeStep() {
    var k = key();
    state.done[k] = true;
    state.touched[k] = true;
    flowBtn.hidden = false;
    if (state.lesson.layout.resetMode === 'step') resetStep.hidden = false;
    var items = taskSteps.querySelectorAll('.step-item');
    if (items[state.stepIndex]) items[state.stepIndex].setAttribute('data-state', 'done');
    var done = taskDone(state.taskIndex);
    taskState.textContent = done ? '已完成' : '进行中';
    taskState.setAttribute('data-state', done ? 'done' : 'active');
  }

  function advance() {
    var task = currentTask();
    /* 推进与操作解耦：本步骤未完成时点它不推进（运行时门禁 G14 段 B） */
    if (!state.done[key()]) {
      showToast('先完成当前操作', 1);
      return;
    }
    if (isLastStep()) {
      render();
      showSummary();
      return;
    }
    if (state.stepIndex < task.steps.length - 1) {
      state.stepIndex += 1;
    } else {
      state.taskIndex += 1;
      state.stepIndex = 0;
    }
    render();
  }

  function showSummary() {
    var summary = state.lesson.summary;
    summaryTitle.textContent = summary.title;
    var html = '';
    for (var i = 0; i < summary.cards.length; i++) {
      html += '<div class="summary__card"><h4>' + escapeHtml(summary.cards[i].title) +
        '</h4><p>' + escapeHtml(summary.cards[i].text) + '</p></div>';
    }
    summaryCards.innerHTML = html;
    summaryModal.hidden = false;
  }

  function resetAll() {
    state.taskIndex = 0;
    state.stepIndex = 0;
    state.done = {};
    state.touched = {};
    state.guideShown = {};
    summaryModal.hidden = true;
    resetModal.hidden = true;
    if (state.onReset) state.onReset();
    render();
  }

  function resetCurrentStep() {
    state.done[key()] = false;
    state.touched[key()] = false;
    render();
  }

  /* ---------- Toast ---------- */
  function showToast(text, level) {
    level = level || 1;
    if (!toast.hidden && state.toastLevel > level) return;
    toast.textContent = text;
    toast.hidden = false;
    state.toastLevel = level;
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () {
      toast.hidden = true;
      state.toastLevel = 0;
    }, 3000);
  }

  /* ---------- 引导手 ---------- */
  function clearGuide() {
    clearTimeout(state.guideTimer);
    for (var i = 0; i < state.guideTimers.length; i++) clearTimeout(state.guideTimers[i]);
    state.guideTimers = [];
    guide.hidden = true;
  }

  function scheduleGuide() {
    clearGuide();
    var step = currentStep();
    var k = key();
    if (state.guideShown[k]) return;
    if (step.interaction && step.interaction.guide === 'none') return;
    state.guideTimer = setTimeout(runGuide, 5000);
  }

  function runGuide() {
    var k = key();
    if (state.guideShown[k]) return;
    var target = document.querySelector('[data-guide-target]');
    if (!target) return;
    var step = currentStep();
    var type = step.interaction && step.interaction.guide;
    if (type !== 'click' && type !== 'drag') return;
    state.guideShown[k] = true;
    var rect = target.getBoundingClientRect();
    guide.hidden = false;

    if (type === 'click') {
      guide.style.transition = 'none';
      guide.style.left = (rect.left + rect.width / 2 - 8) + 'px';
      guide.style.top = (rect.top + rect.height / 2 - 8) + 'px';
      for (var i = 0; i < 3; i++) {
        (function (n) {
          state.guideTimers.push(setTimeout(function () {
            guide.style.transform = n % 2 === 0 ? 'translateY(-6px)' : 'translateY(0)';
          }, n * 650));
        })(i);
      }
      state.guideTimers.push(setTimeout(function () { guide.hidden = true; }, 1950));
    } else {
      var dest = document.querySelector('.drop-target');
      if (!dest) { guide.hidden = true; return; }
      var d = dest.getBoundingClientRect();
      guide.style.transition = 'transform 2000ms ease';
      guide.style.left = (rect.left + rect.width / 2 - 8) + 'px';
      guide.style.top = (rect.top + rect.height / 2 - 8) + 'px';
      guide.style.transform = 'translate(' + (d.left - rect.left) + 'px,' + (d.top - rect.top) + 'px)';
      state.guideTimers.push(setTimeout(function () { guide.hidden = true; }, 2000));
    }
  }

  /* ---------- 拖拽 ---------- */
  function intersects(a, b) {
    return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  }

  function bindDrag(el, target, onEnd) {
    var active = false;
    var start = null;
    var pid = null;

    function down(e) {
      if (e.button !== undefined && e.button !== 0) return;
      active = true;
      pid = e.pointerId;
      var r = el.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, left: r.left, top: r.top, w: r.width, h: r.height };
      el.style.transition = 'none';
      el.classList.add('is-dragging');
      if (el.setPointerCapture) el.setPointerCapture(pid);
      e.preventDefault();
    }

    function move(e) {
      if (!active) return;
      var dx = e.clientX - start.x;
      var dy = e.clientY - start.y;
      el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
    }

    function cleanup() {
      active = false;
      if (pid !== null && el.releasePointerCapture) {
        try { el.releasePointerCapture(pid); } catch (err) { /* 已释放 */ }
      }
      pid = null;
      el.classList.remove('is-dragging');
      el.style.transition = 'transform 240ms ease';
    }

    function end(e) {
      if (!active) return;
      var hit = intersects(el.getBoundingClientRect(), target.getBoundingClientRect());
      cleanup();
      if (hit) {
        /* transform 是覆盖而非叠加：位移量要用按下时的布局位置算，不能用已被拖走的位置 */
        var b = target.getBoundingClientRect();
        el.style.transform = 'translate(' + (b.left + b.width / 2 - (start.left + start.w / 2)) + 'px,' +
          (b.top + b.height / 2 - (start.top + start.h / 2)) + 'px)';
      } else {
        el.style.transform = 'translate(0,0)';
      }
      if (onEnd) onEnd(hit);
    }

    function cancel() {
      if (!active) return;
      cleanup();
      el.style.transform = 'translate(0,0)';
    }

    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', cancel);
    el.addEventListener('lostpointercapture', cancel);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) cancel();
    });
  }

  /* ---------- 居中校验 ---------- */
  function centered(el, container, tolerance) {
    var a = el.getBoundingClientRect();
    var b = container.getBoundingClientRect();
    var dx = (a.left + a.width / 2) - (b.left + b.width / 2);
    return { dx: dx, ok: Math.abs(dx) <= (tolerance || 2) };
  }

  /* ---------- 事件 ---------- */
  flowBtn.addEventListener('click', advance);

  collapseHandle.addEventListener('click', function () {
    var collapsed = app.getAttribute('data-collapsed') === 'true';
    app.setAttribute('data-collapsed', collapsed ? 'false' : 'true');
    collapseHandle.setAttribute('aria-expanded', collapsed ? 'true' : 'false');
    collapseHandle.setAttribute('aria-label', collapsed ? '收起任务板块' : '展开任务板块');
    render();
  });

  resetStep.addEventListener('click', resetCurrentStep);

  resetExperiment.addEventListener('click', function () {
    resetModal.hidden = false;
  });
  document.getElementById('resetCancel').addEventListener('click', function () {
    resetModal.hidden = true;
  });
  document.getElementById('resetConfirm').addEventListener('click', resetAll);
  document.getElementById('summaryRestart').addEventListener('click', resetAll);
  document.getElementById('summaryBack').addEventListener('click', function () {
    summaryModal.hidden = true;
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      resetModal.hidden = true;
      summaryModal.hidden = true;
    }
  });

  ['pointerdown', 'keydown', 'wheel'].forEach(function (type) {
    document.addEventListener(type, clearGuide, true);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) clearGuide();
  });

  /* ---------- 确定性导航（截图 / 遍历 / 断言用） ----------
   * 入口：URL ?task=t1&step=s2，或 Lab.boot(lesson, { task:'t1', step:'s2', done:['t1:s1'] })
   * 不带参数时行为与原来一致。
   */
  function indexOf(list, ref, fallback) {
    if (typeof ref === 'number') return ref >= 0 && ref < list.length ? ref : -1;
    if (ref === undefined || ref === null) return fallback;
    for (var i = 0; i < list.length; i++) if (list[i].id === ref) return i;
    return -1;
  }

  function locate(taskRef, stepRef) {
    var tasks = state.lesson && state.lesson.tasks;
    if (!tasks) return null;
    var ti = indexOf(tasks, taskRef, 0);
    if (ti < 0) return null;
    var si = indexOf(tasks[ti].steps, stepRef, 0);
    if (si < 0) return null;
    return { ti: ti, si: si };
  }

  function goto(taskRef, stepRef) {
    var p = locate(taskRef, stepRef);
    if (!p) return false;
    state.taskIndex = p.ti;
    state.stepIndex = p.si;
    render();
    return true;
  }

  function markDone(taskRef, stepRef) {
    var p = locate(taskRef, stepRef);
    if (!p) return false;
    state.done[p.ti + '-' + p.si] = true;
    render();
    return true;
  }

  function markAllDone() {
    var tasks = state.lesson.tasks;
    for (var ti = 0; ti < tasks.length; ti++) {
      for (var si = 0; si < tasks[ti].steps.length; si++) state.done[ti + '-' + si] = true;
    }
    render();
  }

  function queryParam(name) {
    if (typeof location === 'undefined' || !location.search) return null;
    var m = new RegExp('[?&]' + name + '=([^&]+)').exec(location.search);
    return m ? decodeURIComponent(m[1]) : null;
  }

  function snapshot() {
    var t = currentTask();
    var s = currentStep();
    return {
      taskIndex: state.taskIndex,
      stepIndex: state.stepIndex,
      taskId: t ? t.id : null,
      stepId: s ? s.id : null,
      done: JSON.parse(JSON.stringify(state.done)),
      collapsed: app.getAttribute('data-collapsed') === 'true',
      toastVisible: !toast.hidden,
      toastText: toast.textContent,
      flowLabel: flowBtn.textContent,
      flowVisible: !flowBtn.hidden,
      summaryOpen: !summaryModal.hidden,
      resetOpen: !resetModal.hidden
    };
  }

  /* ---------- 启动 ---------- */
  function boot(lesson, opts) {
    state.lesson = lesson || DEMO;
    opts = opts || {};
    var taskRef = opts.task !== undefined ? opts.task : queryParam('task');
    if (taskRef) {
      var stepRef = opts.step !== undefined ? opts.step : (queryParam('step') || 0);
      var p = locate(taskRef, stepRef);
      if (p) {
        state.taskIndex = p.ti;
        state.stepIndex = p.si;
      }
    }
    var doneList = opts.done ? opts.done.slice() : [];
    var doneParam = queryParam('done');
    if (doneParam) doneList = doneList.concat(doneParam.split(','));
    for (var i = 0; i < doneList.length; i++) {
      var m = /^(.+?):(.+)$/.exec(doneList[i]);
      if (!m) continue;
      var d = locate(m[1], m[2]);
      if (d) state.done[d.ti + '-' + d.si] = true;
    }
    if (opts.allDone || queryParam('alldone') === '1') {
      for (var ti = 0; ti < state.lesson.tasks.length; ti++) {
        for (var si = 0; si < state.lesson.tasks[ti].steps.length; si++) state.done[ti + '-' + si] = true;
      }
    }
    if (opts.collapsed || queryParam('collapsed') === '1') {
      app.setAttribute('data-collapsed', 'true');
      collapseHandle.setAttribute('aria-expanded', 'false');
    }
    render();
  }

  window.Lab = {
    boot: boot,
    mount: function (fn) { state.mounted = fn; if (state.lesson) render(); },
    onReset: function (fn) { state.onReset = fn; },
    showToast: showToast,
    bindDrag: bindDrag,
    centered: centered,
    reset: resetAll,
    goto: goto,
    completeStep: completeStep,
    markDone: markDone,
    markAllDone: markAllDone,
    openSummary: showSummary,
    collapse: function (on) {
      app.setAttribute('data-collapsed', on ? 'true' : 'false');
      collapseHandle.setAttribute('aria-expanded', on ? 'false' : 'true');
      render();
    },
    snapshot: snapshot,
    state: state
  };

  /* 首次渲染必须等文档解析完：资源脚本在壳之后才调用 Lab.mount，
     提前渲染会把场景容器清掉。 */
  function start(lesson) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () { boot(lesson); });
    } else {
      boot(lesson);
    }
  }

  if (window.__LESSON__) {
    start(window.__LESSON__);
  } else if (typeof fetch === 'function') {
    fetch('lesson.json').then(function (res) {
      if (!res.ok) throw new Error('no lesson');
      return res.json();
    }).then(start).catch(function () {
      start(DEMO);
    });
  } else {
    start(DEMO);
  }
})();
