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
    var img = new Image();
    img.onload = function () {
      if (typeof onReady === 'function') onReady(img);
    };
    img.src = src;
    return img;
  }

  /**
   * 可复用光学镜片组件（Chromium 94+ 零依赖，支持 X 光透视镜 & 1.8x-2.2x 放大镜）
   * 严禁动态 动态样式节点，严禁 HTML5 DnD，全触控 touch-action: none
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
      var ctx = magCanvas.getContext('2d');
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

(function (global) {
  'use strict';

  var TX = global.TX = global.TX || {};

  var ICON_CHECK = '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
    '<path d="M2.8 7.2L5.6 10L11.2 4.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var ICON_ROT_LEFT = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
    '<path d="M4.2 6.2A4.8 4.8 0 1 1 3.6 9.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M2.4 3.4L4.2 6.6L7.4 5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  var ICON_ROT_RIGHT = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">' +
    '<path d="M11.8 6.2A4.8 4.8 0 1 0 12.4 9.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M13.6 3.4L11.8 6.6L8.6 5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  function clamp(val, lo, hi) {
    if (val < lo) return lo;
    if (val > hi) return hi;
    return val;
  }

  function normAngle(deg) {
    var d = deg % 360;
    return d < 0 ? d + 360 : d;
  }

  function supportsPassive() {
    var supported = false;
    try {
      var opts = Object.defineProperty({}, 'passive', {
        get: function () { supported = true; return true; }
      });
      global.addEventListener('__tx_tt_passive__', null, opts);
      global.removeEventListener('__tx_tt_passive__', null, opts);
    } catch (e) {}
    return supported;
  }

  var CAPTURE_NON_PASSIVE = supportsPassive() ? { capture: true, passive: false } : true;

  function loadImageCached(cache, src, onReady) {
    if (!src) return null;
    if (cache[src]) {
      var existing = cache[src];
      if (existing.complete && existing.naturalWidth > 0 && typeof onReady === 'function') {
        onReady(existing);
      } else if (typeof onReady === 'function') {
        existing._waiters.push(onReady);
      }
      return existing;
    }
    var img = new Image();
    img._waiters = typeof onReady === 'function' ? [onReady] : [];
    img.onload = function () {
      var list = img._waiters || [];
      img._waiters = [];
      for (var i = 0; i < list.length; i++) {
        list[i](img);
      }
    };
    img.src = src;
    cache[src] = img;
    return img;
  }

  function computeContainBox(cw, ch, nw, nh, padRatio) {
    var pad = typeof padRatio === 'number' ? padRatio : 0.05;
    var availW = Math.max(1, cw * (1 - pad * 2));
    var availH = Math.max(1, ch * (1 - pad * 2));
    if (!nw || !nh) {
      return { x: cw * pad, y: ch * pad, width: availW, height: availH };
    }
    var s = Math.min(availW / nw, availH / nh);
    var rw = nw * s;
    var rh = nh * s;
    return {
      x: (cw - rw) / 2,
      y: (ch - rh) / 2,
      width: rw,
      height: rh
    };
  }

  function distPointToSeg(px, py, x1, y1, x2, y2) {
    var dx = x2 - x1;
    var dy = y2 - y1;
    var len2 = dx * dx + dy * dy;
    if (len2 <= 0.0001) {
      return Math.sqrt((px - x1) * (px - x1) + (py - y1) * (py - y1));
    }
    var t = ((px - x1) * dx + (py - y1) * dy) / len2;
    t = clamp(t, 0, 1);
    var projX = x1 + t * dx;
    var projY = y1 + t * dy;
    return Math.sqrt((px - projX) * (px - projX) + (py - projY) * (py - projY));
  }

  function rectsIntersect(a, b) {
    return !(a.right < b.left || a.left > b.right || a.bottom < b.top || a.top > b.bottom);
  }

  /**
   * 可复用多角度旋转解剖与脊柱探究引擎（Chromium 94+ 零 WebGL 崩溃风险，纯 Canvas 2D + DOM）
   * 集成五大能力：
   *  1) 多角度 0°-360° 转盘旋转视图（支持精灵条带 strip 与多角度帧数组 frames，拖拽/按钮/滑块无缝切换）
   *  2) 集成 tx-lens 透视镜与放大镜无缝切换
   *  3) 脊柱/结构路径描画（mountTracer，Canvas 2D 触控描画 + 检查点命中覆盖率 >= 75% 判定 + 跑偏引导）
   *  4) 逐节脊椎骨点选识别（mountSegmentClick，>= 44×44 热区 + 多模态勾选态，不提前剧透标签）
   *  5) 标本分类归箱（mountClassifier，多箱拖拽 + 点选兜底 + 错箱科学纠偏与平滑弹回）
   */
  function createTurntableAnatomyEngine(stageEl, api, config) {
    if (!stageEl) {
      throw new Error('TX.createTurntableAnatomyEngine: 必须提供 stageEl');
    }
    var cfg = config || {};
    var imgCache = {};
    var activeDestroyers = [];

    function registerCleaner(fn) {
      if (typeof fn === 'function') activeDestroyers.push(fn);
    }

    /**
     * 1 & 2. 挂载多角度旋转观察器 + 集成 tx-lens（支持 X 光透视与多角度旋转骨骼/放大镜）
     */
    function mountViewer(containerEl, vOpts) {
      var opts = vOpts || {};
      var padRatio = typeof opts.imagePaddingRatio === 'number' ? opts.imagePaddingRatio : 0.05;
      var viewMode = opts.viewMode === 'turntable' ? 'turntable' : 'xray'; // 'xray' | 'turntable'
      var angleDeg = normAngle(typeof opts.initialAngle === 'number' ? opts.initialAngle : 0);
      var visitedAngles = {};
      visitedAngles[Math.round(angleDeg / 45) * 45 % 360] = true;
      var destroyed = false;

      // 规范化多角度帧列表或精灵条带
      var stripSpec = opts.strip && opts.strip.src ? opts.strip : null;
      var frames = [];
      if (Array.isArray(opts.frames) && opts.frames.length > 0) {
        for (var fi = 0; fi < opts.frames.length; fi++) {
          var item = opts.frames[fi];
          if (typeof item === 'string') {
            frames.push({
              src: item,
              angle: Math.round((fi * 360) / opts.frames.length),
              label: Math.round((fi * 360) / opts.frames.length) + '° 视角',
              flipX: false,
              scaleX: 1,
              tiltY: 0
            });
          } else if (item && item.src) {
            frames.push({
              src: item.src,
              angle: typeof item.angle === 'number' ? normAngle(item.angle) : Math.round((fi * 360) / opts.frames.length),
              label: item.label || (Math.round((fi * 360) / opts.frames.length) + '° 视角'),
              flipX: !!item.flipX,
              scaleX: typeof item.scaleX === 'number' ? item.scaleX : 1,
              tiltY: typeof item.tiltY === 'number' ? item.tiltY : 0
            });
          }
        }
      }

      var baseSrc = opts.bodySrc || '';
      var xraySrc = opts.skeletonSrc || (frames[0] ? frames[0].src : '');
      var zones = Array.isArray(opts.zones) ? opts.zones.slice() : [];

      var wrapEl = document.createElement('div');
      wrapEl.className = 'tx-tt-viewer';
      wrapEl.style.position = 'relative';
      wrapEl.style.width = '100%';
      wrapEl.style.height = '100%';
      wrapEl.style.display = 'flex';
      wrapEl.style.flexDirection = 'column';

      // 主画布区（承接标本显示、转盘拖动与 tx-lens 叠加）
      var viewportEl = document.createElement('div');
      viewportEl.className = 'tx-tt-viewport';
      viewportEl.setAttribute('data-tx-equip', opts.equipId || 'specimen-viewer');
      viewportEl.setAttribute('data-tx-subject', 'true');
      viewportEl.style.position = 'relative';
      viewportEl.style.flex = '1 1 auto';
      viewportEl.style.minHeight = '0';
      viewportEl.style.width = '100%';
      viewportEl.style.overflow = 'hidden';
      viewportEl.style.touchAction = 'none';

      var canvasEl = document.createElement('canvas');
      canvasEl.className = 'tx-tt-canvas';
      canvasEl.style.position = 'absolute';
      canvasEl.style.top = '0';
      canvasEl.style.left = '0';
      canvasEl.style.width = '100%';
      canvasEl.style.height = '100%';
      canvasEl.style.display = 'block';
      viewportEl.appendChild(canvasEl);

      // 3D 视角角度指示胶囊（仅 turntable 模式显示）
      var angleBadgeEl = document.createElement('div');
      angleBadgeEl.className = 'tx-tt-angle-badge';
      angleBadgeEl.setAttribute('aria-live', 'polite');
      angleBadgeEl.style.position = 'absolute';
      angleBadgeEl.style.top = '8px';
      angleBadgeEl.style.right = '10px';
      angleBadgeEl.style.padding = '4px 10px';
      angleBadgeEl.style.borderRadius = '9999px';
      angleBadgeEl.style.background = 'rgba(244, 247, 250, 0.94)';
      angleBadgeEl.style.border = '1px solid rgba(11, 18, 36, 0.10)';
      angleBadgeEl.style.fontSize = '12px';
      angleBadgeEl.style.lineHeight = '16px';
      angleBadgeEl.style.fontWeight = '700';
      angleBadgeEl.style.color = 'rgba(11, 18, 36, 0.78)';
      angleBadgeEl.style.pointerEvents = 'none';
      angleBadgeEl.style.zIndex = '6';
      viewportEl.appendChild(angleBadgeEl);

      // 底部转盘旋转操控栏（左转按钮 + 0°-360° 滑块 + 右转按钮；全部按钮 >= 44×44）
      var ctrlBarEl = document.createElement('div');
      ctrlBarEl.className = 'tx-tt-controls';
      ctrlBarEl.style.flex = '0 0 auto';
      ctrlBarEl.style.display = 'flex';
      ctrlBarEl.style.alignItems = 'center';
      ctrlBarEl.style.justifyContent = 'center';
      ctrlBarEl.style.padding = '4px 8px 0 8px';

      var btnLeft = document.createElement('button');
      btnLeft.type = 'button';
      btnLeft.className = 'tx-tt-step-btn';
      btnLeft.setAttribute('data-tt-action', 'rotate-left');
      btnLeft.setAttribute('aria-label', '向左旋转 45 度');
      btnLeft.style.minWidth = '44px';
      btnLeft.style.minHeight = '44px';
      btnLeft.innerHTML = ICON_ROT_LEFT + '<span>左转</span>';

      var sliderWrap = document.createElement('div');
      sliderWrap.className = 'tx-tt-slider-wrap';

      var sliderEl = document.createElement('input');
      sliderEl.type = 'range';
      sliderEl.className = 'tx-tt-slider';
      sliderEl.min = '0';
      sliderEl.max = '360';
      sliderEl.step = '5';
      sliderEl.value = String(Math.round(angleDeg));
      sliderEl.setAttribute('aria-label', '调整骨骼旋转角度');
      sliderWrap.appendChild(sliderEl);

      var btnRight = document.createElement('button');
      btnRight.type = 'button';
      btnRight.className = 'tx-tt-step-btn';
      btnRight.setAttribute('data-tt-action', 'rotate-right');
      btnRight.setAttribute('aria-label', '向右旋转 45 度');
      btnRight.style.minWidth = '44px';
      btnRight.style.minHeight = '44px';
      btnRight.innerHTML = '<span>右转</span>' + ICON_ROT_RIGHT;

      ctrlBarEl.appendChild(btnLeft);
      ctrlBarEl.appendChild(sliderWrap);
      ctrlBarEl.appendChild(btnRight);

      wrapEl.appendChild(viewportEl);
      wrapEl.appendChild(ctrlBarEl);
      containerEl.appendChild(wrapEl);

      // 预加载所需图像（先声明全部变量与就绪门控，避免缓存命中同步回调读取未初始化数组）
      var readyToRender = false;
      var lens = null;
      var bodyImg = null;
      var skelImg = null;
      var stripImg = null;
      var frameImgs = [];

      function onAssetReady() {
        if (readyToRender) renderCanvas();
      }

      bodyImg = loadImageCached(imgCache, baseSrc, onAssetReady);
      skelImg = loadImageCached(imgCache, xraySrc, onAssetReady);
      stripImg = stripSpec ? loadImageCached(imgCache, stripSpec.src, onAssetReady) : null;
      for (var j = 0; j < frames.length; j++) {
        frameImgs.push(loadImageCached(imgCache, frames[j].src, onAssetReady));
      }

      function resolveFrameForAngle(deg) {
        var d = normAngle(deg);
        if (stripSpec && stripImg && stripSpec.frameCount > 0) {
          var idx = Math.round((d / 360) * stripSpec.frameCount) % stripSpec.frameCount;
          return {
            isStrip: true,
            img: stripImg,
            frameIndex: idx,
            frameCount: stripSpec.frameCount,
            frameWidth: stripSpec.frameWidth || (stripImg.naturalWidth / stripSpec.frameCount),
            frameHeight: stripSpec.frameHeight || stripImg.naturalHeight,
            flipX: false,
            scaleX: 1,
            tiltY: 0,
            label: Math.round(d) + '° 环视'
          };
        }
        if (!frames.length) {
          return {
            isStrip: false,
            img: skelImg,
            frameIndex: 0,
            flipX: false,
            scaleX: 1,
            tiltY: 0,
            label: Math.round(d) + '° 侧视'
          };
        }
        // 查找最接近当前角度的帧，并计算平滑过渡微缩放模拟 3D 透视转盘
        var bestIdx = 0;
        var bestDist = 999;
        for (var i = 0; i < frames.length; i++) {
          var diff = Math.abs(d - frames[i].angle);
          if (diff > 180) diff = 360 - diff;
          if (diff < bestDist) {
            bestDist = diff;
            bestIdx = i;
          }
        }
        var f = frames[bestIdx];
        // 在接近 90°/270° 端面时做柔和透视微调，保持标本清晰大尺寸且不压扁变形
        var rad = (d * Math.PI) / 180;
        var perspScale = f.scaleX * (0.91 + 0.09 * Math.abs(Math.cos(rad)));
        return {
          isStrip: false,
          img: frameImgs[bestIdx] || skelImg,
          frameIndex: bestIdx,
          flipX: f.flipX,
          scaleX: perspScale,
          tiltY: f.tiltY,
          label: f.label
        };
      }

      var lastDrawState = {
        source: null,
        box: null,
        flipX: false,
        scaleX: 1,
        bgColor: '#FFFFFF'
      };

      function getCurrentBaseBox(w, h, imgObj) {
        var nw = imgObj && imgObj.naturalWidth ? imgObj.naturalWidth : 4;
        var nh = imgObj && imgObj.naturalHeight ? imgObj.naturalHeight : 3;
        return computeContainBox(w, h, nw, nh, padRatio);
      }

      function renderCanvas() {
        if (destroyed) return;
        var w = viewportEl.clientWidth || 440;
        var h = viewportEl.clientHeight || 260;
        var dpr = Math.min(2, global.devicePixelRatio || 1);
        var pw = Math.round(w * dpr);
        var ph = Math.round(h * dpr);
        if (canvasEl.width !== pw || canvasEl.height !== ph) {
          canvasEl.width = pw;
          canvasEl.height = ph;
        }
        var ctx = canvasEl.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        if (viewMode === 'xray') {
          angleBadgeEl.style.display = 'none';
          ctrlBarEl.style.display = 'none';
          if (bodyImg && bodyImg.complete && bodyImg.naturalWidth > 0) {
            var bBox = getCurrentBaseBox(w, h, bodyImg);
            ctx.drawImage(bodyImg, bBox.x, bBox.y, bBox.width, bBox.height);
            lastDrawState = {
              source: bodyImg,
              box: bBox,
              flipX: false,
              scaleX: 1,
              bgColor: '#FFFFFF'
            };
          }
        } else {
          angleBadgeEl.style.display = 'block';
          ctrlBarEl.style.display = 'flex';
          // 轻微转盘底座椭圆轨道线（保持纯白舞台通透，无色带）
          var cx = w / 2;
          var baseY = h - 12;
          ctx.save();
          ctx.strokeStyle = 'rgba(60, 148, 255, 0.24)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 5]);
          ctx.beginPath();
          ctx.ellipse(cx, baseY, Math.min(w * 0.36, 168), 9, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          // 角度刻度光点
          var rad = (angleDeg * Math.PI) / 180;
          var dotX = cx + Math.sin(rad) * Math.min(w * 0.36, 168);
          var dotY = baseY + Math.cos(rad) * 9;
          ctx.fillStyle = '#3C94FF';
          ctx.beginPath();
          ctx.arc(dotX, dotY, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          var rf = resolveFrameForAngle(angleDeg);
          angleBadgeEl.textContent = Math.round(angleDeg) + '° · ' + rf.label;

          if (rf.img && rf.img.complete && rf.img.naturalWidth > 0) {
            var drawW = rf.isStrip ? rf.frameWidth : rf.img.naturalWidth;
            var drawH = rf.isStrip ? rf.frameHeight : rf.img.naturalHeight;
            var topReserve = 12;
            var botReserve = 14;
            var rawBox = computeContainBox(w, Math.max(140, h - topReserve - botReserve), drawW, drawH, 0.02);
            var tBox = {
              x: rawBox.x,
              y: rawBox.y + topReserve,
              width: rawBox.width,
              height: rawBox.height
            };
            ctx.save();
            ctx.translate(tBox.x + tBox.width / 2, tBox.y + tBox.height / 2 + (rf.tiltY || 0));
            ctx.scale((rf.flipX ? -1 : 1) * rf.scaleX, 1);
            if (rf.isStrip) {
              ctx.drawImage(
                rf.img,
                rf.frameIndex * rf.frameWidth,
                0,
                rf.frameWidth,
                rf.frameHeight,
                -tBox.width / 2,
                -tBox.height / 2,
                tBox.width,
                tBox.height
              );
            } else {
              ctx.drawImage(rf.img, -tBox.width / 2, -tBox.height / 2, tBox.width, tBox.height);
            }
            ctx.restore();

            lastDrawState = {
              source: rf.isStrip ? canvasEl : rf.img,
              box: rf.isStrip ? { x: 0, y: 0, width: w, height: h } : tBox,
              flipX: rf.isStrip ? false : rf.flipX,
              scaleX: rf.isStrip ? 1 : rf.scaleX,
              bgColor: '#F8FBFF'
            };
          }
        }

        if (lens) {
          lens.render();
        }
      }

      // 集成 tx-lens 光学镜片（X光透视 / 2.0x放大镜）
      if (typeof TX.createLensTool === 'function') {
        lens = TX.createLensTool(viewportEl, {
          mode: viewMode === 'xray' ? 'xray' : (opts.initialLensMode || 'off'),
          radius: typeof opts.lensRadius === 'number' ? opts.lensRadius : 58,
          zoom: typeof opts.lensZoom === 'number' ? opts.lensZoom : 2.0,
          initialPos: opts.initialLensPos || { x: 0.28, y: 0.48 },
          xraySrc: xraySrc,
          magnifySrc: xraySrc,
          baseSrc: baseSrc,
          zones: zones,
          imagePaddingRatio: padRatio,
          getImageBox: function (w, h) {
            return getCurrentBaseBox(w, h, bodyImg || skelImg);
          },
          getMagnifySource: function () {
            if (viewMode === 'turntable') {
              return {
                source: lastDrawState.source || skelImg,
                box: lastDrawState.box,
                flipX: lastDrawState.flipX,
                scaleX: lastDrawState.scaleX,
                bgColor: '#F7FBFF'
              };
            }
            return {
              source: skelImg || bodyImg,
              box: lastDrawState.box,
              flipX: false,
              scaleX: 1,
              bgColor: '#F7FBFF'
            };
          },
          onInspectZone: function (zoneId, inspectedList, zoneObj) {
            if (typeof opts.onInspectZone === 'function') {
              opts.onInspectZone(zoneId, inspectedList, zoneObj);
            }
          },
          onMove: opts.onLensMove
        });
      }

      // 水平拖动转盘（仅 turntable 且放大镜关闭时，直接在画布上左右拖动旋转骨骼）
      var scrubState = null;
      var lastTouchTs = 0;

      function setAngle(nextDeg, fromUser) {
        angleDeg = normAngle(Math.round(nextDeg));
        sliderEl.value = String(angleDeg);
        var bucket = Math.round(angleDeg / 45) * 45 % 360;
        visitedAngles[bucket] = true;
        renderCanvas();
        if (typeof opts.onAngleChange === 'function') {
          var rf = resolveFrameForAngle(angleDeg);
          opts.onAngleChange(angleDeg, rf.frameIndex, Object.keys(visitedAngles).length, !!fromUser);
        }
      }

      function detachScrub() {
        global.removeEventListener('mousemove', onScrubMouseMove, true);
        global.removeEventListener('mouseup', onScrubMouseUp, true);
        global.removeEventListener('touchmove', onScrubTouchMove, CAPTURE_NON_PASSIVE);
        global.removeEventListener('touchend', onScrubTouchEnd, true);
        global.removeEventListener('touchcancel', onScrubTouchEnd, true);
      }

      function stopScrub() {
        if (!scrubState) return;
        scrubState = null;
        detachScrub();
        viewportEl.style.cursor = viewMode === 'turntable' ? 'ew-resize' : '';
      }

      function onScrubMouseMove(e) {
        if (!scrubState || scrubState.inputType !== 'mouse') return;
        var dx = e.clientX - scrubState.startX;
        setAngle(scrubState.startAngle + dx * 0.75, true);
      }

      function onScrubMouseUp() {
        if (!scrubState || scrubState.inputType !== 'mouse') return;
        stopScrub();
      }

      function onScrubTouchMove(e) {
        if (!scrubState || scrubState.inputType !== 'touch') return;
        if (e.touches && e.touches.length > 1) {
          stopScrub();
          return;
        }
        if (e.cancelable !== false) e.preventDefault();
        var t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        var dx = t.clientX - scrubState.startX;
        setAngle(scrubState.startAngle + dx * 0.85, true);
      }

      function onScrubTouchEnd() {
        stopScrub();
      }

      function canStartScrub(target) {
        if (viewMode !== 'turntable') return false;
        if (lens && lens.getMode() !== 'off') return false;
        if (target && target.closest && target.closest('button, input, [data-tx-lens-handle]')) return false;
        return true;
      }

      function onCanvasMouseDown(e) {
        if (e.button !== 0) return;
        if (Date.now() - lastTouchTs < 500) return;
        if (!canStartScrub(e.target)) return;
        scrubState = { inputType: 'mouse', startX: e.clientX, startAngle: angleDeg };
        viewportEl.style.cursor = 'grabbing';
        global.addEventListener('mousemove', onScrubMouseMove, true);
        global.addEventListener('mouseup', onScrubMouseUp, true);
      }

      function onCanvasTouchStart(e) {
        lastTouchTs = Date.now();
        if (e.touches && e.touches.length > 1) return;
        if (!canStartScrub(e.target)) return;
        var t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        if (e.cancelable !== false) e.preventDefault();
        scrubState = { inputType: 'touch', startX: t.clientX, startAngle: angleDeg };
        global.addEventListener('touchmove', onScrubTouchMove, CAPTURE_NON_PASSIVE);
        global.addEventListener('touchend', onScrubTouchEnd, true);
        global.addEventListener('touchcancel', onScrubTouchEnd, true);
      }

      function onBtnLeft() {
        setAngle(angleDeg - 45, true);
      }
      function onBtnRight() {
        setAngle(angleDeg + 45, true);
      }
      function onSliderInput() {
        setAngle(parseFloat(sliderEl.value) || 0, true);
      }

      viewportEl.addEventListener('mousedown', onCanvasMouseDown);
      viewportEl.addEventListener('touchstart', onCanvasTouchStart, CAPTURE_NON_PASSIVE);
      btnLeft.addEventListener('click', onBtnLeft);
      btnRight.addEventListener('click', onBtnRight);
      sliderEl.addEventListener('input', onSliderInput);
      global.addEventListener('blur', stopScrub);

      readyToRender = true;
      renderCanvas();

      function destroy() {
        if (destroyed) return;
        destroyed = true;
        stopScrub();
        if (lens) lens.destroy();
        viewportEl.removeEventListener('mousedown', onCanvasMouseDown);
        viewportEl.removeEventListener('touchstart', onCanvasTouchStart, CAPTURE_NON_PASSIVE);
        btnLeft.removeEventListener('click', onBtnLeft);
        btnRight.removeEventListener('click', onBtnRight);
        sliderEl.removeEventListener('input', onSliderInput);
        global.removeEventListener('blur', stopScrub);
        if (wrapEl.parentNode) wrapEl.parentNode.removeChild(wrapEl);
      }

      registerCleaner(destroy);

      return {
        el: wrapEl,
        viewportEl: viewportEl,
        getLens: function () { return lens; },
        setViewMode: function (nextViewMode) {
          viewMode = nextViewMode === 'turntable' ? 'turntable' : 'xray';
          stopScrub();
          viewportEl.style.cursor = viewMode === 'turntable' ? 'ew-resize' : '';
          if (lens) {
            if (viewMode === 'xray') {
              lens.setMode('xray');
            } else {
              lens.setMode('off');
            }
          }
          renderCanvas();
        },
        setLensMode: function (lensMode) {
          if (!lens) return;
          lens.setMode(lensMode);
          viewportEl.style.cursor = (viewMode === 'turntable' && lensMode === 'off') ? 'ew-resize' : '';
          renderCanvas();
        },
        setAngle: function (deg) {
          setAngle(deg, true);
        },
        getAngle: function () { return angleDeg; },
        getVisitedAngleCount: function () { return Object.keys(visitedAngles).length; },
        syncLayout: function () {
          renderCanvas();
          if (lens) lens.syncLayout();
        },
        destroy: destroy
      };
    }

    /**
     * 3. 脊柱/结构路径描画组件（Canvas 2D 指针/触控描画，检查点命中覆盖率 >= 75% 通关，跑偏给引导反馈）
     */
    function mountTracer(containerEl, tOpts) {
      var opts = tOpts || {};
      var skeletonSrc = opts.skeletonSrc || '';
      var checkpoints = Array.isArray(opts.checkpoints) ? opts.checkpoints.slice() : [];
      var hitRadiusPx = typeof opts.hitRadiusPx === 'number' ? opts.hitRadiusPx : 26;
      var minCoverage = typeof opts.minCoverage === 'number' ? opts.minCoverage : 0.75;
      var padRatio = typeof opts.imagePaddingRatio === 'number' ? opts.imagePaddingRatio : 0.05;

      var hitFlags = [];
      for (var i = 0; i < checkpoints.length; i++) hitFlags.push(false);
      var strokes = []; // Array<Array<{nx, ny}>>
      var currentStroke = null;
      var offPathPoints = 0;
      var totalPoints = 0;
      var completed = false;
      var destroyed = false;
      var lastTouchTs = 0;

      var wrapEl = document.createElement('div');
      wrapEl.className = 'tx-tracer-wrap';
      wrapEl.setAttribute('data-tx-equip', opts.equipId || 'spine-tracer');
      wrapEl.setAttribute('data-tx-subject', 'true');
      wrapEl.style.position = 'relative';
      wrapEl.style.width = '100%';
      wrapEl.style.height = '100%';
      wrapEl.style.touchAction = 'none';
      wrapEl.style.cursor = 'crosshair';

      var canvasEl = document.createElement('canvas');
      canvasEl.className = 'tx-tracer-canvas';
      canvasEl.style.position = 'absolute';
      canvasEl.style.top = '0';
      canvasEl.style.left = '0';
      canvasEl.style.width = '100%';
      canvasEl.style.height = '100%';
      canvasEl.style.display = 'block';
      canvasEl.style.touchAction = 'none';
      wrapEl.appendChild(canvasEl);

      var statusBadge = document.createElement('div');
      statusBadge.className = 'tx-tracer-badge';
      statusBadge.style.position = 'absolute';
      statusBadge.style.top = '8px';
      statusBadge.style.right = '10px';
      statusBadge.style.padding = '4px 10px';
      statusBadge.style.borderRadius = '9999px';
      statusBadge.style.background = 'rgba(244, 247, 250, 0.94)';
      statusBadge.style.border = '1px solid rgba(11, 18, 36, 0.10)';
      statusBadge.style.fontSize = '12px';
      statusBadge.style.lineHeight = '16px';
      statusBadge.style.fontWeight = '700';
      statusBadge.style.color = 'rgba(11, 18, 36, 0.78)';
      statusBadge.style.pointerEvents = 'none';
      wrapEl.appendChild(statusBadge);

      containerEl.appendChild(wrapEl);

      var readyToRender = false;
      var skelImg = loadImageCached(imgCache, skeletonSrc, function () {
        if (readyToRender) render();
      });

      function getImgBox(w, h) {
        var nw = skelImg && skelImg.naturalWidth ? skelImg.naturalWidth : 4;
        var nh = skelImg && skelImg.naturalHeight ? skelImg.naturalHeight : 3;
        return computeContainBox(w, h, nw, nh, padRatio);
      }

      function cpToCanvas(cp, box) {
        return {
          x: box.x + cp.x * box.width,
          y: box.y + cp.y * box.height
        };
      }

      function computeHitCount() {
        var c = 0;
        for (var k = 0; k < hitFlags.length; k++) {
          if (hitFlags[k]) c++;
        }
        return c;
      }

      function computeCoverage() {
        if (!checkpoints.length) return 1;
        return computeHitCount() / checkpoints.length;
      }

      function render() {
        if (destroyed) return;
        var w = wrapEl.clientWidth || 440;
        var h = wrapEl.clientHeight || 260;
        var dpr = Math.min(2, global.devicePixelRatio || 1);
        var pw = Math.round(w * dpr);
        var ph = Math.round(h * dpr);
        if (canvasEl.width !== pw || canvasEl.height !== ph) {
          canvasEl.width = pw;
          canvasEl.height = ph;
        }
        var ctx = canvasEl.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        var box = getImgBox(w, h);
        if (skelImg && skelImg.complete && skelImg.naturalWidth > 0) {
          ctx.drawImage(skelImg, box.x, box.y, box.width, box.height);
        }

        // 绘出柔和虚线引导轨迹与检查点圆点（未完成前提示方向，完成后呈现明亮脊柱线）
        if (checkpoints.length >= 2) {
          ctx.save();
          ctx.beginPath();
          var p0 = cpToCanvas(checkpoints[0], box);
          ctx.moveTo(p0.x, p0.y);
          for (var i = 1; i < checkpoints.length; i++) {
            var pi = cpToCanvas(checkpoints[i], box);
            ctx.lineTo(pi.x, pi.y);
          }
          if (completed) {
            ctx.strokeStyle = 'rgba(12, 204, 140, 0.85)';
            ctx.lineWidth = 6;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
          } else {
            ctx.strokeStyle = 'rgba(60, 148, 255, 0.34)';
            ctx.lineWidth = 4;
            ctx.setLineDash([7, 7]);
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.stroke();
            ctx.setLineDash([]);
          }

          for (var c = 0; c < checkpoints.length; c++) {
            var pc = cpToCanvas(checkpoints[c], box);
            ctx.beginPath();
            ctx.arc(pc.x, pc.y, hitFlags[c] ? 5.5 : 4.5, 0, Math.PI * 2);
            ctx.fillStyle = hitFlags[c] ? '#0CCC8C' : 'rgba(60, 148, 255, 0.55)';
            ctx.fill();
            ctx.strokeStyle = '#FFFFFF';
            ctx.lineWidth = 1.6;
            ctx.stroke();
          }
          ctx.restore();
        }

        // 绘出学生实时手绘轨迹
        ctx.save();
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 5;
        ctx.strokeStyle = completed ? '#0CCC8C' : '#2563EB';
        for (var s = 0; s < strokes.length; s++) {
          var pts = strokes[s];
          if (!pts || pts.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(box.x + pts[0].nx * box.width, box.y + pts[0].ny * box.height);
          for (var p = 1; p < pts.length; p++) {
            ctx.lineTo(box.x + pts[p].nx * box.width, box.y + pts[p].ny * box.height);
          }
          ctx.stroke();
        }
        ctx.restore();

        var covPct = Math.round(computeCoverage() * 100);
        if (completed) {
          statusBadge.textContent = opts.doneBadgeText || '背部骨骼描画已完成';
          statusBadge.style.background = 'rgba(12, 204, 140, 0.14)';
          statusBadge.style.borderColor = 'rgba(12, 204, 140, 0.40)';
          statusBadge.style.color = '#067D55';
        } else {
          statusBadge.textContent = '描画覆盖：' + covPct + '%';
          statusBadge.style.background = 'rgba(244, 247, 250, 0.94)';
          statusBadge.style.borderColor = 'rgba(11, 18, 36, 0.10)';
          statusBadge.style.color = 'rgba(11, 18, 36, 0.78)';
        }
      }

      function recordPoint(clientX, clientY) {
        if (completed) return;
        var rect = wrapEl.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        var px = clientX - rect.left;
        var py = clientY - rect.top;
        var box = getImgBox(rect.width, rect.height);
        var nx = clamp((px - box.x) / Math.max(1, box.width), -0.05, 1.05);
        var ny = clamp((py - box.y) / Math.max(1, box.height), -0.05, 1.05);

        if (currentStroke) {
          currentStroke.push({ nx: nx, ny: ny });
        }

        // 计算点到脊柱折线的最近距离，判定是否跑偏与检查点命中
        totalPoints++;
        var minDist = 9999;
        for (var i = 0; i < checkpoints.length; i++) {
          var pc = cpToCanvas(checkpoints[i], box);
          var d = Math.sqrt((px - pc.x) * (px - pc.x) + (py - pc.y) * (py - pc.y));
          if (d <= hitRadiusPx) {
            hitFlags[i] = true;
          }
          if (i < checkpoints.length - 1) {
            var pcNext = cpToCanvas(checkpoints[i + 1], box);
            var segD = distPointToSeg(px, py, pc.x, pc.y, pcNext.x, pcNext.y);
            if (segD < minDist) minDist = segD;
          } else if (d < minDist) {
            minDist = d;
          }
        }
        if (minDist > hitRadiusPx * 1.45) {
          offPathPoints++;
        }

        var cov = computeCoverage();
        if (typeof opts.onProgress === 'function') {
          opts.onProgress({ coverage: cov, hitCount: computeHitCount(), totalCount: checkpoints.length });
        }
        if (cov >= minCoverage && !completed) {
          completed = true;
          stopDraw();
          render();
          if (typeof opts.onComplete === 'function') {
            opts.onComplete({ coverage: cov, hitCount: computeHitCount(), totalCount: checkpoints.length });
          }
          return;
        }
        render();
      }

      function detachDrawListeners() {
        global.removeEventListener('mousemove', onMouseMove, true);
        global.removeEventListener('mouseup', onMouseUp, true);
        global.removeEventListener('touchmove', onTouchMove, CAPTURE_NON_PASSIVE);
        global.removeEventListener('touchend', onTouchEnd, true);
        global.removeEventListener('touchcancel', onTouchEnd, true);
      }

      function stopDraw() {
        if (!currentStroke) return;
        var strokeLen = currentStroke.length;
        var finishedStroke = currentStroke;
        currentStroke = null;
        detachDrawListeners();
        if (!completed && strokeLen >= 4) {
          var cov = computeCoverage();
          var offRatio = totalPoints > 0 ? offPathPoints / totalPoints : 0;
          if (cov < minCoverage && (offRatio > 0.45 || cov < 0.25)) {
            // 清除跑偏的错画笔迹，避免干扰后续正确脊柱描画展示
            var idx = strokes.indexOf(finishedStroke);
            if (idx !== -1) strokes.splice(idx, 1);
            offPathPoints = 0;
            totalPoints = 0;
            render();
            if (typeof opts.onOffPath === 'function') {
              opts.onOffPath({ coverage: cov, offRatio: offRatio });
            } else if (api && typeof api.toast === 'function') {
              api.toast({
                message: '请沿着骨骼背部中间的脊柱位置描画',
                priority: 'feedback',
                tone: 'warning'
              });
            }
          }
        }
      }

      function onMouseMove(e) {
        if (!currentStroke) return;
        recordPoint(e.clientX, e.clientY);
      }
      function onMouseUp() {
        stopDraw();
      }
      function onTouchMove(e) {
        if (!currentStroke) return;
        if (e.touches && e.touches.length > 1) { stopDraw(); return; }
        if (e.cancelable !== false) e.preventDefault();
        var t = e.changedTouches && e.changedTouches[0];
        if (t) recordPoint(t.clientX, t.clientY);
      }
      function onTouchEnd() {
        stopDraw();
      }

      function onMouseDown(e) {
        if (e.button !== 0 || completed) return;
        if (Date.now() - lastTouchTs < 500) return;
        e.preventDefault();
        currentStroke = [];
        strokes.push(currentStroke);
        recordPoint(e.clientX, e.clientY);
        global.addEventListener('mousemove', onMouseMove, true);
        global.addEventListener('mouseup', onMouseUp, true);
      }

      function onTouchStart(e) {
        lastTouchTs = Date.now();
        if (completed || (e.touches && e.touches.length > 1)) return;
        var t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        if (e.cancelable !== false) e.preventDefault();
        currentStroke = [];
        strokes.push(currentStroke);
        recordPoint(t.clientX, t.clientY);
        global.addEventListener('touchmove', onTouchMove, CAPTURE_NON_PASSIVE);
        global.addEventListener('touchend', onTouchEnd, true);
        global.addEventListener('touchcancel', onTouchEnd, true);
      }

      wrapEl.addEventListener('mousedown', onMouseDown);
      wrapEl.addEventListener('touchstart', onTouchStart, CAPTURE_NON_PASSIVE);
      global.addEventListener('blur', stopDraw);

      readyToRender = true;
      render();

      function clear() {
        stopDraw();
        strokes = [];
        offPathPoints = 0;
        totalPoints = 0;
        completed = false;
        for (var k = 0; k < hitFlags.length; k++) hitFlags[k] = false;
        render();
      }

      function destroy() {
        if (destroyed) return;
        destroyed = true;
        stopDraw();
        wrapEl.removeEventListener('mousedown', onMouseDown);
        wrapEl.removeEventListener('touchstart', onTouchStart, CAPTURE_NON_PASSIVE);
        global.removeEventListener('blur', stopDraw);
        if (wrapEl.parentNode) wrapEl.parentNode.removeChild(wrapEl);
      }

      registerCleaner(destroy);

      return {
        el: wrapEl,
        clear: clear,
        syncLayout: render,
        getState: function () {
          return {
            completed: completed,
            coverage: computeCoverage(),
            hitCount: computeHitCount(),
            totalCount: checkpoints.length
          };
        },
        destroy: destroy
      };
    }

    /**
     * 4. 放大脊柱逐节脊椎骨识别组件（>= 44×44px 触控热区 + 颜色与勾选双模态状态，绝不提前剧透标签）
     */
    function mountSegmentClick(containerEl, sOpts) {
      var opts = sOpts || {};
      var skeletonSrc = opts.skeletonSrc || '';
      var segments = Array.isArray(opts.segments) ? opts.segments.slice() : [];
      var zoomCrop = opts.zoomCrop || { x: 0.14, y: 0.18, w: 0.72, h: 0.56 };
      var clickedMap = {};
      var clickedCount = 0;
      var destroyed = false;

      var wrapEl = document.createElement('div');
      wrapEl.className = 'tx-seg-wrap';
      wrapEl.setAttribute('data-tx-equip', opts.equipId || 'vertebra-segments');
      wrapEl.setAttribute('data-tx-subject', 'true');
      wrapEl.style.position = 'relative';
      wrapEl.style.width = '100%';
      wrapEl.style.height = '100%';
      wrapEl.style.overflow = 'hidden';

      var canvasEl = document.createElement('canvas');
      canvasEl.className = 'tx-seg-canvas';
      canvasEl.style.position = 'absolute';
      canvasEl.style.top = '0';
      canvasEl.style.left = '0';
      canvasEl.style.width = '100%';
      canvasEl.style.height = '100%';
      canvasEl.style.display = 'block';
      wrapEl.appendChild(canvasEl);

      var counterEl = document.createElement('div');
      counterEl.className = 'tx-seg-counter';
      counterEl.setAttribute('aria-live', 'polite');
      counterEl.style.position = 'absolute';
      counterEl.style.top = '8px';
      counterEl.style.right = '10px';
      counterEl.style.padding = '4px 12px';
      counterEl.style.borderRadius = '9999px';
      counterEl.style.background = 'rgba(244, 247, 250, 0.95)';
      counterEl.style.border = '1px solid rgba(11, 18, 36, 0.10)';
      counterEl.style.fontSize = '12px';
      counterEl.style.lineHeight = '16px';
      counterEl.style.fontWeight = '700';
      counterEl.style.color = 'rgba(11, 18, 36, 0.80)';
      counterEl.style.zIndex = '8';
      wrapEl.appendChild(counterEl);

      var hotspotLayer = document.createElement('div');
      hotspotLayer.className = 'tx-seg-hotspots';
      hotspotLayer.style.position = 'absolute';
      hotspotLayer.style.top = '0';
      hotspotLayer.style.right = '0';
      hotspotLayer.style.bottom = '0';
      hotspotLayer.style.left = '0';
      hotspotLayer.style.zIndex = '6';
      wrapEl.appendChild(hotspotLayer);

      containerEl.appendChild(wrapEl);

      var readyToRender = false;
      var btnNodes = [];
      var skelImg = loadImageCached(imgCache, skeletonSrc, function () {
        if (readyToRender) render();
      });

      function updateCounter() {
        var prefix = opts.counterPrefix || '已识别：';
        var unitText = opts.unitLabel || '处';
        counterEl.textContent = prefix + clickedCount + ' / ' + segments.length + ' ' + unitText;
        if (clickedCount >= segments.length && segments.length > 0) {
          counterEl.style.background = 'rgba(12, 204, 140, 0.14)';
          counterEl.style.borderColor = 'rgba(12, 204, 140, 0.40)';
          counterEl.style.color = '#067D55';
        }
      }

      for (var i = 0; i < segments.length; i++) {
        (function (seg, idx) {
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'tx-seg-node';
          btn.setAttribute('data-seg-id', seg.id);
          btn.setAttribute('aria-pressed', 'false');
          btn.setAttribute('aria-label', '点击识别第 ' + (idx + 1) + ' 节骨骼');
          btn.style.position = 'absolute';
          btn.style.width = '44px';
          btn.style.height = '44px';
          btn.style.transform = 'translate(-50%, -50%)';
          btn.innerHTML = '<span class="tx-seg-dot"></span>';

          btn.addEventListener('click', function () {
            if (destroyed || clickedMap[seg.id]) return;
            clickedMap[seg.id] = true;
            clickedCount++;
            btn.classList.add('is-checked');
            btn.setAttribute('aria-pressed', 'true');
            btn.innerHTML = '<span class="tx-seg-dot is-checked">' + ICON_CHECK + '</span>';
            updateCounter();
            render();
            if (typeof opts.onSegmentClick === 'function') {
              opts.onSegmentClick(seg.id, clickedCount, segments.length, seg);
            }
            if (clickedCount >= segments.length && typeof opts.onComplete === 'function') {
              opts.onComplete(clickedCount, segments.length);
            }
          });

          btnNodes.push({ seg: seg, btn: btn });
          hotspotLayer.appendChild(btn);
        })(segments[i], i);
      }

      function computeZoomRect(w, h) {
        var nw = skelImg && skelImg.naturalWidth ? skelImg.naturalWidth : 4;
        var nh = skelImg && skelImg.naturalHeight ? skelImg.naturalHeight : 3;
        var srcX = zoomCrop.x * nw;
        var srcY = zoomCrop.y * nh;
        var srcW = zoomCrop.w * nw;
        var srcH = zoomCrop.h * nh;
        var box = computeContainBox(w, h, srcW, srcH, 0.06);
        return {
          srcX: srcX,
          srcY: srcY,
          srcW: srcW,
          srcH: srcH,
          box: box
        };
      }

      function render() {
        if (destroyed) return;
        var w = wrapEl.clientWidth || 440;
        var h = wrapEl.clientHeight || 260;
        var dpr = Math.min(2, global.devicePixelRatio || 1);
        var pw = Math.round(w * dpr);
        var ph = Math.round(h * dpr);
        if (canvasEl.width !== pw || canvasEl.height !== ph) {
          canvasEl.width = pw;
          canvasEl.height = ph;
        }
        var ctx = canvasEl.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        var z = computeZoomRect(w, h);
        // 放大观察取景圆角卡片底框
        ctx.save();
        ctx.fillStyle = '#F7FAFE';
        ctx.strokeStyle = 'rgba(60, 148, 255, 0.22)';
        ctx.lineWidth = 1.5;
        var rx = Math.max(8, z.box.x - 10);
        var ry = Math.max(8, z.box.y - 10);
        var rw = Math.min(w - 16, z.box.width + 20);
        var rh = Math.min(h - 16, z.box.height + 20);
        ctx.beginPath();
        ctx.rect(rx, ry, rw, rh);
        ctx.fill();
        ctx.stroke();
        ctx.restore();

        if (skelImg && skelImg.complete && skelImg.naturalWidth > 0) {
          ctx.drawImage(
            skelImg,
            z.srcX,
            z.srcY,
            z.srcW,
            z.srcH,
            z.box.x,
            z.box.y,
            z.box.width,
            z.box.height
          );
        }

        // 定位各节脊椎骨按钮（从原图归一化坐标映射到放大取景框）
        for (var k = 0; k < btnNodes.length; k++) {
          var item = btnNodes[k];
          var relX = (item.seg.x - zoomCrop.x) / Math.max(0.01, zoomCrop.w);
          var relY = (item.seg.y - zoomCrop.y) / Math.max(0.01, zoomCrop.h);
          var bx = clamp(z.box.x + relX * z.box.width, 28, w - 28);
          var by = clamp(z.box.y + relY * z.box.height, 28, h - 28);
          item.btn.style.left = Math.round(bx) + 'px';
          item.btn.style.top = Math.round(by) + 'px';
        }
      }

      updateCounter();
      readyToRender = true;
      render();

      function destroy() {
        if (destroyed) return;
        destroyed = true;
        if (wrapEl.parentNode) wrapEl.parentNode.removeChild(wrapEl);
      }

      registerCleaner(destroy);

      return {
        el: wrapEl,
        syncLayout: render,
        getState: function () {
          return {
            clickedCount: clickedCount,
            totalCount: segments.length,
            completed: clickedCount >= segments.length
          };
        },
        destroy: destroy
      };
    }

    /**
     * 5. 标本分类归箱组件（多箱统一拖拽 + 点击兜底，严禁 HTML5 DnD，错箱科学反馈并平滑弹回）
     */
    function mountClassifier(containerEl, cOpts) {
      var opts = cOpts || {};
      var bins = Array.isArray(opts.bins) ? opts.bins.slice() : [];
      var items = Array.isArray(opts.items) ? opts.items.slice() : [];
      var placedMap = {}; // itemId -> binId
      var selectedItemId = null;
      var activeDrag = null; // { item, cardEl, ghostEl, startX, startY, offsetX, offsetY, moved, inputType }
      var lastTouchTs = 0;
      var destroyed = false;

      var wrapEl = document.createElement('div');
      wrapEl.className = 'tx-clf-wrap';
      wrapEl.setAttribute('data-tx-subject', 'true');
      wrapEl.style.position = 'relative';
      wrapEl.style.width = '100%';
      wrapEl.style.height = '100%';
      wrapEl.style.display = 'flex';
      wrapEl.style.flexDirection = 'column';
      wrapEl.style.justifyContent = 'space-between';

      // 上方标本箱区域
      var binsRow = document.createElement('div');
      binsRow.className = 'tx-clf-bins';

      var binRefs = {};
      for (var bi = 0; bi < bins.length; bi++) {
        (function (bin) {
          var box = document.createElement('div');
          box.className = 'tx-clf-bin';
          box.setAttribute('role', 'button');
          box.setAttribute('tabindex', '0');
          box.setAttribute('data-bin-id', bin.id);
          box.setAttribute('data-tx-equip', 'bin-' + bin.id);
          box.setAttribute('aria-label', '放入' + bin.label + '标本箱');

          var head = document.createElement('div');
          head.className = 'tx-clf-bin-head';

          var title = document.createElement('span');
          title.className = 'tx-clf-bin-title';
          title.textContent = bin.label;

          var countEl = document.createElement('span');
          countEl.className = 'tx-clf-bin-count';
          countEl.textContent = '0';

          head.appendChild(title);
          head.appendChild(countEl);

          var sub = document.createElement('div');
          sub.className = 'tx-clf-bin-sub';
          sub.textContent = bin.subtitle || '';

          var listEl = document.createElement('div');
          listEl.className = 'tx-clf-bin-list';

          box.appendChild(head);
          if (bin.subtitle) box.appendChild(sub);
          box.appendChild(listEl);

          function handleBinActivate() {
            if (destroyed || !selectedItemId) return;
            var targetItem = findItem(selectedItemId);
            if (targetItem) {
              evaluateDrop(targetItem, bin);
            }
          }

          box.addEventListener('click', handleBinActivate);
          box.addEventListener('keydown', function (e) {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              handleBinActivate();
            }
          });

          binRefs[bin.id] = { bin: bin, el: box, countEl: countEl, listEl: listEl, placedCount: 0 };
          binsRow.appendChild(box);
        })(bins[bi]);
      }

      // 下方待分类动物标本卡托盘
      var trayEl = document.createElement('div');
      trayEl.className = 'tx-clf-tray';

      var cardRefs = {};

      function findItem(id) {
        for (var i = 0; i < items.length; i++) {
          if (items[i].id === id) return items[i];
        }
        return null;
      }

      function clearSelection() {
        if (selectedItemId && cardRefs[selectedItemId]) {
          cardRefs[selectedItemId].classList.remove('is-selected');
        }
        selectedItemId = null;
      }

      function highlightHoverBin(ghostRect) {
        var hitBin = null;
        for (var i = 0; i < bins.length; i++) {
          var ref = binRefs[bins[i].id];
          var br = ref.el.getBoundingClientRect();
          if (ghostRect && rectsIntersect(ghostRect, br)) {
            ref.el.classList.add('is-over');
            if (!hitBin) hitBin = ref.bin;
          } else {
            ref.el.classList.remove('is-over');
          }
        }
        return hitBin;
      }

      function flashBinError(binId) {
        var ref = binRefs[binId];
        if (!ref) return;
        ref.el.classList.add('is-wrong');
        TX.clock.setTimeout(function () {
          if (!destroyed && ref.el) {
            ref.el.classList.remove('is-wrong');
          }
        }, 620);
      }

      function evaluateDrop(item, bin) {
        clearSelection();
        if (!item || !bin || placedMap[item.id]) return;

        if (item.binId === bin.id) {
          placedMap[item.id] = bin.id;
          var card = cardRefs[item.id];
          if (card) {
            card.classList.add('is-placed');
            card.setAttribute('aria-disabled', 'true');
            card.setAttribute('tabindex', '-1');
          }
          var ref = binRefs[bin.id];
          ref.placedCount++;
          ref.countEl.textContent = String(ref.placedCount);

          var chip = document.createElement('div');
          chip.className = 'tx-clf-chip';
          chip.setAttribute('data-placed-item', item.id);
          if (item.src) {
            var cImg = document.createElement('img');
            cImg.className = 'tx-clf-chip-img';
            cImg.src = item.src;
            cImg.alt = item.name;
            chip.appendChild(cImg);
          }
          var cTxt = document.createElement('span');
          cTxt.textContent = item.name;
          chip.appendChild(cTxt);
          ref.listEl.appendChild(chip);

          var doneTotal = Object.keys(placedMap).length;
          if (typeof opts.onCorrect === 'function') {
            opts.onCorrect(item, bin, doneTotal, items.length);
          }
          if (doneTotal >= items.length && typeof opts.onComplete === 'function') {
            opts.onComplete(placedMap);
          }
        } else {
          flashBinError(bin.id);
          if (typeof opts.onWrong === 'function') {
            opts.onWrong(item, bin);
          } else if (api && typeof api.toast === 'function') {
            var msg = item.wrongFeedback || (item.name + '不属于' + bin.label + '，请再仔细想一想！');
            api.toast({ message: msg, priority: 'feedback', tone: 'danger' });
          }
        }
      }

      function detachDrag() {
        global.removeEventListener('mousemove', onDragMouseMove, true);
        global.removeEventListener('mouseup', onDragMouseUp, true);
        global.removeEventListener('touchmove', onDragTouchMove, CAPTURE_NON_PASSIVE);
        global.removeEventListener('touchend', onDragTouchEnd, true);
        global.removeEventListener('touchcancel', onDragCancel, true);
      }

      function cleanupDrag() {
        if (!activeDrag) return null;
        var d = activeDrag;
        activeDrag = null;
        detachDrag();
        d.cardEl.classList.remove('is-dragging');
        if (d.ghostEl && d.ghostEl.parentNode) {
          d.ghostEl.parentNode.removeChild(d.ghostEl);
        }
        highlightHoverBin(null);
        return d;
      }

      function moveGhost(clientX, clientY) {
        if (!activeDrag) return;
        var dx = clientX - activeDrag.startX;
        var dy = clientY - activeDrag.startY;
        if (!activeDrag.moved && Math.abs(dx) + Math.abs(dy) < 5) return;
        activeDrag.moved = true;
        if (!activeDrag.ghostEl) {
          var ghost = activeDrag.cardEl.cloneNode(true);
          ghost.className = 'tx-clf-card tx-clf-ghost';
          ghost.style.position = 'fixed';
          ghost.style.width = activeDrag.cardW + 'px';
          ghost.style.height = activeDrag.cardH + 'px';
          ghost.style.margin = '0';
          ghost.style.pointerEvents = 'none';
          ghost.style.zIndex = '240';
          document.body.appendChild(ghost);
          activeDrag.ghostEl = ghost;
          activeDrag.cardEl.classList.add('is-dragging');
        }
        activeDrag.ghostEl.style.left = Math.round(clientX - activeDrag.offsetX) + 'px';
        activeDrag.ghostEl.style.top = Math.round(clientY - activeDrag.offsetY) + 'px';
        highlightHoverBin(activeDrag.ghostEl.getBoundingClientRect());
      }

      function finishDrag() {
        if (!activeDrag) return;
        var ghostRect = activeDrag.ghostEl ? activeDrag.ghostEl.getBoundingClientRect() : null;
        var hitBin = ghostRect ? highlightHoverBin(ghostRect) : null;
        var d = cleanupDrag();
        if (!d) return;
        if (!d.moved) {
          // 点选兜底：轻点卡片选中，再点标本箱放入
          if (selectedItemId === d.item.id) {
            clearSelection();
          } else {
            clearSelection();
            selectedItemId = d.item.id;
            d.cardEl.classList.add('is-selected');
          }
          return;
        }
        if (hitBin) {
          evaluateDrop(d.item, hitBin);
        }
      }

      function onDragMouseMove(e) {
        if (!activeDrag || activeDrag.inputType !== 'mouse') return;
        moveGhost(e.clientX, e.clientY);
      }
      function onDragMouseUp() {
        if (!activeDrag || activeDrag.inputType !== 'mouse') return;
        finishDrag();
      }
      function onDragTouchMove(e) {
        if (!activeDrag || activeDrag.inputType !== 'touch') return;
        if (e.touches && e.touches.length > 1) { cleanupDrag(); return; }
        if (e.cancelable !== false) e.preventDefault();
        var t = e.changedTouches && e.changedTouches[0];
        if (t) moveGhost(t.clientX, t.clientY);
      }
      function onDragTouchEnd(e) {
        if (!activeDrag || activeDrag.inputType !== 'touch') return;
        var t = e.changedTouches && e.changedTouches[0];
        if (t) moveGhost(t.clientX, t.clientY);
        finishDrag();
      }
      function onDragCancel() {
        cleanupDrag();
      }

      function startItemDrag(item, cardEl, inputType, clientX, clientY) {
        if (destroyed || placedMap[item.id] || activeDrag) return;
        var rect = cardEl.getBoundingClientRect();
        activeDrag = {
          item: item,
          cardEl: cardEl,
          ghostEl: null,
          startX: clientX,
          startY: clientY,
          offsetX: clientX - rect.left,
          offsetY: clientY - rect.top,
          cardW: rect.width,
          cardH: rect.height,
          moved: false,
          inputType: inputType
        };
        if (inputType === 'mouse') {
          global.addEventListener('mousemove', onDragMouseMove, true);
          global.addEventListener('mouseup', onDragMouseUp, true);
        } else {
          global.addEventListener('touchmove', onDragTouchMove, CAPTURE_NON_PASSIVE);
          global.addEventListener('touchend', onDragTouchEnd, true);
          global.addEventListener('touchcancel', onDragCancel, true);
        }
      }

      for (var ii = 0; ii < items.length; ii++) {
        (function (item) {
          var card = document.createElement('div');
          card.className = 'tx-clf-card';
          card.setAttribute('role', 'button');
          card.setAttribute('tabindex', '0');
          card.setAttribute('data-item-id', item.id);
          card.setAttribute('data-tx-draggable', 'clf-' + item.id);
          card.setAttribute('data-tx-equip', 'specimen-' + item.id);
          card.setAttribute('aria-label', '拖动或点选动物标本：' + item.name);
          card.style.touchAction = 'none';

          var img = document.createElement('img');
          img.className = 'tx-clf-card-img';
          img.src = item.src || '';
          img.alt = item.name;
          card.appendChild(img);

          var lbl = document.createElement('span');
          lbl.className = 'tx-clf-card-name';
          lbl.textContent = item.name;
          card.appendChild(lbl);

          card.addEventListener('mousedown', function (e) {
            if (e.button !== 0) return;
            if (Date.now() - lastTouchTs < 500) return;
            e.preventDefault();
            startItemDrag(item, card, 'mouse', e.clientX, e.clientY);
          });

          card.addEventListener('touchstart', function (e) {
            lastTouchTs = Date.now();
            if (e.touches && e.touches.length > 1) return;
            var t = e.changedTouches && e.changedTouches[0];
            if (!t) return;
            if (e.cancelable !== false) e.preventDefault();
            startItemDrag(item, card, 'touch', t.clientX, t.clientY);
          }, CAPTURE_NON_PASSIVE);

          card.addEventListener('keydown', function (e) {
            if (placedMap[item.id]) return;
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              if (selectedItemId === item.id) {
                clearSelection();
              } else {
                clearSelection();
                selectedItemId = item.id;
                card.classList.add('is-selected');
              }
            }
          });

          cardRefs[item.id] = card;
          trayEl.appendChild(card);
        })(items[ii]);
      }

      wrapEl.appendChild(binsRow);
      wrapEl.appendChild(trayEl);
      containerEl.appendChild(wrapEl);

      global.addEventListener('blur', onDragCancel);

      function destroy() {
        if (destroyed) return;
        destroyed = true;
        cleanupDrag();
        global.removeEventListener('blur', onDragCancel);
        if (wrapEl.parentNode) wrapEl.parentNode.removeChild(wrapEl);
      }

      registerCleaner(destroy);

      return {
        el: wrapEl,
        getState: function () {
          return {
            placedCount: Object.keys(placedMap).length,
            totalCount: items.length,
            placedMap: Object.assign({}, placedMap)
          };
        },
        destroy: destroy
      };
    }

    return {
      mountViewer: mountViewer,
      mountTracer: mountTracer,
      mountSegmentClick: mountSegmentClick,
      mountClassifier: mountClassifier,
      destroyAll: function () {
        var list = activeDestroyers.slice();
        activeDestroyers = [];
        for (var i = 0; i < list.length; i++) {
          try { list[i](); } catch (e) {}
        }
      }
    };
  }

  TX.createTurntableAnatomyEngine = createTurntableAnatomyEngine;
})(window);

