(function (global) {
  'use strict';

  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var api = null;
  var sceneEl = null;

  // 元素引用
  var dishEl = null;
  var dishSvg = null;
  var markerEl = null;
  var lidZoneBtn = null;
  var bottomZoneBtn = null;
  var streakCanvas = null;
  var lampEl = null;
  var tubeEl = null;
  var plugBtn = null;
  var loopEl = null;
  var incubatorEl = null;
  var qaBannerEl = null;

  var unregLoop = null;
  var unregDish = null;
  var coolTimer = 0;
  var incubateTimer = 0;

  var state = {
    taskId: 'label-dish',
    labeled: false,
    flamed: false,
    cooled: false,
    tubeOpened: false,
    dipped: false,
    zonesDone: [false, false, false],
    inverted: false,
    incubated: false,
    qaSolved: false,
    drawing: false,
    lastPt: null
  };

  // 确定性菌落点位（一区密集、二区渐疏、三区独立单菌落）
  function buildColonyDots() {
    var dots = [];
    var seed = 42;
    function rand() {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    }
    var i;
    // 一区（上方三条密集平行线）
    for (i = 0; i < 42; i++) {
      var row = i % 3;
      var col = Math.floor(i / 3);
      dots.push({ x: 64 + col * 7.2 + (rand() - 0.5) * 3, y: 66 + row * 12 + (rand() - 0.5) * 3, r: 3.1 + rand() * 1.1 });
    }
    // 二区（右侧稀疏）
    for (i = 0; i < 16; i++) {
      var r2 = i % 2;
      var c2 = Math.floor(i / 2);
      dots.push({ x: 132 + r2 * 16 + (rand() - 0.5) * 5, y: 98 + c2 * 9.5 + (rand() - 0.5) * 4, r: 3.4 + rand() * 1.2 });
    }
    // 三区（下方独立单菌落）
    var singles = [
      { x: 112, y: 158, r: 4.3 },
      { x: 94, y: 164, r: 4.1 },
      { x: 76, y: 154, r: 4.4 },
      { x: 86, y: 140, r: 3.9 },
      { x: 106, y: 142, r: 4.0 }
    ];
    for (i = 0; i < singles.length; i++) dots.push(singles[i]);
    return dots;
  }
  var COLONY_DOTS = buildColonyDots();

  function renderDishSvg() {
    var agarFill = state.incubated ? '#F9F3D8' : '#FBF7E6';
    var rimStroke = state.inverted ? '#3C94FF' : '#B7CAE0';
    var labelSvg = state.labeled
      ? '<text x="112" y="168" text-anchor="middle" font-size="12" font-weight="700" fill="#2D4A73">2026-12-12 皿底</text>'
      : '';
    var labelGuides = '';
    if (state.taskId === 'label-dish' && !state.labeled) {
      labelGuides =
        '<rect x="74" y="20" width="76" height="22" rx="11" fill="rgba(255,255,255,0.92)" stroke="#B7CAE0" stroke-width="1.5"/>' +
        '<text x="112" y="35" text-anchor="middle" font-size="11" font-weight="700" fill="#64748B">皿盖边缘</text>' +
        '<ellipse cx="112" cy="128" rx="54" ry="30" fill="rgba(60,148,255,0.06)" stroke="#3C94FF" stroke-width="1.5" stroke-dasharray="5 4"/>' +
        '<text x="112" y="132" text-anchor="middle" font-size="12" font-weight="700" fill="#3C94FF">皿底标注区</text>';
    }
    var zoneGuides = '';
    if (state.taskId === 'streak-agar') {
      zoneGuides =
        '<g opacity="0.65">' +
        '<path d="M62 66 L156 66 M62 78 L156 78 M62 90 L156 90" stroke="' + (state.zonesDone[0] ? '#0CCC8C' : '#3C94FF') + '" stroke-width="2" stroke-dasharray="5 4" fill="none"/>' +
        '<path d="M148 96 L148 158 M132 102 L132 158" stroke="' + (state.zonesDone[1] ? '#0CCC8C' : '#FFA100') + '" stroke-width="2" stroke-dasharray="5 4" fill="none"/>' +
        '<path d="M122 156 L72 156 M116 142 L76 142" stroke="' + (state.zonesDone[2] ? '#0CCC8C' : '#8961CD') + '" stroke-width="2" stroke-dasharray="5 4" fill="none"/>' +
        '<text x="110" y="57" text-anchor="middle" font-size="12" font-weight="700" fill="#3C94FF">一区</text>' +
        '<text x="167" y="130" text-anchor="middle" font-size="12" font-weight="700" fill="#FFA100">二区</text>' +
        '<text x="96" y="175" text-anchor="middle" font-size="12" font-weight="700" fill="#8961CD">三区</text>' +
        '</g>';
    }

    var streakMarks = '';
    if (state.zonesDone[0]) {
      streakMarks += '<path d="M64 66 L154 66 L64 78 L154 78 L64 90 L154 90" stroke="#D8C27A" stroke-width="2.2" fill="none" stroke-linecap="round"/>';
    }
    if (state.zonesDone[1]) {
      streakMarks += '<path d="M148 96 L148 156 L132 102 L132 156" stroke="#D8C27A" stroke-width="2" fill="none" stroke-linecap="round"/>';
    }
    if (state.zonesDone[2]) {
      streakMarks += '<path d="M122 156 L74 156 L114 142 L78 142" stroke="#D8C27A" stroke-width="1.8" fill="none" stroke-linecap="round"/>';
    }

    var colonies = '';
    if (state.incubated) {
      for (var i = 0; i < COLONY_DOTS.length; i++) {
        var d = COLONY_DOTS[i];
        colonies += '<circle cx="' + d.x.toFixed(1) + '" cy="' + d.y.toFixed(1) + '" r="' + d.r.toFixed(1) + '" fill="#FFFDF2" stroke="#D7C38A" stroke-width="1"/>';
      }
    }

    var invertBadge = state.inverted && state.taskId === 'invert-incubate'
      ? '<rect x="70" y="24" width="84" height="22" rx="11" fill="#3C94FF"/><text x="112" y="39" text-anchor="middle" font-size="12" font-weight="700" fill="#FFFFFF">已倒置</text>'
      : '';

    dishSvg.innerHTML =
      '<defs>' +
      '<radialGradient id="agarGrad" cx="42%" cy="38%" r="62%">' +
      '<stop offset="0%" stop-color="#FFFDF5"/><stop offset="100%" stop-color="' + agarFill + '"/>' +
      '</radialGradient>' +
      '</defs>' +
      '<circle cx="112" cy="112" r="100" fill="#FFFFFF" stroke="' + rimStroke + '" stroke-width="4"/>' +
      '<circle cx="112" cy="112" r="88" fill="url(#agarGrad)" stroke="#E3D7B2" stroke-width="2"/>' +
      '<path d="M46 72 A76 76 0 0 1 112 36" stroke="#FFFFFF" stroke-width="4" stroke-linecap="round" fill="none" opacity="0.7"/>' +
      zoneGuides +
      labelGuides +
      streakMarks +
      colonies +
      labelSvg +
      invertBadge;
  }

  function renderLampSvg() {
    var hotGlow = state.flamed && !state.cooled ? '<circle cx="46" cy="36" r="22" fill="#FFA100" opacity="0.22"/>' : '';
    lampEl.innerHTML =
      '<svg width="92" height="140" viewBox="0 0 92 140" fill="none" aria-hidden="true">' +
      hotGlow +
      '<path d="M46 12 C56 28 58 40 46 52 C34 40 36 28 46 12 Z" fill="#FFA100"/>' +
      '<path d="M46 24 C51 33 52 40 46 48 C40 40 41 33 46 24 Z" fill="#FFF3B0"/>' +
      '<rect x="42" y="50" width="8" height="14" rx="2" fill="#64748B"/>' +
      '<rect x="36" y="62" width="20" height="8" rx="3" fill="#CBD5E1"/>' +
      '<path d="M24 72 H68 L76 124 C77 130 72 134 66 134 H26 C20 134 15 130 16 124 Z" fill="#EBF4FF" stroke="#8CB8E8" stroke-width="2.5"/>' +
      '<path d="M20 100 H72 L75 123 C75 128 71 131 66 131 H26 C21 131 17 128 18 123 Z" fill="#89C4FF" opacity="0.55"/>' +
      '</svg>';
  }

  function renderTubeSvg() {
    var plugSvg = state.tubeOpened
      ? ''
      : '<rect x="29" y="10" width="26" height="22" rx="6" fill="#E7C99E" stroke="#C59B63" stroke-width="2"/>';
    tubeEl.innerHTML =
      '<svg width="84" height="152" viewBox="0 0 84 152" fill="none" aria-hidden="true">' +
      plugSvg +
      '<path d="M26 26 H58 V116 C58 130 50 140 42 140 C34 140 26 130 26 116 Z" fill="#F4F9FF" stroke="#8CB8E8" stroke-width="2.5"/>' +
      '<path d="M28 76 H56 V116 C56 128 49 137 42 137 C35 137 28 128 28 116 Z" fill="#FFE082" opacity="0.82"/>' +
      '<ellipse cx="42" cy="76" rx="14" ry="4" fill="#FFD54F"/>' +
      '<text x="42" y="114" text-anchor="middle" font-size="12" font-weight="700" fill="#7B5600">菌液</text>' +
      '</svg>';
    if (plugBtn) {
      if (state.taskId === 'dip-broth' && !state.tubeOpened) {
        plugBtn.classList.remove('is-hidden');
      } else {
        plugBtn.classList.add('is-hidden');
      }
      tubeEl.appendChild(plugBtn);
    }
  }

  function renderLoopSvg() {
    var tipColor = (state.flamed && !state.cooled) ? '#FC5155' : (state.dipped ? '#FFA100' : '#475569');
    var tipFill = state.dipped ? 'rgba(255, 200, 0, 0.55)' : 'none';
    loopEl.innerHTML =
      '<svg width="146" height="52" viewBox="0 0 146 52" fill="none" aria-hidden="true">' +
      '<rect x="52" y="21" width="88" height="10" rx="5" fill="#3C94FF"/>' +
      '<rect x="108" y="21" width="32" height="10" rx="5" fill="#1F6FD6"/>' +
      '<line x1="18" y1="26" x2="52" y2="26" stroke="' + tipColor + '" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="13" cy="26" r="7" fill="' + tipFill + '" stroke="' + tipColor + '" stroke-width="3"/>' +
      '</svg>';
  }

  function renderIncubatorSvg() {
    var screenText = state.incubated ? '24h 完成' : '37℃ 待机';
    var screenFill = state.incubated ? '#0CCC8C' : '#3C94FF';
    incubatorEl.innerHTML =
      '<svg width="168" height="176" viewBox="0 0 168 176" fill="none" aria-hidden="true">' +
      '<rect x="8" y="10" width="152" height="156" rx="14" fill="#EFF5FC" stroke="#9BBCE0" stroke-width="3"/>' +
      '<rect x="22" y="22" width="124" height="24" rx="6" fill="#0B1224"/>' +
      '<text x="84" y="38" text-anchor="middle" font-size="12" font-weight="700" fill="' + screenFill + '">' + screenText + '</text>' +
      '<rect x="22" y="56" width="124" height="94" rx="8" fill="#FFFFFF" stroke="#B7CAE0" stroke-width="2"/>' +
      '<line x1="28" y1="118" x2="140" y2="118" stroke="#CBD5E1" stroke-width="3"/>' +
      '<text x="84" y="92" text-anchor="middle" font-size="12" font-weight="700" fill="#64748B">恒温培养箱</text>' +
      '</svg>';
  }

  function setVisible(el, vis) {
    if (!el) return;
    if (vis) el.classList.remove('is-hidden');
    else el.classList.add('is-hidden');
  }

  function clearStreakCanvas() {
    var ctx = streakCanvas.getContext('2d');
    ctx.clearRect(0, 0, streakCanvas.width, streakCanvas.height);
  }

  function layoutScene(vp) {
    var w = (vp && vp.safeRect && vp.safeRect.width) ? vp.safeRect.width : (sceneEl.clientWidth || 660);
    var h = (vp && vp.safeRect && vp.safeRect.height) ? vp.safeRect.height : (sceneEl.clientHeight || 380);
    var midX = Math.round(w / 2);
    var benchY = Math.round(h * 0.74);

    // 主体培养皿固定 224×224（侧栏收起时大小不变，平滑居中）
    if (state.taskId === 'invert-incubate') {
      dishEl.style.left = Math.max(24, Math.round(w * 0.30 - 112)) + 'px';
      dishEl.style.top = Math.max(18, Math.round(benchY - 210)) + 'px';
    } else {
      dishEl.style.left = Math.round(midX - 112) + 'px';
      dishEl.style.top = Math.max(20, Math.round(h / 2 - 112)) + 'px';
    }

    if (markerEl) {
      markerEl.style.left = Math.min(w - 132, Math.round(midX + 132)) + 'px';
      markerEl.style.top = Math.max(24, Math.round(benchY - 82)) + 'px';
    }

    lampEl.style.left = Math.max(24, Math.round(w * 0.24 - 46)) + 'px';
    lampEl.style.top = Math.max(20, Math.round(benchY - 134)) + 'px';

    tubeEl.style.left = Math.max(24, Math.round(w * 0.28 - 42)) + 'px';
    tubeEl.style.top = Math.max(20, Math.round(benchY - 146)) + 'px';

    if (!loopEl.classList.contains('is-dragging')) {
      loopEl.style.left = Math.min(w - 166, Math.round(w * 0.72 - 73)) + 'px';
      loopEl.style.top = Math.max(28, Math.round(h * 0.44)) + 'px';
    }

    incubatorEl.style.left = Math.min(w - 188, Math.round(w * 0.72 - 84)) + 'px';
    incubatorEl.style.top = Math.max(20, Math.round(benchY - 168)) + 'px';
  }

  function relCenter(el) {
    var sr = sceneEl.getBoundingClientRect();
    var r = el.getBoundingClientRect();
    return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
  }

  function updateGuideForStep() {
    if (state.taskId === 'label-dish' && !state.labeled) {
      api.setGuideTarget({
        targetKey: 'bac-label-bottom',
        type: 'click',
        ready: true,
        getFromPoint: function () { return relCenter(bottomZoneBtn); }
      });
    } else if (state.taskId === 'flame-loop' && !state.flamed) {
      api.setGuideTarget({
        targetKey: 'bac-flame-drag',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(loopEl); },
        getToPoint: function () {
          var sr = sceneEl.getBoundingClientRect();
          var lr = lampEl.getBoundingClientRect();
          return { x: lr.left - sr.left + 46, y: lr.top - sr.top + 32 };
        }
      });
    } else if (state.taskId === 'dip-broth' && !state.tubeOpened) {
      api.setGuideTarget({
        targetKey: 'bac-open-plug',
        type: 'click',
        ready: true,
        getFromPoint: function () { return relCenter(plugBtn); }
      });
    } else if (state.taskId === 'dip-broth' && state.tubeOpened && !state.dipped) {
      api.setGuideTarget({
        targetKey: 'bac-dip-drag',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(loopEl); },
        getToPoint: function () { return relCenter(tubeEl); }
      });
    } else if (state.taskId === 'invert-incubate' && state.inverted && !state.incubated) {
      api.setGuideTarget({
        targetKey: 'bac-inc-drag',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(dishEl); },
        getToPoint: function () { return relCenter(incubatorEl); }
      });
    } else {
      api.setGuideTarget(null);
    }
  }

  function updateStep2Panel() {
    api.updateTaskContent('flame-loop', {
      infoBlock: {
        title: '灭菌状态',
        mode: 'kv',
        items: [
          { label: '灼烧灭菌', value: state.flamed ? '已红热灭菌' : '未灼烧', tone: state.flamed ? 'success' : 'default' },
          { label: '环温状态', value: state.cooled ? '已冷却（安全）' : (state.flamed ? '高温（待冷却）' : '常温'), tone: state.cooled ? 'success' : (state.flamed ? 'danger' : 'default') }
        ]
      }
    });
  }

  function updateStep4Panel() {
    api.updateTaskContent('streak-agar', {
      infoBlock: {
        title: '划线分区进度',
        mode: 'kv',
        items: [
          { label: '一区（密集）', value: state.zonesDone[0] ? '已完成' : '待划线', tone: state.zonesDone[0] ? 'success' : 'blue' },
          { label: '二区（稀释）', value: state.zonesDone[1] ? '已完成' : (state.zonesDone[0] ? '待划线' : '未开始'), tone: state.zonesDone[1] ? 'success' : (state.zonesDone[0] ? 'blue' : 'default') },
          { label: '三区（分离）', value: state.zonesDone[2] ? '已完成' : (state.zonesDone[1] ? '待划线' : '未开始'), tone: state.zonesDone[2] ? 'success' : (state.zonesDone[1] ? 'blue' : 'default') }
        ]
      }
    });
  }

  function markZoneStreaked(zoneIdx) {
    if (state.taskId !== 'streak-agar') return;
    if (zoneIdx > 0 && !state.zonesDone[zoneIdx - 1]) {
      api.toast({ message: '请按顺序从一区向二区、三区逐区稀释划线', priority: 'feedback', tone: 'danger' });
      return;
    }
    if (!state.zonesDone[zoneIdx]) {
      state.zonesDone[zoneIdx] = true;
      api.reportDirty(true);
      renderDishSvg();
      updateStep4Panel();
      if (state.zonesDone[0] && state.zonesDone[1] && state.zonesDone[2]) {
        api.completeSubstep();
        api.setFlowButton({ visible: true, mode: 'next' });
        api.toast({ message: '三区稀释划线完成，请点击下一步', priority: 'feedback', tone: 'success' });
      } else {
        api.toast({ message: '第 ' + (zoneIdx + 1) + ' 区划线完成，请继续下一区', priority: 'feedback', tone: 'success' });
      }
    }
  }

  function zoneAtCanvasPoint(x, y) {
    if (y < 96) return 0;
    if (x > 106) return 1;
    return 2;
  }

  function setupStreakCanvasEvents() {
    function getPt(clientX, clientY) {
      var r = streakCanvas.getBoundingClientRect();
      return {
        x: (clientX - r.left) * (streakCanvas.width / r.width),
        y: (clientY - r.top) * (streakCanvas.height / r.height)
      };
    }

    function beginDraw(clientX, clientY) {
      if (state.taskId !== 'streak-agar') return;
      state.drawing = true;
      state.lastPt = getPt(clientX, clientY);
    }

    function moveDraw(clientX, clientY) {
      if (!state.drawing || state.taskId !== 'streak-agar') return;
      var pt = getPt(clientX, clientY);
      var ctx = streakCanvas.getContext('2d');
      ctx.strokeStyle = 'rgba(214, 185, 96, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(state.lastPt.x, state.lastPt.y);
      ctx.lineTo(pt.x, pt.y);
      ctx.stroke();
      state.lastPt = pt;
      markZoneStreaked(zoneAtCanvasPoint(pt.x, pt.y));
    }

    function endDraw(clientX, clientY) {
      if (!state.drawing) return;
      if (typeof clientX === 'number') {
        var pt = getPt(clientX, clientY);
        markZoneStreaked(zoneAtCanvasPoint(pt.x, pt.y));
      }
      state.drawing = false;
      state.lastPt = null;
    }

    streakCanvas.addEventListener('mousedown', function (e) {
      if (e.button !== 0) return;
      beginDraw(e.clientX, e.clientY);
    });
    window.addEventListener('mousemove', function (e) {
      moveDraw(e.clientX, e.clientY);
    });
    window.addEventListener('mouseup', function (e) {
      endDraw(e.clientX, e.clientY);
    });
    streakCanvas.addEventListener('touchstart', function (e) {
      if (e.cancelable !== false) e.preventDefault();
      var t = e.changedTouches && e.changedTouches[0];
      if (t) beginDraw(t.clientX, t.clientY);
    });
    streakCanvas.addEventListener('touchmove', function (e) {
      if (e.cancelable !== false) e.preventDefault();
      var t = e.changedTouches && e.changedTouches[0];
      if (t) moveDraw(t.clientX, t.clientY);
    });
    streakCanvas.addEventListener('touchend', function (e) {
      var t = e.changedTouches && e.changedTouches[0];
      endDraw(t ? t.clientX : undefined, t ? t.clientY : undefined);
    });
    streakCanvas.addEventListener('touchcancel', function () {
      state.drawing = false;
      state.lastPt = null;
    });
  }

  function configureDropTargets() {
    if (state.taskId === 'flame-loop' && !state.flamed) {
      api.setActiveDropTarget({
        id: 'alcohol-flame',
        acceptDragIds: ['loop'],
        bleedPx: 10,
        getVisibleRect: function () {
          var r = lampEl.getBoundingClientRect();
          return { left: r.left + 16, top: r.top + 6, right: r.right - 16, bottom: r.top + 64 };
        },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = lampEl.getBoundingClientRect();
          return { x: r.left - sr.left + 38, y: r.top - sr.top + 10 };
        }
      });
    } else if (state.taskId === 'dip-broth' && state.tubeOpened && !state.dipped) {
      api.setActiveDropTarget({
        id: 'test-tube',
        acceptDragIds: ['loop'],
        bleedPx: 10,
        getVisibleRect: function () {
          var r = tubeEl.getBoundingClientRect();
          return { left: r.left + 14, top: r.top + 12, right: r.right - 14, bottom: r.bottom - 12 };
        },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = tubeEl.getBoundingClientRect();
          return { x: r.left - sr.left + 32, y: r.top - sr.top + 20 };
        }
      });
    } else if (state.taskId === 'invert-incubate' && !state.incubated) {
      api.setActiveDropTarget({
        id: 'incubator',
        acceptDragIds: ['petri-dish'],
        bleedPx: 10,
        getVisibleRect: function () { return incubatorEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = incubatorEl.getBoundingClientRect();
          return { x: r.left - sr.left - 24, y: r.top - sr.top - 10 };
        }
      });
    } else {
      api.setActiveDropTarget(null);
    }
  }

  function renderStepView() {
    var tid = state.taskId;
    setVisible(dishEl, tid === 'label-dish' || tid === 'streak-agar' || tid === 'invert-incubate' || tid === 'discuss-colony');
    setVisible(markerEl, tid === 'label-dish');
    setVisible(lidZoneBtn, tid === 'label-dish' && !state.labeled);
    setVisible(bottomZoneBtn, tid === 'label-dish' && !state.labeled);
    setVisible(streakCanvas, tid === 'streak-agar');
    setVisible(lampEl, tid === 'flame-loop');
    setVisible(tubeEl, tid === 'dip-broth');
    setVisible(loopEl, tid === 'flame-loop' || tid === 'dip-broth');
    setVisible(incubatorEl, tid === 'invert-incubate');
    setVisible(qaBannerEl, tid === 'discuss-colony');

    renderDishSvg();
    renderLampSvg();
    renderTubeSvg();
    renderLoopSvg();
    renderIncubatorSvg();

    // 右上角二态开关
    if (tid === 'invert-incubate') {
      api.setTopToggles([
        { id: 'invert-dish', label: '培养皿倒置', checked: state.inverted, onText: '已倒置', offText: '正置', disabled: state.incubated }
      ]);
    } else {
      api.setTopToggles([]);
    }

    // 底部居中阻断按钮 / 问答选项
    if (tid === 'flame-loop' && state.flamed && !state.cooled) {
      api.setBottomActions([
        { id: 'cool-loop', label: '火焰旁静置冷却', kind: 'blocking' }
      ], { sequential: true });
    } else if (tid === 'discuss-colony' && !state.qaSolved) {
      api.setBottomActions([
        { id: 'opt-a', label: 'A. 便于观察菌落颜色', kind: 'secondary' },
        { id: 'opt-b', label: 'B. 防止冷凝水滴落冲散菌落', kind: 'secondary' },
        { id: 'opt-c', label: 'C. 增加培养皿内氧气', kind: 'secondary' }
      ]);
    } else {
      api.setBottomActions([]);
    }

    // 观察对象标签（第 6 步标出三区独立单菌落）
    if (tid === 'discuss-colony') {
      api.syncObserverLabel('single-colony', {
        text: '三区出现彼此分开的独立单菌落',
        kind: 'note',
        placement: 'bottom',
        offsetPx: 12,
        getObjectVisibleRect: function () { return dishEl.getBoundingClientRect(); }
      });
    } else {
      api.syncObserverLabel('single-colony', null);
    }

    layoutScene(api.getViewport());
    configureDropTargets();
    updateGuideForStep();
  }

  var stageHooks = {
    mount: function (stageEl, shellApi, vp) {
      api = shellApi;
      sceneEl = document.createElement('div');
      sceneEl.className = 'bac-scene';
      stageEl.appendChild(sceneEl);

      var bench = document.createElement('div');
      bench.className = 'bac-bench-line';
      sceneEl.appendChild(bench);

      // 培养皿主体
      dishEl = document.createElement('div');
      dishEl.className = 'bac-equip bac-dish-wrap';
      dishEl.id = 'equipPetriDish';
      dishEl.setAttribute('data-tx-subject', 'petri-dish');
      dishEl.setAttribute('data-tx-equip', 'petri-dish');

      dishSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      dishSvg.setAttribute('class', 'bac-dish-svg');
      dishSvg.setAttribute('viewBox', '0 0 224 224');
      dishEl.appendChild(dishSvg);

      lidZoneBtn = document.createElement('button');
      lidZoneBtn.type = 'button';
      lidZoneBtn.id = 'btnPetriLid';
      lidZoneBtn.className = 'bac-lid-zone';
      lidZoneBtn.setAttribute('aria-label', '培养皿皿盖（不可标注）');
      lidZoneBtn.setAttribute('data-tx-equip', 'petri-lid');
      lidZoneBtn.addEventListener('click', function () {
        if (state.taskId !== 'label-dish' || state.labeled) return;
        api.toast({ message: '皿盖易错换脱落，请点击培养皿皿底标注日期', priority: 'feedback', tone: 'danger' });
      });
      dishEl.appendChild(lidZoneBtn);

      bottomZoneBtn = document.createElement('button');
      bottomZoneBtn.type = 'button';
      bottomZoneBtn.id = 'btnPetriBottom';
      bottomZoneBtn.className = 'bac-bottom-zone';
      bottomZoneBtn.setAttribute('aria-label', '点击培养皿皿底标注日期');
      bottomZoneBtn.setAttribute('data-tx-equip', 'petri-bottom');
      bottomZoneBtn.addEventListener('click', function () {
        if (state.taskId !== 'label-dish' || state.labeled) return;
        state.labeled = true;
        api.reportDirty(true);
        renderDishSvg();
        api.updateTaskContent('label-dish', {
          infoBlock: {
            title: '标注规范记录',
            mode: 'kv',
            items: [
              { label: '标注位置', value: '培养皿皿底', tone: 'success' },
              { label: '规范判定', value: '合格（防盖错换）', tone: 'success' }
            ]
          }
        });
        api.completeSubstep();
        api.setFlowButton({ visible: true, mode: 'next' });
        api.toast({ message: '已在培养皿皿底标注日期，请点击下一步', priority: 'feedback', tone: 'success' });
        renderStepView();
      });
      dishEl.appendChild(bottomZoneBtn);

      streakCanvas = document.createElement('canvas');
      streakCanvas.id = 'streakCanvas';
      streakCanvas.className = 'bac-streak-canvas is-hidden';
      streakCanvas.width = 184;
      streakCanvas.height = 184;
      streakCanvas.setAttribute('data-tx-equip', 'agar-plate');
      streakCanvas.setAttribute('aria-label', '琼脂三区划线区域');
      dishEl.appendChild(streakCanvas);
      setupStreakCanvasEvents();
      sceneEl.appendChild(dishEl);

      // 第 1 步桌台记号笔（视觉提示用，指示需在皿底书写标注）
      markerEl = document.createElement('div');
      markerEl.id = 'equipMarker';
      markerEl.className = 'bac-equip bac-marker is-hidden';
      markerEl.innerHTML =
        '<svg width="116" height="64" viewBox="0 0 116 64" fill="none" aria-hidden="true">' +
        '<g transform="rotate(-18 58 32)">' +
        '<rect x="26" y="24" width="68" height="16" rx="4" fill="#FFFFFF" stroke="#2D4A73" stroke-width="2"/>' +
        '<rect x="74" y="24" width="20" height="16" rx="4" fill="#3C94FF"/>' +
        '<path d="M26 26 L12 30 V34 L26 38 Z" fill="#2D4A73"/>' +
        '<path d="M12 31 L6 32 L12 33 Z" fill="#0B1224"/>' +
        '<text x="50" y="36" text-anchor="middle" font-size="10" font-weight="700" fill="#2D4A73">记号笔</text>' +
        '</g>' +
        '</svg>';
      sceneEl.appendChild(markerEl);

      // 酒精灯
      lampEl = document.createElement('div');
      lampEl.id = 'equipLamp';
      lampEl.className = 'bac-equip bac-lamp is-hidden';
      lampEl.setAttribute('data-tx-equip', 'alcohol-flame');
      sceneEl.appendChild(lampEl);

      // 试管与棉塞
      tubeEl = document.createElement('div');
      tubeEl.id = 'equipTube';
      tubeEl.className = 'bac-equip bac-tube is-hidden';
      tubeEl.setAttribute('data-tx-equip', 'test-tube');
      plugBtn = document.createElement('button');
      plugBtn.type = 'button';
      plugBtn.id = 'btnTubePlug';
      plugBtn.className = 'bac-plug';
      plugBtn.setAttribute('aria-label', '点击拔开试管棉塞');
      plugBtn.setAttribute('data-tx-equip', 'tube-plug');
      plugBtn.addEventListener('click', function () {
        if (state.taskId !== 'dip-broth' || state.tubeOpened) return;
        state.tubeOpened = true;
        api.reportDirty(true);
        api.toast({ message: '棉塞已打开，请将接种环拖至试管口蘸取菌液', priority: 'hint', tone: 'info' });
        renderStepView();
      });
      tubeEl.appendChild(plugBtn);
      sceneEl.appendChild(tubeEl);

      // 接种环（可拖拽）
      loopEl = document.createElement('button');
      loopEl.type = 'button';
      loopEl.id = 'equipLoop';
      loopEl.className = 'bac-equip bac-loop is-hidden';
      loopEl.setAttribute('data-tx-equip', 'loop');
      loopEl.addEventListener('click', function () {
        if (state.taskId === 'dip-broth' && !state.tubeOpened) {
          api.toast({ message: '请先点击拔开试管棉塞，再蘸取菌液', priority: 'feedback', tone: 'danger' });
        }
      });
      sceneEl.appendChild(loopEl);

      // 37℃ 恒温培养箱
      incubatorEl = document.createElement('div');
      incubatorEl.id = 'equipIncubator';
      incubatorEl.className = 'bac-equip bac-incubator is-hidden';
      incubatorEl.setAttribute('data-tx-equip', 'incubator');
      sceneEl.appendChild(incubatorEl);

      // 第 6 步核心提问标题条
      qaBannerEl = document.createElement('div');
      qaBannerEl.id = 'bacQaBanner';
      qaBannerEl.className = 'bac-qa-banner is-hidden';
      qaBannerEl.textContent = '探究问题：为什么接种后的培养皿必须倒置放入 37℃ 培养箱？';
      sceneEl.appendChild(qaBannerEl);

      // 注册拖拽器（经由锁定壳 tx-drag 统一管理）
      unregLoop = api.registerDraggable({
        id: 'loop',
        el: loopEl,
        ariaLabel: '接种环，可拖至酒精灯外焰或试管口',
        getVisibleRect: function () { return loopEl.getBoundingClientRect(); }
      });

      unregDish = api.registerDraggable({
        id: 'petri-dish',
        el: dishEl,
        ariaLabel: '培养皿，倒置后可拖入恒温培养箱',
        getVisibleRect: function () { return dishEl.getBoundingClientRect(); }
      });

      layoutScene(vp);
    },

    onViewportResize: function (vp) {
      layoutScene(vp);
    },

    onStepEnter: function (ctx) {
      state.taskId = ctx.taskId;
      if (ctx.taskId === 'discuss-colony') {
        state.incubated = true;
      }
      renderStepView();
    },

    onToggleChange: function (toggleId, checked) {
      if (toggleId === 'invert-dish' && state.taskId === 'invert-incubate' && !state.incubated) {
        state.inverted = checked;
        api.reportDirty(true);
        api.toast({
          message: checked ? '培养皿已倒置，请拖入 37℃ 培养箱' : '培养皿已恢复正置，倒置后再放入培养箱',
          priority: 'hint',
          tone: 'info'
        });
        renderStepView();
      }
    },

    onActionClick: function (actionId) {
      if (actionId === 'cool-loop' && state.taskId === 'flame-loop' && state.flamed && !state.cooled) {
        api.clearToast();
        api.reportDirty(true);
        coolTimer = api.after(function () {
          state.cooled = true;
          updateStep2Panel();
          api.completeSubstep();
          api.setFlowButton({ visible: true, mode: 'next' });
          api.toast({ message: '接种环已冷却至安全温度，请点击下一步', priority: 'feedback', tone: 'success' });
          renderStepView();
        }, api.isReducedMotion() ? 1 : 220);
        return;
      }

      if (state.taskId === 'discuss-colony' && !state.qaSolved) {
        api.reportDirty(true);
        if (actionId === 'opt-b') {
          state.qaSolved = true;
          api.completeSubstep();
          api.setFlowButton({ visible: true, mode: 'finish' });
          api.toast({ message: '回答正确：倒置可避免冷凝水滴落冲散菌落', priority: 'feedback', tone: 'success' });
          renderStepView();
        } else {
          api.toast({ message: '再想想：培养箱内皿盖会凝结水珠，正置会有什么后果？', priority: 'feedback', tone: 'danger' });
        }
      }
    },

    onDropAccepted: function (dragId, targetId) {
      if (dragId === 'loop' && targetId === 'alcohol-flame') {
        state.flamed = true;
        api.reportDirty(true);
        updateStep2Panel();
        api.toast({ message: '外焰灼烧红热完成，请点击底部按钮在火焰旁冷却', priority: 'feedback', tone: 'success' });
        renderStepView();
      } else if (dragId === 'loop' && targetId === 'test-tube') {
        state.dipped = true;
        api.reportDirty(true);
        api.completeSubstep();
        api.setFlowButton({ visible: true, mode: 'next' });
        api.toast({ message: '已蘸取一环菌液，请点击下一步开始划线', priority: 'feedback', tone: 'success' });
        renderStepView();
      } else if (dragId === 'petri-dish' && targetId === 'incubator') {
        if (!state.inverted) {
          layoutScene(api.getViewport());
          api.toast({ message: '正置培养会使冷凝水滴落污染，请先开启右上角倒置开关', priority: 'feedback', tone: 'danger' });
          return;
        }
        api.reportDirty(true);
        incubateTimer = api.after(function () {
          state.incubated = true;
          api.updateTaskContent('invert-incubate', {
            tableBlock: {
              title: '三区菌落观察记录',
              columns: [
                { key: 'zone', label: '分区' },
                { key: 'density', label: '密度', align: 'center' },
                { key: 'single', label: '单菌落', align: 'right' }
              ],
              rows: [
                { zone: '一区', density: '连片密集', single: '无' },
                { zone: '二区', density: '间距增大', single: '少量' },
                { zone: '三区', density: '稀疏分散', single: '清晰独立' }
              ]
            }
          });
          api.completeSubstep();
          api.setFlowButton({ visible: true, mode: 'next' });
          api.toast({ message: '37℃ 倒置培养 24 小时完成，已长出清晰菌落', priority: 'feedback', tone: 'success' });
          renderStepView();
        }, api.isReducedMotion() ? 1 : 260);
      }
    },

    onDropRejected: function (dragId) {
      if (dragId === 'loop' && state.taskId === 'flame-loop') {
        api.toast({ message: '请将接种环移至酒精灯外焰处灼烧', priority: 'feedback', tone: 'danger' });
      } else if (dragId === 'loop' && state.taskId === 'dip-broth') {
        api.toast({ message: '请将接种环移至敞开的试管口蘸取菌液', priority: 'feedback', tone: 'danger' });
      } else if (dragId === 'petri-dish' && state.taskId === 'invert-incubate') {
        api.toast({ message: '请将倒置后的培养皿移入右侧 37℃ 培养箱', priority: 'feedback', tone: 'danger' });
      }
    },

    onResetStep: function (taskId) {
      api.cancelAfter(coolTimer);
      api.cancelAfter(incubateTimer);
      if (taskId === 'label-dish') {
        state.labeled = false;
        api.updateTaskContent('label-dish', { infoBlock: content.tasks[0].infoBlock });
      } else if (taskId === 'flame-loop') {
        state.flamed = false;
        state.cooled = false;
        updateStep2Panel();
      } else if (taskId === 'dip-broth') {
        state.tubeOpened = false;
        state.dipped = false;
      } else if (taskId === 'streak-agar') {
        state.zonesDone = [false, false, false];
        clearStreakCanvas();
        updateStep4Panel();
      } else if (taskId === 'invert-incubate') {
        state.inverted = false;
        state.incubated = false;
        api.updateTaskContent('invert-incubate', { tableBlock: content.tasks[4].tableBlock });
      } else if (taskId === 'discuss-colony') {
        state.qaSolved = false;
      }
      renderStepView();
    },

    onResetExperiment: function () {
      api.cancelAfter(coolTimer);
      api.cancelAfter(incubateTimer);
      state.labeled = false;
      state.flamed = false;
      state.cooled = false;
      state.tubeOpened = false;
      state.dipped = false;
      state.zonesDone = [false, false, false];
      state.inverted = false;
      state.incubated = false;
      state.qaSolved = false;
      clearStreakCanvas();
    },

    destroy: function () {
      if (unregLoop) unregLoop();
      if (unregDish) unregDish();
    }
  };

  global.ExperimentShell.mount({
    meta: content.meta,
    tasks: content.tasks,
    summary: content.summary,
    stage: stageHooks
  });
})(window);
