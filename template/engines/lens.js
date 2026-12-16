(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  function clamp(val, lo, hi) {
    if (val < lo) return lo;
    if (val > hi) return hi;
    return val;
  }

  function supportsPassive() {
    var supported = false;
    try {
      var opts = Object.defineProperty({}, 'passive', {
        get: function () { supported = true; return true; }
      });
      global.addEventListener('__tx_lens_passive__', null, opts);
      global.removeEventListener('__tx_lens_passive__', null, opts);
    } catch (e) {}
    return supported;
  }

  var CAPTURE_NON_PASSIVE = supportsPassive() ? { capture: true, passive: false } : true;

  /**
   * 计算图片以 contain 模式在容器 (cw × ch) 中的实际渲染矩形
   */
  function computeContainBox(cw, ch, nw, nh, padRatio) {
    var pad = typeof padRatio === 'number' ? padRatio : 0;
    var availW = Math.max(1, cw * (1 - pad * 2));
    var availH = Math.max(1, ch * (1 - pad * 2));
    if (!nw || !nh) {
      return { x: cw * pad, y: ch * pad, width: availW, height: availH };
    }
    var scale = Math.min(availW / nw, availH / nh);
    var rw = nw * scale;
    var rh = nh * scale;
    return {
      x: (cw - rw) / 2,
      y: (ch - rh) / 2,
      width: rw,
      height: rh
    };
  }

  function loadImage(src, onReady) {
    if (!src) return null;
    if (TX.runtime && typeof TX.runtime.loadImage === 'function') {
      return TX.runtime.loadImage(src, onReady);
    }
    var img = new Image();
    img.onload = function () {
      if (typeof onReady === 'function') onReady(img);
    };
    img.src = src;
    return img;
  }

  function renderCanvasSafe(canvasEl, drawFn) {
    if (TX.runtime && typeof TX.runtime.renderCanvas2d === 'function') {
      return TX.runtime.renderCanvas2d(canvasEl, drawFn);
    }
    var ctx = canvasEl.getContext('2d');
    if (!ctx) return false;
    drawFn(ctx);
    return true;
  }

  /**
   * 可复用光学镜片组件（Chromium 94+ 零依赖，支持 X 光透视镜 & 1.8x-2.2x 放大镜）
   * 严禁动态 createElement('style')，严禁 HTML5 DnD，全触控 touch-action: none
   */
  function createLensTool(containerEl, opts) {
    if (!containerEl) {
      throw new Error('TX.createLensTool: 必须提供有效的容器节点 containerEl');
    }
    var cfg = opts || {};
    var mode = cfg.mode === 'magnifier' ? 'magnifier' : (cfg.mode === 'off' ? 'off' : 'xray');
    var radius = typeof cfg.radius === 'number' ? clamp(cfg.radius, 36, 110) : 58;
    var zoom = typeof cfg.zoom === 'number' ? clamp(cfg.zoom, 1.8, 2.2) : 2.0;
    var enableClickMove = cfg.enableClickMove !== false;
    var xrayBackdrop = cfg.xrayBackdrop || 'rgba(13, 30, 54, 0.90)';
    var padRatio = typeof cfg.imagePaddingRatio === 'number' ? cfg.imagePaddingRatio : 0.04;

    var nx = cfg.initialPos && typeof cfg.initialPos.x === 'number' ? clamp(cfg.initialPos.x, 0.05, 0.95) : 0.28;
    var ny = cfg.initialPos && typeof cfg.initialPos.y === 'number' ? clamp(cfg.initialPos.y, 0.08, 0.92) : 0.50;
    var flipX = !!cfg.flipX;
    var scaleX = typeof cfg.scaleX === 'number' ? cfg.scaleX : 1;
    var zones = Array.isArray(cfg.zones) ? cfg.zones.slice() : [];
    var inspectedMap = {};
    var inspectedList = [];

    var xraySrc = cfg.xraySrc || '';
    var magnifySrc = cfg.magnifySrc || '';
    var baseSrc = cfg.baseSrc || '';
    var xrayImgObj = null;
    var magnifyImgObj = null;
    var baseImgObj = null;

    var destroyed = false;
    var dragging = null; // { inputType, startClientX, startClientY, startNx, startNy, moved }
    var lastTouchTime = 0;

    // 1. 构建叠加根层（pointer-events: none 透传，仅交互热区捕获事件）
    var rootEl = document.createElement('div');
    rootEl.className = 'tx-lens-layer';
    rootEl.setAttribute('data-tx-lens-mode', mode);
    rootEl.style.position = 'absolute';
    rootEl.style.top = '0';
    rootEl.style.right = '0';
    rootEl.style.bottom = '0';
    rootEl.style.left = '0';
    rootEl.style.overflow = 'hidden';
    rootEl.style.pointerEvents = 'none';
    rootEl.style.zIndex = '12';

    // 2. X 光透视裁剪层（利用 Chromium 94 原生 clip-path: circle 零锯齿裁切骨骼层）
    var xrayClipEl = document.createElement('div');
    xrayClipEl.className = 'tx-lens-xray-reveal';
    xrayClipEl.style.position = 'absolute';
    xrayClipEl.style.top = '0';
    xrayClipEl.style.right = '0';
    xrayClipEl.style.bottom = '0';
    xrayClipEl.style.left = '0';
    xrayClipEl.style.backgroundColor = xrayBackdrop;
    xrayClipEl.style.pointerEvents = 'none';

    var xrayGridEl = document.createElement('div');
    xrayGridEl.className = 'tx-lens-xray-grid';
    xrayGridEl.style.position = 'absolute';
    xrayGridEl.style.top = '0';
    xrayGridEl.style.right = '0';
    xrayGridEl.style.bottom = '0';
    xrayGridEl.style.left = '0';
    xrayGridEl.style.backgroundImage =
      'linear-gradient(rgba(120, 200, 255, 0.12) 1px, transparent 1px), ' +
      'linear-gradient(90deg, rgba(120, 200, 255, 0.12) 1px, transparent 1px)';
    xrayGridEl.style.backgroundSize = '18px 18px';
    xrayGridEl.style.pointerEvents = 'none';
    xrayClipEl.appendChild(xrayGridEl);

    var xrayImgEl = document.createElement('img');
    xrayImgEl.className = 'tx-lens-xray-img';
    xrayImgEl.alt = '';
    xrayImgEl.setAttribute('aria-hidden', 'true');
    xrayImgEl.style.position = 'absolute';
    xrayImgEl.style.display = 'block';
    xrayImgEl.style.pointerEvents = 'none';
    xrayImgEl.style.userSelect = 'none';
    xrayClipEl.appendChild(xrayImgEl);
    rootEl.appendChild(xrayClipEl);

    // 3. 点选移动捕获层（轻点舞台任意位置可将镜片移动至该处，作为拖拽无障碍兜底）
    var hitBackdropEl = document.createElement('div');
    hitBackdropEl.className = 'tx-lens-backdrop';
    hitBackdropEl.style.position = 'absolute';
    hitBackdropEl.style.top = '0';
    hitBackdropEl.style.right = '0';
    hitBackdropEl.style.bottom = '0';
    hitBackdropEl.style.left = '0';
    hitBackdropEl.style.pointerEvents = enableClickMove ? 'auto' : 'none';
    hitBackdropEl.style.touchAction = 'none';
    rootEl.appendChild(hitBackdropEl);

    // 4. 圆形光学镜框主体（支持直接拖拽 + 键盘方向键微调）
    var ringEl = document.createElement('div');
    ringEl.className = 'tx-lens-ring';
    ringEl.setAttribute('role', 'slider');
    ringEl.setAttribute('tabindex', '0');
    ringEl.setAttribute('aria-label', mode === 'magnifier' ? '拖动放大镜观察细节' : '拖动透视镜观察骨骼');
    ringEl.setAttribute('aria-valuemin', '0');
    ringEl.setAttribute('aria-valuemax', '100');
    ringEl.setAttribute('aria-valuenow', String(Math.round(nx * 100)));
    ringEl.setAttribute('data-tx-equip', 'optical-lens');
    ringEl.setAttribute('data-tx-lens-handle', 'true');
    ringEl.style.position = 'absolute';
    ringEl.style.width = (radius * 2) + 'px';
    ringEl.style.height = (radius * 2) + 'px';
    ringEl.style.borderRadius = '50%';
    ringEl.style.boxSizing = 'border-box';
    ringEl.style.pointerEvents = 'auto';
    ringEl.style.touchAction = 'none';
    ringEl.style.cursor = 'grab';
    ringEl.style.zIndex = '4';

    // 4a. 放大镜 Canvas（仅 magnifier 模式可见）
    var magCanvas = document.createElement('canvas');
    magCanvas.className = 'tx-lens-mag-canvas';
    magCanvas.style.position = 'absolute';
    magCanvas.style.top = '0';
    magCanvas.style.left = '0';
    magCanvas.style.width = '100%';
    magCanvas.style.height = '100%';
    magCanvas.style.borderRadius = '50%';
    magCanvas.style.display = 'none';
    magCanvas.style.pointerEvents = 'none';
    ringEl.appendChild(magCanvas);

    // 4b. 光学准星与玻璃反光装饰（纯轻量内联 SVG，零 emoji）
    var reticleEl = document.createElement('div');
    reticleEl.className = 'tx-lens-reticle';
    reticleEl.setAttribute('aria-hidden', 'true');
    reticleEl.style.position = 'absolute';
    reticleEl.style.top = '0';
    reticleEl.style.right = '0';
    reticleEl.style.bottom = '0';
    reticleEl.style.left = '0';
    reticleEl.style.borderRadius = '50%';
    reticleEl.style.pointerEvents = 'none';
    reticleEl.innerHTML =
      '<svg width="100%" height="100%" viewBox="0 0 120 120" fill="none" aria-hidden="true">' +
      '<circle cx="60" cy="60" r="56" stroke="rgba(60, 148, 255, 0.88)" stroke-width="3.2"/>' +
      '<circle cx="60" cy="60" r="51" stroke="rgba(255, 255, 255, 0.55)" stroke-width="1.2"/>' +
      '<path d="M60 10V18M60 102V110M10 60H18M102 60H110" stroke="rgba(120, 210, 255, 0.78)" stroke-width="1.6" stroke-linecap="round"/>' +
      '<path d="M26 30C35 20 48 15 62 16" stroke="rgba(255, 255, 255, 0.48)" stroke-width="2.4" stroke-linecap="round"/>' +
      '</svg>';
    ringEl.appendChild(reticleEl);

    // 4c. 镜片底部标签胶囊（透视镜 / 2.0×放大镜）
    var badgeEl = document.createElement('span');
    badgeEl.className = 'tx-lens-badge';
    badgeEl.style.position = 'absolute';
    badgeEl.style.left = '50%';
    badgeEl.style.bottom = '-11px';
    badgeEl.style.transform = 'translateX(-50%)';
    badgeEl.style.padding = '2px 8px';
    badgeEl.style.borderRadius = '9999px';
    badgeEl.style.background = '#1C64F2';
    badgeEl.style.color = '#FFFFFF';
    badgeEl.style.fontSize = '12px';
    badgeEl.style.lineHeight = '16px';
    badgeEl.style.fontWeight = '700';
    badgeEl.style.whiteSpace = 'nowrap';
    badgeEl.style.boxShadow = '0 2px 6px rgba(11, 18, 36, 0.20)';
    badgeEl.style.pointerEvents = 'none';
    ringEl.appendChild(badgeEl);

    rootEl.appendChild(ringEl);
    containerEl.appendChild(rootEl);

    function getContainerSize() {
      var w = containerEl.clientWidth || 440;
      var h = containerEl.clientHeight || 280;
      return { w: w, h: h };
    }

    function resolveImageBox(w, h, imgObj) {
      if (typeof cfg.getImageBox === 'function') {
        var customBox = cfg.getImageBox(w, h);
        if (customBox) return customBox;
      }
      var nw = imgObj && imgObj.naturalWidth ? imgObj.naturalWidth : 4;
      var nh = imgObj && imgObj.naturalHeight ? imgObj.naturalHeight : 3;
      return computeContainBox(w, h, nw, nh, padRatio);
    }

    function checkZones(cx, cy, w, h) {
      if (!zones.length || mode === 'off') return;
      var lensNormR = radius / Math.max(1, Math.min(w, h));
      for (var i = 0; i < zones.length; i++) {
        var z = zones[i];
        if (!z || !z.id || inspectedMap[z.id]) continue;
        var zx = typeof z.x === 'number' ? z.x : 0.5;
        var zy = typeof z.y === 'number' ? z.y : 0.5;
        var zr = typeof z.radius === 'number' ? z.radius : 0.13;
        var dx = nx - zx;
        var dy = ny - zy;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist <= zr + lensNormR * 0.20) {
          inspectedMap[z.id] = true;
          inspectedList.push(z.id);
          if (typeof cfg.onInspectZone === 'function') {
            cfg.onInspectZone(z.id, inspectedList.slice(), z);
          }
        }
      }
    }

    function renderMagnifier(cx, cy, w, h) {
      var dpr = Math.min(2, global.devicePixelRatio || 1);
      var dia = radius * 2;
      var pxSize = Math.round(dia * dpr);
      if (magCanvas.width !== pxSize || magCanvas.height !== pxSize) {
        magCanvas.width = pxSize;
        magCanvas.height = pxSize;
      }
      renderCanvasSafe(magCanvas, function (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, dia, dia);

        ctx.save();
        ctx.beginPath();
        ctx.arc(radius, radius, radius - 2, 0, Math.PI * 2);
        ctx.closePath();
        ctx.clip();

        var srcSpec = typeof cfg.getMagnifySource === 'function' ? cfg.getMagnifySource(w, h) : null;
        var bgCol = (srcSpec && srcSpec.bgColor) ? srcSpec.bgColor : '#F7FAFE';
        ctx.fillStyle = bgCol;
        ctx.fillRect(0, 0, dia, dia);

        var sourceEl = srcSpec && srcSpec.source ? srcSpec.source : (magnifyImgObj || xrayImgObj || baseImgObj);
        var srcFlip = srcSpec && srcSpec.flipX !== undefined ? !!srcSpec.flipX : flipX;
        var srcScaleX = srcSpec && typeof srcSpec.scaleX === 'number' ? srcSpec.scaleX : scaleX;

        if (sourceEl) {
          var sw = sourceEl.naturalWidth || sourceEl.width || 0;
          var sh = sourceEl.naturalHeight || sourceEl.height || 0;
          if (sw > 0 && sh > 0) {
            var box = (srcSpec && srcSpec.box) ? srcSpec.box : resolveImageBox(w, h, sourceEl);
            // 将容器内以 (cx, cy) 为中心的区域按 zoom 倍投影到放大镜圆形视窗
            ctx.save();
            ctx.translate(radius, radius);
            ctx.scale(zoom, zoom);
            ctx.translate(-cx, -cy);

            var boxCx = box.x + box.width / 2;
            var boxCy = box.y + box.height / 2;
            ctx.translate(boxCx, boxCy);
            ctx.scale((srcFlip ? -1 : 1) * srcScaleX, 1);
            ctx.drawImage(sourceEl, -box.width / 2, -box.height / 2, box.width, box.height);
            ctx.restore();
          }
        }

        // 细微玻璃内缘光晕增强真实光学镜片质感
        var grad = ctx.createRadialGradient(radius * 0.72, radius * 0.68, radius * 0.15, radius, radius, radius);
        grad.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
        grad.addColorStop(0.75, 'rgba(255, 255, 255, 0)');
        grad.addColorStop(1, 'rgba(11, 18, 36, 0.12)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, dia, dia);
        ctx.restore();
      });
    }

    function render(fromUser) {
      if (destroyed) return;
      if (mode === 'off') {
        rootEl.style.display = 'none';
        rootEl.setAttribute('data-tx-lens-mode', 'off');
        return;
      }

      rootEl.style.display = 'block';
      rootEl.setAttribute('data-tx-lens-mode', mode);

      var sz = getContainerSize();
      var w = sz.w;
      var h = sz.h;
      var minCx = Math.min(w / 2, radius * 0.65);
      var maxCx = Math.max(w / 2, w - radius * 0.65);
      var minCy = Math.min(h / 2, radius * 0.65);
      var maxCy = Math.max(h / 2, h - radius * 0.65);

      var cx = clamp(nx * w, minCx, maxCx);
      var cy = clamp(ny * h, minCy, maxCy);
      nx = w > 0 ? cx / w : 0.5;
      ny = h > 0 ? cy / h : 0.5;

      ringEl.style.left = Math.round(cx - radius) + 'px';
      ringEl.style.top = Math.round(cy - radius) + 'px';
      ringEl.setAttribute('aria-valuenow', String(Math.round(nx * 100)));

      if (mode === 'xray') {
        xrayClipEl.style.display = 'block';
        magCanvas.style.display = 'none';
        ringEl.style.boxShadow = '0 8px 22px rgba(15, 38, 72, 0.28), inset 0 0 14px rgba(84, 184, 255, 0.32)';
        badgeEl.textContent = '透视镜';
        badgeEl.style.background = '#1C64F2';
        ringEl.setAttribute('aria-label', '拖动透视镜观察骨骼');

        var clipVal = 'circle(' + (radius - 2) + 'px at ' + Math.round(cx) + 'px ' + Math.round(cy) + 'px)';
        xrayClipEl.style.clipPath = clipVal;
        xrayClipEl.style.webkitClipPath = clipVal;

        var box = resolveImageBox(w, h, xrayImgObj);
        xrayImgEl.style.left = Math.round(box.x) + 'px';
        xrayImgEl.style.top = Math.round(box.y) + 'px';
        xrayImgEl.style.width = Math.round(box.width) + 'px';
        xrayImgEl.style.height = Math.round(box.height) + 'px';
        var txScale = (flipX ? -1 : 1) * scaleX;
        xrayImgEl.style.transform = txScale === 1 ? '' : ('scaleX(' + txScale + ')');
      } else {
        xrayClipEl.style.display = 'none';
        magCanvas.style.display = 'block';
        ringEl.style.boxShadow = '0 10px 24px rgba(11, 18, 36, 0.24), inset 0 0 8px rgba(255, 255, 255, 0.65)';
        badgeEl.textContent = zoom.toFixed(1) + '× 放大镜';
        badgeEl.style.background = '#0B8A62';
        ringEl.setAttribute('aria-label', '拖动放大镜观察细节');
        renderMagnifier(cx, cy, w, h);
      }

      if (fromUser === true) {
        checkZones(cx, cy, w, h);
      }
    }

    function updatePositionFromClient(clientX, clientY) {
      var rect = containerEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      nx = clamp((clientX - rect.left) / rect.width, 0.04, 0.96);
      ny = clamp((clientY - rect.top) / rect.height, 0.06, 0.94);
      render(true);
      if (typeof cfg.onMove === 'function') {
        cfg.onMove({
          nx: nx,
          ny: ny,
          x: nx * rect.width,
          y: ny * rect.height,
          mode: mode
        });
      }
    }

    function detachGlobalDrag() {
      global.removeEventListener('mousemove', onMouseMove, true);
      global.removeEventListener('mouseup', onMouseUp, true);
      global.removeEventListener('touchmove', onTouchMove, CAPTURE_NON_PASSIVE);
      global.removeEventListener('touchend', onTouchEnd, true);
      global.removeEventListener('touchcancel', onTouchCancel, true);
    }

    function endDrag() {
      if (!dragging) return;
      dragging = null;
      detachGlobalDrag();
      ringEl.style.cursor = 'grab';
      ringEl.classList.remove('is-dragging');
    }

    function onMouseMove(e) {
      if (!dragging || dragging.inputType !== 'mouse') return;
      var dx = e.clientX - dragging.startClientX;
      var dy = e.clientY - dragging.startClientY;
      var rect = containerEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      nx = clamp(dragging.startNx + dx / rect.width, 0.04, 0.96);
      ny = clamp(dragging.startNy + dy / rect.height, 0.06, 0.94);
      dragging.moved = true;
      render(true);
      if (typeof cfg.onMove === 'function') {
        cfg.onMove({ nx: nx, ny: ny, x: nx * rect.width, y: ny * rect.height, mode: mode });
      }
    }

    function onMouseUp() {
      if (!dragging || dragging.inputType !== 'mouse') return;
      endDrag();
    }

    function onTouchMove(e) {
      if (!dragging || dragging.inputType !== 'touch') return;
      if (e.touches && e.touches.length > 1) {
        endDrag();
        return;
      }
      if (e.cancelable !== false) e.preventDefault();
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      var dx = t.clientX - dragging.startClientX;
      var dy = t.clientY - dragging.startClientY;
      var rect = containerEl.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      nx = clamp(dragging.startNx + dx / rect.width, 0.04, 0.96);
      ny = clamp(dragging.startNy + dy / rect.height, 0.06, 0.94);
      dragging.moved = true;
      render(true);
      if (typeof cfg.onMove === 'function') {
        cfg.onMove({ nx: nx, ny: ny, x: nx * rect.width, y: ny * rect.height, mode: mode });
      }
    }

    function onTouchEnd() {
      if (!dragging || dragging.inputType !== 'touch') return;
      endDrag();
    }

    function onTouchCancel() {
      endDrag();
    }

    function startDrag(inputType, clientX, clientY) {
      if (destroyed || mode === 'off' || dragging) return;
      dragging = {
        inputType: inputType,
        startClientX: clientX,
        startClientY: clientY,
        startNx: nx,
        startNy: ny,
        moved: false
      };
      ringEl.style.cursor = 'grabbing';
      ringEl.classList.add('is-dragging');
      if (inputType === 'mouse') {
        global.addEventListener('mousemove', onMouseMove, true);
        global.addEventListener('mouseup', onMouseUp, true);
      } else {
        global.addEventListener('touchmove', onTouchMove, CAPTURE_NON_PASSIVE);
        global.addEventListener('touchend', onTouchEnd, true);
        global.addEventListener('touchcancel', onTouchCancel, true);
      }
    }

    function onRingMouseDown(e) {
      if (e.button !== 0) return;
      if (Date.now() - lastTouchTime < 500) return;
      e.stopPropagation();
      e.preventDefault();
      startDrag('mouse', e.clientX, e.clientY);
    }

    function onRingTouchStart(e) {
      lastTouchTime = Date.now();
      if (e.touches && e.touches.length > 1) return;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      e.stopPropagation();
      if (e.cancelable !== false) e.preventDefault();
      startDrag('touch', t.clientX, t.clientY);
    }

    function onBackdropMouseDown(e) {
      if (!enableClickMove || mode === 'off' || e.button !== 0) return;
      if (Date.now() - lastTouchTime < 500) return;
      e.stopPropagation();
      updatePositionFromClient(e.clientX, e.clientY);
      startDrag('mouse', e.clientX, e.clientY);
    }

    function onBackdropTouchStart(e) {
      if (!enableClickMove || mode === 'off') return;
      lastTouchTime = Date.now();
      if (e.touches && e.touches.length > 1) return;
      var t = e.changedTouches && e.changedTouches[0];
      if (!t) return;
      e.stopPropagation();
      if (e.cancelable !== false) e.preventDefault();
      updatePositionFromClient(t.clientX, t.clientY);
      startDrag('touch', t.clientX, t.clientY);
    }

    function onRingKeyDown(e) {
      if (mode === 'off') return;
      var key = e.key || '';
      var step = 0.08;
      var changed = false;
      if (key === 'ArrowLeft') { nx = clamp(nx - step, 0.04, 0.96); changed = true; }
      else if (key === 'ArrowRight') { nx = clamp(nx + step, 0.04, 0.96); changed = true; }
      else if (key === 'ArrowUp') { ny = clamp(ny - step, 0.06, 0.94); changed = true; }
      else if (key === 'ArrowDown') { ny = clamp(ny + step, 0.06, 0.94); changed = true; }
      if (changed) {
        e.preventDefault();
        render(true);
        var rect = containerEl.getBoundingClientRect();
        if (typeof cfg.onMove === 'function') {
          cfg.onMove({ nx: nx, ny: ny, x: nx * rect.width, y: ny * rect.height, mode: mode });
        }
      }
    }

    function onWindowBlur() {
      endDrag();
    }

    function onVisibilityChange() {
      if (document.hidden) endDrag();
    }

    ringEl.addEventListener('mousedown', onRingMouseDown);
    ringEl.addEventListener('touchstart', onRingTouchStart, CAPTURE_NON_PASSIVE);
    ringEl.addEventListener('keydown', onRingKeyDown);
    hitBackdropEl.addEventListener('mousedown', onBackdropMouseDown);
    hitBackdropEl.addEventListener('touchstart', onBackdropTouchStart, CAPTURE_NON_PASSIVE);
    global.addEventListener('blur', onWindowBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);

    function setSources(srcOpts) {
      var s = srcOpts || {};
      if (s.flipX !== undefined) flipX = !!s.flipX;
      if (typeof s.scaleX === 'number') scaleX = s.scaleX;
      if (Array.isArray(s.zones)) zones = s.zones.slice();
      if (s.xraySrc !== undefined) {
        xraySrc = s.xraySrc || '';
        xrayImgEl.src = xraySrc;
        xrayImgObj = loadImage(xraySrc, render);
      }
      if (s.magnifySrc !== undefined) {
        magnifySrc = s.magnifySrc || '';
        magnifyImgObj = loadImage(magnifySrc, render);
      }
      if (s.baseSrc !== undefined) {
        baseSrc = s.baseSrc || '';
        baseImgObj = loadImage(baseSrc, render);
      }
      render();
    }

    setSources({
      xraySrc: xraySrc,
      magnifySrc: magnifySrc,
      baseSrc: baseSrc,
      flipX: flipX,
      scaleX: scaleX
    });

    return {
      el: rootEl,
      ringEl: ringEl,
      setMode: function (nextMode) {
        if (nextMode !== 'xray' && nextMode !== 'magnifier' && nextMode !== 'off') return;
        endDrag();
        mode = nextMode;
        render();
        if (typeof cfg.onModeChange === 'function') {
          cfg.onModeChange(mode);
        }
      },
      getMode: function () {
        return mode;
      },
      setSources: setSources,
      setZoom: function (nextZoom) {
        if (typeof nextZoom === 'number') {
          zoom = clamp(nextZoom, 1.8, 2.2);
          render();
        }
      },
      moveTo: function (nextNx, nextNy) {
        nx = clamp(typeof nextNx === 'number' ? nextNx : nx, 0.04, 0.96);
        ny = clamp(typeof nextNy === 'number' ? nextNy : ny, 0.06, 0.94);
        render(true);
        var rect = containerEl.getBoundingClientRect();
        if (typeof cfg.onMove === 'function') {
          cfg.onMove({ nx: nx, ny: ny, x: nx * rect.width, y: ny * rect.height, mode: mode });
        }
      },
      inspectZone: function (zoneId) {
        for (var i = 0; i < zones.length; i++) {
          if (zones[i] && zones[i].id === zoneId) {
            nx = clamp(zones[i].x, 0.04, 0.96);
            ny = clamp(zones[i].y, 0.06, 0.94);
            render(true);
            return true;
          }
        }
        return false;
      },
      getInspectedZones: function () {
        return inspectedList.slice();
      },
      resetInspectedZones: function () {
        inspectedMap = {};
        inspectedList = [];
      },
      syncLayout: render,
      render: render,
      getState: function () {
        return {
          mode: mode,
          nx: nx,
          ny: ny,
          radius: radius,
          zoom: zoom,
          inspectedZones: inspectedList.slice(),
          dragging: !!dragging
        };
      },
      destroy: function () {
        if (destroyed) return;
        destroyed = true;
        endDrag();
        ringEl.removeEventListener('mousedown', onRingMouseDown);
        ringEl.removeEventListener('touchstart', onRingTouchStart, CAPTURE_NON_PASSIVE);
        ringEl.removeEventListener('keydown', onRingKeyDown);
        hitBackdropEl.removeEventListener('mousedown', onBackdropMouseDown);
        hitBackdropEl.removeEventListener('touchstart', onBackdropTouchStart, CAPTURE_NON_PASSIVE);
        global.removeEventListener('blur', onWindowBlur);
        document.removeEventListener('visibilitychange', onVisibilityChange);
        if (rootEl.parentNode) {
          rootEl.parentNode.removeChild(rootEl);
        }
      }
    };
  }

  TX.createLensTool = createLensTool;
})(window);