(function (global) {
  'use strict';

  // 锁定壳 v1.3 兼容层：内聚提供 trials / inquiry / enterCompletedState 辅助接口，保持 template/ 锁定母版零改动
  function installShellCompat(baseApi) {
    if (baseApi.trials && baseApi.inquiry && baseApi.enterCompletedState) return baseApi;
    var trialRecords = [];
    var predictionState = null;

    var CHOICE_CHECK_SVG = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
      '<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.4"/>' +
      '<path d="M4.2 7.2L6.1 9.1L9.8 5.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '</svg>';
    var CHOICE_WRONG_SVG = '<svg viewBox="0 0 14 14" fill="none" aria-hidden="true">' +
      '<circle cx="7" cy="7" r="6" stroke="currentColor" stroke-width="1.4"/>' +
      '<path d="M4.8 4.8L9.2 9.2M9.2 4.8L4.8 9.2" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>' +
      '</svg>';

    function isModalOpen() {
      return !!(global.__EXPERIMENT_SHELL__ && global.__EXPERIMENT_SHELL__.getState().modalCount > 0);
    }
    function removeEl(el) {
      if (el && el.parentNode) el.parentNode.removeChild(el);
    }
    function formatTrialField(val) {
      if (val === undefined || val === null) return '';
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val);
      if (Array.isArray(val)) return val.map(formatTrialField).join(' / ');
      if (typeof val === 'object') {
        return Object.keys(val).map(function (k) { return k + '：' + formatTrialField(val[k]); }).join('，');
      }
      return String(val);
    }
    function cloneTrialEntry(entry) {
      var copy = Object.assign({}, entry);
      if (entry && entry.values && typeof entry.values === 'object') {
        copy.values = Array.isArray(entry.values) ? entry.values.slice() : Object.assign({}, entry.values);
      }
      return copy;
    }
    function buildTrialsTableBlock(opts) {
      var cfgTbl = opts || {};
      var hasCustomCols = Array.isArray(cfgTbl.columns) && cfgTbl.columns.length > 0;
      var cols = hasCustomCols
        ? cfgTbl.columns.map(function (c) { return typeof c === 'string' ? { key: c, label: c } : Object.assign({}, c); })
        : [{ key: 'round', label: '轮次' }, { key: 'conditions', label: '实验条件' }, { key: 'result', label: '观察结果' }];
      var rows = [];
      for (var i = 0; i < trialRecords.length; i++) {
        var rec = trialRecords[i];
        if (typeof cfgTbl.mapRow === 'function') {
          rows.push(cfgTbl.mapRow(cloneTrialEntry(rec), i));
        } else if (hasCustomCols) {
          var rowObj = {};
          for (var c = 0; c < cols.length; c++) {
            var key = cols[c].key;
            var val = rec[key] !== undefined ? rec[key]
              : (rec.values && typeof rec.values === 'object' && rec.values[key] !== undefined ? rec.values[key]
              : (key === 'round' ? (rec.label || ('第' + rec.round + '次'))
              : (key === 'result' ? (rec.observations !== undefined ? rec.observations : '') : '')));
            rowObj[key] = formatTrialField(val);
          }
          rows.push(rowObj);
        } else {
          rows.push({
            round: rec.label || ('第' + rec.round + '次'),
            conditions: formatTrialField(rec.conditions),
            result: formatTrialField(rec.result !== undefined ? rec.result : rec.observations)
          });
        }
      }
      return { title: cfgTbl.title !== undefined ? cfgTbl.title : '实验记录汇总', columns: cols, rows: rows };
    }

    var wrapped = Object.assign({}, baseApi, {
      enterCompletedState: function () {
        var flowBtn = document.getElementById('btnFlow');
        if (flowBtn && !flowBtn.disabled && !flowBtn.classList.contains('is-hidden')) {
          flowBtn.click();
        }
      },
      trials: {
        record: function (entry) {
          if (!entry || typeof entry !== 'object') return null;
          var rec = cloneTrialEntry(entry);
          rec.round = trialRecords.length + 1;
          trialRecords.push(rec);
          return cloneTrialEntry(rec);
        },
        list: function () { return trialRecords.map(cloneTrialEntry); },
        count: function () { return trialRecords.length; },
        clear: function () { trialRecords = []; },
        toTableBlock: function (opts) { return buildTrialsTableBlock(opts); }
      },
      inquiry: {
        setPrediction: function (pred) {
          if (pred === null || pred === undefined) { predictionState = null; return null; }
          if (typeof pred === 'string' || typeof pred === 'number') {
            var str = String(pred);
            predictionState = { id: str, label: str, value: pred };
          } else if (typeof pred === 'object') {
            var pid = pred.id !== undefined ? String(pred.id) : (pred.value !== undefined ? String(pred.value) : '');
            var plabel = pred.label !== undefined ? String(pred.label) : (pred.value !== undefined ? String(pred.value) : pid);
            var pval = pred.value !== undefined ? pred.value : (pred.id !== undefined ? pred.id : plabel);
            predictionState = { id: pid, label: plabel, value: pval };
          }
          return predictionState ? Object.assign({}, predictionState) : null;
        },
        getPrediction: function () { return predictionState ? Object.assign({}, predictionState) : null; },
        renderPredict: function (opts) {
          var cfgInq = opts || {};
          var options = Array.isArray(cfgInq.options) ? cfgInq.options : [];
          var box = document.createElement('div');
          box.className = 'tx-inquiry-box' + (cfgInq.prompt ? '' : ' is-no-prompt');
          box.setAttribute('data-inquiry-kind', 'predict');
          if (cfgInq.prompt) {
            var promptEl = document.createElement('span');
            promptEl.className = 'tx-inquiry-prompt';
            promptEl.textContent = String(cfgInq.prompt);
            box.appendChild(promptEl);
          }
          var group = document.createElement('div');
          group.className = 'tx-choice-group';
          group.setAttribute('role', 'group');
          if (cfgInq.prompt) group.setAttribute('aria-label', String(cfgInq.prompt));
          function setBtnIcon(btnEl, svgMarkup) {
            var iconEl = btnEl.querySelector('.tx-choice-icon');
            if (!svgMarkup) { if (iconEl) removeEl(iconEl); return; }
            if (!iconEl) {
              iconEl = document.createElement('span');
              iconEl.className = 'tx-choice-icon';
              iconEl.setAttribute('aria-hidden', 'true');
              btnEl.insertBefore(iconEl, btnEl.firstChild);
            }
            iconEl.innerHTML = svgMarkup;
          }
          var buttons = [];
          for (var i = 0; i < options.length; i++) {
            (function (opt) {
              var btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'tx-choice-btn';
              btn.setAttribute('data-choice-id', String(opt.id));
              var isInitSel = cfgInq.selectedId !== undefined && cfgInq.selectedId !== null && String(opt.id) === String(cfgInq.selectedId);
              btn.setAttribute('aria-pressed', isInitSel ? 'true' : 'false');
              var txt = document.createElement('span');
              txt.textContent = String(opt.label !== undefined ? opt.label : opt.id);
              btn.appendChild(txt);
              if (isInitSel) {
                btn.classList.add('is-selected');
                setBtnIcon(btn, CHOICE_CHECK_SVG);
                wrapped.inquiry.setPrediction(opt);
              }
              btn.addEventListener('click', function () {
                if (btn.disabled || isModalOpen()) return;
                for (var k = 0; k < buttons.length; k++) {
                  buttons[k].classList.remove('is-selected');
                  buttons[k].setAttribute('aria-pressed', 'false');
                  setBtnIcon(buttons[k], '');
                }
                btn.classList.add('is-selected');
                btn.setAttribute('aria-pressed', 'true');
                setBtnIcon(btn, CHOICE_CHECK_SVG);
                wrapped.inquiry.setPrediction(opt);
                if (typeof cfgInq.onSelect === 'function') cfgInq.onSelect(opt);
              });
              buttons.push(btn);
              group.appendChild(btn);
            })(options[i]);
          }
          box.appendChild(group);
          wrapped.setBottomWidget(box);
          return box;
        },
        createCounterGuard: function (opts) {
          var cfgGuard = opts || {};
          var minVal = typeof cfgGuard.min === 'number' ? cfgGuard.min : 0;
          var maxVal = typeof cfgGuard.max === 'number' ? cfgGuard.max : Infinity;
          var initVal = typeof cfgGuard.initial === 'number' ? cfgGuard.initial : minVal;
          if (initVal < minVal) initVal = minVal;
          if (initVal > maxVal) initVal = maxVal;
          var count = initVal;
          function triggerLimit(attempted) {
            var msg = cfgGuard.limitMessage || ('数量不能超过 ' + maxVal);
            wrapped.toast({ message: msg, priority: 'feedback', tone: 'danger' });
            if (typeof cfgGuard.onLimit === 'function') cfgGuard.onLimit(maxVal, attempted);
          }
          return {
            get: function () { return count; },
            inc: function (step) {
              var delta = typeof step === 'number' ? step : 1;
              var next = count + delta;
              if (next > maxVal) { triggerLimit(next); return false; }
              if (next < minVal) next = minVal;
              var prev = count;
              count = next;
              if (count !== prev && typeof cfgGuard.onChange === 'function') cfgGuard.onChange(count, prev);
              return true;
            },
            dec: function (step) {
              var delta = typeof step === 'number' ? step : 1;
              var next = count - delta;
              if (next < minVal) next = minVal;
              var prev = count;
              count = next;
              if (count !== prev) {
                if (typeof cfgGuard.onChange === 'function') cfgGuard.onChange(count, prev);
                return true;
              }
              return false;
            },
            set: function (n) {
              var num = Number(n);
              if (isNaN(num)) return false;
              if (num > maxVal) { triggerLimit(num); return false; }
              if (num < minVal) num = minVal;
              var prev = count;
              count = num;
              if (count !== prev && typeof cfgGuard.onChange === 'function') cfgGuard.onChange(count, prev);
              return true;
            },
            reset: function () {
              var prev = count;
              count = initVal;
              if (count !== prev && typeof cfgGuard.onChange === 'function') cfgGuard.onChange(count, prev);
              return count;
            }
          };
        },
        renderEvidenceChoice: function (opts) {
          var cfgEv = opts || {};
          var options = Array.isArray(cfgEv.options) ? cfgEv.options : [];
          var box = document.createElement('div');
          box.className = 'tx-inquiry-box' + (cfgEv.prompt ? '' : ' is-no-prompt');
          box.setAttribute('data-inquiry-kind', 'evidence-choice');
          if (cfgEv.prompt) {
            var promptEl = document.createElement('span');
            promptEl.className = 'tx-inquiry-prompt';
            promptEl.textContent = String(cfgEv.prompt);
            box.appendChild(promptEl);
          }
          var group = document.createElement('div');
          group.className = 'tx-choice-group';
          group.setAttribute('role', 'group');
          if (cfgEv.prompt) group.setAttribute('aria-label', String(cfgEv.prompt));
          function setEvIcon(btnEl, svgMarkup) {
            var iconEl = btnEl.querySelector('.tx-choice-icon');
            if (!svgMarkup) { if (iconEl) removeEl(iconEl); return; }
            if (!iconEl) {
              iconEl = document.createElement('span');
              iconEl.className = 'tx-choice-icon';
              iconEl.setAttribute('aria-hidden', 'true');
              btnEl.insertBefore(iconEl, btnEl.firstChild);
            }
            iconEl.innerHTML = svgMarkup;
          }
          var buttons = [];
          for (var i = 0; i < options.length; i++) {
            (function (opt) {
              var btn = document.createElement('button');
              btn.type = 'button';
              btn.className = 'tx-choice-btn';
              btn.setAttribute('data-choice-id', String(opt.id));
              btn.setAttribute('aria-pressed', 'false');
              var txt = document.createElement('span');
              txt.textContent = String(opt.label !== undefined ? opt.label : opt.id);
              btn.appendChild(txt);
              btn.addEventListener('click', function () {
                if (btn.disabled || isModalOpen()) return;
                var ctx = { trials: wrapped.trials.list(), prediction: wrapped.inquiry.getPrediction() };
                var passed = false;
                var feedback = '';
                if (typeof cfgEv.evaluate === 'function') {
                  var evalRes = cfgEv.evaluate(opt, ctx);
                  if (typeof evalRes === 'boolean') {
                    passed = evalRes;
                    feedback = opt.feedback || (passed ? '分析正确，符合实验证据' : '再结合实验记录想一想');
                  } else if (evalRes && typeof evalRes === 'object') {
                    passed = !!(evalRes.passed !== undefined ? evalRes.passed : evalRes.correct);
                    feedback = evalRes.feedback || evalRes.message || opt.feedback || (passed ? '分析正确，符合实验证据' : '再结合实验记录想一想');
                  }
                } else {
                  passed = !!opt.correct;
                  feedback = opt.feedback || (passed ? '分析正确，符合实验证据' : '再结合实验记录想一想');
                }
                for (var k = 0; k < buttons.length; k++) {
                  buttons[k].classList.remove('is-selected');
                  buttons[k].classList.remove('is-correct');
                  buttons[k].classList.remove('is-wrong');
                  buttons[k].setAttribute('aria-pressed', 'false');
                  setEvIcon(buttons[k], '');
                }
                btn.setAttribute('aria-pressed', 'true');
                if (passed) {
                  btn.classList.add('is-correct');
                  setEvIcon(btn, CHOICE_CHECK_SVG);
                } else {
                  btn.classList.add('is-wrong');
                  setEvIcon(btn, CHOICE_WRONG_SVG);
                }
                if (feedback) {
                  wrapped.toast({ message: feedback, priority: 'feedback', tone: passed ? 'success' : 'danger' });
                }
                if (typeof cfgEv.onResult === 'function') {
                  cfgEv.onResult({ option: opt, passed: passed, feedback: feedback });
                }
              });
              buttons.push(btn);
              group.appendChild(btn);
            })(options[i]);
          }
          box.appendChild(group);
          wrapped.setBottomWidget(box);
          return box;
        }
      }
    });
    return wrapped;
  }


  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var api = null;
  var stageRoot = null;
  var engine = null;
  var activeController = null;
  var autoCompleteTimer = 0;

  var ICON_CHECK_SM = '<svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">' +
    '<path d="M2.2 6.2L4.8 8.8L9.8 3.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>' +
    '</svg>';

  // 三种典型动物骨骼观察参数（均按 5%/10% 像素坐标网格实测校准，驱动描画、点选与步骤4对比图单一真源）
  var SPECIMENS = {
    fish: {
      id: 'fish',
      taskId: 'observe-fish',
      name: '鱼',
      fullName: '鱼的骨骼',
      equipId: 'fish-viewer',
      bodyAsset: 'fish-body.webp',
      skeletonAsset: 'fish-skeleton.webp',
      obliqueAsset: 'fish-skeleton-oblique.webp',
      xrayZones: [
        { id: 'head', label: '头部', x: 0.21, y: 0.48, radius: 0.14 },
        { id: 'trunk', label: '躯干', x: 0.49, y: 0.47, radius: 0.16 },
        { id: 'tail', label: '尾部', x: 0.78, y: 0.50, radius: 0.14 }
      ],
      spineCheckpoints: [
        { x: 0.23, y: 0.43 },
        { x: 0.33, y: 0.42 },
        { x: 0.43, y: 0.43 },
        { x: 0.53, y: 0.46 },
        { x: 0.62, y: 0.49 },
        { x: 0.71, y: 0.50 },
        { x: 0.78, y: 0.50 }
      ],
      zoomCrop: { x: 0.18, y: 0.24, w: 0.66, h: 0.46 },
      vertebraSegments: [
        { id: 'fish-v1', x: 0.28, y: 0.42 },
        { id: 'fish-v2', x: 0.40, y: 0.43 },
        { id: 'fish-v3', x: 0.52, y: 0.46 },
        { id: 'fish-v4', x: 0.63, y: 0.49 },
        { id: 'fish-v5', x: 0.73, y: 0.50 }
      ],
      compareNote: '背部平缓贯通头尾的脊柱',
      compareShort: '背部平缓分节脊柱',
      trialResult: '背部有贯通头尾的多节相连长骨骼（脊柱）'
    },
    chicken: {
      id: 'chicken',
      taskId: 'observe-chicken',
      name: '鸡',
      fullName: '鸡的骨骼',
      equipId: 'chicken-viewer',
      bodyAsset: 'chicken-body.webp',
      skeletonAsset: 'chicken-skeleton.webp',
      obliqueAsset: '',
      xrayZones: [
        { id: 'head', label: '头部', x: 0.34, y: 0.20, radius: 0.14 },
        { id: 'trunk', label: '躯干', x: 0.48, y: 0.45, radius: 0.16 },
        { id: 'tail', label: '尾部', x: 0.64, y: 0.40, radius: 0.14 }
      ],
      spineCheckpoints: [
        { x: 0.21, y: 0.16 },
        { x: 0.21, y: 0.23 },
        { x: 0.19, y: 0.30 },
        { x: 0.23, y: 0.37 },
        { x: 0.36, y: 0.34 },
        { x: 0.48, y: 0.34 },
        { x: 0.62, y: 0.38 },
        { x: 0.75, y: 0.42 },
        { x: 0.80, y: 0.39 }
      ],
      zoomCrop: { x: 0.10, y: 0.12, w: 0.76, h: 0.38 },
      vertebraSegments: [
        { id: 'chicken-v1', x: 0.21, y: 0.20 },
        { id: 'chicken-v2', x: 0.20, y: 0.31 },
        { id: 'chicken-v3', x: 0.36, y: 0.33 },
        { id: 'chicken-v4', x: 0.48, y: 0.34 },
        { id: 'chicken-v5', x: 0.76, y: 0.42 }
      ],
      compareNote: '颈部弯曲、背部相连的脊柱',
      compareShort: '颈背相连分节脊柱',
      trialResult: '颈背相连、由许多节骨骼组成的脊柱'
    },
    rabbit: {
      id: 'rabbit',
      taskId: 'observe-rabbit',
      name: '兔',
      fullName: '兔的骨骼',
      equipId: 'rabbit-viewer',
      bodyAsset: 'rabbit-body.webp',
      skeletonAsset: 'rabbit-skeleton.webp',
      obliqueAsset: '',
      xrayZones: [
        { id: 'head', label: '头部', x: 0.32, y: 0.43, radius: 0.14 },
        { id: 'trunk', label: '躯干', x: 0.53, y: 0.48, radius: 0.16 },
        { id: 'tail', label: '尾部', x: 0.70, y: 0.66, radius: 0.15 }
      ],
      spineCheckpoints: [
        { x: 0.28, y: 0.42 },
        { x: 0.31, y: 0.51 },
        { x: 0.37, y: 0.51 },
        { x: 0.46, y: 0.46 },
        { x: 0.57, y: 0.42 },
        { x: 0.68, y: 0.45 },
        { x: 0.78, y: 0.51 },
        { x: 0.87, y: 0.61 },
        { x: 0.91, y: 0.73 }
      ],
      zoomCrop: { x: 0.20, y: 0.30, w: 0.74, h: 0.48 },
      vertebraSegments: [
        { id: 'rabbit-v1', x: 0.28, y: 0.45 },
        { id: 'rabbit-v2', x: 0.47, y: 0.45 },
        { id: 'rabbit-v3', x: 0.59, y: 0.42 },
        { id: 'rabbit-v4', x: 0.72, y: 0.47 },
        { id: 'rabbit-v5', x: 0.80, y: 0.53 }
      ],
      compareNote: '背部呈拱形的多节脊柱',
      compareShort: '背部拱形分节脊柱',
      trialResult: '背部拱起、由许多节骨骼组成的脊柱'
    }
  };

  var TASK_TO_ANIMAL = {
    'observe-fish': 'fish',
    'observe-chicken': 'chicken',
    'observe-rabbit': 'rabbit'
  };

  var PHASE_DEFS = [
    { id: 'xray', num: '1', label: '透视观察' },
    { id: 'turntable', num: '2', label: '多角旋转' },
    { id: 'trace', num: '3', label: '描画背部骨骼' },
    { id: 'segments', num: '4', label: '点选骨节' }
  ];

  function createFreshAnimalState() {
    return {
      phase: 'xray',
      xrayZones: { head: false, trunk: false, tail: false },
      xrayDone: false,
      turntableAngles: 1,
      magOn: false,
      magUsed: false,
      turntableDone: false,
      traceDone: false,
      segmentsClicked: 0,
      segmentsDone: false,
      trialRecorded: false
    };
  }

  var state = {
    currentTaskId: 'observe-fish',
    animals: {
      fish: createFreshAnimalState(),
      chicken: createFreshAnimalState(),
      rabbit: createFreshAnimalState()
    },
    compareSelectedId: 'fish',
    compareSolved: false,
    classifyPlaced: 0,
    classifyVertCount: 0,
    classifyInvertCount: 0,
    classifyDone: false
  };

  function clearAutoTimer() {
    if (autoCompleteTimer) {
      api.cancelAfter(autoCompleteTimer);
      autoCompleteTimer = 0;
    }
  }

  function clearWorkspace() {
    clearAutoTimer();
    if (engine) {
      engine.destroyAll();
    }
    activeController = null;
    while (stageRoot && stageRoot.firstChild) {
      stageRoot.removeChild(stageRoot.firstChild);
    }
  }

  function buildTurntableFrames(spec) {
    var sideUri = api.asset(spec.skeletonAsset);
    var obliqueUri = api.asset(spec.obliqueAsset) || sideUri;
    return [
      { src: sideUri, angle: 0, label: '左侧视', flipX: false, scaleX: 1.00, tiltY: 0 },
      { src: obliqueUri, angle: 45, label: '左前斜视', flipX: false, scaleX: 0.98, tiltY: -2 },
      { src: obliqueUri, angle: 90, label: '前侧视角', flipX: false, scaleX: 0.92, tiltY: -3 },
      { src: obliqueUri, angle: 135, label: '右前斜视', flipX: true, scaleX: 0.98, tiltY: -2 },
      { src: sideUri, angle: 180, label: '右侧视', flipX: true, scaleX: 1.00, tiltY: 0 },
      { src: obliqueUri, angle: 225, label: '右后斜视', flipX: true, scaleX: 0.96, tiltY: 2 },
      { src: obliqueUri, angle: 270, label: '后侧视角', flipX: false, scaleX: 0.92, tiltY: 3 },
      { src: obliqueUri, angle: 315, label: '左后斜视', flipX: false, scaleX: 0.96, tiltY: 2 }
    ];
  }

  function countXrayZones(st) {
    var n = 0;
    if (st.xrayZones.head) n++;
    if (st.xrayZones.trunk) n++;
    if (st.xrayZones.tail) n++;
    return n;
  }

  function updateAnimalTaskCard(animalId) {
    var spec = SPECIMENS[animalId];
    var st = state.animals[animalId];
    if (!spec || !st) return;

    var zCount = countXrayZones(st);
    var xrayVal = st.xrayDone ? '已完成（头/躯/尾）' : ('已观察 ' + zCount + '/3 部位');
    var ttVal = st.turntableDone
      ? (st.magUsed ? '已完成（多角+放大）' : '已完成多角旋转')
      : (st.phase === 'turntable' ? '请拖动或点按钮旋转' : '待切换观察');
    var trVal = st.traceDone
      ? '已描画背部骨骼'
      : (st.phase === 'trace' ? '请沿背部骨骼描画' : '待沿背部描画');
    var segVal = st.segmentsDone
      ? ('已识别 ' + spec.vertebraSegments.length + '/' + spec.vertebraSegments.length + ' 处')
      : (st.phase === 'segments'
        ? ('已识别 ' + st.segmentsClicked + '/' + spec.vertebraSegments.length + ' 处')
        : '待点选代表性骨节');

    api.updateTaskContent(spec.taskId, {
      infoBlock: {
        title: spec.fullName + '观察进度',
        mode: 'kv',
        items: [
          { label: '透视观察', value: xrayVal, tone: st.xrayDone ? 'success' : 'blue' },
          { label: '多角与放大', value: ttVal, tone: st.turntableDone ? 'success' : (st.phase === 'turntable' ? 'blue' : 'default') },
          { label: '描画背部骨骼', value: trVal, tone: st.traceDone ? 'success' : (st.phase === 'trace' ? 'blue' : 'default') },
          { label: '点选骨节', value: segVal, tone: st.segmentsDone ? 'success' : (st.phase === 'segments' ? 'blue' : 'default') }
        ]
      }
    });
  }

  function isPhaseUnlocked(st, phaseId) {
    if (phaseId === 'xray') return true;
    if (phaseId === 'turntable') return st.xrayDone;
    if (phaseId === 'trace') return st.turntableDone;
    if (phaseId === 'segments') return st.traceDone;
    return false;
  }

  function isPhaseDone(st, phaseId) {
    if (phaseId === 'xray') return st.xrayDone;
    if (phaseId === 'turntable') return st.turntableDone;
    if (phaseId === 'trace') return st.traceDone;
    if (phaseId === 'segments') return st.segmentsDone;
    return false;
  }

  function buildZoneBottomWidget(animalId) {
    var spec = SPECIMENS[animalId];
    var st = state.animals[animalId];

    var bar = document.createElement('div');
    bar.className = 'as-zone-bar';
    bar.setAttribute('data-zone-bar', animalId);

    var title = document.createElement('span');
    title.className = 'as-zone-title';
    title.textContent = '透视部位：';
    bar.appendChild(title);

    for (var i = 0; i < spec.xrayZones.length; i++) {
      (function (zone) {
        var done = !!st.xrayZones[zone.id];
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'as-zone-btn' + (done ? ' is-done' : '');
        btn.setAttribute('data-zone-preset', zone.id);
        btn.setAttribute('aria-pressed', done ? 'true' : 'false');
        btn.innerHTML = (done ? ICON_CHECK_SM : '') + '<span>' + zone.label + '</span>';
        btn.addEventListener('click', function () {
          api.reportDirty(true);
          if (activeController && typeof activeController.getLens === 'function') {
            var lens = activeController.getLens();
            if (lens) lens.inspectZone(zone.id);
          }
        });
        bar.appendChild(btn);
      })(spec.xrayZones[i]);
    }
    return bar;
  }

  function syncAnimalFooterAndToggles(animalId) {
    var st = state.animals[animalId];
    if (st.phase === 'xray') {
      api.setTopToggles([]);
      if (st.xrayDone) {
        api.setBottomActions([
          { id: 'go-turntable', label: '进入多角旋转', kind: 'blocking' }
        ]);
      } else {
        api.setBottomWidget(buildZoneBottomWidget(animalId));
      }
    } else if (st.phase === 'turntable') {
      api.setTopToggles([
        {
          id: 'sw-magnifier',
          label: '放大镜',
          checked: st.magOn,
          onText: '已开',
          offText: '已关'
        }
      ]);
      if (st.turntableDone) {
        api.setBottomActions([
          { id: 'go-trace', label: '进入描画背部骨骼', kind: 'blocking' }
        ]);
      } else {
        api.setBottomActions([]);
      }
    } else if (st.phase === 'trace') {
      api.setTopToggles([]);
      var trActs = [
        { id: 'clear-trace', label: '重新描画', kind: 'secondary' }
      ];
      if (st.traceDone) {
        trActs.push({ id: 'go-segments', label: '进入点选骨节', kind: 'blocking' });
      }
      api.setBottomActions(trActs);
    } else {
      api.setTopToggles([]);
      api.setBottomActions([]);
    }

    if (st.segmentsDone) {
      api.setFlowButton({ visible: true, mode: 'next', disabled: false });
    } else {
      api.setFlowButton({ visible: false, mode: 'next', disabled: true });
    }
  }

  function renderAnimalStep(animalId) {
    clearWorkspace();
    var spec = SPECIMENS[animalId];
    var st = state.animals[animalId];

    // 1. 子阶段切换条（4 个触控友好胶囊 >= 44px 高）
    var phaseBar = document.createElement('div');
    phaseBar.className = 'as-phase-bar';
    phaseBar.setAttribute('role', 'tablist');
    phaseBar.setAttribute('aria-label', spec.fullName + '观察阶段');

    for (var i = 0; i < PHASE_DEFS.length; i++) {
      (function (pd) {
        var unlocked = isPhaseUnlocked(st, pd.id);
        var done = isPhaseDone(st, pd.id);
        var active = st.phase === pd.id;

        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'as-phase-btn' + (active ? ' is-active' : '') + (done ? ' is-done' : '');
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
        btn.setAttribute('data-phase-id', pd.id);
        btn.disabled = !unlocked;
        btn.innerHTML =
          '<span class="as-phase-idx">' + (done ? ICON_CHECK_SM : pd.num) + '</span>' +
          '<span>' + pd.label + '</span>';

        btn.addEventListener('click', function () {
          if (!isPhaseUnlocked(st, pd.id)) return;
          if (st.phase === pd.id) return;
          st.phase = pd.id;
          st.magOn = false;
          renderAnimalStep(animalId);
        });
        phaseBar.appendChild(btn);
      })(PHASE_DEFS[i]);
    }
    stageRoot.appendChild(phaseBar);

    // 2. 固定像素尺寸主观察框（防止侧栏 320ms 收起动画产生主体尺寸变化）
    var workEl = document.createElement('div');
    workEl.className = 'as-workspace' + (st.phase === 'turntable' ? ' is-turntable' : '');
    workEl.setAttribute('data-animal-stage', animalId);

    var hintEl = document.createElement('div');
    hintEl.className = 'as-stage-hint';
    if (st.phase === 'xray') {
      hintEl.textContent = '拖动圆形透视镜，依次观察' + spec.name + '的头部、躯干和尾部';
    } else if (st.phase === 'turntable') {
      hintEl.textContent = '拖动或点按钮多角度旋转，可用右上角放大镜细看';
    } else if (st.phase === 'trace') {
      hintEl.textContent = '沿虚线方向，描画' + spec.name + '背部中间的长骨骼';
    } else {
      hintEl.textContent = '在背部骨骼上点选 5 处代表性骨节（真实骨骼由许多小节相连）';
    }
    workEl.appendChild(hintEl);
    stageRoot.appendChild(workEl);

    // 3. 挂载对应阶段引擎组件
    if (st.phase === 'xray' || st.phase === 'turntable') {
      var viewer = engine.mountViewer(workEl, {
        equipId: spec.equipId,
        viewMode: st.phase,
        bodySrc: api.asset(spec.bodyAsset),
        skeletonSrc: api.asset(spec.skeletonAsset),
        frames: buildTurntableFrames(spec),
        zones: spec.xrayZones,
        lensRadius: st.phase === 'turntable' ? 50 : 56,
        lensZoom: 2.0,
        initialLensPos: st.phase === 'turntable' ? { x: 0.54, y: 0.46 } : { x: 0.14, y: 0.76 },
        initialLensMode: st.phase === 'xray' ? 'xray' : (st.magOn ? 'magnifier' : 'off'),
        onInspectZone: function (zoneId) {
          api.reportDirty(true);
          if (!st.xrayZones[zoneId]) {
            st.xrayZones[zoneId] = true;
            var cnt = countXrayZones(st);
            if (cnt >= 3 && !st.xrayDone) {
              st.xrayDone = true;
              api.toast({
                message: '已透视观察' + spec.name + '的完整骨骼，可进入多角旋转继续观察',
                priority: 'feedback',
                tone: 'success'
              });
              var ttTab = phaseBar.querySelector('[data-phase-id="turntable"]');
              if (ttTab) ttTab.disabled = false;
              var xrayTab = phaseBar.querySelector('[data-phase-id="xray"]');
              if (xrayTab) {
                xrayTab.classList.add('is-done');
                var idxSpan = xrayTab.querySelector('.as-phase-idx');
                if (idxSpan) idxSpan.innerHTML = ICON_CHECK_SM;
              }
            }
            updateAnimalTaskCard(animalId);
            syncAnimalFooterAndToggles(animalId);
          }
        },
        onLensMove: function () {
          api.reportDirty(true);
        },
        onAngleChange: function (deg, frameIdx, visitedCount, fromUser) {
          if (!fromUser) return;
          api.reportDirty(true);
          st.turntableAngles = Math.max(st.turntableAngles, visitedCount);
          if (st.turntableAngles >= 2 && !st.turntableDone) {
            st.turntableDone = true;
            api.toast({
              message: '已从多角度观察' + spec.fullName + '，可用右上角放大镜细看或进入描画背部骨骼',
              priority: 'feedback',
              tone: 'success'
            });
            updateAnimalTaskCard(animalId);
            syncAnimalFooterAndToggles(animalId);
            // 同步更新阶段按钮解锁态
            var traceTab = phaseBar.querySelector('[data-phase-id="trace"]');
            if (traceTab) traceTab.disabled = false;
            var ttTab = phaseBar.querySelector('[data-phase-id="turntable"]');
            if (ttTab) {
              ttTab.classList.add('is-done');
              var idxSpan = ttTab.querySelector('.as-phase-idx');
              if (idxSpan) idxSpan.innerHTML = ICON_CHECK_SM;
            }
          }
        }
      });
      activeController = viewer;

      if (st.phase === 'xray') {
        api.setGuideTarget({
          targetKey: 'guide-' + animalId + '-xray',
          type: 'drag',
          ready: !st.xrayDone,
          getFromPoint: function () {
            var r = workEl.getBoundingClientRect();
            var sr = document.getElementById('safeStage').getBoundingClientRect();
            return { x: r.left - sr.left + r.width * 0.14, y: r.top - sr.top + r.height * 0.76 };
          },
          getToPoint: function () {
            var r = workEl.getBoundingClientRect();
            var sr = document.getElementById('safeStage').getBoundingClientRect();
            return { x: r.left - sr.left + r.width * 0.50, y: r.top - sr.top + r.height * 0.48 };
          }
        });
      } else {
        api.setGuideTarget({
          targetKey: 'guide-' + animalId + '-tt',
          type: 'click',
          ready: !st.turntableDone,
          getFromPoint: function () {
            var btn = workEl.querySelector('[data-tt-action="rotate-right"]');
            if (!btn) return null;
            var r = btn.getBoundingClientRect();
            var sr = document.getElementById('safeStage').getBoundingClientRect();
            return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
          }
        });
      }
    } else if (st.phase === 'trace') {
      var tracer = engine.mountTracer(workEl, {
        equipId: spec.id + '-tracer',
        skeletonSrc: api.asset(spec.skeletonAsset),
        checkpoints: spec.spineCheckpoints,
        doneBadgeText: '背部骨骼描画完成',
        hitRadiusPx: 30,
        minCoverage: 0.75,
        onProgress: function () {
          api.reportDirty(true);
        },
        onOffPath: function () {
          api.toast({
            message: '描画偏离背部骨骼了，请沿着' + spec.name + '背部中间的虚线慢慢描画',
            priority: 'feedback',
            tone: 'danger'
          });
        },
        onComplete: function () {
          api.reportDirty(true);
          if (!st.traceDone) {
            st.traceDone = true;
            api.toast({
              message: spec.name + '背部骨骼轮廓描画完成！请进入下一步点选代表性骨节',
              priority: 'feedback',
              tone: 'success'
            });
            updateAnimalTaskCard(animalId);
            syncAnimalFooterAndToggles(animalId);
            var segTab = phaseBar.querySelector('[data-phase-id="segments"]');
            if (segTab) segTab.disabled = false;
            var trTab = phaseBar.querySelector('[data-phase-id="trace"]');
            if (trTab) {
              trTab.classList.add('is-done');
              var idxSpan = trTab.querySelector('.as-phase-idx');
              if (idxSpan) idxSpan.innerHTML = ICON_CHECK_SM;
            }
          }
        }
      });
      activeController = tracer;

      api.setGuideTarget({
        targetKey: 'guide-' + animalId + '-trace',
        type: 'drag',
        ready: !st.traceDone,
        getFromPoint: function () {
          var r = workEl.getBoundingClientRect();
          var sr = document.getElementById('safeStage').getBoundingClientRect();
          var cp0 = spec.spineCheckpoints[0];
          return { x: r.left - sr.left + r.width * cp0.x, y: r.top - sr.top + r.height * cp0.y };
        },
        getToPoint: function () {
          var r = workEl.getBoundingClientRect();
          var sr = document.getElementById('safeStage').getBoundingClientRect();
          var cpLast = spec.spineCheckpoints[spec.spineCheckpoints.length - 1];
          return { x: r.left - sr.left + r.width * cpLast.x, y: r.top - sr.top + r.height * cpLast.y };
        }
      });
    } else if (st.phase === 'segments') {
      var segCtrl = engine.mountSegmentClick(workEl, {
        equipId: spec.id + '-segments',
        skeletonSrc: api.asset(spec.skeletonAsset),
        zoomCrop: spec.zoomCrop,
        segments: spec.vertebraSegments,
        counterPrefix: '已识别 ',
        unitLabel: '处',
        onSegmentClick: function (segId, clickedCount, totalCount) {
          api.reportDirty(true);
          st.segmentsClicked = clickedCount;
          updateAnimalTaskCard(animalId);
          if (clickedCount < totalCount) {
            api.toast({
              message: '已识别第 ' + clickedCount + ' 处代表性骨节，继续点选相邻骨节',
              priority: 'hint',
              tone: 'info'
            });
          }
        },
        onComplete: function () {
          st.segmentsDone = true;
          api.completeSubstep();
          updateAnimalTaskCard(animalId);
          syncAnimalFooterAndToggles(animalId);
          var segTab = phaseBar.querySelector('[data-phase-id="segments"]');
          if (segTab) {
            segTab.classList.add('is-done');
            var idxSpan = segTab.querySelector('.as-phase-idx');
            if (idxSpan) idxSpan.innerHTML = ICON_CHECK_SM;
          }
          api.toast({
            message: '发现' + spec.name + '背部的长骨骼由许多小骨节一节一节连接而成！点击“下一步”继续',
            priority: 'feedback',
            tone: 'success'
          });
        }
      });
      activeController = segCtrl;

      api.setGuideTarget({
        targetKey: 'guide-' + animalId + '-seg',
        type: 'click',
        ready: !st.segmentsDone,
        getFromPoint: function () {
          var btn = workEl.querySelector('.tx-seg-node:not(.is-checked)');
          if (!btn) return null;
          var r = btn.getBoundingClientRect();
          var sr = document.getElementById('safeStage').getBoundingClientRect();
          return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
        }
      });
    }

    updateAnimalTaskCard(animalId);
    syncAnimalFooterAndToggles(animalId);
  }

  // 用 Canvas 2D 按 1:1 等比盒绘制标本与校准后的真实骨骼曲线（单一真源，绝不偏离骨体）
  function drawCompareCardCanvas(canvasEl, spec) {
    var W = 164;
    var H = 140;
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    canvasEl.width = Math.round(W * dpr);
    canvasEl.height = Math.round(H * dpr);
    var ctx = canvasEl.getContext('2d');
    var img = new Image();
    img.onload = function () {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      var pad = 0.05;
      var availW = W * (1 - pad * 2);
      var availH = H * (1 - pad * 2);
      var s = Math.min(availW / img.naturalWidth, availH / img.naturalHeight);
      var rw = img.naturalWidth * s;
      var rh = img.naturalHeight * s;
      var bx = (W - rw) / 2;
      var by = (H - rh) / 2;
      ctx.drawImage(img, bx, by, rw, rh);

      var cps = spec.spineCheckpoints || [];
      if (cps.length >= 2) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(bx + cps[0].x * rw, by + cps[0].y * rh);
        for (var i = 1; i < cps.length; i++) {
          ctx.lineTo(bx + cps[i].x * rw, by + cps[i].y * rh);
        }
        ctx.strokeStyle = 'rgba(12, 204, 140, 0.90)';
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
        ctx.restore();
      }
    };
    img.src = api.asset(spec.skeletonAsset);
  }

  function updateCompareTaskCard() {
    if (state.compareSolved) {
      api.updateTaskContent('compare-spines', {
        infoBlock: {
          title: '三种动物比较发现',
          mode: 'kv',
          items: [
            { label: '鱼的骨骼', value: SPECIMENS.fish.compareShort, tone: 'success' },
            { label: '鸡的骨骼', value: SPECIMENS.chicken.compareShort, tone: 'success' },
            { label: '兔的骨骼', value: SPECIMENS.rabbit.compareShort, tone: 'success' }
          ]
        }
      });
    } else {
      api.updateTaskContent('compare-spines', {
        infoBlock: {
          title: '三种动物观察状态',
          mode: 'kv',
          items: [
            { label: '鱼的骨骼', value: '已完成透视与骨骼描绘', tone: 'success' },
            { label: '鸡的骨骼', value: '已完成透视与骨骼描绘', tone: 'success' },
            { label: '兔的骨骼', value: '已完成透视与骨骼描绘', tone: 'success' }
          ]
        }
      });
    }
  }

  // 步骤 4：并列对比鱼、鸡、兔骨骼，通过 api.inquiry.renderEvidenceChoice 辨析共同特征（作答前不剧透结论词）
  function renderCompareStep() {
    clearWorkspace();
    api.setTopToggles([]);
    updateCompareTaskCard();

    var wrap = document.createElement('div');
    wrap.className = 'as-compare-wrap';
    wrap.setAttribute('data-tx-subject', 'true');

    var grid = document.createElement('div');
    grid.className = 'as-compare-grid';

    var ids = ['fish', 'chicken', 'rabbit'];
    var cardEls = {};
    var noteEls = {};

    var banner = document.createElement('div');
    banner.className = 'as-compare-banner';

    function syncCompareDisplay() {
      var s = SPECIMENS[state.compareSelectedId] || SPECIMENS.fish;
      if (state.compareSolved) {
        banner.textContent = s.fullName + '特征：' + s.compareNote + '（三者均具有由多节组成的脊柱）';
      } else {
        banner.textContent = '当前聚焦：' + s.fullName + '——请对比三种动物背部的高亮长骨骼，选出共同特征';
      }
      for (var k = 0; k < ids.length; k++) {
        var cid = ids[k];
        if (cardEls[cid]) {
          if (cid === state.compareSelectedId) cardEls[cid].classList.add('is-selected');
          else cardEls[cid].classList.remove('is-selected');
        }
        if (noteEls[cid]) {
          noteEls[cid].textContent = state.compareSolved ? SPECIMENS[cid].compareNote : '点击聚焦观察高亮骨骼';
        }
      }
    }

    for (var i = 0; i < ids.length; i++) {
      (function (id) {
        var s = SPECIMENS[id];
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'as-compare-card';
        card.setAttribute('data-compare-id', id);
        card.setAttribute('data-tx-equip', 'compare-' + id);

        var vis = document.createElement('div');
        vis.className = 'as-compare-visual';

        var cvs = document.createElement('canvas');
        cvs.className = 'as-compare-canvas';
        cvs.setAttribute('aria-label', s.fullName + '对比图');
        vis.appendChild(cvs);
        drawCompareCardCanvas(cvs, s);

        var nameEl = document.createElement('div');
        nameEl.className = 'as-compare-name';
        nameEl.textContent = s.fullName;

        var noteEl = document.createElement('div');
        noteEl.className = 'as-compare-note';
        noteEl.textContent = state.compareSolved ? s.compareNote : '点击聚焦观察高亮骨骼';

        card.appendChild(vis);
        card.appendChild(nameEl);
        card.appendChild(noteEl);

        card.addEventListener('click', function () {
          state.compareSelectedId = id;
          api.reportDirty(true);
          syncCompareDisplay();
        });

        cardEls[id] = card;
        noteEls[id] = noteEl;
        grid.appendChild(card);
      })(ids[i]);
    }

    wrap.appendChild(grid);
    wrap.appendChild(banner);
    stageRoot.appendChild(wrap);
    syncCompareDisplay();

    api.inquiry.renderEvidenceChoice({
      prompt: '共同特征：',
      options: [
        {
          id: 'opt-limbs',
          label: '都有四条腿支撑',
          correct: false,
          feedback: '鱼没有腿、鸡有两条腿、兔有四条腿，再对比它们背部的骨骼！'
        },
        {
          id: 'opt-spine',
          label: '都有分节的脊柱',
          correct: true,
          feedback: '发现准确！鱼、鸡、兔体内都有分节脊柱，属于脊椎动物！'
        },
        {
          id: 'opt-same',
          label: '骨骼形状完全一样',
          correct: false,
          feedback: '鱼、鸡、兔骨骼形态不同，再仔细看背部高亮的长骨骼！'
        }
      ],
      onResult: function (res) {
        api.reportDirty(true);
        if (res && res.passed) {
          if (!state.compareSolved) {
            api.trials.record({
              label: '骨骼观察（鱼/鸡/兔）',
              conditions: '透视+多角+描画+点选',
              result: '三者背部均有由许多脊椎骨相连组成的脊柱'
            });
          }
          state.compareSolved = true;
          updateCompareTaskCard();
          syncCompareDisplay();
          api.completeSubstep();
          api.setFlowButton({ visible: true, mode: 'next', disabled: false });
        }
      }
    });

    if (state.compareSolved) {
      api.setFlowButton({ visible: true, mode: 'next', disabled: false });
    } else {
      api.setFlowButton({ visible: false, mode: 'next', disabled: true });
    }

    api.setGuideTarget({
      targetKey: 'guide-compare-choice',
      type: 'click',
      ready: !state.compareSolved,
      getFromPoint: function () {
        var btn = document.querySelector('[data-choice-id="opt-spine"]');
        if (!btn) return null;
        var r = btn.getBoundingClientRect();
        var sr = document.getElementById('safeStage').getBoundingClientRect();
        return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
      }
    });
  }

  // 步骤 5：6 种动物分类归箱（脊椎动物 vs 无脊椎动物）
  function updateClassifyCard() {
    api.updateTaskContent('classify-animals', {
      infoBlock: {
        title: '标本归类记录',
        mode: 'kv',
        items: [
          {
            label: '归类进度',
            value: state.classifyPlaced + ' / 6 种动物',
            tone: state.classifyDone ? 'success' : 'blue'
          },
          {
            label: '脊椎动物箱',
            value: state.classifyVertCount + ' 种',
            tone: state.classifyVertCount >= 3 ? 'success' : 'default'
          },
          {
            label: '无脊椎动物箱',
            value: state.classifyInvertCount + ' 种',
            tone: state.classifyInvertCount >= 3 ? 'success' : 'default'
          }
        ]
      }
    });
  }

  function renderClassifyStep() {
    clearWorkspace();
    api.setTopToggles([]);
    api.setBottomActions([]);

    var workEl = document.createElement('div');
    workEl.className = 'as-workspace is-wide-panel';
    workEl.setAttribute('data-classify-stage', 'true');
    stageRoot.appendChild(workEl);

    var clf = engine.mountClassifier(workEl, {
      bins: [
        { id: 'vertebrate', label: '脊椎动物', subtitle: '体内有分节的脊柱' },
        { id: 'invertebrate', label: '无脊椎动物', subtitle: '体内没有脊柱' }
      ],
      items: [
        {
          id: 'fish',
          name: '鱼',
          src: api.asset('fish-body.webp'),
          binId: 'vertebrate',
          wrongFeedback: '鱼的体内有一条由多节脊椎骨组成的脊柱，应放入脊椎动物箱！'
        },
        {
          id: 'chicken',
          name: '鸡',
          src: api.asset('chicken-body.webp'),
          binId: 'vertebrate',
          wrongFeedback: '鸡的颈部和背部都有脊柱支撑身体，应放入脊椎动物箱！'
        },
        {
          id: 'rabbit',
          name: '兔',
          src: api.asset('rabbit-body.webp'),
          binId: 'vertebrate',
          wrongFeedback: '兔的背部有拱形脊柱，属于脊椎动物，请放入脊椎动物箱！'
        },
        {
          id: 'earthworm',
          name: '蚯蚓',
          src: api.asset('earthworm-specimen.webp'),
          binId: 'invertebrate',
          wrongFeedback: '蚯蚓身体柔软分节，体内没有脊柱，不属于脊椎动物！'
        },
        {
          id: 'butterfly',
          name: '蝴蝶',
          src: api.asset('butterfly-specimen.webp'),
          binId: 'invertebrate',
          wrongFeedback: '蝴蝶是昆虫，体内没有脊柱，应放入无脊椎动物箱！'
        },
        {
          id: 'snail',
          name: '蜗牛',
          src: api.asset('snail-specimen.webp'),
          binId: 'invertebrate',
          wrongFeedback: '蜗牛虽有硬壳保护，但体内没有脊柱，应放入无脊椎动物箱！'
        }
      ],
      onCorrect: function (item, bin, doneTotal, total) {
        api.reportDirty(true);
        state.classifyPlaced = doneTotal;
        if (bin.id === 'vertebrate') state.classifyVertCount++;
        else state.classifyInvertCount++;
        updateClassifyCard();
        if (doneTotal < total) {
          api.toast({
            message: '分类正确！' + item.name + '属于' + bin.label + '（已完成 ' + doneTotal + '/' + total + '）',
            priority: 'feedback',
            tone: 'success'
          });
        }
      },
      onWrong: function (item) {
        api.reportDirty(true);
        api.toast({
          message: item.wrongFeedback,
          priority: 'feedback',
          tone: 'danger'
        });
      },
      onComplete: function () {
        state.classifyDone = true;
        api.trials.record({
          label: '动物分类（6种）',
          conditions: '按体内有无脊柱归箱',
          result: '脊椎动物箱：鱼、鸡、兔；无脊椎动物箱：蚯蚓、蝴蝶、蜗牛'
        });
        api.completeSubstep();
        updateClassifyCard();
        api.setFlowButton({ visible: true, mode: 'finish', disabled: false });
        api.toast({
          message: '全部 6 种动物归类完成！正在生成实验报告单',
          priority: 'feedback',
          tone: 'success'
        });
        clearAutoTimer();
        autoCompleteTimer = api.after(function () {
          autoCompleteTimer = 0;
          api.enterCompletedState();
        }, 420);
      }
    });
    activeController = clf;
    updateClassifyCard();
    api.setFlowButton({ visible: false, mode: 'finish', disabled: true });

    api.setGuideTarget({
      targetKey: 'guide-classify-drag',
      type: 'drag',
      ready: !state.classifyDone,
      getFromPoint: function () {
        var card = workEl.querySelector('.tx-clf-card:not(.is-placed)');
        if (!card) return null;
        var r = card.getBoundingClientRect();
        var sr = document.getElementById('safeStage').getBoundingClientRect();
        return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
      },
      getToPoint: function () {
        var bin = workEl.querySelector('[data-bin-id="vertebrate"]');
        if (!bin) return null;
        var r = bin.getBoundingClientRect();
        var sr = document.getElementById('safeStage').getBoundingClientRect();
        return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
      }
    });
  }

  var stageHooks = {
    mount: function (mountEl, shellApi) {
      api = installShellCompat(shellApi);
      stageRoot = document.createElement('div');
      stageRoot.className = 'as-scene';
      mountEl.appendChild(stageRoot);
      engine = global.TX.createTurntableAnatomyEngine(stageRoot, api, {});
    },

    onViewportResize: function () {
      if (activeController && typeof activeController.syncLayout === 'function') {
        activeController.syncLayout();
      }
    },

    onStepEnter: function (ctx) {
      state.currentTaskId = ctx.taskId;
      var animalId = TASK_TO_ANIMAL[ctx.taskId];
      if (animalId) {
        renderAnimalStep(animalId);
      } else if (ctx.taskId === 'compare-spines') {
        renderCompareStep();
      } else if (ctx.taskId === 'classify-animals') {
        renderClassifyStep();
      }
    },

    onToggleChange: function (toggleId, checked) {
      var animalId = TASK_TO_ANIMAL[state.currentTaskId];
      if (toggleId === 'sw-magnifier' && animalId) {
        var st = state.animals[animalId];
        st.magOn = !!checked;
        if (st.magOn) st.magUsed = true;
        api.reportDirty(true);
        if (activeController && typeof activeController.setLensMode === 'function') {
          activeController.setLensMode(st.magOn ? 'magnifier' : 'off');
          if (st.magOn && typeof activeController.getLens === 'function') {
            var ln = activeController.getLens();
            if (ln) ln.moveTo(0.54, 0.46);
          }
        }
        updateAnimalTaskCard(animalId);
        syncAnimalFooterAndToggles(animalId);
      }
    },

    onActionClick: function (actionId) {
      var animalId = TASK_TO_ANIMAL[state.currentTaskId];
      if (!animalId) return;
      var st = state.animals[animalId];

      if (actionId === 'go-turntable' && st.xrayDone) {
        st.phase = 'turntable';
        st.magOn = false;
        renderAnimalStep(animalId);
      } else if (actionId === 'go-trace' && st.turntableDone) {
        st.phase = 'trace';
        st.magOn = false;
        renderAnimalStep(animalId);
      } else if (actionId === 'clear-trace') {
        if (activeController && typeof activeController.clear === 'function') {
          activeController.clear();
          api.toast({ message: '已清除画笔，请沿背部骨骼重新描画', priority: 'hint', tone: 'info' });
        }
      } else if (actionId === 'go-segments' && st.traceDone) {
        st.phase = 'segments';
        renderAnimalStep(animalId);
      }
    },

    onResetExperiment: function () {
      clearAutoTimer();
      state.currentTaskId = 'observe-fish';
      state.animals.fish = createFreshAnimalState();
      state.animals.chicken = createFreshAnimalState();
      state.animals.rabbit = createFreshAnimalState();
      state.compareSelectedId = 'fish';
      state.compareSolved = false;
      state.classifyPlaced = 0;
      state.classifyVertCount = 0;
      state.classifyInvertCount = 0;
      state.classifyDone = false;
      clearWorkspace();
    }
  };

  global.ExperimentShell.mount({
    meta: content.meta,
    tasks: content.tasks,
    summary: content.summary,
    stage: stageHooks
  });
})(window);
