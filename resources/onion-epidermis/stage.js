(function (global) {
  'use strict';

  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var api = null;

  // 舞台根与图层
  var sceneEl = null;
  var benchLayer = null;
  var scopeLayer = null;
  var stepHintBar = null;

  // 任务 1–2 器材元素
  var slideWorkEl = null;
  var slideFrameEl = null;
  var slideCanvas = null;
  var slideBadgeEl = null;
  var onionEl = null;
  var onionInnerBtn = null;
  var onionOuterBtn = null;
  var waterDropperEl = null;
  var forcepsEl = null;
  var coverslipEl = null;
  var iodineDropperEl = null;
  var absorbentPaperEl = null;
  var paperStripEl = null;

  // 显微镜引擎实例
  var scopeEngine = null;

  // 动画计时器与位置基准
  var animRaf = 0;
  var currentDraggingId = null;
  var lastForcepsDropCenter = null;
  var lastViewport = null;
  var homePos = {};

  var STRUCTURES = [
    {
      id: 'cell-wall',
      label: '细胞壁',
      clue: '① 标出最外层规则边界',
      x: 0.44,
      y: 0.686,
      radius: 0.16,
      labelPos: 'bottom-right',
      hint: '请点击中央细胞最外层清晰的褐色双线边界'
    },
    {
      id: 'nucleus',
      label: '细胞核',
      clue: '② 标出深染圆球结构',
      x: 0.311,
      y: 0.361,
      radius: 0.14,
      labelPos: 'top-right',
      hint: '请点击细胞内经稀碘液染色最深的圆球状结构'
    },
    {
      id: 'vacuole',
      label: '液泡',
      clue: '③ 标出中央大片透亮区',
      x: 0.60,
      y: 0.51,
      radius: 0.18,
      labelPos: 'right',
      hint: '请点击占据细胞中央的大片浅色透亮区域'
    }
  ];

  var state = {
    taskId: 'prepare-slide',
    waterDrops: 0,
    waterOverflow: false,
    overflowCount: 0,
    wrongSideCount: 0,
    peeled: false,
    coverslipPlaced: false,
    coverslipProgress: 0,
    iodineDropped: false,
    stained: false,
    stainProgress: 0,
    lowCentered: false,
    highFocused: false,
    allMarked: false,
    obsRecorded: false,
    task1Recorded: false,
    task2Recorded: false,
    task3Recorded: false,
    lastFault: null
  };

  function setVisible(el, vis) {
    if (!el) return;
    if (vis) el.classList.remove('is-hidden');
    else el.classList.add('is-hidden');
  }

  function stopAnim() {
    if (animRaf) {
      global.TX.clock.cancelAnimationFrame(animRaf);
      animRaf = 0;
    }
  }

  function runAnim(durationMs, onFrame, onDone) {
    stopAnim();
    if (api.isReducedMotion() || durationMs <= 0) {
      onFrame(1);
      if (typeof onDone === 'function') onDone();
      return;
    }
    var start = api.now();
    function tick(now) {
      var t = (now - start) / durationMs;
      if (t >= 1) {
        animRaf = 0;
        onFrame(1);
        if (typeof onDone === 'function') onDone();
        return;
      }
      var eased = 1 - Math.pow(1 - t, 3);
      onFrame(eased);
      animRaf = global.TX.clock.requestAnimationFrame(tick);
    }
    animRaf = global.TX.clock.requestAnimationFrame(tick);
  }

  function setPos(el, x, y) {
    if (!el) return;
    el.style.left = Math.round(x) + 'px';
    el.style.top = Math.round(y) + 'px';
  }

  function returnPropHome(id) {
    var map = {
      'dropper-water': waterDropperEl,
      'forceps': forcepsEl,
      'coverslip': coverslipEl,
      'dropper-iodine': iodineDropperEl,
      'absorbent-paper': absorbentPaperEl
    };
    var el = map[id];
    var pos = homePos[id];
    if (el && pos) {
      el.style.transform = '';
      setPos(el, pos.x, pos.y);
    }
  }

  // === 绘制载玻片上的水滴 / 溢水 / 内表皮 / 45° 盖玻片 / 碘液扩散动态层 ===
  function renderSlideCanvas() {
    if (!slideCanvas) return;
    var ctx = slideCanvas.getContext('2d');
    if (!ctx) return;

    var w = 256;
    var h = 96;
    var dpr = Math.min(2, global.devicePixelRatio || 1);
    if (slideCanvas.width !== Math.round(w * dpr)) {
      slideCanvas.width = Math.round(w * dpr);
      slideCanvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var cx = 128;
    var cy = 48;

    // 1. 清水液滴 / 溢水状态
    if (state.waterDrops > 0) {
      if (state.waterOverflow) {
        // 滴水过多：向玻片边缘蔓延的大片溢水环
        var ovGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, 56);
        ovGrad.addColorStop(0, 'rgba(130, 206, 250, 0.56)');
        ovGrad.addColorStop(0.65, 'rgba(92, 186, 245, 0.38)');
        ovGrad.addColorStop(1, 'rgba(72, 168, 240, 0.12)');
        ctx.fillStyle = ovGrad;
        ctx.beginPath();
        ctx.ellipse(cx, cy + 2, 58, 34, 0.04, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(252, 81, 85, 0.52)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        var rx = state.waterDrops === 1 ? 20 : 28;
        var ry = state.waterDrops === 1 ? 12 : 17;
        var wGrad = ctx.createRadialGradient(cx - 5, cy - 3, 2, cx, cy, rx);
        wGrad.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
        wGrad.addColorStop(0.45, 'rgba(154, 216, 252, 0.52)');
        wGrad.addColorStop(1, 'rgba(84, 178, 242, 0.42)');
        ctx.fillStyle = wGrad;
        ctx.beginPath();
        ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(60, 148, 255, 0.55)';
        ctx.lineWidth = 1.1;
        ctx.stroke();

        // 水滴高光点
        ctx.fillStyle = 'rgba(255, 255, 255, 0.88)';
        ctx.beginPath();
        ctx.ellipse(cx - rx * 0.32, cy - ry * 0.28, 4.5, 2.2, -0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. 展平于水滴中的洋葱内表皮薄膜
    if (state.peeled) {
      var stainAlpha = state.stainProgress;
      var baseR = Math.round(248 - stainAlpha * 18);
      var baseG = Math.round(248 - stainAlpha * 44);
      var baseB = Math.round(240 - stainAlpha * 112);
      ctx.save();
      ctx.fillStyle = 'rgba(' + baseR + ',' + baseG + ',' + baseB + ',' + (0.58 + stainAlpha * 0.24) + ')';
      ctx.strokeStyle = stainAlpha > 0.2 ? 'rgba(176, 114, 26, 0.65)' : 'rgba(148, 174, 198, 0.72)';
      ctx.lineWidth = 1;
      ctx.fillRect(cx - 17, cy - 11, 34, 22);
      ctx.strokeRect(cx - 17, cy - 11, 34, 22);

      // 细腻植物表皮纹理线
      ctx.strokeStyle = stainAlpha > 0.2 ? 'rgba(164, 102, 22, 0.34)' : 'rgba(140, 165, 190, 0.32)';
      ctx.lineWidth = 0.7;
      for (var row = -6; row <= 6; row += 6) {
        ctx.beginPath();
        ctx.moveTo(cx - 16, cy + row);
        ctx.lineTo(cx + 16, cy + row);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3. 盖玻片（支持 45° 角缓放过渡 + 平铺玻璃反光）
    if (state.coverslipPlaced || state.coverslipProgress > 0) {
      var p = state.coverslipPlaced ? 1 : state.coverslipProgress;
      var lift = (1 - p) * 26;
      var tilt = (1 - p) * 0.45;
      ctx.save();
      ctx.translate(cx - 32, cy);
      ctx.rotate(-tilt);
      var csW = 64;
      var csH = 44;
      var csY = -csH / 2 - lift * 0.4;

      var gGrad = ctx.createLinearGradient(0, csY, csW, csY + csH);
      gGrad.addColorStop(0, 'rgba(218, 242, 255, 0.48)');
      gGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0.26)');
      gGrad.addColorStop(1, 'rgba(178, 228, 248, 0.46)');
      ctx.fillStyle = gGrad;
      ctx.fillRect(0, csY, csW, csH);
      ctx.strokeStyle = 'rgba(66, 158, 198, 0.85)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(0, csY, csW, csH);

      // 斜向玻璃反光条
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, csY + 5);
      ctx.lineTo(28, csY + csH - 5);
      ctx.stroke();
      ctx.restore();
    }

    // 4. 稀碘液左侧滴加 + 吸水纸对侧吸引扩散波
    if (state.iodineDropped) {
      var leftEdgeX = cx - 35;
      var ioGrad = ctx.createRadialGradient(leftEdgeX, cy, 2, leftEdgeX, cy, 13);
      ioGrad.addColorStop(0, 'rgba(154, 78, 6, 0.90)');
      ioGrad.addColorStop(0.7, 'rgba(196, 114, 18, 0.74)');
      ioGrad.addColorStop(1, 'rgba(218, 148, 38, 0.24)');
      ctx.fillStyle = ioGrad;
      ctx.beginPath();
      ctx.ellipse(leftEdgeX, cy, 10, 14, 0, 0, Math.PI * 2);
      ctx.fill();

      if (state.stainProgress > 0) {
        var sweepW = 64 * state.stainProgress;
        var stGrad = ctx.createLinearGradient(cx - 32, cy, cx - 32 + sweepW, cy);
        stGrad.addColorStop(0, 'rgba(196, 122, 24, 0.48)');
        stGrad.addColorStop(0.75, 'rgba(224, 168, 56, 0.34)');
        stGrad.addColorStop(1, 'rgba(235, 192, 92, 0.14)');
        ctx.fillStyle = stGrad;
        ctx.fillRect(cx - 32, cy - 21, sweepW, 42);
      }
    }

    ctx.restore();

    // 溢水外显徽标与边框态
    if (slideFrameEl) {
      if (state.waterOverflow) {
        slideFrameEl.classList.add('is-overflow-warn');
        slideFrameEl.setAttribute('data-water-overflow', 'true');
      } else {
        slideFrameEl.classList.remove('is-overflow-warn');
        slideFrameEl.setAttribute('data-water-overflow', 'false');
      }
    }
    if (slideBadgeEl) {
      if (state.waterOverflow) {
        slideBadgeEl.textContent = '玻片溢水（滴水过多）';
        slideBadgeEl.classList.remove('is-hidden');
      } else {
        slideBadgeEl.classList.add('is-hidden');
      }
    }
  }

  // === 任务 1–2 流式居中排布（固定像素尺寸，320ms 侧栏收起零跳位/零缩放） ===
  function layoutBench(vp) {
    if (!vp || !vp.safeRect) return;
    lastViewport = vp;
    var w = vp.safeRect.width || 660;
    var h = vp.safeRect.height || 380;
    var cx = Math.round(w / 2);
    // 兼顾底部按钮与 Toast 同时展开时的安全区净高，确保载玻片标签完整露出不裁切
    var topMin = 38;
    var maxSlideTop = Math.max(topMin + 132, h - 140);
    var cy = Math.round(h / 2) + 4;

    if (state.taskId === 'prepare-slide') {
      var slideTop = Math.min(cy - 10, maxSlideTop);
      var dropperTop = Math.max(topMin, slideTop - 134);
      var forcepsTop = Math.max(topMin + 10, slideTop - 122);
      var onionTop = Math.min(Math.max(topMin + 24, slideTop - 52), Math.max(topMin + 12, h - 166));

      homePos['onion'] = { x: cx - 292, y: onionTop };
      homePos['slide'] = { x: cx - 86, y: slideTop };
      homePos['dropper-water'] = { x: cx - 46, y: dropperTop };
      homePos['forceps'] = { x: cx + 92, y: forcepsTop };

      setPos(onionEl, homePos['onion'].x, homePos['onion'].y);
      setPos(slideWorkEl, homePos['slide'].x, homePos['slide'].y);
      if (currentDraggingId !== 'dropper-water') {
        setPos(waterDropperEl, homePos['dropper-water'].x, homePos['dropper-water'].y);
      }
      if (currentDraggingId !== 'forceps') {
        setPos(forcepsEl, homePos['forceps'].x, homePos['forceps'].y);
      }
    } else if (state.taskId === 'cover-stain') {
      var slideTop2 = Math.min(cy, maxSlideTop);
      var coverTop2 = Math.max(topMin, slideTop2 - 134);
      var sideTop2 = Math.max(topMin + 20, slideTop2 - 78);

      homePos['slide'] = { x: cx - 136, y: slideTop2 };
      homePos['dropper-iodine'] = { x: cx - 284, y: sideTop2 };
      homePos['coverslip'] = { x: cx - 54, y: coverTop2 };
      homePos['absorbent-paper'] = { x: cx + 166, y: sideTop2 + 8 };

      setPos(slideWorkEl, homePos['slide'].x, homePos['slide'].y);
      if (currentDraggingId !== 'dropper-iodine') {
        setPos(iodineDropperEl, homePos['dropper-iodine'].x, homePos['dropper-iodine'].y);
      }
      if (currentDraggingId !== 'coverslip') {
        setPos(coverslipEl, homePos['coverslip'].x, homePos['coverslip'].y);
      }
      if (currentDraggingId !== 'absorbent-paper') {
        setPos(absorbentPaperEl, homePos['absorbent-paper'].x, homePos['absorbent-paper'].y);
      }
    }
  }

  // === 任务 1 业务逻辑（滴清水 + 溢水试错 + 内外侧取材试错） ===
  function syncTask1Panel() {
    var waterText = state.waterDrops === 0
      ? '待滴加（建议 1 滴）'
      : (state.waterOverflow
        ? ('已滴 ' + state.waterDrops + ' 滴（溢水，请吸干多余水分）')
        : ('已滴 ' + state.waterDrops + ' 滴（' + (state.waterDrops === 1 ? '适量' : '偏多') + '）'));
    var waterTone = state.waterDrops === 0 ? 'blue' : (state.waterOverflow ? 'danger' : 'success');

    var peelText = state.peeled ? '已从内侧撕取并展平' : '待撕取（鳞片叶内侧）';
    var peelTone = state.peeled ? 'success' : 'default';

    api.updateTaskContent('prepare-slide', {
      infoBlock: {
        title: '制片规范核查',
        mode: 'kv',
        items: [
          { label: '滴加清水', value: waterText, tone: waterTone },
          { label: '取材部位', value: peelText, tone: peelTone }
        ]
      }
    });

    if (state.waterOverflow) {
      api.setBottomActions([
        { id: 'btn-blot-water', label: '用吸水纸吸去多余水分', kind: 'blocking' }
      ]);
      api.setFlowButton({ visible: false });
      stepHintBar.textContent = '滴水过多导致溢水，请先点击下方按钮吸去多余水分';
    } else {
      api.setBottomActions([]);
      if (state.waterDrops === 0) {
        stepHintBar.textContent = '拖动清水滴瓶至载玻片中央滴加 1 滴清水';
      } else if (!state.peeled) {
        stepHintBar.textContent = '用镊子点击或拖向洋葱鳞片叶“内侧”撕取内表皮';
      } else {
        stepHintBar.textContent = '清水滴加与内表皮取材已完成，可进入下一步盖片染色';
      }
      if (state.waterDrops >= 1 && state.peeled) {
        if (!state.task1Recorded) {
          state.task1Recorded = true;
          api.trials.record({
            label: '滴液取材',
            conditions: '清水 ' + state.waterDrops + ' 滴 · 鳞片叶内侧',
            result: '薄层内表皮已展平于水滴中'
          });
        }
        api.setFlowButton({ visible: true, mode: 'next', disabled: false });
      } else {
        api.setFlowButton({ visible: false });
      }
    }
    layoutBench(api.getViewport());
  }

  function handleDropWater() {
    api.reportDirty(true);
    state.waterDrops++;
    if (state.waterDrops === 1) {
      state.waterOverflow = false;
      // 暂不提前勾选子步 1，允许学生继续试错滴水溢水；吸干多余水分或正式取材展平时再确认完成
      api.toast({ message: '已在载玻片中央滴加 1 滴清水，请从鳞片叶内侧撕取内表皮', priority: 'feedback', tone: 'success' });
    } else if (state.waterDrops === 2) {
      state.waterOverflow = false;
      api.toast({ message: '1 滴清水已足够，继续滴水会导致盖片后边缘溢水', priority: 'feedback', tone: 'warning' });
    } else {
      state.waterOverflow = true;
      state.overflowCount++;
      state.lastFault = 'water-overflow';
      api.toast({ message: '滴水过多导致玻片边缘溢水，请点击下方用吸水纸吸去多余水分', priority: 'feedback', tone: 'danger' });
    }
    returnPropHome('dropper-water');
    renderSlideCanvas();
    syncTask1Panel();
    syncTask1Guide();
  }

  function handleBlotExcessWater() {
    if (!state.waterOverflow) return;
    state.waterDrops = 1;
    state.waterOverflow = false;
    api.completeSubstep('drop-water');
    api.toast({ message: '已用吸水纸吸去多余水分，保留中央 1 滴适量清水', priority: 'feedback', tone: 'success' });
    renderSlideCanvas();
    syncTask1Panel();
    syncTask1Guide();
  }

  function handlePeelSide(side) {
    api.reportDirty(true);
    if (side === 'outer') {
      state.wrongSideCount++;
      state.lastFault = 'wrong-epidermis-side';
      api.toast({ message: '取材部位有误：外侧表皮较厚且含紫色色素，请从鳞片叶内侧撕取', priority: 'feedback', tone: 'danger' });
      returnPropHome('forceps');
      return;
    }
    if (state.waterDrops === 0) {
      state.lastFault = 'peel-before-water';
      api.toast({ message: '请先在载玻片中央滴加 1 滴清水，再撕取洋葱内表皮', priority: 'feedback', tone: 'danger' });
      returnPropHome('forceps');
      return;
    }
    if (state.waterOverflow) {
      api.toast({ message: '载玻片水量过多已溢水，请先用吸水纸吸去多余水分', priority: 'feedback', tone: 'warning' });
      returnPropHome('forceps');
      return;
    }
    if (state.peeled) {
      api.toast({ message: '已取好内表皮并展平于水滴中，可点击右下角进入下一步', priority: 'hint', tone: 'info' });
      returnPropHome('forceps');
      return;
    }
    state.peeled = true;
    onionInnerBtn.classList.add('is-peeled');
    onionInnerBtn.textContent = '内侧 ✓';
    forcepsEl.classList.add('is-done-prop');
    returnPropHome('forceps');
    api.completeSubstep('drop-water');
    api.completeSubstep('peel-inner');
    api.toast({ message: '取材规范：已从内侧撕取薄层内表皮并展平于水滴中', priority: 'feedback', tone: 'success' });
    renderSlideCanvas();
    syncTask1Panel();
    syncTask1Guide();
  }

  function syncTask1Guide() {
    if (state.taskId !== 'prepare-slide') return;
    if (state.waterDrops === 0) {
      api.setGuideTarget({
        targetKey: 'task1-drop-water',
        type: 'drag',
        ready: true,
        getFromPoint: function () {
          var r = waterDropperEl.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        },
        getToPoint: function () {
          var r = slideFrameEl.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      });
    } else if (!state.peeled && !state.waterOverflow) {
      api.setGuideTarget({
        targetKey: 'task1-peel-inner',
        type: 'click',
        ready: true,
        getFromPoint: function () {
          var r = onionInnerBtn.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        }
      });
    } else {
      api.setGuideTarget(null);
    }
  }

  // === 任务 2 业务逻辑（45° 角盖片 + 棕色滴瓶碘液一侧滴加 + 对侧吸水纸吸引） ===
  function syncTask2Panel() {
    var csText = state.coverslipPlaced ? '已以 45° 角缓放盖好（无气泡）' : '待 45° 角缓缓盖片';
    var csTone = state.coverslipPlaced ? 'success' : 'blue';

    var stText = !state.iodineDropped
      ? '待一侧滴稀碘液、对侧吸引'
      : (state.stained ? '一侧滴液对侧吸引，染色均匀' : '左侧已滴稀碘液，待右侧吸水纸吸引');
    var stTone = state.stained ? 'success' : (state.iodineDropped ? 'blue' : 'default');

    api.updateTaskContent('cover-stain', {
      infoBlock: {
        title: '盖片与染色状态',
        mode: 'kv',
        items: [
          { label: '盖片角度', value: csText, tone: csTone },
          { label: '碘液染色', value: stText, tone: stTone }
        ]
      }
    });

    if (!state.coverslipPlaced) {
      stepHintBar.textContent = '拖盖玻片至载玻片水滴边缘，以 45° 角缓缓放下避免产生气泡';
    } else if (!state.iodineDropped) {
      stepHintBar.textContent = '拖左侧棕色稀碘液滴瓶至盖玻片一侧边缘滴加稀碘液';
    } else if (!state.stained) {
      stepHintBar.textContent = '拖右侧吸水纸至盖玻片另一侧吸引，使碘液浸润全部标本';
    } else {
      stepHintBar.textContent = '临时装片制作与染色完成，请点击右下角进入显微镜观察';
    }

    if (state.coverslipPlaced && state.stained) {
      if (!state.task2Recorded) {
        state.task2Recorded = true;
        api.trials.record({
          label: '盖片染色',
          conditions: '45° 盖片 · 棕色瓶稀碘液对侧吸引',
          result: '无气泡，细胞着浅黄褐色'
        });
      }
      api.setFlowButton({ visible: true, mode: 'next', disabled: false });
    } else {
      api.setFlowButton({ visible: false });
    }
  }

  function handlePlaceCoverslip() {
    api.reportDirty(true);
    if (state.coverslipPlaced) {
      returnPropHome('coverslip');
      return;
    }
    coverslipEl.classList.add('is-done-prop');
    returnPropHome('coverslip');
    runAnim(320, function (p) {
      state.coverslipProgress = p;
      renderSlideCanvas();
    }, function () {
      state.coverslipPlaced = true;
      state.coverslipProgress = 1;
      api.completeSubstep('place-coverslip');
      api.toast({ message: '盖片规范：45° 角一侧先触水滴缓放，有效避免了气泡产生', priority: 'feedback', tone: 'success' });
      renderSlideCanvas();
      syncTask2Panel();
      syncTask2Guide();
    });
  }

  function handleDropIodine() {
    api.reportDirty(true);
    if (!state.coverslipPlaced) {
      state.lastFault = 'iodine-before-coverslip';
      api.toast({ message: '请先以 45° 角盖好盖玻片，再在盖玻片一侧滴加稀碘液', priority: 'feedback', tone: 'danger' });
      returnPropHome('dropper-iodine');
      return;
    }
    if (state.iodineDropped) {
      api.toast({ message: '已在盖玻片一侧滴加稀碘液，请用对侧吸水纸吸引染色', priority: 'hint', tone: 'info' });
      returnPropHome('dropper-iodine');
      return;
    }
    state.iodineDropped = true;
    iodineDropperEl.classList.add('is-done-prop');
    returnPropHome('dropper-iodine');
    api.toast({ message: '已在盖玻片左侧滴加稀碘液，请拖吸水纸至右侧对边吸引', priority: 'feedback', tone: 'success' });
    renderSlideCanvas();
    syncTask2Panel();
    syncTask2Guide();
  }

  function handleAbsorbStain() {
    api.reportDirty(true);
    if (!state.coverslipPlaced) {
      state.lastFault = 'paper-before-coverslip';
      api.toast({ message: '请先盖好盖玻片并滴加稀碘液，再用吸水纸对侧吸引', priority: 'feedback', tone: 'danger' });
      returnPropHome('absorbent-paper');
      return;
    }
    if (!state.iodineDropped) {
      state.lastFault = 'paper-before-iodine';
      api.toast({ message: '请先拖棕色滴瓶在盖玻片一侧滴加稀碘液，再在对侧用吸水纸吸引', priority: 'feedback', tone: 'danger' });
      returnPropHome('absorbent-paper');
      return;
    }
    if (state.stained) {
      returnPropHome('absorbent-paper');
      return;
    }
    returnPropHome('absorbent-paper');
    runAnim(360, function (p) {
      state.stainProgress = p;
      renderSlideCanvas();
    }, function () {
      state.stained = true;
      state.stainProgress = 1;
      absorbentPaperEl.classList.add('is-done-prop');
      if (paperStripEl) paperStripEl.classList.add('is-stained');
      api.completeSubstep('stain-iodine');
      api.toast({ message: '染色完成：稀碘液经吸水纸吸引均匀浸润洋葱内表皮', priority: 'feedback', tone: 'success' });
      renderSlideCanvas();
      syncTask2Panel();
      syncTask2Guide();
    });
  }

  function syncTask2Guide() {
    if (state.taskId !== 'cover-stain') return;
    var src = !state.coverslipPlaced
      ? coverslipEl
      : (!state.iodineDropped ? iodineDropperEl : (!state.stained ? absorbentPaperEl : null));
    var key = !state.coverslipPlaced
      ? 'task2-coverslip'
      : (!state.iodineDropped ? 'task2-iodine' : 'task2-paper');
    if (!src) {
      api.setGuideTarget(null);
      return;
    }
    api.setGuideTarget({
      targetKey: key,
      type: 'drag',
      ready: true,
      getFromPoint: function () {
        var r = src.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      getToPoint: function () {
        var r = slideFrameEl.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
    });
  }

  // === 任务 3–4：复用 engine-microscope.js 物理光学显微镜引擎 ===
  function ensureMicroscopeEngine() {
    if (scopeEngine) return scopeEngine;
    scopeEngine = global.TX.createMicroscopeEngine(scopeLayer, api, {
      eyepieceMag: 10,
      microscopeImage: api.asset('microscope.webp'),
      lowFovImage: api.asset('onion-fov-low.webp'),
      highFovImage: api.asset('onion-fov-high.webp'),
      fovBgColor: '#F3E3B8',
      initialTargetOffset: { x: 68, y: -42 },
      highMagRadius: 32,
      slideStep: 16,
      initialFocus: 26,
      optimalFocusLow: 56,
      optimalFocusHigh: 62,
      crushThreshold: 66,
      coarseStep: 10,
      fineStep: 2,
      structures: STRUCTURES,
      onStateChange: handleMicroscopeStateChange,
      onAllMarked: handleAllStructuresMarked
    });
    return scopeEngine;
  }

  function describeTargetPosition(opt) {
    if (opt.objective === 'high') {
      return opt.targetInView ? '已位于高倍视野内' : '已移出高倍视野';
    }
    if (opt.targetCentered) {
      return '已位于视野中央';
    }
    var h = opt.targetX > 14 ? '右' : (opt.targetX < -14 ? '左' : '');
    var v = opt.targetY < -14 ? '上' : (opt.targetY > 14 ? '下' : '');
    if (h && v) return '偏' + h + v + '方（未居中）';
    if (h) return '偏视野' + h + '侧（未居中）';
    if (v) return '偏视野' + v + '方（未居中）';
    return '偏离中央（未居中）';
  }

  function handleMicroscopeStateChange(opt) {
    if (!opt) return;
    if (state.taskId === 'low-to-high') {
      api.reportDirty(true);
      var objVal = opt.objective === 'high'
        ? ('40× 高倍镜（' + opt.totalMag + '×）')
        : ('10× 低倍镜（' + opt.totalMag + '×）');
      var posVal = describeTargetPosition(opt);
      var posTone = (opt.objective === 'low' && opt.targetCentered) || (opt.objective === 'high' && opt.targetInView)
        ? 'success'
        : 'warning';
      var focusVal = opt.slideCrushed
        ? '玻片已压碎，请先复位'
        : (opt.isSharp ? '成像清晰' : '待调节准焦螺旋');
      var focusTone = opt.slideCrushed ? 'danger' : (opt.isSharp ? 'success' : 'default');

      api.updateTaskContent('low-to-high', {
        infoBlock: {
          title: '光学视野监测',
          mode: 'kv',
          items: [
            { label: '当前物镜', value: objVal, tone: 'blue' },
            { label: '目标位置', value: posVal, tone: posTone },
            { label: '成像清晰度', value: focusVal, tone: focusTone }
          ]
        }
      });

      if (!state.lowCentered && opt.objective === 'low' && opt.isSharp && opt.targetCentered) {
        state.lowCentered = true;
        api.completeSubstep('low-center');
        api.toast({ message: '低倍镜下目标已清晰居中，请转动转换器切换 40× 高倍物镜', priority: 'feedback', tone: 'success' });
      }

      if (state.lowCentered && !state.highFocused && opt.objective === 'high' && opt.targetInView && opt.isSharp && !opt.slideCrushed) {
        state.highFocused = true;
        api.completeSubstep('high-focus');
        if (!state.task3Recorded) {
          state.task3Recorded = true;
          api.trials.record({
            label: '低倍换高倍',
            conditions: '100× 倒像居中 → 转换器换 400× 细调',
            result: '高倍目标居中，成像清晰'
          });
        }
        api.toast({ message: '高倍镜调焦清晰！点击右下角“下一步”开展自主结构标注', priority: 'feedback', tone: 'success' });
        api.setFlowButton({ visible: true, mode: 'next', disabled: false });
      }
    } else if (state.taskId === 'identify-cells') {
      syncTask4MarkingUi(opt);
    }
  }

  function findStructureById(id) {
    for (var i = 0; i < STRUCTURES.length; i++) {
      if (STRUCTURES[i].id === id) return STRUCTURES[i];
    }
    return null;
  }

  function syncTask4MarkingUi(opt) {
    if (state.taskId !== 'identify-cells') return;
    var marked = opt ? opt.markedIds : [];
    var activeId = opt ? opt.activeStructureId : null;
    var activeStruct = findStructureById(activeId);

    var promptVal = state.allMarked
      ? '全部 3 处结构已识别完成'
      : (activeStruct ? activeStruct.clue : '请在清晰视野中点击标注');

    api.updateTaskContent('identify-cells', {
      infoBlock: {
        title: '自主标注进度',
        mode: 'kv',
        items: [
          { label: '待标结构', value: promptVal, tone: state.allMarked ? 'success' : 'blue' },
          { label: '已标数量', value: marked.length + ' / ' + STRUCTURES.length + ' 处', tone: state.allMarked ? 'success' : 'default' }
        ]
      }
    });

    if (state.allMarked) {
      if (!state.obsRecorded) {
        api.setBottomActions([
          { id: 'btn-save-observation', label: '记录观察结果', kind: 'blocking' }
        ]);
        api.setFlowButton({ visible: false });
      } else {
        api.setBottomActions([]);
        api.setFlowButton({ visible: true, mode: 'finish', disabled: false });
      }
      return;
    }

    // 底部防剧透线索选择条：未标中前仅显示观察线索，标中后才揭示结构名称
    var box = document.createElement('div');
    box.className = 'oe-mark-widget';
    for (var i = 0; i < STRUCTURES.length; i++) {
      (function (st) {
        var isDone = marked.indexOf(st.id) !== -1;
        var isActive = !isDone && st.id === activeId;
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'oe-mark-pill' + (isDone ? ' is-done' : (isActive ? ' is-active' : ''));
        btn.setAttribute('data-mark-select', st.id);
        btn.textContent = isDone ? ('✓ ' + st.label) : st.clue;
        btn.addEventListener('click', function () {
          if (isDone || !scopeEngine) return;
          scopeEngine.selectMarkStructure(st.id);
        });
        box.appendChild(btn);
      })(STRUCTURES[i]);
    }
    api.setBottomWidget(box);
  }

  function handleAllStructuresMarked() {
    if (state.allMarked) return;
    state.allMarked = true;
    api.completeSubstep('mark-structures');
    api.toast({ message: '自主标注全部准确！请点击“记录观察结果”汇入实验报告单', priority: 'feedback', tone: 'success' });
    syncTask4MarkingUi(scopeEngine ? scopeEngine.getOpticalState() : null);
  }

  // === 配置拖拽目标（动态匹配当前任务可用器材） ===
  function setupActiveDropTargetForTask(taskId) {
    if (taskId === 'prepare-slide') {
      api.setActiveDropTarget({
        id: 'task1-bench-target',
        acceptDragIds: ['dropper-water', 'forceps'],
        bleedPx: 10,
        getVisibleRect: function () {
          if (currentDraggingId === 'forceps') {
            return onionEl.getBoundingClientRect();
          }
          return slideFrameEl.getBoundingClientRect();
        },
        getSnapPose: function (dragId) {
          if (dragId === 'forceps' && forcepsEl) {
            var fr = forcepsEl.getBoundingClientRect();
            lastForcepsDropCenter = {
              x: fr.left + fr.width / 2,
              y: fr.top + fr.height / 2
            };
          }
          var p = homePos[dragId] || { x: 100, y: 80 };
          return { x: p.x, y: p.y };
        }
      });
    } else if (taskId === 'cover-stain') {
      api.setActiveDropTarget({
        id: 'task2-slide-target',
        acceptDragIds: ['coverslip', 'dropper-iodine', 'absorbent-paper'],
        bleedPx: 10,
        getVisibleRect: function () {
          return slideFrameEl.getBoundingClientRect();
        },
        getSnapPose: function (dragId) {
          if (dragId === 'forceps' && forcepsEl) {
            var fr = forcepsEl.getBoundingClientRect();
            lastForcepsDropCenter = {
              x: fr.left + fr.width / 2,
              y: fr.top + fr.height / 2
            };
          }
          var p = homePos[dragId] || { x: 100, y: 80 };
          return { x: p.x, y: p.y };
        }
      });
    } else {
      api.setActiveDropTarget(null);
    }
  }

  // === 构建舞台 DOM ===
  function buildDom(stageEl) {
    sceneEl = document.createElement('div');
    sceneEl.className = 'oe-scene';

    // 图层 A：任务 1–2 制片与染色台面
    benchLayer = document.createElement('div');
    benchLayer.className = 'oe-layer';
    benchLayer.id = 'oeBenchLayer';

    stepHintBar = document.createElement('div');
    stepHintBar.className = 'oe-step-hint-bar';
    stepHintBar.id = 'oeStepHintBar';
    benchLayer.appendChild(stepHintBar);

    // 1. 载玻片中心工作区
    slideWorkEl = document.createElement('div');
    slideWorkEl.className = 'oe-equip oe-slide-workspace';
    slideWorkEl.id = 'oeSlideWorkspace';
    slideWorkEl.setAttribute('data-tx-subject', 'slide-workspace');
    slideWorkEl.setAttribute('data-tx-equip', 'slide-glass');

    slideFrameEl = document.createElement('div');
    slideFrameEl.className = 'oe-slide-frame';
    slideFrameEl.id = 'oeSlideFrame';

    var slideImg = document.createElement('img');
    slideImg.className = 'oe-slide-img';
    slideImg.src = api.asset('slide-glass.webp');
    slideImg.alt = '光学玻璃载玻片';
    slideImg.draggable = false;

    slideCanvas = document.createElement('canvas');
    slideCanvas.className = 'oe-slide-canvas';
    slideCanvas.id = 'oeSlideCanvas';

    slideBadgeEl = document.createElement('div');
    slideBadgeEl.className = 'oe-slide-badge is-hidden';
    slideBadgeEl.id = 'oeSlideBadge';

    slideFrameEl.appendChild(slideImg);
    slideFrameEl.appendChild(slideCanvas);
    slideFrameEl.appendChild(slideBadgeEl);

    var slideTag = document.createElement('span');
    slideTag.className = 'oe-prop-tag';
    slideTag.textContent = '载玻片';
    slideWorkEl.appendChild(slideFrameEl);
    slideWorkEl.appendChild(slideTag);
    benchLayer.appendChild(slideWorkEl);

    // 2. 洋葱鳞片叶（内侧凹面 vs 外侧凸面双热区）
    onionEl = document.createElement('div');
    onionEl.className = 'oe-equip oe-onion-scale';
    onionEl.id = 'oeOnionScale';
    onionEl.setAttribute('data-tx-equip', 'onion-scale');

    var onionFrame = document.createElement('div');
    onionFrame.className = 'oe-onion-frame';

    var onionImg = document.createElement('img');
    onionImg.className = 'oe-onion-img';
    onionImg.src = api.asset('onion-scale.webp');
    onionImg.alt = '洋葱鳞片叶';
    onionImg.draggable = false;

    onionInnerBtn = document.createElement('button');
    onionInnerBtn.type = 'button';
    onionInnerBtn.className = 'oe-onion-zone is-inner';
    onionInnerBtn.id = 'oeOnionInnerZone';
    onionInnerBtn.setAttribute('data-onion-side', 'inner');
    onionInnerBtn.textContent = '内侧';
    onionInnerBtn.addEventListener('click', function () {
      handlePeelSide('inner');
    });

    onionOuterBtn = document.createElement('button');
    onionOuterBtn.type = 'button';
    onionOuterBtn.className = 'oe-onion-zone is-outer';
    onionOuterBtn.id = 'oeOnionOuterZone';
    onionOuterBtn.setAttribute('data-onion-side', 'outer');
    onionOuterBtn.textContent = '外侧';
    onionOuterBtn.addEventListener('click', function () {
      handlePeelSide('outer');
    });

    onionFrame.appendChild(onionImg);
    onionFrame.appendChild(onionInnerBtn);
    onionFrame.appendChild(onionOuterBtn);

    var onionTag = document.createElement('span');
    onionTag.className = 'oe-prop-tag';
    onionTag.textContent = '洋葱鳞片叶';
    onionEl.appendChild(onionFrame);
    onionEl.appendChild(onionTag);
    benchLayer.appendChild(onionEl);

    // 3. 清水透明滴瓶（可拖拽至载玻片）
    waterDropperEl = document.createElement('div');
    waterDropperEl.className = 'oe-equip oe-water-dropper is-draggable';
    waterDropperEl.id = 'oeWaterDropper';
    waterDropperEl.tabIndex = 0;
    waterDropperEl.setAttribute('role', 'button');
    waterDropperEl.setAttribute('data-tx-equip', 'dropper-water');
    var waterImg = document.createElement('img');
    waterImg.className = 'oe-prop-img';
    waterImg.src = api.asset('dropper-water.webp');
    waterImg.alt = '清水透明滴瓶';
    waterImg.draggable = false;
    var waterTag = document.createElement('span');
    waterTag.className = 'oe-prop-tag';
    waterTag.textContent = '清水滴瓶';
    waterDropperEl.appendChild(waterImg);
    waterDropperEl.appendChild(waterTag);
    benchLayer.appendChild(waterDropperEl);

    // 4. 不锈钢镊子（可拖拽至洋葱鳞片叶内侧/外侧取材）
    forcepsEl = document.createElement('div');
    forcepsEl.className = 'oe-equip oe-forceps is-draggable';
    forcepsEl.id = 'oeForceps';
    forcepsEl.tabIndex = 0;
    forcepsEl.setAttribute('role', 'button');
    forcepsEl.setAttribute('data-tx-equip', 'forceps');
    var forcepsImg = document.createElement('img');
    forcepsImg.className = 'oe-prop-img';
    forcepsImg.src = api.asset('forceps.webp');
    forcepsImg.alt = '不锈钢镊子';
    forcepsImg.draggable = false;
    var forcepsTag = document.createElement('span');
    forcepsTag.className = 'oe-prop-tag';
    forcepsTag.textContent = '镊子';
    forcepsEl.appendChild(forcepsImg);
    forcepsEl.appendChild(forcepsTag);
    benchLayer.appendChild(forcepsEl);

    // 5. 盖玻片（任务 2 可拖拽，45° 角缓放）
    coverslipEl = document.createElement('div');
    coverslipEl.className = 'oe-equip oe-coverslip is-draggable is-hidden';
    coverslipEl.id = 'oeCoverslip';
    coverslipEl.tabIndex = 0;
    coverslipEl.setAttribute('role', 'button');
    coverslipEl.setAttribute('data-tx-equip', 'coverslip-glass');
    var csVisual = document.createElement('div');
    csVisual.className = 'oe-coverslip-visual';
    var csGlass = document.createElement('div');
    csGlass.className = 'oe-coverslip-glass';
    csVisual.appendChild(csGlass);
    var csTag = document.createElement('span');
    csTag.className = 'oe-prop-tag';
    csTag.textContent = '盖玻片（45°）';
    coverslipEl.appendChild(csVisual);
    coverslipEl.appendChild(csTag);
    benchLayer.appendChild(coverslipEl);

    // 6. 棕色稀碘液滴瓶（任务 2 可拖拽至盖玻片一侧）
    iodineDropperEl = document.createElement('div');
    iodineDropperEl.className = 'oe-equip oe-iodine-dropper is-draggable is-hidden';
    iodineDropperEl.id = 'oeIodineDropper';
    iodineDropperEl.tabIndex = 0;
    iodineDropperEl.setAttribute('role', 'button');
    iodineDropperEl.setAttribute('data-tx-equip', 'dropper-iodine');
    var iodineImg = document.createElement('img');
    iodineImg.className = 'oe-prop-img';
    iodineImg.src = api.asset('dropper-iodine.webp');
    iodineImg.alt = '稀碘液棕色滴瓶';
    iodineImg.draggable = false;
    var iodineTag = document.createElement('span');
    iodineTag.className = 'oe-prop-tag is-amber';
    iodineTag.textContent = '稀碘液（棕色瓶）';
    iodineDropperEl.appendChild(iodineImg);
    iodineDropperEl.appendChild(iodineTag);
    benchLayer.appendChild(iodineDropperEl);

    // 7. 吸水纸（任务 2 可拖拽至盖玻片另一侧吸引）
    absorbentPaperEl = document.createElement('div');
    absorbentPaperEl.className = 'oe-equip oe-absorbent-paper is-draggable is-hidden';
    absorbentPaperEl.id = 'oeAbsorbentPaper';
    absorbentPaperEl.tabIndex = 0;
    absorbentPaperEl.setAttribute('role', 'button');
    absorbentPaperEl.setAttribute('data-tx-equip', 'absorbent-paper');
    var pVisual = document.createElement('div');
    pVisual.className = 'oe-paper-visual';
    paperStripEl = document.createElement('div');
    paperStripEl.className = 'oe-paper-strip';
    pVisual.appendChild(paperStripEl);
    var pTag = document.createElement('span');
    pTag.className = 'oe-prop-tag';
    pTag.textContent = '吸水纸';
    absorbentPaperEl.appendChild(pVisual);
    absorbentPaperEl.appendChild(pTag);
    benchLayer.appendChild(absorbentPaperEl);

    // 图层 B：任务 3–4 显微镜光学引擎容器
    scopeLayer = document.createElement('div');
    scopeLayer.className = 'oe-layer oe-microscope-host is-hidden';
    scopeLayer.id = 'oeMicroscopeHost';

    sceneEl.appendChild(benchLayer);
    sceneEl.appendChild(scopeLayer);
    stageEl.appendChild(sceneEl);
  }

  function registerAllDraggables() {
    api.registerDraggable({
      id: 'dropper-water',
      el: waterDropperEl,
      ariaLabel: '拖动清水滴瓶至载玻片滴加清水',
      getVisibleRect: function () { return waterDropperEl.getBoundingClientRect(); },
      onDragStart: function () {
        currentDraggingId = 'dropper-water';
        slideFrameEl.classList.add('is-drop-highlight');
      },
      onReturnEnd: function () {
        currentDraggingId = null;
        slideFrameEl.classList.remove('is-drop-highlight');
      },
      onTap: function () {
        if (state.taskId === 'prepare-slide') {
          handleDropWater();
        }
      }
    });

    api.registerDraggable({
      id: 'forceps',
      el: forcepsEl,
      ariaLabel: '拖动镊子从洋葱鳞片叶内侧撕取内表皮',
      getVisibleRect: function () { return forcepsEl.getBoundingClientRect(); },
      onDragStart: function () {
        currentDraggingId = 'forceps';
      },
      onReturnEnd: function () {
        currentDraggingId = null;
      }
    });

    api.registerDraggable({
      id: 'coverslip',
      el: coverslipEl,
      ariaLabel: '拖动盖玻片以45度角缓缓盖于水滴上方',
      getVisibleRect: function () { return coverslipEl.getBoundingClientRect(); },
      onDragStart: function () {
        currentDraggingId = 'coverslip';
        slideFrameEl.classList.add('is-drop-highlight');
      },
      onReturnEnd: function () {
        currentDraggingId = null;
        slideFrameEl.classList.remove('is-drop-highlight');
      },
      onTap: function () {
        if (state.taskId === 'cover-stain') {
          handlePlaceCoverslip();
        }
      }
    });

    api.registerDraggable({
      id: 'dropper-iodine',
      el: iodineDropperEl,
      ariaLabel: '拖动稀碘液棕色滴瓶在盖玻片一侧滴加稀碘液',
      getVisibleRect: function () { return iodineDropperEl.getBoundingClientRect(); },
      onDragStart: function () {
        currentDraggingId = 'dropper-iodine';
        slideFrameEl.classList.add('is-drop-highlight');
      },
      onReturnEnd: function () {
        currentDraggingId = null;
        slideFrameEl.classList.remove('is-drop-highlight');
      },
      onTap: function () {
        if (state.taskId === 'cover-stain') {
          handleDropIodine();
        }
      }
    });

    api.registerDraggable({
      id: 'absorbent-paper',
      el: absorbentPaperEl,
      ariaLabel: '拖动吸水纸至盖玻片对侧吸引染色',
      getVisibleRect: function () { return absorbentPaperEl.getBoundingClientRect(); },
      onDragStart: function () {
        currentDraggingId = 'absorbent-paper';
        slideFrameEl.classList.add('is-drop-highlight');
      },
      onReturnEnd: function () {
        currentDraggingId = null;
        slideFrameEl.classList.remove('is-drop-highlight');
      },
      onTap: function () {
        if (state.taskId === 'cover-stain') {
          handleAbsorbStain();
        }
      }
    });
  }

  function resetAllState() {
    stopAnim();
    currentDraggingId = null;
    state.taskId = 'prepare-slide';
    state.waterDrops = 0;
    state.waterOverflow = false;
    state.overflowCount = 0;
    state.wrongSideCount = 0;
    state.peeled = false;
    state.coverslipPlaced = false;
    state.coverslipProgress = 0;
    state.iodineDropped = false;
    state.stained = false;
    state.stainProgress = 0;
    state.lowCentered = false;
    state.highFocused = false;
    state.allMarked = false;
    state.obsRecorded = false;
    state.task1Recorded = false;
    state.task2Recorded = false;
    state.task3Recorded = false;
    state.lastFault = null;

    if (onionInnerBtn) {
      onionInnerBtn.classList.remove('is-peeled');
      onionInnerBtn.textContent = '内侧';
    }
    if (forcepsEl) forcepsEl.classList.remove('is-done-prop');
    if (coverslipEl) coverslipEl.classList.remove('is-done-prop');
    if (iodineDropperEl) iodineDropperEl.classList.remove('is-done-prop');
    if (absorbentPaperEl) absorbentPaperEl.classList.remove('is-done-prop');
    if (paperStripEl) paperStripEl.classList.remove('is-stained');
    if (slideFrameEl) {
      slideFrameEl.classList.remove('is-drop-highlight');
      slideFrameEl.classList.remove('is-overflow-warn');
    }
    if (scopeEngine) {
      scopeEngine.reset();
    }
    renderSlideCanvas();
  }

  var stageHooks = {
    mount: function (stageEl, shellApi, vp) {
      api = shellApi;
      lastViewport = vp;
      buildDom(stageEl);
      registerAllDraggables();
      renderSlideCanvas();
      layoutBench(vp);

      global.__ONION_STAGE__ = {
        getState: function () {
          return Object.assign({}, state);
        }
      };
    },

    onViewportResize: function (vp) {
      lastViewport = vp;
      layoutBench(vp);
      if (scopeEngine && !scopeLayer.classList.contains('is-hidden')) {
        scopeEngine.resize();
      }
    },

    onStepEnter: function (ctx) {
      state.taskId = ctx.taskId;
      currentDraggingId = null;
      slideFrameEl.classList.remove('is-drop-highlight');

      if (ctx.taskId === 'prepare-slide') {
        setVisible(benchLayer, true);
        setVisible(scopeLayer, false);
        setVisible(onionEl, true);
        setVisible(waterDropperEl, true);
        setVisible(forcepsEl, true);
        setVisible(coverslipEl, false);
        setVisible(iodineDropperEl, false);
        setVisible(absorbentPaperEl, false);
        layoutBench(api.getViewport());
        renderSlideCanvas();
        setupActiveDropTargetForTask('prepare-slide');
        syncTask1Panel();
        syncTask1Guide();
      } else if (ctx.taskId === 'cover-stain') {
        // 确保进入任务 2 时具备前置装片基础状态
        if (state.waterDrops === 0) state.waterDrops = 1;
        state.peeled = true;
        setVisible(benchLayer, true);
        setVisible(scopeLayer, false);
        setVisible(onionEl, false);
        setVisible(waterDropperEl, false);
        setVisible(forcepsEl, false);
        setVisible(coverslipEl, true);
        setVisible(iodineDropperEl, true);
        setVisible(absorbentPaperEl, true);
        layoutBench(api.getViewport());
        renderSlideCanvas();
        setupActiveDropTargetForTask('cover-stain');
        syncTask2Panel();
        syncTask2Guide();
      } else if (ctx.taskId === 'low-to-high') {
        setVisible(benchLayer, false);
        setVisible(scopeLayer, true);
        setupActiveDropTargetForTask('low-to-high');
        api.setGuideTarget(null);
        var eng = ensureMicroscopeEngine();
        eng.setMarkingMode(false);
        handleMicroscopeStateChange(eng.getOpticalState());
      } else if (ctx.taskId === 'identify-cells') {
        setVisible(benchLayer, false);
        setVisible(scopeLayer, true);
        setupActiveDropTargetForTask('identify-cells');
        api.setGuideTarget(null);
        var eng4 = ensureMicroscopeEngine();
        // 保持高倍清晰视野进入自主观察与结构标注
        var st4 = eng4.getOpticalState();
        if (st4.objective !== 'high') {
          eng4.setObjective('high');
        }
        eng4.setMarkingMode(true, STRUCTURES[0].id);
        syncTask4MarkingUi(eng4.getOpticalState());
      }
    },

    onActionClick: function (actionId) {
      if (actionId === 'btn-blot-water') {
        handleBlotExcessWater();
      } else if (actionId === 'btn-save-observation') {
        if (!state.allMarked || state.obsRecorded) return;
        state.obsRecorded = true;
        api.trials.record({
          label: '结构标注',
          conditions: '400× 高倍清晰视野自主标注',
          result: '已标出细胞壁、细胞核与液泡'
        });
        api.completeSubstep('confirm-record');
        api.toast({ message: '观察记录已保存，点击右下角“完成”查看实验报告单', priority: 'feedback', tone: 'success' });
        syncTask4MarkingUi(scopeEngine ? scopeEngine.getOpticalState() : null);
      }
    },

    onDropAccepted: function (dragId) {
      currentDraggingId = null;
      slideFrameEl.classList.remove('is-drop-highlight');

      if (dragId === 'dropper-water') {
        handleDropWater();
      } else if (dragId === 'forceps') {
        // 判定镊子松手瞬间的落点更接近洋葱外侧还是内侧
        var dropPt = lastForcepsDropCenter;
        lastForcepsDropCenter = null;
        if (!dropPt) {
          var fRect = forcepsEl.getBoundingClientRect();
          dropPt = { x: fRect.left + fRect.width / 2, y: fRect.top + fRect.height / 2 };
        }
        var inR = onionInnerBtn.getBoundingClientRect();
        var outR = onionOuterBtn.getBoundingClientRect();
        var dIn = Math.hypot(dropPt.x - (inR.left + inR.width / 2), dropPt.y - (inR.top + inR.height / 2));
        var dOut = Math.hypot(dropPt.x - (outR.left + outR.width / 2), dropPt.y - (outR.top + outR.height / 2));
        handlePeelSide(dOut < dIn ? 'outer' : 'inner');
      } else if (dragId === 'coverslip') {
        handlePlaceCoverslip();
      } else if (dragId === 'dropper-iodine') {
        handleDropIodine();
      } else if (dragId === 'absorbent-paper') {
        handleAbsorbStain();
      }
    },

    onDropRejected: function (dragId) {
      currentDraggingId = null;
      slideFrameEl.classList.remove('is-drop-highlight');
      returnPropHome(dragId);
      if (dragId === 'dropper-water') {
        api.toast({ message: '请将清水滴瓶拖至载玻片中央区域滴液', priority: 'hint', tone: 'info' });
      } else if (dragId === 'forceps') {
        api.toast({ message: '请将镊子拖至洋葱鳞片叶内侧凹面处撕取内表皮', priority: 'hint', tone: 'info' });
      } else if (dragId === 'coverslip') {
        api.toast({ message: '请将盖玻片拖至载玻片水滴边缘缓缓盖下', priority: 'hint', tone: 'info' });
      } else if (dragId === 'dropper-iodine') {
        api.toast({ message: '请将稀碘液棕色滴瓶拖至盖玻片一侧滴加染色', priority: 'hint', tone: 'info' });
      } else if (dragId === 'absorbent-paper') {
        api.toast({ message: '请将吸水纸拖至盖玻片另一侧吸引稀碘液', priority: 'hint', tone: 'info' });
      }
    },

    onResetExperiment: function () {
      resetAllState();
    }
  };

  global.ExperimentShell.mount({
    meta: content.meta,
    tasks: content.tasks,
    summary: content.summary,
    resetMode: content.meta.resetMode,
    stage: stageHooks
  });
})(window);
