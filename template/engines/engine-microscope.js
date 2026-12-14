(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  function clamp(val, lo, hi) {
    if (val < lo) return lo;
    if (val > hi) return hi;
    return val;
  }

  function hypot2(x, y) {
    return Math.sqrt(x * x + y * y);
  }

  function makeSvg(viewBox, pathHtml, size) {
    var s = size || 16;
    return '<svg width="' + s + '" height="' + s + '" viewBox="' + viewBox + '" fill="none" aria-hidden="true">' + pathHtml + '</svg>';
  }

  var ARROW_SVGS = {
    up: makeSvg('0 0 16 16', '<path d="M8 12.5V3.5M4 7.2L8 3.2L12 7.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    down: makeSvg('0 0 16 16', '<path d="M8 3.5V12.5M4 8.8L8 12.8L12 8.8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    left: makeSvg('0 0 16 16', '<path d="M12.5 8H3.5M7.2 4L3.2 8L7.2 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    right: makeSvg('0 0 16 16', '<path d="M3.5 8H12.5M8.8 4L12.8 8L8.8 12" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>', 14),
    rotate: makeSvg('0 0 16 16', '<path d="M13 8a5 5 0 1 1-1.5-3.5M12.6 2.3L13 5.2L10.1 4.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>', 15),
    plus: makeSvg('0 0 16 16', '<path d="M8 3.5V12.5M3.5 8H12.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 13),
    minus: makeSvg('0 0 16 16', '<path d="M3.5 8H12.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>', 13)
  };

  var CRACK_SVG = '<svg class="tx-scope-crack-svg" viewBox="0 0 220 220" fill="none" aria-hidden="true">' +
    '<circle cx="110" cy="110" r="108" fill="rgba(252, 81, 85, 0.14)"/>' +
    '<path d="M110 106L62 42M110 106L168 38M110 106L196 118M110 106L154 188M110 106L52 178M110 106L24 98" stroke="#FFFFFF" stroke-opacity="0.92" stroke-width="2.4" stroke-linecap="round"/>' +
    '<path d="M110 106L62 42M110 106L168 38M110 106L196 118M110 106L154 188M110 106L52 178M110 106L24 98" stroke="#1E293B" stroke-opacity="0.55" stroke-width="1.1" stroke-linecap="round"/>' +
    '<path d="M84 72L116 64L142 74M72 138L108 152L144 140M146 92L162 126" stroke="#FFFFFF" stroke-opacity="0.78" stroke-width="1.6" stroke-linecap="round"/>' +
    '<circle cx="110" cy="106" r="8" fill="rgba(255,255,255,0.65)" stroke="#FC5155" stroke-width="2"/>' +
    '</svg>';

  /**
   * 创建通用可复用显微镜物理光学引擎（Chromium 94+ 零依赖）
   * @param {HTMLElement} containerEl 挂载容器
   * @param {Object} api ShellAPI 实例
   * @param {Object} config 标本与光学配置
   */
  function createMicroscopeEngine(containerEl, api, config) {
    if (!containerEl) {
      throw new Error('createMicroscopeEngine: 缺少挂载容器 containerEl');
    }

    var cfg = config || {};
    var eyepieceMag = typeof cfg.eyepieceMag === 'number' ? cfg.eyepieceMag : 10;
    var objectives = cfg.objectives || {
      low: { id: 'low', label: '10×', mag: 10, name: '低倍物镜' },
      high: { id: 'high', label: '40×', mag: 40, name: '高倍物镜' }
    };
    var initOffset = cfg.initialTargetOffset || { x: 68, y: -42 };
    var highMagRadius = typeof cfg.highMagRadius === 'number' ? cfg.highMagRadius : 32;
    var slideStep = typeof cfg.slideStep === 'number' ? cfg.slideStep : 16;
    var slideBound = typeof cfg.slideBound === 'number' ? cfg.slideBound : 120;
    var initialFocus = typeof cfg.initialFocus === 'number' ? cfg.initialFocus : 26;
    var optimalFocusLow = typeof cfg.optimalFocusLow === 'number'
      ? cfg.optimalFocusLow
      : (typeof cfg.optimalFocus === 'number' ? cfg.optimalFocus : 56);
    var optimalFocusHigh = typeof cfg.optimalFocusHigh === 'number'
      ? cfg.optimalFocusHigh
      : clamp(optimalFocusLow + 6, 20, 84);
    var crushThreshold = typeof cfg.crushThreshold === 'number'
      ? cfg.crushThreshold
      : clamp(optimalFocusHigh + 4, 30, 92);
    var coarseStep = typeof cfg.coarseStep === 'number' ? cfg.coarseStep : 10;
    var fineStep = typeof cfg.fineStep === 'number' ? cfg.fineStep : 2;
    var fovSize = typeof cfg.fovSize === 'number' ? cfg.fovSize : 216;
    var fovBgColor = cfg.fovBgColor || '#F4E6BE';
    var structures = Array.isArray(cfg.structures) ? cfg.structures.slice() : [];

    // 预加载显微视野贴图
    var lowImg = null;
    var highImg = null;
    if (cfg.lowFovImage) {
      lowImg = new Image();
      lowImg.onload = function () { renderFovCanvas(); };
      lowImg.src = cfg.lowFovImage;
    }
    if (cfg.highFovImage) {
      highImg = new Image();
      highImg.onload = function () { renderFovCanvas(); };
      highImg.src = cfg.highFovImage;
    }

    // 内部光学状态
    var state = {
      objective: 'low',
      slideX: 0,
      slideY: 0,
      focus: initialFocus,
      slideCrushed: false,
      crushCount: 0,
      edgeLossCount: 0,
      directObjTouchCount: 0,
      lastFault: null,
      markingEnabled: !!cfg.markingEnabled,
      activeStructureId: structures.length ? structures[0].id : null,
      studentMarks: [],
      markedIds: [],
      labelsRevealed: false,
      destroyed: false
    };

    function getCurrentOptimalFocus() {
      return state.objective === 'high' ? optimalFocusHigh : optimalFocusLow;
    }

    function getTargetCoords() {
      // 严格倒像光学规律：
      // 装片右移 (slideX 增大) -> 视野中目标左移 (targetX 减小)
      // 装片上移 (slideY 减小) -> 视野中目标下移 (targetY 增大)
      return {
        x: Math.round((initOffset.x - state.slideX) * 10) / 10,
        y: Math.round((initOffset.y - state.slideY) * 10) / 10
      };
    }

    function computeOpticalState() {
      var objDef = objectives[state.objective] || objectives.low;
      var target = getTargetCoords();
      var dist = hypot2(target.x, target.y);
      var optFocus = getCurrentOptimalFocus();
      var focusErr = Math.abs(state.focus - optFocus);
      var blurPx = state.objective === 'high'
        ? Math.min(14, Math.round(focusErr * 0.45 * 10) / 10)
        : Math.min(12, Math.round(focusErr * 0.25 * 10) / 10);
      var sharpTol = state.objective === 'high' ? 3 : 5;
      var isSharp = !state.slideCrushed && focusErr <= sharpTol;
      var targetCentered = dist <= highMagRadius;
      var targetInView = state.objective === 'low' ? (dist <= 96) : targetCentered;

      return {
        objective: state.objective,
        objectiveMag: objDef.mag,
        eyepieceMag: eyepieceMag,
        totalMag: eyepieceMag * objDef.mag,
        slideX: state.slideX,
        slideY: state.slideY,
        targetX: target.x,
        targetY: target.y,
        targetDistance: Math.round(dist * 10) / 10,
        highMagRadius: highMagRadius,
        targetInView: targetInView,
        targetCentered: targetCentered,
        focus: state.focus,
        optimalFocus: optFocus,
        focusError: Math.round(focusErr * 10) / 10,
        blurPx: blurPx,
        isSharp: isSharp,
        slideCrushed: state.slideCrushed,
        crushCount: state.crushCount,
        edgeLossCount: state.edgeLossCount,
        directObjTouchCount: state.directObjTouchCount,
        lastFault: state.lastFault,
        markingEnabled: state.markingEnabled,
        activeStructureId: state.activeStructureId,
        markedIds: state.markedIds.slice(),
        studentMarks: state.studentMarks.map(function (m) {
          return { id: m.id, nx: m.nx, ny: m.ny, correct: m.correct };
        }),
        labelsRevealed: state.labelsRevealed
      };
    }

    function notifyStateChange() {
      if (typeof cfg.onStateChange === 'function') {
        cfg.onStateChange(computeOpticalState());
      }
    }

    function showToast(message, priority, tone) {
      if (api && typeof api.toast === 'function') {
        api.toast({
          message: message,
          priority: priority || 'feedback',
          tone: tone || 'info'
        });
      }
    }

    function emitFault(code, message, tone) {
      state.lastFault = code;
      showToast(message, 'feedback', tone || 'danger');
      if (typeof cfg.onFault === 'function') {
        cfg.onFault({ code: code, message: message, state: computeOpticalState() });
      }
    }

    // === DOM 搭建（零 createElement('style')、无 emoji、全部按钮热区 >= 44×44） ===
    while (containerEl.firstChild) {
      containerEl.removeChild(containerEl.firstChild);
    }

    var root = document.createElement('div');
    root.className = 'tx-scope-root';
    root.setAttribute('data-tx-scope-root', 'true');

    // 左栏：写实显微镜机身 + 联动载物台移片指示 + 转换器切换按钮
    var bodyCol = document.createElement('div');
    bodyCol.className = 'tx-scope-col tx-scope-body-col';

    // 转换器当前物镜状态胶囊（置于显微镜上方，避免遮挡目镜）
    var turretBadge = document.createElement('div');
    turretBadge.className = 'tx-scope-turret-badge';
    turretBadge.setAttribute('data-scope-indicator', 'objective');
    bodyCol.appendChild(turretBadge);

    var bodyVisual = document.createElement('div');
    bodyVisual.className = 'tx-scope-body-visual';
    bodyVisual.setAttribute('data-tx-equip', 'microscope-body');

    if (cfg.microscopeImage) {
      var scopeImg = document.createElement('img');
      scopeImg.className = 'tx-scope-photo';
      scopeImg.src = cfg.microscopeImage;
      scopeImg.alt = '单目光学显微镜';
      scopeImg.draggable = false;
      bodyVisual.appendChild(scopeImg);
    }

    // 物镜筒直触拦截热区（红线 02：严禁直接扳动物镜换倍，须转动转换器）
    var objBarrelBtn = document.createElement('button');
    objBarrelBtn.type = 'button';
    objBarrelBtn.className = 'tx-scope-barrel-hotspot';
    objBarrelBtn.setAttribute('data-scope-control', 'objective-barrel');
    objBarrelBtn.setAttribute('aria-label', '物镜筒');
    objBarrelBtn.title = '物镜筒';
    bodyVisual.appendChild(objBarrelBtn);

    // 物理载物台小玻片同步位移指示器（带清晰标签与内边距防顶边裁切）
    var miniStageLabel = document.createElement('div');
    miniStageLabel.className = 'tx-scope-mini-label';
    miniStageLabel.textContent = '载物台装片位置';
    bodyVisual.appendChild(miniStageLabel);

    var miniStageWrap = document.createElement('div');
    miniStageWrap.className = 'tx-scope-mini-stage';
    miniStageWrap.setAttribute('aria-hidden', 'true');
    var miniStageHole = document.createElement('div');
    miniStageHole.className = 'tx-scope-mini-aperture';
    var miniSlide = document.createElement('div');
    miniSlide.className = 'tx-scope-mini-slide';
    miniStageWrap.appendChild(miniStageHole);
    miniStageWrap.appendChild(miniSlide);
    bodyVisual.appendChild(miniStageWrap);

    bodyCol.appendChild(bodyVisual);

    // 规范转换器按钮（红线 02：转动转换器切换物镜）
    var btnTurret = document.createElement('button');
    btnTurret.type = 'button';
    btnTurret.className = 'tx-scope-btn tx-scope-turret-btn';
    btnTurret.setAttribute('data-scope-control', 'nosepiece');
    btnTurret.setAttribute('data-tx-equip', 'microscope-nosepiece');
    bodyCol.appendChild(btnTurret);

    // 中栏：圆形光学目镜视野 + 防剧透标注层 + 压碎玻片裂纹层 + 视野状态胶囊
    var fovCol = document.createElement('div');
    fovCol.className = 'tx-scope-col tx-scope-fov-col';

    var fovRing = document.createElement('div');
    fovRing.className = 'tx-scope-fov-ring';
    fovRing.setAttribute('data-tx-subject', 'microscope-fov');
    fovRing.setAttribute('data-tx-equip', 'microscope-fov');

    var fovViewport = document.createElement('div');
    fovViewport.className = 'tx-scope-fov-viewport';

    var fovCanvas = document.createElement('canvas');
    fovCanvas.className = 'tx-scope-fov-canvas';
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    fovCanvas.width = Math.round(fovSize * dpr);
    fovCanvas.height = Math.round(fovSize * dpr);
    fovCanvas.style.width = fovSize + 'px';
    fovCanvas.style.height = fovSize + 'px';
    fovViewport.appendChild(fovCanvas);

    // 视野清晰覆盖层（不随标本模糊：中心十字丝 / 标注点 / 裂纹告警）
    var fovOverlay = document.createElement('div');
    fovOverlay.className = 'tx-scope-fov-overlay';
    fovViewport.appendChild(fovOverlay);

    // 学生自主观察点击标注层
    var markLayer = document.createElement('div');
    markLayer.className = 'tx-scope-mark-layer is-hidden';
    markLayer.setAttribute('data-scope-layer', 'marking');
    fovViewport.appendChild(markLayer);

    // 压碎玻片裂纹告警层
    var crackLayer = document.createElement('div');
    crackLayer.className = 'tx-scope-crack-layer is-hidden';
    crackLayer.setAttribute('data-tx-crack', 'false');
    crackLayer.innerHTML = CRACK_SVG;
    var btnRecoverCrack = document.createElement('button');
    btnRecoverCrack.type = 'button';
    btnRecoverCrack.className = 'tx-scope-recover-btn';
    btnRecoverCrack.setAttribute('data-scope-control', 'recover-crush');
    btnRecoverCrack.textContent = '重置玻片并升镜筒';
    crackLayer.appendChild(btnRecoverCrack);
    fovViewport.appendChild(crackLayer);

    fovRing.appendChild(fovViewport);
    fovCol.appendChild(fovRing);

    var statusPill = document.createElement('div');
    statusPill.className = 'tx-scope-status-pill';
    statusPill.setAttribute('data-scope-status', 'summary');
    fovCol.appendChild(statusPill);

    // 右栏：机械操作台（移片方向键 + 粗/细准焦螺旋）
    var ctrlCol = document.createElement('div');
    ctrlCol.className = 'tx-scope-col tx-scope-ctrl-col';

    // 1) 移动装片方向键（倒像物理：推动载物台上的装片）
    var moveCard = document.createElement('div');
    moveCard.className = 'tx-scope-panel-card';
    var moveHead = document.createElement('div');
    moveHead.className = 'tx-scope-panel-head';
    var moveTitle = document.createElement('span');
    moveTitle.className = 'tx-scope-panel-title';
    moveTitle.textContent = '移动装片';
    var moveCoord = document.createElement('span');
    moveCoord.className = 'tx-scope-panel-meta';
    moveHead.appendChild(moveTitle);
    moveHead.appendChild(moveCoord);
    moveCard.appendChild(moveHead);

    var dpad = document.createElement('div');
    dpad.className = 'tx-scope-dpad';
    var dpadTop = document.createElement('div');
    dpadTop.className = 'tx-scope-dpad-row';
    var dpadBot = document.createElement('div');
    dpadBot.className = 'tx-scope-dpad-row';

    function makeDirBtn(dir, label) {
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tx-scope-btn tx-scope-dir-btn';
      btn.setAttribute('data-scope-move', dir);
      btn.setAttribute('aria-label', '向' + label + '移动装片');
      btn.innerHTML = ARROW_SVGS[dir] + '<span class="tx-scope-dir-lbl">' + label + '</span>';
      btn.addEventListener('click', function () {
        moveSlide(dir);
      });
      return btn;
    }

    var btnUp = makeDirBtn('up', '上');
    var btnLeft = makeDirBtn('left', '左');
    var btnDown = makeDirBtn('down', '下');
    var btnRight = makeDirBtn('right', '右');

    dpadTop.appendChild(btnUp);
    dpadBot.appendChild(btnLeft);
    dpadBot.appendChild(btnDown);
    dpadBot.appendChild(btnRight);
    dpad.appendChild(dpadTop);
    dpad.appendChild(dpadBot);
    moveCard.appendChild(dpad);
    ctrlCol.appendChild(moveCard);

    // 2) 粗/细准焦螺旋调节组
    var focusCard = document.createElement('div');
    focusCard.className = 'tx-scope-panel-card';
    var focusHead = document.createElement('div');
    focusHead.className = 'tx-scope-panel-head';
    var focusTitle = document.createElement('span');
    focusTitle.className = 'tx-scope-panel-title';
    focusTitle.textContent = '准焦螺旋';
    var focusReadout = document.createElement('span');
    focusReadout.className = 'tx-scope-panel-meta';
    focusHead.appendChild(focusTitle);
    focusHead.appendChild(focusReadout);
    focusCard.appendChild(focusHead);

    var focusMeter = document.createElement('div');
    focusMeter.className = 'tx-scope-focus-meter';
    var focusFill = document.createElement('div');
    focusFill.className = 'tx-scope-focus-fill';
    focusMeter.appendChild(focusFill);
    focusCard.appendChild(focusMeter);

    function makeFocusRow(knob, titleText, decLabel, incLabel, stepVal) {
      var row = document.createElement('div');
      row.className = 'tx-scope-focus-row';
      var lbl = document.createElement('span');
      lbl.className = 'tx-scope-focus-name';
      lbl.textContent = titleText;

      var btns = document.createElement('div');
      btns.className = 'tx-scope-focus-btns';

      var btnDec = document.createElement('button');
      btnDec.type = 'button';
      btnDec.className = 'tx-scope-btn tx-scope-knob-btn';
      btnDec.setAttribute('data-scope-focus', knob + '-dec');
      btnDec.setAttribute('aria-label', titleText + decLabel);
      btnDec.innerHTML = ARROW_SVGS.up + '<span>' + decLabel + '</span>';
      btnDec.addEventListener('click', function () {
        adjustFocus(knob, -stepVal);
      });

      var btnInc = document.createElement('button');
      btnInc.type = 'button';
      btnInc.className = 'tx-scope-btn tx-scope-knob-btn';
      btnInc.setAttribute('data-scope-focus', knob + '-inc');
      btnInc.setAttribute('aria-label', titleText + incLabel);
      btnInc.innerHTML = ARROW_SVGS.down + '<span>' + incLabel + '</span>';
      btnInc.addEventListener('click', function () {
        adjustFocus(knob, stepVal);
      });

      btns.appendChild(btnDec);
      btns.appendChild(btnInc);
      row.appendChild(lbl);
      row.appendChild(btns);
      return { row: row, btnDec: btnDec, btnInc: btnInc };
    }

    var coarseRow = makeFocusRow('coarse', '粗准焦', '升镜筒', '降镜筒', coarseStep);
    var fineRow = makeFocusRow('fine', '细准焦', '升镜筒', '降镜筒', fineStep);
    focusCard.appendChild(coarseRow.row);
    focusCard.appendChild(fineRow.row);
    ctrlCol.appendChild(focusCard);

    root.appendChild(bodyCol);
    root.appendChild(fovCol);
    root.appendChild(ctrlCol);
    containerEl.appendChild(root);

    // 绑定转换器、物镜误触、压碎复位与视野标注事件
    btnTurret.addEventListener('click', function () {
      setObjective(state.objective === 'low' ? 'high' : 'low');
    });

    objBarrelBtn.addEventListener('click', function () {
      state.directObjTouchCount++;
      emitFault(
        'direct-objective-touch',
        '操作有误：不能直接扳动物镜换倍，请转动转换器切换物镜',
        'danger'
      );
      notifyStateChange();
    });

    btnRecoverCrack.addEventListener('click', function () {
      recoverSlideCrush();
    });

    markLayer.addEventListener('click', function (e) {
      if (!state.markingEnabled || state.slideCrushed) return;
      if (e.target && e.target.closest && e.target.closest('.tx-scope-mark-pin')) return;
      var rect = markLayer.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      var nx = clamp((e.clientX - rect.left) / rect.width, 0, 1);
      var ny = clamp((e.clientY - rect.top) / rect.height, 0, 1);
      markAtNormalized(nx, ny);
    });

    // === 光学视野 Canvas 渲染 ===
    function drawProceduralFallbackCells(ctx, size, isHigh) {
      ctx.fillStyle = fovBgColor;
      ctx.fillRect(0, 0, size, size);
      var cellW = isHigh ? 130 : 38;
      var cellH = isHigh ? 74 : 22;
      ctx.strokeStyle = 'rgba(133, 88, 30, 0.62)';
      ctx.lineWidth = isHigh ? 3 : 1.2;
      for (var row = -2; row < 12; row++) {
        var offsetX = (row % 2 === 0) ? 0 : cellW * 0.5;
        for (var col = -2; col < 10; col++) {
          var x = col * cellW + offsetX;
          var y = row * cellH;
          ctx.strokeRect(x, y, cellW, cellH);
          ctx.fillStyle = 'rgba(148, 84, 18, 0.55)';
          ctx.beginPath();
          ctx.arc(x + cellW * 0.58, y + cellH * 0.48, isHigh ? 12 : 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    function renderFovCanvas() {
      var ctx = fovCanvas.getContext('2d');
      if (!ctx) return;

      var opt = computeOpticalState();
      var size = fovSize;
      var cx = size / 2;
      var cy = size / 2;
      var R = size / 2;
      var scaleLow = R / 100;

      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);

      // 均匀透射明场底色（避免大偏移时露出纯白断层）
      ctx.fillStyle = fovBgColor;
      ctx.fillRect(0, 0, size, size);

      if (state.objective === 'low') {
        // 低倍镜（100×）：目标细胞中心位于 (cx + targetX * scaleLow, cy + targetY * scaleLow)
        var lowTx = cx + opt.targetX * scaleLow;
        var lowTy = cy + opt.targetY * scaleLow;
        var drawW = size * 1.65;
        var drawH = size * 1.65;

        if (lowImg && lowImg.complete && lowImg.naturalWidth > 0) {
          // 紧密重叠平铺防止圆形羽化边缘在大幅移片时露白缝，再于目标坐标叠绘清晰主区
          ctx.save();
          ctx.translate(lowTx, lowTy);
          var tileSize = size * 1.18;
          var stepPx = tileSize * 0.64;
          for (var gx = -2; gx <= 2; gx++) {
            for (var gy = -2; gy <= 2; gy++) {
              if (gx === 0 && gy === 0) continue;
              ctx.save();
              ctx.globalAlpha = 0.85;
              ctx.drawImage(lowImg, gx * stepPx - tileSize / 2, gy * stepPx - tileSize / 2, tileSize, tileSize);
              ctx.restore();
            }
          }
          ctx.drawImage(lowImg, -drawW / 2, -drawH / 2, drawW, drawH);
          ctx.restore();
        } else {
          ctx.save();
          ctx.translate(lowTx - size / 2, lowTy - size / 2);
          drawProceduralFallbackCells(ctx, size, false);
          ctx.restore();
        }

        // 在低倍视野中对“待换高倍的典型细胞区域”绘制柔和光学寻靶虚线框（不含剧透文字）
        ctx.save();
        ctx.strokeStyle = opt.targetCentered ? 'rgba(12, 204, 140, 0.92)' : 'rgba(255, 161, 0, 0.92)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(lowTx, lowTy, 22, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = opt.targetCentered ? 'rgba(12, 204, 140, 0.14)' : 'rgba(255, 161, 0, 0.14)';
        ctx.fill();
        ctx.restore();
      } else {
        // 高倍镜（400×）：以中心 (0,0) 为轴放大 100/highMagRadius 倍
        // 若低倍时目标仍偏在边缘 (dist > highMagRadius)，高倍坐标必然真实落出圆外！
        var magScale = 100 / highMagRadius;
        var highTx = cx + opt.targetX * magScale * scaleLow;
        var highTy = cy + opt.targetY * magScale * scaleLow;

        // 柔和明场背景微纹理，模拟视野外缘空白透光区
        var bgGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, R);
        bgGrad.addColorStop(0, '#F7EAC4');
        bgGrad.addColorStop(0.75, '#EFE0B3');
        bgGrad.addColorStop(1, '#DFC98F');
        ctx.fillStyle = bgGrad;
        ctx.fillRect(0, 0, size, size);

        if (opt.targetInView) {
          var hiSize = size * 1.12;
          if (highImg && highImg.complete && highImg.naturalWidth > 0) {
            ctx.drawImage(highImg, highTx - hiSize / 2, highTy - hiSize / 2, hiSize, hiSize);
          } else {
            ctx.save();
            ctx.translate(highTx - size / 2, highTy - size / 2);
            drawProceduralFallbackCells(ctx, size, true);
            ctx.restore();
          }
        } else {
          // 目标已移出高倍视野：仅绘制微弱散射光斑与边缘淡影，绝不伪造目标细胞居中
          ctx.save();
          ctx.globalAlpha = 0.22;
          if (lowImg && lowImg.complete && lowImg.naturalWidth > 0) {
            var driftSize = size * 2.4;
            ctx.drawImage(lowImg, highTx - driftSize / 2, highTy - driftSize / 2, driftSize, driftSize);
          }
          ctx.restore();
        }
      }

      // 真实光学视野边缘暗角（轻微暗晕，不遮主体）
      var vig = ctx.createRadialGradient(cx, cy, R * 0.72, cx, cy, R);
      vig.addColorStop(0, 'rgba(15, 23, 42, 0)');
      vig.addColorStop(1, 'rgba(15, 23, 42, 0.24)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, size, size);

      ctx.restore();

      // CSS 连续焦深模糊滤镜（与 |focus - optimalFocus| 严格成正比）
      fovCanvas.style.filter = opt.blurPx > 0.2 ? ('blur(' + opt.blurPx.toFixed(1) + 'px)') : 'none';
    }

    function structureToFovNorm(st) {
      var opt = computeOpticalState();
      var size = fovSize;
      var cx = size / 2;
      var cy = size / 2;
      var scaleLow = (size / 2) / 100;
      var magScale = 100 / highMagRadius;
      var highTx = cx + opt.targetX * magScale * scaleLow;
      var highTy = cy + opt.targetY * magScale * scaleLow;
      var hiSize = size * 1.12;
      var px = (highTx - hiSize / 2) + st.x * hiSize;
      var py = (highTy - hiSize / 2) + st.y * hiSize;
      return {
        nx: clamp(px / size, 0.08, 0.92),
        ny: clamp(py / size, 0.08, 0.92)
      };
    }

    function renderOverlayAndMarks() {
      var opt = computeOpticalState();

      // 低倍寻靶中心虚线圈 & 细十字准线（帮助学生判断目标是否移入中央高倍裁切区）
      while (fovOverlay.firstChild) {
        fovOverlay.removeChild(fovOverlay.firstChild);
      }
      if (state.objective === 'low' && !state.slideCrushed) {
        var zoneR = Math.round((highMagRadius / 100) * (fovSize / 2));
        var centerZone = document.createElement('div');
        centerZone.className = 'tx-scope-center-zone' + (opt.targetCentered ? ' is-locked' : '');
        centerZone.style.width = (zoneR * 2) + 'px';
        centerZone.style.height = (zoneR * 2) + 'px';
        fovOverlay.appendChild(centerZone);

        var crossH = document.createElement('div');
        crossH.className = 'tx-scope-cross-h';
        var crossV = document.createElement('div');
        crossV.className = 'tx-scope-cross-v';
        fovOverlay.appendChild(crossH);
        fovOverlay.appendChild(crossV);
      }

      // 压碎玻片裂纹层显隐
      if (state.slideCrushed) {
        crackLayer.classList.remove('is-hidden');
        crackLayer.setAttribute('data-tx-crack', 'true');
      } else {
        crackLayer.classList.add('is-hidden');
        crackLayer.setAttribute('data-tx-crack', 'false');
      }

      // 学生自主标注层（反剧透：仅渲染学生已点击命中的标注点或完成后的参考标注）
      if (state.markingEnabled && state.objective === 'high' && opt.targetInView && opt.isSharp && !state.slideCrushed) {
        markLayer.classList.remove('is-hidden');
      } else {
        markLayer.classList.add('is-hidden');
      }

      while (markLayer.firstChild) {
        markLayer.removeChild(markLayer.firstChild);
      }

      if (state.markingEnabled) {
        // 仅在学生实际标注后才展示已确认结构标签，锚点圆点严格零偏移居中于结构真实坐标，标签胶囊外置不遮挡结构
        function createPinEl(stObj, posObj, extraCls) {
          var pin = document.createElement('div');
          var placement = stObj.labelPos || (stObj.labelSide === 'left' ? 'left' : (posObj.nx > 0.66 ? 'left' : 'right'));
          pin.className = 'tx-scope-mark-pin ' + extraCls + ' pos-' + placement;
          pin.setAttribute('data-marked-id', stObj.id);
          pin.style.left = (posObj.nx * 100).toFixed(2) + '%';
          pin.style.top = (posObj.ny * 100).toFixed(2) + '%';

          var dot = document.createElement('span');
          dot.className = 'tx-scope-mark-dot';
          var stem = document.createElement('span');
          stem.className = 'tx-scope-mark-stem';
          var tag = document.createElement('span');
          tag.className = 'tx-scope-mark-tag';
          tag.textContent = stObj.label;

          pin.appendChild(stem);
          pin.appendChild(dot);
          pin.appendChild(tag);
          return pin;
        }

        for (var i = 0; i < state.studentMarks.length; i++) {
          var m = state.studentMarks[i];
          var struct = findStructure(m.id);
          if (!struct) continue;
          markLayer.appendChild(createPinEl(struct, structureToFovNorm(struct), 'is-confirmed'));
        }

        if (state.labelsRevealed) {
          for (var j = 0; j < structures.length; j++) {
            var st = structures[j];
            if (state.markedIds.indexOf(st.id) !== -1) continue;
            markLayer.appendChild(createPinEl(st, structureToFovNorm(st), 'is-reference'));
          }
        }
      }
    }

    function describeDirection(tx, ty) {
      var h = tx > 14 ? '右' : (tx < -14 ? '左' : '');
      var v = ty < -14 ? '上' : (ty > 14 ? '下' : '');
      return (h || v) ? ('偏' + h + v) : '居中';
    }

    function renderControls() {
      var opt = computeOpticalState();
      var objDef = objectives[state.objective] || objectives.low;
      var nextObj = state.objective === 'low' ? objectives.high : objectives.low;

      turretBadge.textContent = objDef.label + ' 物镜 · 总倍率 ' + opt.totalMag + '×';
      turretBadge.className = 'tx-scope-turret-badge ' + (state.objective === 'high' ? 'is-high' : 'is-low');

      btnTurret.innerHTML = ARROW_SVGS.rotate + '<span>转动转换器 → ' + nextObj.label + '</span>';

      // 物理载物台小玻片同步位移（内缩活动范围，确保不触碰或裁切顶/底边）
      var miniShiftX = clamp(Math.round(state.slideX * 0.14), -15, 15);
      var miniShiftY = clamp(Math.round(state.slideY * 0.08), -6, 6);
      miniSlide.style.transform = 'translate(' + miniShiftX + 'px, ' + miniShiftY + 'px)';

      moveCoord.textContent = '像位置：' + (opt.targetCentered ? '视野中央' : describeDirection(opt.targetX, opt.targetY));

      var focusPct = clamp(state.focus, 0, 100);
      focusFill.style.width = focusPct + '%';
      focusFill.className = 'tx-scope-focus-fill' + (opt.isSharp ? ' is-sharp' : (state.slideCrushed ? ' is-danger' : ''));
      focusReadout.textContent = state.slideCrushed
        ? '已压碎玻片'
        : (opt.isSharp ? '成像清晰' : '焦距待调');

      // 高倍镜视觉提醒粗准焦风险（保持可点击以支持试错教学）
      if (state.objective === 'high') {
        coarseRow.row.classList.add('is-caution');
        fineRow.row.classList.add('is-recommended');
      } else {
        coarseRow.row.classList.remove('is-caution');
        fineRow.row.classList.remove('is-recommended');
      }

      // 视野下方精炼状态胶囊（零剧透、零截断）
      if (state.slideCrushed) {
        statusPill.textContent = '已压碎玻片 · 请先复位再细调';
        statusPill.className = 'tx-scope-status-pill is-danger';
      } else if (state.objective === 'low') {
        if (!opt.isSharp) {
          statusPill.textContent = '低倍 ' + opt.totalMag + '× · 请先调焦至清晰';
          statusPill.className = 'tx-scope-status-pill';
        } else if (!opt.targetCentered) {
          statusPill.textContent = '低倍 ' + opt.totalMag + '× · 目标' + describeDirection(opt.targetX, opt.targetY) + '，请移片居中';
          statusPill.className = 'tx-scope-status-pill is-warn';
        } else {
          statusPill.textContent = '低倍 ' + opt.totalMag + '× · 目标已居中，可换高倍';
          statusPill.className = 'tx-scope-status-pill is-ok';
        }
      } else {
        if (!opt.targetInView) {
          statusPill.textContent = '高倍 ' + opt.totalMag + '× · 目标已移出视野';
          statusPill.className = 'tx-scope-status-pill is-warn';
        } else if (!opt.isSharp) {
          statusPill.textContent = '高倍 ' + opt.totalMag + '× · 请用细准焦微调';
          statusPill.className = 'tx-scope-status-pill';
        } else {
          statusPill.textContent = '高倍 ' + opt.totalMag + '× · 细胞结构成像清晰';
          statusPill.className = 'tx-scope-status-pill is-ok';
        }
      }
    }

    function renderAll() {
      if (state.destroyed) return;
      renderFovCanvas();
      renderOverlayAndMarks();
      renderControls();
    }

    // === 公共物理操作方法 ===
    function setObjective(mode) {
      if (mode !== 'low' && mode !== 'high') return computeOpticalState();
      if (state.slideCrushed) {
        recoverSlideCrush();
      }
      var prev = state.objective;
      state.objective = mode;

      var opt = computeOpticalState();
      if (mode === 'high' && prev !== 'high') {
        if (!opt.targetInView) {
          state.edgeLossCount++;
          emitFault(
            'edge-highmag-loss',
            '目标已移出高倍视野，请先切回低倍镜将目标移至视野中央',
            'warning'
          );
        } else {
          if (api && typeof api.clearToast === 'function') {
            api.clearToast();
          }
          if (!opt.isSharp) {
            showToast('已切换至 40× 高倍物镜，请仅使用细准焦螺旋微调至清晰', 'hint', 'info');
          }
        }
      } else if (mode === 'low' && prev !== 'low') {
        // 切回 10× 低倍镜时立即清除过期的高倍失靶告警，改播清晰的低倍移片引导
        if (api && typeof api.clearToast === 'function') {
          api.clearToast();
        }
        showToast('已切回 10× 低倍镜，按倒像规律将目标移至视野中央', 'hint', 'info');
      }

      renderAll();
      notifyStateChange();
      return computeOpticalState();
    }

    function moveSlide(dir) {
      if (state.slideCrushed) {
        showToast('玻片已受损，请先点击复位按钮后再操作', 'feedback', 'danger');
        return computeOpticalState();
      }
      if (dir === 'right') {
        state.slideX = clamp(state.slideX + slideStep, -slideBound, slideBound);
      } else if (dir === 'left') {
        state.slideX = clamp(state.slideX - slideStep, -slideBound, slideBound);
      } else if (dir === 'down') {
        state.slideY = clamp(state.slideY + slideStep, -slideBound, slideBound);
      } else if (dir === 'up') {
        state.slideY = clamp(state.slideY - slideStep, -slideBound, slideBound);
      } else {
        return computeOpticalState();
      }

      renderAll();
      notifyStateChange();
      return computeOpticalState();
    }

    function adjustFocus(knob, delta) {
      var step = typeof delta === 'number' ? delta : 0;
      if (!step) return computeOpticalState();

      if (state.slideCrushed) {
        showToast('请先点击“重置玻片并升镜筒”恢复安全位置', 'feedback', 'danger');
        return computeOpticalState();
      }

      // 高倍镜下误用粗准焦螺旋的真实物理试错机制
      if (knob === 'coarse' && state.objective === 'high') {
        var nextHigh = clamp(state.focus + step, 0, 100);
        if (step > 0 && nextHigh >= crushThreshold) {
          state.focus = nextHigh;
          state.slideCrushed = true;
          state.crushCount++;
          emitFault(
            'slide-crush',
            '危险：高倍镜下用粗准焦螺旋会压碎玻片，请改用细准焦螺旋',
            'danger'
          );
          renderAll();
          notifyStateChange();
          return computeOpticalState();
        }
        state.focus = nextHigh;
        emitFault(
          'coarse-on-high',
          '高倍镜工作距离极短，禁止用粗准焦螺旋，请改用细准焦螺旋',
          'warning'
        );
        renderAll();
        notifyStateChange();
        return computeOpticalState();
      }

      state.focus = clamp(state.focus + step, 0, 100);
      renderAll();
      notifyStateChange();
      return computeOpticalState();
    }

    function recoverSlideCrush() {
      if (!state.slideCrushed) return computeOpticalState();
      state.slideCrushed = false;
      // 安全升高镜筒至低倍清晰位下方，防止再次触碰玻片
      state.focus = Math.min(optimalFocusLow, optimalFocusHigh - 6);
      showToast('已复位并更换完好装片，高倍镜下请仅使用细准焦螺旋', 'hint', 'info');
      renderAll();
      notifyStateChange();
      return computeOpticalState();
    }

    function findStructure(id) {
      for (var i = 0; i < structures.length; i++) {
        if (structures[i].id === id) return structures[i];
      }
      return null;
    }

    function setMarkingMode(enabled, activeStructureId) {
      state.markingEnabled = !!enabled;
      if (activeStructureId && findStructure(activeStructureId)) {
        state.activeStructureId = activeStructureId;
      } else if (state.markingEnabled && !state.activeStructureId && structures.length) {
        state.activeStructureId = structures[0].id;
      }
      renderAll();
      notifyStateChange();
      return computeOpticalState();
    }

    function selectMarkStructure(structureId) {
      if (findStructure(structureId)) {
        state.activeStructureId = structureId;
        renderAll();
        notifyStateChange();
      }
      return computeOpticalState();
    }

    function markAtNormalized(nx, ny) {
      var opt = computeOpticalState();
      if (!state.markingEnabled) return { matched: false, reason: 'marking-disabled' };
      if (state.objective !== 'high' || !opt.targetInView || !opt.isSharp) {
        showToast('请先在高倍镜下将细胞调清晰后再点击标注结构', 'feedback', 'warning');
        return { matched: false, reason: 'not-sharp-high' };
      }

      var targetStruct = findStructure(state.activeStructureId);
      // 若当前选定结构已标过，则自动寻找最近未标注结构匹配，兼顾自由点击观察体验
      if (!targetStruct || state.markedIds.indexOf(targetStruct.id) !== -1) {
        targetStruct = null;
        for (var u = 0; u < structures.length; u++) {
          if (state.markedIds.indexOf(structures[u].id) === -1) {
            targetStruct = structures[u];
            state.activeStructureId = targetStruct.id;
            break;
          }
        }
      }

      if (!targetStruct) {
        return { matched: true, alreadyComplete: true };
      }

      // 优先检查点击点是否命中当前待标结构（同步高倍像位偏移），若未命中则检查其他未标结构
      var matchedStruct = null;
      var tPos = structureToFovNorm(targetStruct);
      var dxT = nx - tPos.nx;
      var dyT = ny - tPos.ny;
      var rT = typeof targetStruct.radius === 'number' ? targetStruct.radius : 0.16;
      if (hypot2(dxT, dyT) <= rT) {
        matchedStruct = targetStruct;
      } else {
        for (var k = 0; k < structures.length; k++) {
          var cand = structures[k];
          if (state.markedIds.indexOf(cand.id) !== -1) continue;
          var cPos = structureToFovNorm(cand);
          var rC = typeof cand.radius === 'number' ? cand.radius : 0.16;
          if (hypot2(nx - cPos.nx, ny - cPos.ny) <= rC) {
            matchedStruct = cand;
            break;
          }
        }
      }

      if (!matchedStruct) {
        var hintMsg = targetStruct.hint
          ? ('未命中目标部位，提示：' + targetStruct.hint)
          : '请仔细观察清晰视野中的细胞边界与染色最深处再点击标注';
        showToast(hintMsg, 'feedback', 'warning');
        if (typeof cfg.onMark === 'function') {
          cfg.onMark({ matched: false, nx: nx, ny: ny, expectedId: targetStruct.id, state: computeOpticalState() });
        }
        return { matched: false, expectedId: targetStruct.id };
      }

      var mPos = structureToFovNorm(matchedStruct);
      state.markedIds.push(matchedStruct.id);
      state.studentMarks.push({
        id: matchedStruct.id,
        nx: mPos.nx,
        ny: mPos.ny,
        correct: true
      });

      // 自动切换下一个待标结构
      var nextUnmarked = null;
      for (var n = 0; n < structures.length; n++) {
        if (state.markedIds.indexOf(structures[n].id) === -1) {
          nextUnmarked = structures[n];
          break;
        }
      }
      state.activeStructureId = nextUnmarked ? nextUnmarked.id : null;

      showToast('标注准确：已识别' + matchedStruct.label, 'feedback', 'success');
      renderAll();

      var latest = computeOpticalState();
      if (typeof cfg.onMark === 'function') {
        cfg.onMark({ matched: true, structure: matchedStruct, state: latest });
      }
      if (!nextUnmarked) {
        state.labelsRevealed = true;
        renderAll();
        if (typeof cfg.onAllMarked === 'function') {
          cfg.onAllMarked(state.markedIds.slice(), computeOpticalState());
        }
      }
      notifyStateChange();
      return { matched: true, structureId: matchedStruct.id };
    }

    function revealReferenceLabels() {
      if (state.studentMarks.length === 0) {
        showToast('请先在清晰高倍视野中自主点击标注，再核对参考结构', 'feedback', 'warning');
        return false;
      }
      state.labelsRevealed = true;
      renderAll();
      notifyStateChange();
      return true;
    }

    function reset() {
      state.objective = 'low';
      state.slideX = 0;
      state.slideY = 0;
      state.focus = initialFocus;
      state.slideCrushed = false;
      state.crushCount = 0;
      state.edgeLossCount = 0;
      state.directObjTouchCount = 0;
      state.lastFault = null;
      state.markingEnabled = !!cfg.markingEnabled;
      state.activeStructureId = structures.length ? structures[0].id : null;
      state.studentMarks = [];
      state.markedIds = [];
      state.labelsRevealed = false;
      renderAll();
      notifyStateChange();
    }

    function resize() {
      renderAll();
    }

    function destroy() {
      state.destroyed = true;
      while (containerEl.firstChild) {
        containerEl.removeChild(containerEl.firstChild);
      }
      if (global.__TX_MICROSCOPE__ === instance) {
        delete global.__TX_MICROSCOPE__;
      }
    }

    var instance = {
      setObjective: setObjective,
      moveSlide: moveSlide,
      adjustFocus: adjustFocus,
      recoverSlideCrush: recoverSlideCrush,
      setMarkingMode: setMarkingMode,
      selectMarkStructure: selectMarkStructure,
      markAtNormalized: markAtNormalized,
      revealReferenceLabels: revealReferenceLabels,
      getOpticalState: computeOpticalState,
      getStructureCoords: function () {
        var out = {};
        for (var i = 0; i < structures.length; i++) {
          out[structures[i].id] = structureToFovNorm(structures[i]);
        }
        return out;
      },
      getFovElement: function () { return fovRing; },
      getNosepieceButton: function () { return btnTurret; },
      reset: reset,
      resize: resize,
      destroy: destroy
    };

    global.__TX_MICROSCOPE__ = instance;
    renderAll();

    return instance;
  }

  TX.createMicroscopeEngine = createMicroscopeEngine;
})(window);
