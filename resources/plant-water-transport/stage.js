(function (global) {
  'use strict';

  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var api = null;
  var sceneEl = null;

  var beakerEl = null;
  var dyeEl = null;
  var pipetteEl = null;
  var rodEl = null;
  var celeryEl = null;
  var celeryBeforeEl = null;
  var knifeEl = null;
  var sectionWrapEl = null;
  var sectionCanvas = null;

  var unregPipette = null;
  var unregRod = null;
  var unregCelery = null;
  var unregKnife = null;

  var playTimer = 0;
  var traceTimer = 0;

  var state = {
    taskId: 'prepare-setup',
    dyeOpened: false,
    dyeAdded: false,
    mixed: false,
    celeryPlaced: false,
    started: false,
    timeMin: 0,
    playing: false,
    compareOn: false,
    crossCut: false,
    markedDots: [],
    longCut: false,
    zoomOn: false,
    traced: false,
    traceProgress: 0
  };

  var VESSEL_DOTS = [
    { x: 96, y: 88 },
    { x: 126, y: 74 },
    { x: 160, y: 68 },
    { x: 194, y: 74 },
    { x: 224, y: 88 },
    { x: 86, y: 122 },
    { x: 234, y: 122 },
    { x: 102, y: 162 },
    { x: 218, y: 162 }
  ];

  function setVisible(el, vis) {
    if (!el) return;
    if (vis) el.classList.remove('is-hidden');
    else el.classList.add('is-hidden');
  }

  function renderBeakerSvg() {
    var liquidColor = '#D7EEFA';
    if (state.mixed) {
      liquidColor = 'rgba(210, 42, 74, 0.72)';
    } else if (state.dyeAdded) {
      liquidColor = 'rgba(210, 42, 74, 0.36)';
    }
    var swirl = state.dyeAdded && !state.mixed
      ? '<circle cx="78" cy="116" r="18" fill="rgba(195, 22, 54, 0.55)"/><circle cx="92" cy="128" r="12" fill="rgba(195, 22, 54, 0.45)"/>'
      : '';
    beakerEl.innerHTML =
      '<svg width="156" height="168" viewBox="0 0 156 168" fill="none" aria-hidden="true">' +
      '<path d="M24 22 H132 L126 148 C126 156 118 160 110 160 H46 C38 160 30 156 30 148 Z" fill="rgba(244,250,255,0.8)" stroke="#8DB8E2" stroke-width="3"/>' +
      '<path d="M28 84 H128 L124 146 C124 152 117 156 110 156 H46 C39 156 32 152 32 146 Z" fill="' + liquidColor + '"/>' +
      swirl +
      '<ellipse cx="78" cy="84" rx="50" ry="7" fill="rgba(255,255,255,0.45)"/>' +
      '<line x1="80" y1="62" x2="96" y2="62" stroke="#94B5D6" stroke-width="2"/>' +
      '<line x1="80" y1="92" x2="96" y2="92" stroke="#94B5D6" stroke-width="2"/>' +
      '<line x1="80" y1="122" x2="96" y2="122" stroke="#94B5D6" stroke-width="2"/>' +
      '<text x="99" y="66" font-size="10" fill="#64748B">200</text>' +
      '<text x="99" y="126" font-size="10" fill="#64748B">100</text>' +
      '</svg>';
  }

  function renderDyeSvg() {
    var cap = state.dyeOpened
      ? ''
      : '<rect x="20" y="6" width="28" height="20" rx="5" fill="#475569"/>';
    dyeEl.innerHTML =
      '<svg width="68" height="106" viewBox="0 0 68 106" fill="none" aria-hidden="true">' +
      cap +
      '<rect x="24" y="24" width="20" height="12" rx="3" fill="#CBD5E1"/>' +
      '<path d="M14 42 C14 36 18 34 24 34 H44 C50 34 54 36 54 42 V94 C54 99 50 102 44 102 H24 C18 102 14 99 14 94 Z" fill="#FDE7EC" stroke="#D95D76" stroke-width="2.5"/>' +
      '<rect x="16" y="54" width="36" height="45" rx="4" fill="#D93255" opacity="0.88"/>' +
      '<text x="34" y="80" text-anchor="middle" font-size="11" font-weight="700" fill="#FFFFFF">红墨水</text>' +
      '</svg>';
  }

  function renderPipetteSvg() {
    pipetteEl.innerHTML =
      '<svg width="52" height="128" viewBox="0 0 52 128" fill="none" aria-hidden="true">' +
      '<path d="M18 14 C18 6 34 6 34 14 V34 H18 Z" fill="#FC5155"/>' +
      '<rect x="22" y="34" width="8" height="62" fill="#EBF4FF" stroke="#7AAAE0" stroke-width="2"/>' +
      '<path d="M22 96 H30 L27 120 H25 Z" fill="#D93255"/>' +
      '<rect x="23" y="62" width="6" height="34" fill="#D93255" opacity="0.85"/>' +
      '</svg>';
  }

  function renderRodSvg() {
    rodEl.innerHTML =
      '<svg width="48" height="152" viewBox="0 0 48 152" fill="none" aria-hidden="true">' +
      '<rect x="20" y="10" width="8" height="132" rx="4" fill="#E2F0FF" stroke="#7AAAE0" stroke-width="2"/>' +
      '<line x1="23" y1="18" x2="23" y2="132" stroke="#FFFFFF" stroke-width="2" opacity="0.9"/>' +
      '</svg>';
  }

  function buildCelerySvgMarkup(ratio) {
    // ratio: 0..1 控制红色水分沿茎部维管束上升高度与叶脉染色程度
    var r = ratio < 0 ? 0 : (ratio > 1 ? 1 : ratio);
    var stemTopY = 236 - r * 144;
    var leafRedOpacity = r > 0.55 ? ((r - 0.55) / 0.45) * 0.85 : 0;
    return '' +
      '<svg width="124" height="248" viewBox="0 0 124 248" fill="none" aria-hidden="true">' +
      // 叶片
      '<path d="M62 86 C36 74 18 52 26 30 C38 22 52 38 60 56 C64 34 80 18 96 28 C108 46 92 72 68 86 Z" fill="#5CCB74" stroke="#369A50" stroke-width="2"/>' +
      '<path d="M40 52 C48 62 56 72 62 86 M84 48 C76 60 68 72 62 86 M62 34 V86" stroke="#D9264B" stroke-width="2.4" stroke-linecap="round" opacity="' + leafRedOpacity.toFixed(2) + '"/>' +
      // 芹菜茎体
      '<path d="M48 84 H76 L72 238 H52 Z" fill="#8FE09B" stroke="#3FA356" stroke-width="2.5"/>' +
      // 导管染红动态柱
      (r > 0.01
        ? '<line x1="56" y1="236" x2="56" y2="' + stemTopY.toFixed(1) + '" stroke="#D9264B" stroke-width="3" stroke-linecap="round"/>' +
          '<line x1="62" y1="236" x2="62" y2="' + stemTopY.toFixed(1) + '" stroke="#D9264B" stroke-width="3.2" stroke-linecap="round"/>' +
          '<line x1="68" y1="236" x2="68" y2="' + stemTopY.toFixed(1) + '" stroke="#D9264B" stroke-width="3" stroke-linecap="round"/>'
        : '') +
      '</svg>';
  }

  function renderKnifeSvg() {
    knifeEl.innerHTML =
      '<svg width="144" height="52" viewBox="0 0 144 52" fill="none" aria-hidden="true">' +
      '<path d="M8 26 L58 16 V34 L22 34 C14 34 8 30 8 26 Z" fill="#E2E8F0" stroke="#64748B" stroke-width="2"/>' +
      '<rect x="58" y="18" width="76" height="14" rx="7" fill="#3C94FF"/>' +
      '<rect x="96" y="18" width="38" height="14" rx="7" fill="#1F6FD6"/>' +
      '</svg>';
  }

  function drawCrossSection() {
    var ctx = sectionCanvas.getContext('2d');
    ctx.clearRect(0, 0, 320, 256);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 320, 256);

    // 芹菜茎新月形横切面轮廓
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(64, 152);
    ctx.bezierCurveTo(54, 72, 114, 34, 160, 34);
    ctx.bezierCurveTo(206, 34, 266, 72, 256, 152);
    ctx.bezierCurveTo(250, 198, 212, 212, 188, 192);
    ctx.bezierCurveTo(174, 178, 146, 178, 132, 192);
    ctx.bezierCurveTo(108, 212, 70, 198, 64, 152);
    ctx.closePath();
    ctx.fillStyle = '#DDF5DF';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = '#4AA960';
    ctx.stroke();
    ctx.restore();

    // 绘制弧形排列的红色维管束导管点
    for (var i = 0; i < VESSEL_DOTS.length; i++) {
      var d = VESSEL_DOTS[i];
      ctx.beginPath();
      ctx.arc(d.x, d.y, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#D9264B';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#991532';
      ctx.stroke();

      if (state.markedDots.indexOf(i) !== -1) {
        ctx.beginPath();
        ctx.arc(d.x, d.y, 14, 0, Math.PI * 2);
        ctx.strokeStyle = '#3C94FF';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        ctx.fillStyle = '#0CCC8C';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText('✓', d.x + 11, d.y - 8);
      }
    }
  }

  function drawLongSection() {
    var ctx = sectionCanvas.getContext('2d');
    ctx.clearRect(0, 0, 320, 256);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, 320, 256);

    ctx.save();
    if (state.zoomOn) {
      ctx.translate(160, 128);
      ctx.scale(1.45, 1.45);
      ctx.translate(-160, -128);
    }
    // 纵切茎体
    ctx.fillStyle = '#DDF5DF';
    ctx.strokeStyle = '#4AA960';
    ctx.lineWidth = 3;
    ctx.fillRect(102, 18, 116, 220);
    ctx.strokeRect(102, 18, 116, 220);

    // 纵贯红色导管束
    var xs = [124, 146, 174, 196];
    for (var i = 0; i < xs.length; i++) {
      ctx.strokeStyle = '#D9264B';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(xs[i], 234);
      ctx.lineTo(xs[i], 22);
      ctx.stroke();
    }

    // 描绘自下而上运输路径箭头
    if (state.traced) {
      var dist = 196 * state.traceProgress;
      var tipY = 224 - dist;
      ctx.strokeStyle = '#3C94FF';
      ctx.lineWidth = 4;
      ctx.setLineDash([8, 5]);
      ctx.beginPath();
      ctx.moveTo(160, 224);
      ctx.lineTo(160, tipY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(150, tipY + 12);
      ctx.lineTo(160, tipY);
      ctx.lineTo(170, tipY + 12);
      ctx.stroke();
    }
    ctx.restore();
  }

  function layoutScene(vp) {
    var w = (vp && vp.safeRect && vp.safeRect.width) ? vp.safeRect.width : (sceneEl.clientWidth || 660);
    var h = (vp && vp.safeRect && vp.safeRect.height) ? vp.safeRect.height : (sceneEl.clientHeight || 360);
    var midX = Math.round(w / 2);
    var benchY = Math.round(h * 0.84);

    beakerEl.style.left = Math.round(midX - 78) + 'px';
    beakerEl.style.top = Math.max(16, benchY - 168) + 'px';

    dyeEl.style.left = Math.max(24, Math.round(w * 0.22 - 34)) + 'px';
    dyeEl.style.top = Math.max(16, benchY - 106) + 'px';

    if (!pipetteEl.classList.contains('is-dragging')) {
      pipetteEl.style.left = Math.max(24, Math.round(w * 0.22 - 26)) + 'px';
      pipetteEl.style.top = Math.max(8, benchY - 106 - 118) + 'px';
    }

    if (!rodEl.classList.contains('is-dragging')) {
      rodEl.style.left = Math.min(w - 72, Math.round(w * 0.78 - 24)) + 'px';
      rodEl.style.top = Math.max(16, benchY - 164) + 'px';
    }

    if (!celeryEl.classList.contains('is-dragging')) {
      if (state.taskId === 'observe-rise' && state.compareOn) {
        celeryBeforeEl.style.left = Math.round(w * 0.34 - 62) + 'px';
        celeryBeforeEl.style.top = Math.max(8, benchY - 248) + 'px';
        celeryEl.style.left = Math.round(w * 0.66 - 62) + 'px';
        celeryEl.style.top = Math.max(8, benchY - 248) + 'px';
      } else if (state.celeryPlaced || state.taskId !== 'prepare-setup') {
        celeryEl.style.left = Math.round(midX - 62) + 'px';
        celeryEl.style.top = Math.max(8, benchY - 248) + 'px';
      } else {
        celeryEl.style.left = Math.min(w - 144, Math.round(w * 0.78 - 62)) + 'px';
        celeryEl.style.top = Math.max(8, benchY - 248) + 'px';
      }
    }

    if (!knifeEl.classList.contains('is-dragging')) {
      knifeEl.style.left = Math.min(w - 164, Math.round(w * 0.76 - 72)) + 'px';
      knifeEl.style.top = Math.max(24, Math.round(h * 0.45)) + 'px';
    }

    sectionWrapEl.style.left = Math.round(midX - 160) + 'px';
    sectionWrapEl.style.top = Math.max(8, Math.round(h / 2 - 138)) + 'px';
  }

  function relCenter(el) {
    var sr = sceneEl.getBoundingClientRect();
    var r = el.getBoundingClientRect();
    return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
  }

  function configureDropTargets() {
    var tid = state.taskId;
    if (tid === 'prepare-setup' && state.dyeOpened && !state.dyeAdded) {
      api.setActiveDropTarget({
        id: 'beaker',
        acceptDragIds: ['pipette'],
        bleedPx: 10,
        getVisibleRect: function () { return beakerEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = beakerEl.getBoundingClientRect();
          return { x: r.left - sr.left + 52, y: Math.max(4, r.top - sr.top - 48) };
        }
      });
    } else if (tid === 'prepare-setup' && state.dyeAdded && !state.mixed) {
      api.setActiveDropTarget({
        id: 'beaker',
        acceptDragIds: ['rod'],
        bleedPx: 10,
        getVisibleRect: function () { return beakerEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = beakerEl.getBoundingClientRect();
          return { x: r.left - sr.left + 54, y: Math.max(8, r.top - sr.top - 12) };
        }
      });
    } else if (tid === 'prepare-setup' && state.mixed && !state.celeryPlaced) {
      api.setActiveDropTarget({
        id: 'beaker',
        acceptDragIds: ['celery'],
        bleedPx: 10,
        getVisibleRect: function () { return beakerEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = beakerEl.getBoundingClientRect();
          return { x: r.left - sr.left + 16, y: Math.max(8, r.bottom - sr.top - 248) };
        }
      });
    } else if ((tid === 'cross-section' && !state.crossCut) || (tid === 'long-section' && !state.longCut)) {
      api.setActiveDropTarget({
        id: 'celery-cut',
        acceptDragIds: ['knife'],
        bleedPx: 10,
        getVisibleRect: function () { return celeryEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = celeryEl.getBoundingClientRect();
          return { x: r.left - sr.left + 12, y: r.top - sr.top + 140 };
        }
      });
    } else {
      api.setActiveDropTarget(null);
    }
  }

  function updateGuideForStep() {
    var tid = state.taskId;
    if (tid === 'prepare-setup' && !state.dyeOpened) {
      api.setGuideTarget({
        targetKey: 'pwt-open-dye',
        type: 'click',
        ready: true,
        getFromPoint: function () { return relCenter(dyeEl); }
      });
    } else if (tid === 'prepare-setup' && state.dyeOpened && !state.dyeAdded) {
      api.setGuideTarget({
        targetKey: 'pwt-drag-pipette',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(pipetteEl); },
        getToPoint: function () { return relCenter(beakerEl); }
      });
    } else if (tid === 'prepare-setup' && state.dyeAdded && !state.mixed) {
      api.setGuideTarget({
        targetKey: 'pwt-drag-rod',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(rodEl); },
        getToPoint: function () { return relCenter(beakerEl); }
      });
    } else if (tid === 'prepare-setup' && state.mixed && !state.celeryPlaced) {
      api.setGuideTarget({
        targetKey: 'pwt-drag-celery',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(celeryEl); },
        getToPoint: function () { return relCenter(beakerEl); }
      });
    } else if ((tid === 'cross-section' && !state.crossCut) || (tid === 'long-section' && !state.longCut)) {
      api.setGuideTarget({
        targetKey: 'pwt-cut-' + tid,
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(knifeEl); },
        getToPoint: function () { return relCenter(celeryEl); }
      });
    } else {
      api.setGuideTarget(null);
    }
  }

  function buildTimelineWidget() {
    var wrap = document.createElement('div');
    wrap.className = 'pwt-timeline';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', '模拟实验时间');

    var btnPlay = document.createElement('button');
    btnPlay.type = 'button';
    btnPlay.id = 'btnPlayTimeline';
    btnPlay.className = 'pwt-tl-btn';
    btnPlay.textContent = state.playing ? '暂停' : (state.timeMin >= 120 ? '重播' : '播放');

    var slider = document.createElement('input');
    slider.type = 'range';
    slider.id = 'timeSlider';
    slider.className = 'pwt-tl-slider';
    slider.min = '0';
    slider.max = '120';
    slider.step = '1';
    slider.value = String(Math.round(state.timeMin));
    slider.setAttribute('aria-label', '模拟实验时间（分钟）');

    var out = document.createElement('span');
    out.id = 'timeOutput';
    out.className = 'pwt-tl-out';
    out.textContent = Math.round(state.timeMin) + ' 分钟';

    var btnZero = document.createElement('button');
    btnZero.type = 'button';
    btnZero.id = 'btnZeroTimeline';
    btnZero.className = 'pwt-tl-btn';
    btnZero.textContent = '归零';

    function setTime(val) {
      state.timeMin = val < 0 ? 0 : (val > 120 ? 120 : val);
      slider.value = String(Math.round(state.timeMin));
      out.textContent = Math.round(state.timeMin) + ' 分钟';
      celeryEl.innerHTML = buildCelerySvgMarkup(state.timeMin / 120);
      api.reportDirty(true);
      if (state.timeMin >= 120) {
        state.playing = false;
        api.cancelAfter(playTimer);
        btnPlay.textContent = '重播';
        api.completeSubstep('play-timeline');
        renderStepView();
        api.toast({ message: '120 分钟染色观察完成，请开启右上角前后对比', priority: 'feedback', tone: 'success' });
      }
    }

    function stepPlayback() {
      if (!state.playing || state.taskId !== 'observe-rise') return;
      setTime(state.timeMin + 20);
      if (state.timeMin < 120) {
        playTimer = api.after(stepPlayback, api.isReducedMotion() ? 1 : 120);
      }
    }

    btnPlay.addEventListener('click', function () {
      if (state.playing) {
        state.playing = false;
        api.cancelAfter(playTimer);
        btnPlay.textContent = '播放';
      } else {
        if (state.timeMin >= 120) setTime(0);
        state.playing = true;
        btnPlay.textContent = '暂停';
        stepPlayback();
      }
    });

    slider.addEventListener('input', function () {
      state.playing = false;
      api.cancelAfter(playTimer);
      btnPlay.textContent = Number(slider.value) >= 120 ? '重播' : '播放';
      setTime(Number(slider.value));
    });

    btnZero.addEventListener('click', function () {
      state.playing = false;
      api.cancelAfter(playTimer);
      btnPlay.textContent = '播放';
      setTime(0);
    });

    wrap.appendChild(btnPlay);
    wrap.appendChild(slider);
    wrap.appendChild(out);
    wrap.appendChild(btnZero);
    return wrap;
  }

  function renderStepView() {
    var tid = state.taskId;
    var showBeaker = (tid === 'prepare-setup') || (tid === 'observe-rise' && !state.compareOn);
    var showSection = (tid === 'cross-section' && state.crossCut) || (tid === 'long-section' && state.longCut);
    var showCelery = (tid === 'prepare-setup' && state.mixed) ||
      (tid === 'observe-rise') ||
      (tid === 'cross-section' && !state.crossCut) ||
      (tid === 'long-section' && !state.longCut);

    setVisible(beakerEl, showBeaker);
    setVisible(dyeEl, tid === 'prepare-setup' && !state.dyeAdded);
    setVisible(pipetteEl, tid === 'prepare-setup' && state.dyeOpened && !state.dyeAdded);
    setVisible(rodEl, tid === 'prepare-setup' && state.dyeAdded && !state.mixed);
    setVisible(celeryEl, showCelery);
    setVisible(celeryBeforeEl, tid === 'observe-rise' && state.compareOn);
    setVisible(knifeEl, (tid === 'cross-section' && !state.crossCut) || (tid === 'long-section' && !state.longCut));
    setVisible(sectionWrapEl, showSection);

    renderBeakerSvg();
    renderDyeSvg();
    renderPipetteSvg();
    renderRodSvg();
    renderKnifeSvg();

    var ratio = tid === 'prepare-setup' ? 0 : (tid === 'observe-rise' ? state.timeMin / 120 : 1);
    celeryEl.innerHTML = buildCelerySvgMarkup(ratio);
    celeryBeforeEl.innerHTML = buildCelerySvgMarkup(0);

    // 观察对象标签（非器材观察说明）
    if (tid === 'observe-rise' && state.compareOn) {
      api.syncObserverLabel('before', {
        text: '实验前 · 0 分钟',
        kind: 'name',
        placement: 'bottom',
        offsetPx: 10,
        getObjectVisibleRect: function () { return celeryBeforeEl.getBoundingClientRect(); }
      });
      api.syncObserverLabel('after', {
        text: '实验后 · 120 分钟',
        kind: 'name',
        placement: 'bottom',
        offsetPx: 10,
        getObjectVisibleRect: function () { return celeryEl.getBoundingClientRect(); }
      });
    } else if (showSection) {
      api.syncObserverLabel('before', null);
      api.syncObserverLabel('after', {
        text: tid === 'cross-section'
          ? (state.markedDots.length ? '芹菜横切面 · 已标记红色导管' : '芹菜横切面 · 请点击红色导管点')
          : (state.traced ? '芹菜纵切面 · 水分沿导管向上运输' : (state.zoomOn ? '芹菜纵切面 · 局部放大' : '芹菜纵切面')),
        kind: 'note',
        placement: 'bottom',
        offsetPx: 10,
        getObjectVisibleRect: function () { return sectionCanvas.getBoundingClientRect(); }
      });
    } else {
      api.syncObserverLabel('before', null);
      api.syncObserverLabel('after', null);
    }

    // 上方信息区右上开关
    if (tid === 'observe-rise') {
      api.setTopToggles([
        { id: 'sw-compare', label: '前后对比', checked: state.compareOn, disabled: state.timeMin < 120 }
      ]);
    } else if (tid === 'long-section' && state.longCut) {
      api.setTopToggles([
        { id: 'sw-zoom', label: '局部放大', checked: state.zoomOn, disabled: false }
      ]);
    } else {
      api.setTopToggles([]);
    }

    // 下方信息区控件
    if (tid === 'prepare-setup' && state.celeryPlaced && !state.started) {
      api.setBottomActions([{ id: 'start-exp', label: '开始实验', kind: 'blocking' }], { sequential: true });
    } else if (tid === 'observe-rise' && !state.compareOn) {
      api.setBottomWidget(buildTimelineWidget());
    } else if (tid === 'long-section' && state.longCut && state.zoomOn && !state.traced) {
      api.setBottomActions([{ id: 'trace-path', label: '描绘路径', kind: 'blocking' }], { sequential: true });
    } else {
      api.setBottomActions([]);
    }

    if (tid === 'cross-section' && state.crossCut) drawCrossSection();
    if (tid === 'long-section' && state.longCut) drawLongSection();

    layoutScene(api.getViewport());
    configureDropTargets();
    updateGuideForStep();
  }

  function startTraceAnim() {
    api.cancelAfter(traceTimer);
    state.traced = true;
    state.traceProgress = 0;
    function step() {
      state.traceProgress = Math.min(1, state.traceProgress + 0.2);
      drawLongSection();
      if (state.traceProgress < 1) {
        traceTimer = api.after(step, api.isReducedMotion() ? 1 : 50);
      } else {
        api.completeSubstep('trace-path');
        api.setFlowButton({ visible: true, mode: 'finish' });
        api.toast({ message: '水分运输路径已描绘完成，请点击完成查看总结', priority: 'feedback', tone: 'success' });
        renderStepView();
      }
    }
    step();
  }

  var stageHooks = {
    mount: function (stageEl, shellApi, vp) {
      api = shellApi;
      sceneEl = document.createElement('div');
      sceneEl.className = 'pwt-scene';
      stageEl.appendChild(sceneEl);

      beakerEl = document.createElement('div');
      beakerEl.id = 'pwtBeaker';
      beakerEl.className = 'pwt-equip pwt-beaker';
      beakerEl.setAttribute('data-tx-subject', 'beaker');
      beakerEl.setAttribute('data-tx-equip', 'beaker');
      sceneEl.appendChild(beakerEl);

      dyeEl = document.createElement('button');
      dyeEl.type = 'button';
      dyeEl.id = 'pwtDye';
      dyeEl.className = 'pwt-equip pwt-dye';
      dyeEl.setAttribute('data-tx-equip', 'dye-bottle');
      dyeEl.setAttribute('aria-label', '点击打开红色色素瓶');
      dyeEl.addEventListener('click', function () {
        if (state.taskId !== 'prepare-setup' || state.dyeAdded) return;
        if (state.dyeOpened) {
          api.toast({ message: '瓶盖已打开，请拖动滴管至烧杯口滴加色素', priority: 'hint', tone: 'info' });
          return;
        }
        state.dyeOpened = true;
        api.reportDirty(true);
        api.toast({ message: '色素瓶已打开，请将滴管拖至烧杯上方滴加', priority: 'hint', tone: 'info' });
        renderStepView();
      });
      sceneEl.appendChild(dyeEl);

      pipetteEl = document.createElement('button');
      pipetteEl.type = 'button';
      pipetteEl.id = 'pwtPipette';
      pipetteEl.className = 'pwt-equip pwt-pipette is-hidden';
      pipetteEl.setAttribute('data-tx-equip', 'pipette');
      sceneEl.appendChild(pipetteEl);

      rodEl = document.createElement('button');
      rodEl.type = 'button';
      rodEl.id = 'pwtRod';
      rodEl.className = 'pwt-equip pwt-rod is-hidden';
      rodEl.setAttribute('data-tx-equip', 'stir-rod');
      sceneEl.appendChild(rodEl);

      celeryBeforeEl = document.createElement('div');
      celeryBeforeEl.id = 'pwtCeleryBefore';
      celeryBeforeEl.className = 'pwt-equip pwt-celery-before is-hidden';
      sceneEl.appendChild(celeryBeforeEl);

      celeryEl = document.createElement('button');
      celeryEl.type = 'button';
      celeryEl.id = 'pwtCelery';
      celeryEl.className = 'pwt-equip pwt-celery is-hidden';
      celeryEl.setAttribute('data-tx-equip', 'celery-plant');
      sceneEl.appendChild(celeryEl);

      knifeEl = document.createElement('button');
      knifeEl.type = 'button';
      knifeEl.id = 'pwtKnife';
      knifeEl.className = 'pwt-equip pwt-knife is-hidden';
      knifeEl.setAttribute('data-tx-equip', 'knife');
      sceneEl.appendChild(knifeEl);

      sectionWrapEl = document.createElement('div');
      sectionWrapEl.id = 'pwtSectionWrap';
      sectionWrapEl.className = 'pwt-section-wrap is-hidden';
      sectionCanvas = document.createElement('canvas');
      sectionCanvas.id = 'pwtSectionCanvas';
      sectionCanvas.className = 'pwt-section-canvas';
      sectionCanvas.width = 320;
      sectionCanvas.height = 256;
      sectionCanvas.setAttribute('data-tx-equip', 'section-canvas');
      sectionCanvas.addEventListener('click', function (e) {
        if (state.taskId !== 'cross-section' || !state.crossCut) return;
        var r = sectionCanvas.getBoundingClientRect();
        var x = (e.clientX - r.left) * (320 / r.width);
        var y = (e.clientY - r.top) * (256 / r.height);
        var hit = -1;
        for (var i = 0; i < VESSEL_DOTS.length; i++) {
          var dx = x - VESSEL_DOTS[i].x;
          var dy = y - VESSEL_DOTS[i].y;
          if (dx * dx + dy * dy <= 22 * 22) { hit = i; break; }
        }
        if (hit >= 0) {
          if (state.markedDots.indexOf(hit) === -1) state.markedDots.push(hit);
          api.reportDirty(true);
          api.completeSubstep('mark-vessels');
          api.setFlowButton({ visible: true, mode: 'next' });
          drawCrossSection();
          api.toast({ message: '已标记红色维管束导管，请点击下一步', priority: 'feedback', tone: 'success' });
        } else {
          api.toast({ message: '此处未被染红，请点击弧形排列的红色导管点', priority: 'feedback', tone: 'danger' });
        }
      });
      sectionWrapEl.appendChild(sectionCanvas);
      sceneEl.appendChild(sectionWrapEl);

      unregPipette = api.registerDraggable({
        id: 'pipette',
        el: pipetteEl,
        ariaLabel: '胶头滴管，拖至烧杯口滴加红墨水',
        getVisibleRect: function () { return pipetteEl.getBoundingClientRect(); }
      });
      unregRod = api.registerDraggable({
        id: 'rod',
        el: rodEl,
        ariaLabel: '玻璃棒，拖至烧杯搅拌溶液',
        getVisibleRect: function () { return rodEl.getBoundingClientRect(); }
      });
      unregCelery = api.registerDraggable({
        id: 'celery',
        el: celeryEl,
        ariaLabel: '芹菜枝条，拖至烧杯中浸泡',
        getVisibleRect: function () { return celeryEl.getBoundingClientRect(); }
      });
      unregKnife = api.registerDraggable({
        id: 'knife',
        el: knifeEl,
        ariaLabel: '解剖刀，拖至芹菜茎部进行切片',
        getVisibleRect: function () { return knifeEl.getBoundingClientRect(); }
      });

      layoutScene(vp);
    },

    onViewportResize: function (vp) {
      layoutScene(vp);
    },

    onStepEnter: function (ctx) {
      api.cancelAfter(playTimer);
      api.cancelAfter(traceTimer);
      state.playing = false;
      state.taskId = ctx.taskId;
      state.compareOn = false;
      renderStepView();
    },

    onToggleChange: function (toggleId, checked) {
      if (toggleId === 'sw-compare' && state.taskId === 'observe-rise' && state.timeMin >= 120) {
        state.compareOn = checked;
        api.reportDirty(true);
        if (checked) {
          api.completeSubstep('compare-before-after');
          api.setFlowButton({ visible: true, mode: 'next' });
        }
        renderStepView();
      } else if (toggleId === 'sw-zoom' && state.taskId === 'long-section' && state.longCut) {
        state.zoomOn = checked;
        api.reportDirty(true);
        if (checked) {
          api.completeSubstep('zoom-detail');
        }
        renderStepView();
      }
    },

    onActionClick: function (actionId) {
      if (actionId === 'start-exp' && state.taskId === 'prepare-setup' && state.celeryPlaced && !state.started) {
        state.started = true;
        api.reportDirty(true);
        api.completeSubstep('place-celery');
        api.setFlowButton({ visible: true, mode: 'next' });
        api.toast({ message: '实验准备就绪，请点击下一步观察水分上升', priority: 'feedback', tone: 'success' });
        renderStepView();
      } else if (actionId === 'trace-path' && state.taskId === 'long-section' && state.zoomOn && !state.traced) {
        api.reportDirty(true);
        startTraceAnim();
      }
    },

    onDropAccepted: function (dragId, targetId) {
      api.reportDirty(true);
      if (dragId === 'pipette' && targetId === 'beaker') {
        state.dyeAdded = true;
        api.completeSubstep('add-dye');
        api.toast({ message: '已滴加红色素，请拖动玻璃棒搅拌均匀', priority: 'feedback', tone: 'success' });
        renderStepView();
      } else if (dragId === 'rod' && targetId === 'beaker') {
        state.mixed = true;
        api.completeSubstep('stir-mix');
        api.toast({ message: '溶液已搅拌均匀，请将芹菜放入烧杯', priority: 'feedback', tone: 'success' });
        renderStepView();
      } else if (dragId === 'celery' && targetId === 'beaker') {
        state.celeryPlaced = true;
        api.toast({ message: '芹菜已浸入溶液，请点击底部开始实验按钮', priority: 'feedback', tone: 'success' });
        renderStepView();
      } else if (dragId === 'knife' && targetId === 'celery-cut') {
        if (state.taskId === 'cross-section') {
          state.crossCut = true;
          api.completeSubstep('cut-cross');
          api.toast({ message: '横切完成，请点击切面上的红色导管点标记', priority: 'feedback', tone: 'success' });
        } else if (state.taskId === 'long-section') {
          state.longCut = true;
          api.completeSubstep('cut-long');
          api.toast({ message: '纵切完成，请开启右上角局部放大观察', priority: 'feedback', tone: 'success' });
        }
        renderStepView();
      }
    },

    onDropRejected: function (dragId) {
      if (dragId === 'knife') {
        api.toast({ message: '请将解剖刀刀刃接触芹菜茎部再松手', priority: 'feedback', tone: 'danger' });
      } else {
        api.toast({ message: '请将器材拖至烧杯处再松手放置', priority: 'feedback', tone: 'danger' });
      }
    },

    onResetExperiment: function () {
      api.cancelAfter(playTimer);
      api.cancelAfter(traceTimer);
      state.dyeOpened = false;
      state.dyeAdded = false;
      state.mixed = false;
      state.celeryPlaced = false;
      state.started = false;
      state.timeMin = 0;
      state.playing = false;
      state.compareOn = false;
      state.crossCut = false;
      state.markedDots = [];
      state.longCut = false;
      state.zoomOn = false;
      state.traced = false;
      state.traceProgress = 0;
    },

    destroy: function () {
      if (unregPipette) unregPipette();
      if (unregRod) unregRod();
      if (unregCelery) unregCelery();
      if (unregKnife) unregKnife();
    }
  };

  global.ExperimentShell.mount({
    meta: content.meta,
    tasks: content.tasks,
    summary: content.summary,
    stage: stageHooks
  });
})(window);
