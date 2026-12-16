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

  function renderCanvasSafe(canvasEl, drawFn) {
    if (TX.runtime && typeof TX.runtime.renderCanvas2d === 'function') {
      return TX.runtime.renderCanvas2d(canvasEl, drawFn);
    }
    var ctx = canvasEl.getContext('2d');
    if (!ctx) return false;
    drawFn(ctx);
    return true;
  }

  function loadImageCached(cache, src, onReady) {
    if (!src) return null;
    if (cache[src]) {
      var existing = cache[src];
      if (existing.complete && existing.naturalWidth > 0 && typeof onReady === 'function') {
        if (TX.runtime && typeof TX.runtime.runBoundary === 'function') {
          TX.runtime.runBoundary(function () { onReady(existing); });
        } else {
          onReady(existing);
        }
      } else if (typeof onReady === 'function') {
        existing._waiters.push(onReady);
      }
      return existing;
    }
    var waiters = typeof onReady === 'function' ? [onReady] : [];
    var flushWaiters = function (loadedImg) {
      var list = loadedImg._waiters || [];
      loadedImg._waiters = [];
      for (var i = 0; i < list.length; i++) {
        list[i](loadedImg);
      }
    };
    var img = (TX.runtime && typeof TX.runtime.loadImage === 'function')
      ? TX.runtime.loadImage(src, flushWaiters)
      : (function () {
          var raw = new Image();
          raw.onload = function () { flushWaiters(raw); };
          raw.src = src;
          return raw;
        })();
    img._waiters = waiters;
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
        var ok = renderCanvasSafe(canvasEl, function (ctx) {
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
        });
        if (!ok) return;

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
        var ok = renderCanvasSafe(canvasEl, function (ctx) {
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
        });
        if (!ok) return;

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
        var z = computeZoomRect(w, h);
        var ok = renderCanvasSafe(canvasEl, function (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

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
        });
        if (!ok) return;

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
