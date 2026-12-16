(function (global) {
  'use strict';

  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var api = null;
  var sceneEl = null;

  // 舞台 DOM 元素
  var timerWrapEl = null;
  var timerPillEl = null;
  var inkBottleEl = null;
  var dropperEl = null;
  var beakerEl = null;
  var beakerCanvas = null;
  var beakerGlassImg = null;
  var glassRodEl = null;
  var celeryEl = null;
  var compareCardEl = null;
  var trayEl = null;
  var trayCanvas = null;
  var scalpelEl = null;
  var microBoardEl = null;
  var crossCardEl = null;
  var crossStatusEl = null;
  var crossStageEl = null;
  var crossCanvas = null;
  var crossFootEl = null;
  var longCardEl = null;
  var longStatusEl = null;
  var longStageEl = null;
  var longCanvas = null;
  var longFootEl = null;

  // 预加载 9 件写实棚拍精灵图（均经 api.loadAssetImage 纳入运行期故障边界）
  var sprites = {
    beaker: null,
    inkBottle: null,
    dropper: null,
    glassRod: null,
    celeryStalk: null,
    tray: null,
    scalpel: null,
    celeryCross: null,
    celeryLong: null
  };

  // 画布逻辑尺寸（2x DPR 高清绘制）
  var BEAKER_W = 196;
  var BEAKER_H = 266;
  var TRAY_W = 344;
  var TRAY_H = 250;
  var SEC_W = 256;
  var SEC_H = 190;

  // celery-cross.webp (400x266) 实测 7 处真实染色导管小红点归一化坐标
  var CROSS_RED_DOTS = [
    { nx: 0.095, ny: 0.685 },
    { nx: 0.192, ny: 0.440 },
    { nx: 0.333, ny: 0.273 },
    { nx: 0.511, ny: 0.191 },
    { nx: 0.671, ny: 0.265 },
    { nx: 0.806, ny: 0.430 },
    { nx: 0.893, ny: 0.672 }
  ];

  // celery-long.webp (420x117) 实测 4 条真实染色导管红细线归一化纵坐标
  var LONG_RED_LINES = [0.312, 0.444, 0.556, 0.680];

  // 定时器与动画句柄（重置或切步时彻底清理）
  var activeTimers = [];
  var activeRafs = [];

  var state = {
    taskId: 'prepare-ink',
    // 步骤 1：配制红墨水
    drops: 0,
    stirred: false,
    stirring: false,
    stirPhase: 0,
    dropAnim: 0,
    dropAnimating: false,
    mixLevel: 0,
    // 步骤 2：猜想并浸泡
    predictionId: null,
    predictionLabel: '',
    celeryInBeaker: false,
    soakRunning: false,
    soakDone: false,
    soakProgress: 0,
    soakMinutes: 0,
    compareBefore: false,
    // 步骤 3：切开看内部
    cutPhase: 'cut', // 'cut' | 'observe'
    crossCutDone: false,
    longCutDone: false,
    cutAnimating: false,
    cutAnimKind: '',
    cutAnimProgress: 0,
    crossMarked: false,
    longMarked: false,
    wrongCrossPt: null,
    wrongLongPt: null,
    showAnnotation: false,
    // 步骤 4：归纳茎的作用
    concludeSolved: false
  };

  function scheduleAfter(fn, ms) {
    var id = api.after(function () {
      var idx = activeTimers.indexOf(id);
      if (idx >= 0) activeTimers.splice(idx, 1);
      api.runBoundary(fn);
    }, ms);
    activeTimers.push(id);
    return id;
  }

  function scheduleRaf(fn) {
    var id = api.raf(function (ts) {
      var idx = activeRafs.indexOf(id);
      if (idx >= 0) activeRafs.splice(idx, 1);
      api.runBoundary(function () { fn(ts); });
    });
    activeRafs.push(id);
    return id;
  }

  function clearAsyncWork() {
    var i;
    for (i = 0; i < activeTimers.length; i++) {
      api.cancelAfter(activeTimers[i]);
    }
    activeTimers = [];
    for (i = 0; i < activeRafs.length; i++) {
      api.cancelRaf(activeRafs[i]);
    }
    activeRafs = [];
    state.stirring = false;
    state.dropAnimating = false;
    state.soakRunning = false;
    state.cutAnimating = false;
  }

  function setVisible(el, vis) {
    if (!el) return;
    if (vis) el.classList.remove('is-hidden');
    else el.classList.add('is-hidden');
  }

  function loadSprite(name, onReady) {
    return api.loadAssetImage(name, function (img) {
      if (typeof onReady === 'function') onReady(img);
    });
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  /* ================= 左侧任务面板实时同步 ================= */
  function updateStep1Panel() {
    var dropText = state.drops + ' / 3 滴' + (state.drops >= 3 ? '（已足量）' : '（待滴加）');
    var dropTone = state.drops >= 3 ? 'success' : 'blue';
    var solText = '待搅拌均匀';
    var solTone = 'default';
    if (state.stirred) {
      solText = '已搅匀（深红水）';
      solTone = 'success';
    } else if (state.stirring) {
      solText = '搅拌混合中...';
      solTone = 'blue';
    } else if (state.drops > 0) {
      solText = state.drops < 3 ? '颜色偏淡（需补滴）' : '红墨水沉底，待搅拌';
      solTone = 'warning';
    }
    api.updateTaskContent('prepare-ink', {
      infoBlock: {
        title: '配液进度核查',
        mode: 'kv',
        items: [
          { label: '烧杯清水', value: '150 mL（已备好）', tone: 'success' },
          { label: '红墨水', value: dropText, tone: dropTone },
          { label: '溶液状态', value: solText, tone: solTone }
        ]
      }
    });
  }

  function updateStep2Panel() {
    var predVal = state.predictionLabel || '待选择';
    var predTone = state.predictionLabel ? 'success' : 'blue';
    var placeVal = state.celeryInBeaker ? '已竖直放入烧杯' : '待放入烧杯';
    var placeTone = state.celeryInBeaker ? 'success' : (state.predictionLabel ? 'blue' : 'default');
    var timeVal = state.soakMinutes + ' 分钟';
    var timeTone = 'default';
    if (state.soakDone) {
      timeVal = '15 分钟（已完成）';
      timeTone = 'success';
    } else if (state.soakRunning) {
      timeVal = state.soakMinutes + ' / 15 分钟';
      timeTone = 'blue';
    }
    api.updateTaskContent('predict-soak', {
      infoBlock: {
        title: '浸泡观察记录',
        mode: 'kv',
        items: [
          { label: '我的猜想', value: predVal, tone: predTone },
          { label: '芹菜放置', value: placeVal, tone: placeTone },
          { label: '静置时长', value: timeVal, tone: timeTone }
        ]
      }
    });
  }

  function buildObserveTable() {
    var crossText = '待切开观察';
    if (state.cutPhase === 'observe') {
      crossText = state.crossMarked ? '可见一圈小红点' : '待点标红色变化';
    } else if (state.crossCutDone) {
      crossText = '已横切，待纵切';
    }
    var longText = '待切开观察';
    if (state.cutPhase === 'observe') {
      longText = state.longMarked ? '可见连续红细线' : '待点标红色变化';
    }
    return {
      title: '芹菜茎观察记录表',
      columns: [
        { key: 'part', label: '观察部位' },
        { key: 'finding', label: '我的发现', align: 'right' }
      ],
      rows: [
        { part: '叶柄与叶脉', finding: '隐约出现淡红色' },
        { part: '茎的横切面', finding: crossText },
        { part: '茎的纵切面', finding: longText }
      ]
    };
  }

  function updateStep34Tables() {
    var tb = buildObserveTable();
    api.updateTaskContent('cut-observe', { tableBlock: tb });
    api.updateTaskContent('analyze-conclude', { tableBlock: tb });
  }

  /* ================= 1. 烧杯与动态水体/染色渲染 ================= */
  function renderBeakerCanvas() {
    if (!beakerCanvas) return true;
    return api.renderCanvas2d(beakerCanvas, function (ctx) {
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, BEAKER_W, BEAKER_H);

      // 烧杯图像位于 x=20..176, y=50..264，内腔水柱位于 x=46..160, y=148..251
      var liqX = 46;
      var liqW = 114;
      var liqTop = 148;
      var liqBot = 251;
      var liqH = liqBot - liqTop;
      var cx = liqX + liqW / 2;

      var inStep2 = state.taskId === 'predict-soak';
      var effDrops = inStep2 ? 3 : state.drops;
      var effMix = inStep2 ? 1 : state.mixLevel;

      // 1) 如果步骤 2 芹菜已放入烧杯，先绘制竖直插在烧杯中的带叶芹菜（位于玻璃层之后）
      if (inStep2 && state.celeryInBeaker) {
        ctx.save();
        // 芹菜底端浸入红水中（y=238），叶片伸出杯口上方（y=6..108）
        var celW = 100;
        var celH = 232;
        var celX = Math.round(cx - celW / 2) + 2;
        var celY = 8;
        if (sprites.celeryStalk && sprites.celeryStalk.complete && sprites.celeryStalk.naturalWidth > 0) {
          ctx.drawImage(sprites.celeryStalk, celX, celY, celW, celH);
        }

        // 静置推演期间：沿叶柄维管束自下而上自然渗染红色细纹，并轻染叶脉（绝不把整片绿叶涂成死红）
        var sp = state.soakProgress;
        if (sp > 0.01) {
          var riseTopY = 232 - sp * 172; // 从浸水底端 y=232 升至叶片主脉 y=60
          ctx.save();
          ctx.lineCap = 'round';
          // 叶柄内 4 条清晰红脉（对应纵切面真实导管，增强浸泡前后直观对比）
          var offsets = [-9, -3, 3, 9];
          for (var k = 0; k < offsets.length; k++) {
            var xBot = cx + offsets[k] * 0.85;
            var xTop = cx + offsets[k] * 1.05;
            var yEnd = Math.max(82, riseTopY);
            var grad = ctx.createLinearGradient(0, 232, 0, yEnd);
            grad.addColorStop(0, 'rgba(196, 18, 40, ' + (0.78 * sp).toFixed(3) + ')');
            grad.addColorStop(0.75, 'rgba(214, 28, 52, ' + (0.68 * sp).toFixed(3) + ')');
            grad.addColorStop(1, 'rgba(220, 48, 64, 0)');
            ctx.strokeStyle = grad;
            ctx.lineWidth = 2.0;
            ctx.beginPath();
            ctx.moveTo(xBot, 232);
            ctx.quadraticCurveTo(cx + offsets[k], 158, xTop, yEnd);
            ctx.stroke();
          }

          // 当浸泡进度 > 50% 时，上方叶片主脉与支脉自然泛起淡红脉纹
          if (sp > 0.50) {
            var leafA = Math.min(1, (sp - 0.50) / 0.50);
            ctx.strokeStyle = 'rgba(208, 28, 50, ' + (0.62 * leafA).toFixed(3) + ')';
            ctx.lineWidth = 1.6;
            var veins = [
              [cx - 4, 96, cx - 30, 58],
              [cx - 2, 92, cx - 18, 38],
              [cx + 1, 90, cx + 2, 30],
              [cx + 4, 92, cx + 22, 44],
              [cx + 5, 98, cx + 32, 64]
            ];
            for (var v = 0; v < veins.length; v++) {
              ctx.beginPath();
              ctx.moveTo(veins[v][0], veins[v][1]);
              ctx.lineTo(veins[v][2], veins[v][3]);
              ctx.stroke();
            }
          }
          ctx.restore();
        }
        ctx.restore();
      }

      // 2) 绘制烧杯内液体（清水 → 扩散红雾 → 搅匀深红墨水）
      ctx.save();
      drawRoundedRectPath(ctx, liqX, liqTop, liqW, liqH, 10);
      ctx.clip();

      // 基础水色（随滴数与搅拌混合度平滑过渡）
      var redRatio = Math.min(1, effDrops / 3);
      var uniformAlpha = 0.16 + redRatio * effMix * 0.62;
      var baseGrad = ctx.createLinearGradient(liqX, liqTop, liqX, liqBot);
      if (effDrops === 0) {
        baseGrad.addColorStop(0, 'rgba(206, 234, 252, 0.34)');
        baseGrad.addColorStop(1, 'rgba(176, 218, 246, 0.44)');
      } else {
        var rTop = Math.round(206 + (198 - 206) * redRatio * effMix);
        var gTop = Math.round(234 + (24 - 234) * redRatio * effMix);
        var bTop = Math.round(252 + (46 - 252) * redRatio * effMix);
        var rBot = Math.round(176 + (154 - 176) * redRatio * Math.max(0.35, effMix));
        var gBot = Math.round(218 + (16 - 218) * redRatio * Math.max(0.35, effMix));
        var bBot = Math.round(246 + (34 - 246) * redRatio * Math.max(0.35, effMix));
        baseGrad.addColorStop(0, 'rgba(' + rTop + ',' + gTop + ',' + bTop + ',' + uniformAlpha.toFixed(3) + ')');
        baseGrad.addColorStop(1, 'rgba(' + rBot + ',' + gBot + ',' + bBot + ',' + Math.min(0.86, uniformAlpha + 0.14).toFixed(3) + ')');
      }
      ctx.fillStyle = baseGrad;
      ctx.fillRect(liqX, liqTop, liqW, liqH);

      // 未完全搅匀时，绘制真实沉降的红墨水扩散丝缕（强视觉反馈提示需要搅拌）
      if (effDrops > 0 && effMix < 0.96) {
        var plumeAlpha = (1 - effMix) * Math.min(0.88, 0.36 + effDrops * 0.18);
        for (var p = 0; p < effDrops; p++) {
          var px = cx + (p - (effDrops - 1) / 2) * 18;
          var plumeGrad = ctx.createRadialGradient(px, liqBot - 22, 4, px, liqBot - 18, 42);
          plumeGrad.addColorStop(0, 'rgba(182, 16, 36, ' + plumeAlpha.toFixed(3) + ')');
          plumeGrad.addColorStop(0.6, 'rgba(216, 32, 56, ' + (plumeAlpha * 0.55).toFixed(3) + ')');
          plumeGrad.addColorStop(1, 'rgba(216, 32, 56, 0)');
          ctx.fillStyle = plumeGrad;
          ctx.beginPath();
          ctx.arc(px, liqBot - 22, 42, 0, Math.PI * 2);
          ctx.fill();

          // 飘散细丝
          ctx.strokeStyle = 'rgba(196, 20, 44, ' + (plumeAlpha * 0.72).toFixed(3) + ')';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(px, liqTop + 14);
          ctx.bezierCurveTo(px - 10, liqTop + 42, px + 14, liqBot - 38, px - 4, liqBot - 12);
          ctx.stroke();
        }
      }

      // 搅拌漩涡波纹
      if (state.stirring) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
        ctx.lineWidth = 1.6;
        for (var r = 0; r < 3; r++) {
          var ry = liqTop + 20 + r * 24;
          var rxOff = Math.sin(state.stirPhase * Math.PI * 6 + r) * 8;
          ctx.beginPath();
          ctx.ellipse(cx + rxOff, ry, 28 - r * 4, 5, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      ctx.restore();

      // 3) 液面椭圆弯月面
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, liqTop + 2, liqW / 2 - 1, 7, 0, 0, Math.PI * 2);
      if (effDrops === 0) {
        ctx.fillStyle = 'rgba(220, 240, 255, 0.55)';
        ctx.strokeStyle = 'rgba(148, 198, 232, 0.65)';
      } else {
        var topA = 0.25 + redRatio * Math.max(0.25, effMix) * 0.52;
        ctx.fillStyle = 'rgba(224, 48, 68, ' + topA.toFixed(3) + ')';
        ctx.strokeStyle = 'rgba(186, 26, 46, 0.56)';
      }
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();

      // 4) 滴落中的红墨水液滴动画
      if (state.dropAnimating) {
        var dropY = 38 + state.dropAnim * (liqTop - 34);
        ctx.save();
        ctx.fillStyle = '#C8142C';
        ctx.beginPath();
        ctx.moveTo(cx, dropY - 9);
        ctx.quadraticCurveTo(cx + 6, dropY, cx, dropY + 7);
        ctx.quadraticCurveTo(cx - 6, dropY, cx, dropY - 9);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
        ctx.beginPath();
        ctx.arc(cx - 1.5, dropY + 1, 1.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 5) 搅拌中的玻璃棒旋转动画（插在烧杯内绕圈）
      if (state.stirring) {
        var swingX = Math.sin(state.stirPhase * Math.PI * 6) * 20;
        ctx.save();
        ctx.strokeStyle = 'rgba(176, 212, 224, 0.92)';
        ctx.lineWidth = 7;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx + 22 + swingX * 0.4, 14);
        ctx.lineTo(cx - 8 + swingX, liqBot - 16);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(cx + 21 + swingX * 0.4, 16);
        ctx.lineTo(cx - 9 + swingX, liqBot - 18);
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  /* ================= 2. 解剖盘与切割线渲染（步骤 3A，纯俯视 top-down） ================= */
  function renderTrayCanvas() {
    if (!trayCanvas) return true;
    return api.renderCanvas2d(trayCanvas, function (ctx) {
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, TRAY_W, TRAY_H);

      // 陶瓷盘内腔中心大约在 x=52..292, y=46..204
      var midY = 125;

      // 1) 在解剖盘内水平平放一段浸泡后的芹菜茎（俯视切面与茎段）
      if (!state.crossCutDone) {
        // 完整浸泡后的芹菜茎段平放于盘中央
        drawHorizontalStalkSegment(ctx, 72, midY - 22, 200, 44, false);
        // 横切安全虚线（垂直穿过中段）
        drawCutGuideLine(ctx, 148, midY - 48, 148, midY + 48, '横切线');
      } else {
        // 左侧已横切出的小段微向左移，露出横切小红点端面
        drawHorizontalStalkSegment(ctx, 64, midY - 22, 68, 44, false);
        // 横切端面微型染色指示
        ctx.save();
        ctx.fillStyle = '#B8E078';
        ctx.strokeStyle = '#6B9E38';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(132, midY, 5, 20, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#C81E32';
        for (var d = -12; d <= 12; d += 6) {
          ctx.beginPath();
          ctx.arc(132, midY + d, 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();

        if (!state.longCutDone) {
          // 右侧待纵切茎段
          drawHorizontalStalkSegment(ctx, 152, midY - 22, 126, 44, false);
          // 纵切安全虚线（水平穿过右侧茎段中轴）
          drawCutGuideLine(ctx, 146, midY, 286, midY, '纵切线');
        } else {
          // 纵切完成：上下两半微微分开，中间露出纵向红色细线
          drawHorizontalStalkSegment(ctx, 154, midY - 30, 124, 22, true);
          drawHorizontalStalkSegment(ctx, 154, midY + 8, 124, 22, true);
        }
      }

      // 切割瞬间银色刀光反馈
      if (state.cutAnimating) {
        ctx.save();
        ctx.strokeStyle = 'rgba(60, 148, 255, ' + (1 - state.cutAnimProgress).toFixed(2) + ')';
        ctx.lineWidth = 3;
        ctx.beginPath();
        if (state.cutAnimKind === 'cross') {
          var cy1 = midY - 46;
          var cy2 = cy1 + 92 * state.cutAnimProgress;
          ctx.moveTo(148, cy1);
          ctx.lineTo(148, cy2);
        } else {
          var cx1 = 152;
          var cx2 = cx1 + 126 * state.cutAnimProgress;
          ctx.moveTo(cx1, midY);
          ctx.lineTo(cx2, midY);
        }
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  function drawHorizontalStalkSegment(ctx, x, y, w, h, showRedStrands) {
    ctx.save();
    // 柔贴合盘底投影
    ctx.fillStyle = 'rgba(15, 23, 42, 0.10)';
    drawRoundedRectPath(ctx, x + 2, y + 4, w, h, 8);
    ctx.fill();

    // 芹菜茎体自然绿白渐变
    var g = ctx.createLinearGradient(x, y, x, y + h);
    g.addColorStop(0, '#8CC452');
    g.addColorStop(0.28, '#B8DF7C');
    g.addColorStop(0.62, '#D8EEAC');
    g.addColorStop(1, '#7DB844');
    ctx.fillStyle = g;
    drawRoundedRectPath(ctx, x, y, w, h, 7);
    ctx.fill();
    ctx.strokeStyle = 'rgba(78, 124, 38, 0.45)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 叶柄纵肋纹路（含淡微红渗透感）
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    var step = Math.max(6, h / 4);
    for (var ly = y + step; ly < y + h - 4; ly += step) {
      ctx.beginPath();
      ctx.moveTo(x + 4, ly);
      ctx.lineTo(x + w - 4, ly);
      ctx.stroke();
    }

    if (showRedStrands) {
      ctx.strokeStyle = 'rgba(202, 26, 48, 0.80)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + 4, y + h * 0.38);
      ctx.lineTo(x + w - 4, y + h * 0.38);
      ctx.moveTo(x + 4, y + h * 0.68);
      ctx.lineTo(x + w - 4, y + h * 0.68);
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawCutGuideLine(ctx, x1, y1, x2, y2, labelText) {
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#3C94FF';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 清晰高对比度标签
    var lx = x1 === x2 ? x1 : (x1 + x2) / 2;
    var ly = x1 === x2 ? y1 - 14 : y1 - 24;
    var pillW = 58;
    var pillH = 22;
    drawRoundedRectPath(ctx, lx - pillW / 2, ly - pillH / 2, pillW, pillH, 11);
    ctx.fillStyle = '#3C94FF';
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, lx, ly);
    ctx.restore();
  }

  /* ================= 3. 横/纵切面微距观察与点标渲染（步骤 3B & 4） ================= */
  function getCrossImageBox() {
    // celery-cross.webp 400x266 -> 等比显示 216x144 居中于 256x190
    var w = 216;
    var h = 144;
    return { x: Math.round((SEC_W - w) / 2), y: Math.round((SEC_H - h) / 2) + 4, w: w, h: h };
  }

  function getLongImageBox() {
    // celery-long.webp 420x117 -> 等比显示 236x66 居中于 256x190
    var w = 236;
    var h = 66;
    return { x: Math.round((SEC_W - w) / 2), y: Math.round((SEC_H - h) / 2) + 6, w: w, h: h };
  }

  function renderCrossCanvas() {
    if (!crossCanvas) return true;
    return api.renderCanvas2d(crossCanvas, function (ctx) {
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, SEC_W, SEC_H);

      var box = getCrossImageBox();
      if (sprites.celeryCross && sprites.celeryCross.complete && sprites.celeryCross.naturalWidth > 0) {
        ctx.drawImage(sprites.celeryCross, box.x, box.y, box.w, box.h);
      }

      // 学生自主点击标记成功后，圈出真实小红点
      if (state.crossMarked) {
        ctx.save();
        ctx.strokeStyle = '#0CCC8C';
        ctx.lineWidth = 2;
        for (var i = 0; i < CROSS_RED_DOTS.length; i++) {
          var dx = box.x + CROSS_RED_DOTS[i].nx * box.w;
          var dy = box.y + CROSS_RED_DOTS[i].ny * box.h;
          ctx.beginPath();
          ctx.arc(dx, dy, 8.5, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 教学试错反馈点（点击淡绿茎肉非红色区域）
      if (state.wrongCrossPt) {
        ctx.save();
        ctx.strokeStyle = '#FC5155';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(state.wrongCrossPt.x, state.wrongCrossPt.y, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 参考标注（仅在自主观察完成后解锁并由用户手动开启，严守红线 07/08）
      if (state.showAnnotation && state.crossMarked && state.longMarked) {
        var targetDot = CROSS_RED_DOTS[3];
        var tx = box.x + targetDot.nx * box.w;
        var ty = box.y + targetDot.ny * box.h;
        ctx.save();
        ctx.strokeStyle = '#3C94FF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(tx, ty - 8);
        ctx.lineTo(tx, 24);
        ctx.stroke();

        drawRoundedRectPath(ctx, tx - 72, 6, 144, 22, 11);
        ctx.fillStyle = '#3C94FF';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('导管（横切呈小红点）', tx, 17);
        ctx.restore();
      }
    });
  }

  function renderLongCanvas() {
    if (!longCanvas) return true;
    return api.renderCanvas2d(longCanvas, function (ctx) {
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, SEC_W, SEC_H);

      var box = getLongImageBox();
      if (sprites.celeryLong && sprites.celeryLong.complete && sprites.celeryLong.naturalWidth > 0) {
        ctx.drawImage(sprites.celeryLong, box.x, box.y, box.w, box.h);
      }

      // 学生自主点击标记成功后，标示连续红色细线
      if (state.longMarked) {
        ctx.save();
        ctx.strokeStyle = '#0CCC8C';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 3]);
        drawRoundedRectPath(ctx, box.x + 12, box.y + box.h * 0.24, box.w - 24, box.h * 0.52, 6);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      // 教学试错反馈点
      if (state.wrongLongPt) {
        ctx.save();
        ctx.strokeStyle = '#FC5155';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(state.wrongLongPt.x, state.wrongLongPt.y, 10, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 参考标注（自主观察完成后解锁：标明导管与水分运输方向）
      if (state.showAnnotation && state.crossMarked && state.longMarked) {
        var lineY = box.y + LONG_RED_LINES[1] * box.h;
        ctx.save();
        ctx.strokeStyle = '#3C94FF';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(SEC_W / 2, lineY - 4);
        ctx.lineTo(SEC_W / 2, 28);
        ctx.stroke();

        drawRoundedRectPath(ctx, SEC_W / 2 - 74, 8, 148, 22, 11);
        ctx.fillStyle = '#3C94FF';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('导管（纵切呈红细线）', SEC_W / 2, 19);

        // 下方标示水分自底端向叶端运输方向箭头
        var arrowY = box.y + box.h + 24;
        ctx.strokeStyle = '#E11D48';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(box.x + 28, arrowY);
        ctx.lineTo(box.x + box.w - 30, arrowY);
        ctx.stroke();
        ctx.fillStyle = '#E11D48';
        ctx.beginPath();
        ctx.moveTo(box.x + box.w - 22, arrowY);
        ctx.lineTo(box.x + box.w - 34, arrowY - 5);
        ctx.lineTo(box.x + box.w - 34, arrowY + 5);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = '#BE123C';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('水分自下（左）向上（右）运输', SEC_W / 2, arrowY + 18);
        ctx.restore();
      }
    });
  }

  /* ================= 4. 核心实验操作逻辑与教学试错 ================= */
  function handleDripInk() {
    if (state.taskId !== 'prepare-ink') return;
    if (state.dropAnimating || state.stirring) return;
    api.reportDirty(true);

    if (state.drops >= 3) {
      api.toast({
        message: '已滴足 3 滴红墨水，请用玻璃棒搅拌均匀',
        priority: 'feedback',
        tone: 'warning'
      });
      return;
    }

    state.dropAnimating = true;
    state.dropAnim = 0;
    var dur = api.isReducedMotion() ? 60 : 380;
    var startTs = api.now();

    function stepDrop() {
      var p = Math.min(1, (api.now() - startTs) / dur);
      state.dropAnim = p;
      renderBeakerCanvas();
      if (p < 1) {
        scheduleRaf(stepDrop);
      } else {
        state.dropAnimating = false;
        state.drops += 1;
        state.mixLevel = Math.max(state.mixLevel, 0.16);
        updateStep1Panel();
        renderBeakerCanvas();
        if (state.drops < 3) {
          api.toast({
            message: '已滴入第 ' + state.drops + ' 滴红墨水，请继续滴至 3 滴',
            priority: 'hint',
            tone: 'info'
          });
        } else {
          api.toast({
            message: '已滴足 3 滴红墨水，请拖玻璃棒搅拌均匀',
            priority: 'feedback',
            tone: 'success'
          });
        }
        renderStepView();
      }
    }
    scheduleRaf(stepDrop);
  }

  function handleStirBeaker() {
    if (state.taskId !== 'prepare-ink') return;
    if (state.stirring || state.dropAnimating) return;
    api.reportDirty(true);

    // 教学试错 1：未滴红墨水就搅拌清水
    if (state.drops === 0) {
      runShortStirEffect(0, function () {
        api.toast({
          message: '烧杯里还是清水，请先滴入红墨水再搅拌',
          priority: 'feedback',
          tone: 'danger'
        });
      });
      return;
    }

    // 教学试错 2：红墨水不足 3 滴，颜色偏淡不易观察
    if (state.drops < 3) {
      runShortStirEffect(0.45, function () {
        api.toast({
          message: '颜色太淡不易显色，请补滴红墨水至 3 滴',
          priority: 'feedback',
          tone: 'warning'
        });
        updateStep1Panel();
        renderStepView();
      });
      return;
    }

    if (state.stirred) {
      api.toast({
        message: '红墨水已经搅匀，请点击下一步开始浸泡',
        priority: 'hint',
        tone: 'info'
      });
      return;
    }

    // 正向：满 3 滴搅拌至深红均匀溶液
    runShortStirEffect(1, function () {
      state.stirred = true;
      state.mixLevel = 1;
      updateStep1Panel();
      api.completeSubstep();
      api.setFlowButton({ visible: true, mode: 'next', disabled: false });
      api.toast({
        message: '红墨水已搅拌均匀，请点击下一步浸泡芹菜',
        priority: 'feedback',
        tone: 'success'
      });
      renderStepView();
    });
  }

  function runShortStirEffect(targetMix, onDone) {
    state.stirring = true;
    state.stirPhase = 0;
    var startMix = state.mixLevel;
    var dur = api.isReducedMotion() ? 80 : 680;
    var startTs = api.now();
    updateStep1Panel();

    function stepStir() {
      var p = Math.min(1, (api.now() - startTs) / dur);
      state.stirPhase = p;
      state.mixLevel = startMix + (targetMix - startMix) * p;
      renderBeakerCanvas();
      if (p < 1) {
        scheduleRaf(stepStir);
      } else {
        state.stirring = false;
        state.stirPhase = 0;
        renderBeakerCanvas();
        if (typeof onDone === 'function') onDone();
      }
    }
    scheduleRaf(stepStir);
  }

  function handlePlaceCelery() {
    if (state.taskId !== 'predict-soak') return;
    if (state.celeryInBeaker) return;
    api.reportDirty(true);

    // 防呆拦截：先猜想再操作
    if (!state.predictionId) {
      api.toast({
        message: '请先在下方选择你的猜想，再放入芹菜',
        priority: 'feedback',
        tone: 'danger'
      });
      return;
    }

    state.celeryInBeaker = true;
    updateStep2Panel();
    api.toast({
      message: '芹菜已放入红墨水，请点击「静置 15 分钟」',
      priority: 'hint',
      tone: 'info'
    });
    renderStepView();
  }

  function handleStartSoak() {
    if (state.taskId !== 'predict-soak' || !state.celeryInBeaker || state.soakRunning || state.soakDone) {
      return;
    }
    state.soakRunning = true;
    api.reportDirty(true);
    renderStepView();

    // 加速推演：总耗时约 2.6s（严格 <= 10s），时间尺度显性推进 0 -> 15 分钟
    var dur = api.isReducedMotion() ? 100 : 2600;
    var startTs = api.now();

    function stepSoak() {
      var p = Math.min(1, (api.now() - startTs) / dur);
      state.soakProgress = p;
      var mins = Math.min(15, Math.floor(p * 15));
      if (mins !== state.soakMinutes) {
        state.soakMinutes = mins;
        timerPillEl.textContent = '静置时间：' + mins + ' 分钟';
        updateStep2Panel();
      }
      renderBeakerCanvas();
      if (p < 1) {
        scheduleRaf(stepSoak);
      } else {
        state.soakRunning = false;
        state.soakDone = true;
        state.soakProgress = 1;
        state.soakMinutes = 15;
        timerPillEl.textContent = '静置时间：15 分钟（已完成）';
        updateStep2Panel();
        api.completeSubstep();
        api.setFlowButton({ visible: true, mode: 'next', disabled: false });
        api.toast({
          message: '静置 15 分钟完成，可点前后对比或进入下一步',
          priority: 'feedback',
          tone: 'success'
        });
        renderStepView();
      }
    }
    scheduleRaf(stepSoak);
  }

  function handleCutCelery() {
    if (state.taskId !== 'cut-observe' || state.cutPhase !== 'cut' || state.cutAnimating) return;
    api.reportDirty(true);

    var kind = !state.crossCutDone ? 'cross' : (!state.longCutDone ? 'long' : '');
    if (!kind) return;

    state.cutAnimating = true;
    state.cutAnimKind = kind;
    state.cutAnimProgress = 0;
    var dur = api.isReducedMotion() ? 60 : 320;
    var startTs = api.now();

    function stepCut() {
      var p = Math.min(1, (api.now() - startTs) / dur);
      state.cutAnimProgress = p;
      renderTrayCanvas();
      if (p < 1) {
        scheduleRaf(stepCut);
      } else {
        state.cutAnimating = false;
        if (kind === 'cross') {
          state.crossCutDone = true;
          updateStep34Tables();
          renderStepView();
          api.toast({
            message: '横切完成！请再沿纵切线平稳切开右段芹菜茎',
            priority: 'feedback',
            tone: 'success'
          });
        } else {
          state.longCutDone = true;
          renderTrayCanvas();
          api.toast({
            message: '横切与纵切已完成，请点击切面标记红色变化',
            priority: 'feedback',
            tone: 'success'
          });
          scheduleAfter(function () {
            if (state.taskId !== 'cut-observe') return;
            state.cutPhase = 'observe';
            updateStep34Tables();
            renderStepView();
          }, api.isReducedMotion() ? 40 : 340);
        }
      }
    }
    scheduleRaf(stepCut);
  }

  function handleCrossClick(ev, forceMark) {
    if (state.taskId !== 'cut-observe' || state.cutPhase !== 'observe') return;
    api.reportDirty(true);

    if (state.crossMarked) {
      api.toast({ message: '横切面小红点已记录，请再观察纵切面', priority: 'hint', tone: 'info' });
      return;
    }

    var hitRed = !!forceMark;
    var clickX = SEC_W / 2;
    var clickY = SEC_H / 2;
    if (!forceMark && ev) {
      var rect = crossCanvas.getBoundingClientRect();
      clickX = ((ev.clientX - rect.left) / rect.width) * SEC_W;
      clickY = ((ev.clientY - rect.top) / rect.height) * SEC_H;
      var box = getCrossImageBox();
      for (var i = 0; i < CROSS_RED_DOTS.length; i++) {
        var dx = box.x + CROSS_RED_DOTS[i].nx * box.w;
        var dy = box.y + CROSS_RED_DOTS[i].ny * box.h;
        var dist = Math.sqrt((clickX - dx) * (clickX - dx) + (clickY - dy) * (clickY - dy));
        if (dist <= 20) {
          hitRed = true;
          break;
        }
      }
    }

    if (!hitRed) {
      // 教学试错：点中未染色的淡绿茎肉区域
      state.wrongCrossPt = { x: clickX, y: clickY };
      renderCrossCanvas();
      api.toast({
        message: '此处仍是淡绿色，请点击外弧上变红的小圆点',
        priority: 'feedback',
        tone: 'warning'
      });
      scheduleAfter(function () {
        state.wrongCrossPt = null;
        renderCrossCanvas();
      }, 900);
      return;
    }

    state.wrongCrossPt = null;
    state.crossMarked = true;
    updateStep34Tables();
    checkStep3ObserveDone('cross');
  }

  function handleLongClick(ev, forceMark) {
    if (state.taskId !== 'cut-observe' || state.cutPhase !== 'observe') return;
    api.reportDirty(true);

    if (state.longMarked) {
      api.toast({ message: '纵切面红细线已记录，请再观察横切面', priority: 'hint', tone: 'info' });
      return;
    }

    var hitRed = !!forceMark;
    var clickX = SEC_W / 2;
    var clickY = SEC_H / 2;
    if (!forceMark && ev) {
      var rect = longCanvas.getBoundingClientRect();
      clickX = ((ev.clientX - rect.left) / rect.width) * SEC_W;
      clickY = ((ev.clientY - rect.top) / rect.height) * SEC_H;
      var box = getLongImageBox();
      var inX = clickX >= box.x + 8 && clickX <= box.x + box.w - 8;
      if (inX) {
        for (var i = 0; i < LONG_RED_LINES.length; i++) {
          var ly = box.y + LONG_RED_LINES[i] * box.h;
          if (Math.abs(clickY - ly) <= 10) {
            hitRed = true;
            break;
          }
        }
      }
    }

    if (!hitRed) {
      state.wrongLongPt = { x: clickX, y: clickY };
      renderLongCanvas();
      api.toast({
        message: '此处未变红，请点击纵切面中连续的红色细线',
        priority: 'feedback',
        tone: 'warning'
      });
      scheduleAfter(function () {
        state.wrongLongPt = null;
        renderLongCanvas();
      }, 900);
      return;
    }

    state.wrongLongPt = null;
    state.longMarked = true;
    updateStep34Tables();
    checkStep3ObserveDone('long');
  }

  function checkStep3ObserveDone(justMarked) {
    if (state.crossMarked && state.longMarked) {
      if (api.inquiry && typeof api.inquiry.resolvePrediction === 'function') {
        api.inquiry.resolvePrediction('veins-red');
      }
      api.completeSubstep();
      api.setFlowButton({ visible: true, mode: 'next', disabled: false });
      api.toast({
        message: '两处切面已记入表格，可开参考标注核对后点下一步',
        priority: 'feedback',
        tone: 'success'
      });
    } else if (justMarked === 'cross') {
      api.toast({
        message: '已记录横切面小红点，请再点击纵切面的红色细线',
        priority: 'feedback',
        tone: 'success'
      });
    } else {
      api.toast({
        message: '已记录纵切面红细线，请再点击横切面的小红点',
        priority: 'feedback',
        tone: 'success'
      });
    }
    renderStepView();
  }

  /* ================= 5. 布局定位（严格不溢出 safeRect，侧栏收起连续居中） ================= */
  function layoutScene(vp) {
    var w = (vp && vp.safeRect && vp.safeRect.width) ? vp.safeRect.width : (sceneEl.clientWidth || 660);
    var h = (vp && vp.safeRect && vp.safeRect.height) ? vp.safeRect.height : (sceneEl.clientHeight || 340);
    var midX = Math.round(w / 2);
    var benchBottom = Math.min(h - 10, Math.max(306, Math.round(h * 0.94)));

    if (state.taskId === 'prepare-ink') {
      var groupW = 520;
      var groupLeft = Math.max(8, Math.round((w - groupW) / 2));
      if (!inkBottleEl.classList.contains('is-dragging')) {
        inkBottleEl.style.left = groupLeft + 'px';
        inkBottleEl.style.top = Math.max(8, benchBottom - 154) + 'px';
      }
      if (!dropperEl.classList.contains('is-dragging')) {
        dropperEl.style.left = (groupLeft + 106) + 'px';
        dropperEl.style.top = Math.max(8, benchBottom - 166) + 'px';
      }
      beakerEl.style.left = (groupLeft + 204) + 'px';
      beakerEl.style.top = Math.max(8, benchBottom - 294) + 'px';
      if (!glassRodEl.classList.contains('is-dragging')) {
        glassRodEl.style.left = (groupLeft + 432) + 'px';
        glassRodEl.style.top = Math.max(8, benchBottom - 186) + 'px';
      }
    } else if (state.taskId === 'predict-soak') {
      var beakerTop = Math.max(38, Math.min(h - 294 - 6, benchBottom - 294));
      if (!state.celeryInBeaker) {
        // 烧杯 + 新鲜带叶芹菜左右均衡居中
        var pairW = 196 + 56 + 144;
        var pairLeft = Math.max(12, Math.round((w - pairW) / 2));
        beakerEl.style.left = pairLeft + 'px';
        beakerEl.style.top = beakerTop + 'px';
        if (!celeryEl.classList.contains('is-dragging')) {
          celeryEl.style.left = (pairLeft + 196 + 56) + 'px';
          celeryEl.style.top = Math.max(44, beakerTop + 40) + 'px';
        }
      } else if (state.compareBefore && state.soakDone) {
        // 前后对比并排居中（浸泡前参照卡 + 浸泡 15 分钟烧杯）
        var cmpW = 196 + 36 + 196;
        var cmpLeft = Math.max(12, Math.round((w - cmpW) / 2));
        compareCardEl.style.left = cmpLeft + 'px';
        compareCardEl.style.top = Math.max(40, beakerTop + 14) + 'px';
        beakerEl.style.left = (cmpLeft + 196 + 36) + 'px';
        beakerEl.style.top = beakerTop + 'px';
      } else {
        // 烧杯居中聚焦浸泡过程
        beakerEl.style.left = Math.round(midX - 196 / 2) + 'px';
        beakerEl.style.top = beakerTop + 'px';
      }
    } else if (state.taskId === 'cut-observe' && state.cutPhase === 'cut') {
      var cutW = 344 + 28 + 174;
      var cutLeft = Math.max(10, Math.round((w - cutW) / 2));
      var trayTop = Math.max(12, Math.min(h - 278 - 8, Math.round((h - 278) / 2)));
      trayEl.style.left = cutLeft + 'px';
      trayEl.style.top = trayTop + 'px';
      if (!scalpelEl.classList.contains('is-dragging')) {
        scalpelEl.style.left = (cutLeft + 344 + 28) + 'px';
        scalpelEl.style.top = Math.round(trayTop + 90) + 'px';
      }
    } else {
      // 步骤 3B & 步骤 4：微距横/纵切面双卡居中
      var boardW = 588;
      var boardH = 274;
      microBoardEl.style.left = Math.max(8, Math.round((w - boardW) / 2)) + 'px';
      microBoardEl.style.top = Math.max(12, Math.min(h - boardH - 8, Math.round((h - boardH) / 2))) + 'px';
    }
  }

  function relCenter(el) {
    var sr = sceneEl.getBoundingClientRect();
    var r = el.getBoundingClientRect();
    return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
  }

  function configureDropTargets() {
    if (state.taskId === 'prepare-ink' && !state.stirred) {
      var acceptIds = [];
      if (state.drops < 3) acceptIds.push('dropper');
      acceptIds.push('glass-rod');
      api.setActiveDropTarget({
        id: 'st-beaker-target',
        acceptDragIds: acceptIds,
        bleedPx: 10,
        getVisibleRect: function () { return beakerEl.getBoundingClientRect(); },
        getSnapPose: function (dragId) {
          var sr = sceneEl.getBoundingClientRect();
          var r = beakerEl.getBoundingClientRect();
          if (dragId === 'dropper') {
            return { x: r.left - sr.left + 64, y: Math.max(4, r.top - sr.top - 10) };
          }
          return { x: r.left - sr.left + 60, y: Math.max(4, r.top - sr.top + 20) };
        }
      });
    } else if (state.taskId === 'predict-soak' && state.predictionId && !state.celeryInBeaker) {
      api.setActiveDropTarget({
        id: 'st-beaker-celery',
        acceptDragIds: ['celery-stalk'],
        bleedPx: 10,
        getVisibleRect: function () { return beakerEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = beakerEl.getBoundingClientRect();
          return { x: r.left - sr.left + 26, y: r.top - sr.top + 8 };
        }
      });
    } else if (state.taskId === 'cut-observe' && state.cutPhase === 'cut' && !state.longCutDone) {
      api.setActiveDropTarget({
        id: 'st-tray-cut',
        acceptDragIds: ['scalpel'],
        bleedPx: 10,
        getVisibleRect: function () { return trayEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = trayEl.getBoundingClientRect();
          return { x: r.left - sr.left + 120, y: r.top - sr.top + 88 };
        }
      });
    } else {
      api.setActiveDropTarget(null);
    }
  }

  function updateGuideForStep() {
    if (state.taskId === 'prepare-ink' && state.drops < 3) {
      api.setGuideTarget({
        targetKey: 'st-drag-dropper',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(dropperEl); },
        getToPoint: function () {
          var c = relCenter(beakerEl);
          return { x: c.x, y: c.y - 36 };
        }
      });
    } else if (state.taskId === 'prepare-ink' && state.drops >= 3 && !state.stirred) {
      api.setGuideTarget({
        targetKey: 'st-drag-rod',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(glassRodEl); },
        getToPoint: function () { return relCenter(beakerEl); }
      });
    } else if (state.taskId === 'predict-soak' && state.predictionId && !state.celeryInBeaker) {
      api.setGuideTarget({
        targetKey: 'st-drag-celery',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(celeryEl); },
        getToPoint: function () { return relCenter(beakerEl); }
      });
    } else if (state.taskId === 'cut-observe' && state.cutPhase === 'cut' && !state.longCutDone) {
      api.setGuideTarget({
        targetKey: state.crossCutDone ? 'st-cut-long' : 'st-cut-cross',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(scalpelEl); },
        getToPoint: function () { return relCenter(trayEl); }
      });
    } else if (state.taskId === 'cut-observe' && state.cutPhase === 'observe' && (!state.crossMarked || !state.longMarked)) {
      api.setGuideTarget({
        targetKey: !state.crossMarked ? 'st-click-cross' : 'st-click-long',
        type: 'click',
        ready: true,
        getFromPoint: function () {
          return relCenter(!state.crossMarked ? crossStageEl : longStageEl);
        }
      });
    } else {
      api.setGuideTarget(null);
    }
  }

  function renderBottomControls() {
    var tid = state.taskId;
    if (tid === 'predict-soak') {
      if (!state.predictionId) {
        api.inquiry.renderPredict({
          prompt: '猜想浸泡 15 分钟后：',
          expectedId: 'veins-red',
          options: [
            { id: 'no-change', label: 'A. 芹菜没有变化' },
            { id: 'veins-red', label: 'B. 茎和叶脉变红' },
            { id: 'only-skin', label: 'C. 仅茎外皮沾红' }
          ],
          onSelect: function (opt) {
            state.predictionId = opt.id;
            state.predictionLabel = opt.label.replace(/^[A-C]\.\s*/, '');
            api.reportDirty(true);
            updateStep2Panel();
            api.setBottomActions([]);
            api.toast({
              message: '已记录猜想，请将新鲜芹菜拖入红墨水烧杯',
              priority: 'hint',
              tone: 'info'
            });
            renderStepView();
          }
        });
        return;
      }

      if (state.celeryInBeaker && !state.soakDone) {
        api.setBottomActions([
          {
            id: 'btn-soak',
            label: state.soakRunning ? '静置观察中...' : '静置 15 分钟',
            kind: 'blocking',
            disabled: state.soakRunning
          }
        ], { sequential: true });
        return;
      }

      api.setBottomActions([]);
      return;
    }

    if (tid === 'analyze-conclude') {
      if (state.concludeSolved) {
        api.setBottomActions([]);
        return;
      }
      api.inquiry.renderEvidenceChoice({
        prompt: '依据切面证据：',
        options: [
          {
            id: 'opt-transport',
            label: 'A. 茎内有细管向上运水',
            correct: true,
            feedback: '判断准确！横切小红点与纵切红细线是茎内运水的导管'
          },
          {
            id: 'opt-skin',
            label: 'B. 红水只沾在茎表皮',
            correct: false,
            feedback: '再看切面：红色点线都在茎的内部，并非只在表皮'
          },
          {
            id: 'opt-support',
            label: 'C. 茎只支撑不运水',
            correct: false,
            feedback: '再看记录表：红墨水已沿茎内部升至叶柄与叶脉'
          }
        ],
        onResult: function (res) {
          api.reportDirty(true);
          if (res && res.passed) {
            state.concludeSolved = true;
            api.completeSubstep();
            api.setFlowButton({ visible: true, mode: 'finish', disabled: false });
            renderStepView();
          }
        }
      });
      return;
    }

    api.setBottomActions([]);
  }

  function renderStepView() {
    var tid = state.taskId;
    var showBench = tid === 'prepare-ink' || tid === 'predict-soak';
    var showCut = tid === 'cut-observe' && state.cutPhase === 'cut';
    var showMicro = (tid === 'cut-observe' && state.cutPhase === 'observe') || tid === 'analyze-conclude';

    setVisible(timerWrapEl, tid === 'predict-soak');
    if (tid === 'predict-soak') {
      timerPillEl.classList.remove('is-running', 'is-done');
      if (state.soakRunning) timerPillEl.classList.add('is-running');
      else if (state.soakDone) timerPillEl.classList.add('is-done');
      if (!state.soakRunning && !state.soakDone) {
        timerPillEl.textContent = '静置时间：0 分钟';
      }
    }

    setVisible(beakerEl, showBench);
    setVisible(inkBottleEl, tid === 'prepare-ink');
    setVisible(dropperEl, tid === 'prepare-ink');
    setVisible(glassRodEl, tid === 'prepare-ink');
    setVisible(celeryEl, tid === 'predict-soak' && !state.celeryInBeaker);
    setVisible(compareCardEl, tid === 'predict-soak' && state.soakDone && state.compareBefore);

    setVisible(trayEl, showCut);
    setVisible(scalpelEl, showCut);
    setVisible(microBoardEl, showMicro);

    // 动态标注主视觉对象属性（确保每个步骤均有唯一可见 [data-tx-subject]）
    beakerEl.removeAttribute('data-tx-subject');
    trayEl.removeAttribute('data-tx-subject');
    microBoardEl.removeAttribute('data-tx-subject');
    if (showBench) beakerEl.setAttribute('data-tx-subject', 'beaker-250ml');
    else if (showCut) trayEl.setAttribute('data-tx-subject', 'dissection-tray');
    else microBoardEl.setAttribute('data-tx-subject', 'celery-sections');

    // 微距卡片状态更新
    if (showMicro) {
      crossCardEl.classList.toggle('is-done', state.crossMarked);
      crossCardEl.classList.toggle('is-active', tid === 'cut-observe' && !state.crossMarked);
      crossStatusEl.textContent = state.crossMarked ? '已标记小红点' : '待点标变化';
      crossFootEl.textContent = state.crossMarked
        ? '外弧整齐分布一圈红色小点'
        : '点击横切面上变红的小圆点';

      longCardEl.classList.toggle('is-done', state.longMarked);
      longCardEl.classList.toggle('is-active', tid === 'cut-observe' && state.crossMarked && !state.longMarked);
      longStatusEl.textContent = state.longMarked ? '已标记红细线' : '待点标变化';
      longFootEl.textContent = state.longMarked
        ? '内部可见连续平行的红色细线'
        : '点击纵切面中连续的红色细线';
    }

    // 右上角二态开关（克制原则：仅在对应观察解锁后开放）
    if (tid === 'predict-soak' && state.soakDone) {
      api.setTopToggles([
        {
          id: 'sw-compare',
          label: '前后对比',
          checked: state.compareBefore,
          onText: '开启',
          offText: '关闭',
          disabled: false
        }
      ]);
    } else if (showMicro && state.crossMarked && state.longMarked) {
      api.setTopToggles([
        {
          id: 'sw-annotation',
          label: '参考标注',
          trackKind: 'principle',
          checked: state.showAnnotation,
          onText: '显示',
          offText: '隐藏',
          disabled: false
        }
      ]);
    } else {
      api.setTopToggles([]);
    }

    if (showBench) renderBeakerCanvas();
    if (showCut) renderTrayCanvas();
    if (showMicro) {
      renderCrossCanvas();
      renderLongCanvas();
    }

    renderBottomControls();
    layoutScene(api.getViewport());
    configureDropTargets();
    updateGuideForStep();
  }

  function makePropInner(assetName, tagText) {
    return '<img class="st-prop-img" src="' + api.asset(assetName) + '" alt="">' +
      '<span class="st-prop-tag">' + tagText + '</span>';
  }

  var stageHooks = {
    mount: function (stageEl, shellApi, vp) {
      api = shellApi;

      // 预加载全部写实透明 WebP 精灵图
      sprites.beaker = loadSprite('beaker-250ml.webp', renderBeakerCanvas);
      sprites.inkBottle = loadSprite('red-ink-bottle.webp');
      sprites.dropper = loadSprite('dropper.webp');
      sprites.glassRod = loadSprite('glass-rod.webp');
      sprites.celeryStalk = loadSprite('celery-stalk.webp', renderBeakerCanvas);
      sprites.tray = loadSprite('dissection-tray.webp', renderTrayCanvas);
      sprites.scalpel = loadSprite('scalpel.webp');
      sprites.celeryCross = loadSprite('celery-cross.webp', renderCrossCanvas);
      sprites.celeryLong = loadSprite('celery-long.webp', renderLongCanvas);

      sceneEl = document.createElement('div');
      sceneEl.className = 'st-scene';
      stageEl.appendChild(sceneEl);

      // 步骤 2 显性时间尺度胶囊
      timerWrapEl = document.createElement('div');
      timerWrapEl.id = 'stTimerWrap';
      timerWrapEl.className = 'st-timer-wrap is-hidden';
      timerPillEl = document.createElement('span');
      timerPillEl.id = 'stTimerPill';
      timerPillEl.className = 'st-timer-pill';
      timerPillEl.textContent = '静置时间：0 分钟';
      timerWrapEl.appendChild(timerPillEl);
      sceneEl.appendChild(timerWrapEl);

      // 红墨水试剂瓶
      inkBottleEl = document.createElement('button');
      inkBottleEl.type = 'button';
      inkBottleEl.id = 'stInkBottle';
      inkBottleEl.className = 'st-equip st-ink-bottle is-clickable';
      inkBottleEl.setAttribute('data-tx-equip', 'red-ink-bottle');
      inkBottleEl.setAttribute('aria-label', '红墨水滴瓶');
      inkBottleEl.innerHTML = makePropInner('red-ink-bottle.webp', '红墨水瓶');
      inkBottleEl.addEventListener('click', function () {
        api.runBoundary(function () {
          if (state.taskId !== 'prepare-ink') return;
          api.toast({
            message: '请拖动或点击胶头滴管向烧杯滴入红墨水',
            priority: 'hint',
            tone: 'info'
          });
        });
      });
      sceneEl.appendChild(inkBottleEl);

      // 胶头滴管（可拖拽 + 点击等价）
      dropperEl = document.createElement('button');
      dropperEl.type = 'button';
      dropperEl.id = 'stDropper';
      dropperEl.className = 'st-equip st-dropper is-draggable';
      dropperEl.setAttribute('data-tx-equip', 'dropper');
      dropperEl.innerHTML = makePropInner('dropper.webp', '胶头滴管');
      dropperEl.addEventListener('click', function () {
        api.runBoundary(function () {
          if (state.taskId === 'prepare-ink' && state.drops >= 3) {
            handleDripInk();
          }
        });
      });
      sceneEl.appendChild(dropperEl);

      // 250 mL 高硼硅玻璃烧杯（复合体：底层 Canvas 液体与芹菜 + 顶层玻璃折射层）
      beakerEl = document.createElement('div');
      beakerEl.id = 'stBeaker';
      beakerEl.className = 'st-equip st-beaker';
      beakerEl.setAttribute('data-tx-subject', 'beaker-250ml');
      beakerEl.setAttribute('data-tx-equip', 'beaker-250ml');
      var beakerStage = document.createElement('div');
      beakerStage.className = 'st-beaker-stage';
      beakerCanvas = document.createElement('canvas');
      beakerCanvas.id = 'stBeakerCanvas';
      beakerCanvas.className = 'st-beaker-canvas';
      beakerCanvas.width = BEAKER_W * 2;
      beakerCanvas.height = BEAKER_H * 2;
      beakerStage.appendChild(beakerCanvas);
      beakerGlassImg = document.createElement('img');
      beakerGlassImg.className = 'st-beaker-glass';
      beakerGlassImg.src = api.asset('beaker-250ml.webp');
      beakerGlassImg.alt = '';
      beakerStage.appendChild(beakerGlassImg);
      beakerEl.appendChild(beakerStage);
      var beakerTag = document.createElement('span');
      beakerTag.className = 'st-prop-tag';
      beakerTag.textContent = '250 mL 烧杯';
      beakerEl.appendChild(beakerTag);
      sceneEl.appendChild(beakerEl);

      // 实验室玻璃搅拌棒（可拖拽 + 点击等价）
      glassRodEl = document.createElement('button');
      glassRodEl.type = 'button';
      glassRodEl.id = 'stGlassRod';
      glassRodEl.className = 'st-equip st-glass-rod is-draggable';
      glassRodEl.setAttribute('data-tx-equip', 'glass-rod');
      glassRodEl.innerHTML = makePropInner('glass-rod.webp', '玻璃棒');
      sceneEl.appendChild(glassRodEl);

      // 新鲜带叶芹菜茎（步骤 2 可拖拽 + 点击等价）
      celeryEl = document.createElement('button');
      celeryEl.type = 'button';
      celeryEl.id = 'stCelery';
      celeryEl.className = 'st-equip st-celery is-draggable is-hidden';
      celeryEl.setAttribute('data-tx-equip', 'celery-stalk');
      celeryEl.innerHTML = makePropInner('celery-stalk.webp', '新鲜带叶芹菜');
      celeryEl.addEventListener('click', function () {
        api.runBoundary(function () {
          if (state.taskId === 'predict-soak' && !state.predictionId) {
            handlePlaceCelery();
          }
        });
      });
      sceneEl.appendChild(celeryEl);

      // 步骤 2 前后对比参照卡
      compareCardEl = document.createElement('div');
      compareCardEl.id = 'stCompareCard';
      compareCardEl.className = 'st-compare-card is-hidden';
      compareCardEl.innerHTML =
        '<div class="st-compare-title">浸泡前（0 分钟参照）</div>' +
        '<img class="st-compare-img" src="' + api.asset('celery-stalk.webp') + '" alt="">' +
        '<div class="st-compare-note">叶柄翠绿，叶脉无红色</div>';
      sceneEl.appendChild(compareCardEl);

      // 步骤 3A：白色陶瓷解剖盘
      trayEl = document.createElement('div');
      trayEl.id = 'stTray';
      trayEl.className = 'st-equip st-tray is-hidden';
      trayEl.setAttribute('data-tx-equip', 'dissection-tray');
      var trayFrame = document.createElement('div');
      trayFrame.className = 'st-tray-frame';
      var trayBg = document.createElement('img');
      trayBg.className = 'st-tray-bg';
      trayBg.src = api.asset('dissection-tray.webp');
      trayBg.alt = '';
      trayFrame.appendChild(trayBg);
      trayCanvas = document.createElement('canvas');
      trayCanvas.id = 'stTrayCanvas';
      trayCanvas.className = 'st-tray-canvas';
      trayCanvas.width = TRAY_W * 2;
      trayCanvas.height = TRAY_H * 2;
      trayFrame.appendChild(trayCanvas);
      trayEl.appendChild(trayFrame);
      var trayTag = document.createElement('span');
      trayTag.className = 'st-prop-tag';
      trayTag.textContent = '白色陶瓷解剖盘';
      trayEl.appendChild(trayTag);
      sceneEl.appendChild(trayEl);

      // 步骤 3A：不锈钢实验室解剖刀
      scalpelEl = document.createElement('button');
      scalpelEl.type = 'button';
      scalpelEl.id = 'stScalpel';
      scalpelEl.className = 'st-equip st-scalpel is-draggable is-hidden';
      scalpelEl.setAttribute('data-tx-equip', 'scalpel');
      scalpelEl.innerHTML = makePropInner('scalpel.webp', '不锈钢解剖刀');
      sceneEl.appendChild(scalpelEl);

      // 步骤 3B & 4：横切面与纵切面双微距观察板
      microBoardEl = document.createElement('div');
      microBoardEl.id = 'stMicroBoard';
      microBoardEl.className = 'st-micro-board is-hidden';

      // 左卡：横切面
      crossCardEl = document.createElement('div');
      crossCardEl.id = 'stCrossCard';
      crossCardEl.className = 'st-section-card';
      crossCardEl.setAttribute('data-tx-equip', 'celery-cross');
      var crossHead = document.createElement('div');
      crossHead.className = 'st-section-head';
      var crossTitle = document.createElement('span');
      crossTitle.className = 'st-section-title';
      crossTitle.textContent = '茎的横切面';
      crossStatusEl = document.createElement('span');
      crossStatusEl.id = 'stCrossStatus';
      crossStatusEl.className = 'st-section-status';
      crossStatusEl.textContent = '待点标变化';
      crossHead.appendChild(crossTitle);
      crossHead.appendChild(crossStatusEl);
      crossCardEl.appendChild(crossHead);

      crossStageEl = document.createElement('div');
      crossStageEl.id = 'stCrossStage';
      crossStageEl.className = 'st-section-stage';
      crossStageEl.setAttribute('role', 'button');
      crossStageEl.setAttribute('tabindex', '0');
      crossStageEl.setAttribute('aria-label', '芹菜茎横切面，点击外弧红色小点进行标记');
      crossCanvas = document.createElement('canvas');
      crossCanvas.id = 'stCrossCanvas';
      crossCanvas.className = 'st-section-canvas';
      crossCanvas.width = SEC_W * 2;
      crossCanvas.height = SEC_H * 2;
      crossStageEl.appendChild(crossCanvas);
      crossStageEl.addEventListener('click', function (ev) {
        api.runBoundary(function () { handleCrossClick(ev, false); });
      });
      crossStageEl.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          api.runBoundary(function () { handleCrossClick(null, true); });
        }
      });
      crossCardEl.appendChild(crossStageEl);

      crossFootEl = document.createElement('div');
      crossFootEl.className = 'st-section-foot';
      crossFootEl.textContent = '点击横切面上变红的小圆点';
      crossCardEl.appendChild(crossFootEl);
      microBoardEl.appendChild(crossCardEl);

      // 右卡：纵切面
      longCardEl = document.createElement('div');
      longCardEl.id = 'stLongCard';
      longCardEl.className = 'st-section-card';
      longCardEl.setAttribute('data-tx-equip', 'celery-long');
      var longHead = document.createElement('div');
      longHead.className = 'st-section-head';
      var longTitle = document.createElement('span');
      longTitle.className = 'st-section-title';
      longTitle.textContent = '茎的纵切面';
      longStatusEl = document.createElement('span');
      longStatusEl.id = 'stLongStatus';
      longStatusEl.className = 'st-section-status';
      longStatusEl.textContent = '待点标变化';
      longHead.appendChild(longTitle);
      longHead.appendChild(longStatusEl);
      longCardEl.appendChild(longHead);

      longStageEl = document.createElement('div');
      longStageEl.id = 'stLongStage';
      longStageEl.className = 'st-section-stage';
      longStageEl.setAttribute('role', 'button');
      longStageEl.setAttribute('tabindex', '0');
      longStageEl.setAttribute('aria-label', '芹菜茎纵切面，点击连续红色细线进行标记');
      longCanvas = document.createElement('canvas');
      longCanvas.id = 'stLongCanvas';
      longCanvas.className = 'st-section-canvas';
      longCanvas.width = SEC_W * 2;
      longCanvas.height = SEC_H * 2;
      longStageEl.appendChild(longCanvas);
      longStageEl.addEventListener('click', function (ev) {
        api.runBoundary(function () { handleLongClick(ev, false); });
      });
      longStageEl.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          api.runBoundary(function () { handleLongClick(null, true); });
        }
      });
      longCardEl.appendChild(longStageEl);

      longFootEl = document.createElement('div');
      longFootEl.className = 'st-section-foot';
      longFootEl.textContent = '点击纵切面中连续的红色细线';
      longCardEl.appendChild(longFootEl);
      microBoardEl.appendChild(longCardEl);

      sceneEl.appendChild(microBoardEl);

      // 注册全部拖拽器材（同时支持拖拽吸附与点击/键盘等价操作）
      api.registerDraggable({
        id: 'dropper',
        el: dropperEl,
        ariaLabel: '胶头滴管，拖至烧杯上方或点击向清水滴入红墨水',
        getVisibleRect: function () { return dropperEl.getBoundingClientRect(); },
        onTap: handleDripInk
      });

      api.registerDraggable({
        id: 'glass-rod',
        el: glassRodEl,
        ariaLabel: '玻璃棒，拖至烧杯内或点击搅拌红墨水',
        getVisibleRect: function () { return glassRodEl.getBoundingClientRect(); },
        onTap: handleStirBeaker
      });

      api.registerDraggable({
        id: 'celery-stalk',
        el: celeryEl,
        ariaLabel: '新鲜带叶芹菜，拖至烧杯或点击放入红墨水浸泡',
        getVisibleRect: function () { return celeryEl.getBoundingClientRect(); },
        onTap: handlePlaceCelery
      });

      api.registerDraggable({
        id: 'scalpel',
        el: scalpelEl,
        ariaLabel: '不锈钢解剖刀，拖至解剖盘虚线或点击平稳切开芹菜茎',
        getVisibleRect: function () { return scalpelEl.getBoundingClientRect(); },
        onTap: handleCutCelery
      });

      layoutScene(vp);
    },

    onViewportResize: function (vp) {
      layoutScene(vp);
    },

    onStepEnter: function (info) {
      clearAsyncWork();
      state.taskId = info.taskId;

      if (info.taskId === 'prepare-ink') {
        updateStep1Panel();
      } else if (info.taskId === 'predict-soak') {
        state.drops = 3;
        state.stirred = true;
        state.mixLevel = 1;
        state.predictionId = null;
        state.predictionLabel = '';
        state.celeryInBeaker = false;
        state.soakDone = false;
        state.soakProgress = 0;
        state.soakMinutes = 0;
        state.compareBefore = false;
        updateStep2Panel();
      } else if (info.taskId === 'cut-observe') {
        state.cutPhase = 'cut';
        state.crossCutDone = false;
        state.longCutDone = false;
        state.crossMarked = false;
        state.longMarked = false;
        state.wrongCrossPt = null;
        state.wrongLongPt = null;
        state.showAnnotation = false;
        updateStep34Tables();
        api.toast({
          message: '拖解剖刀沿虚线切开芹菜茎，注意远离手指平稳操作',
          priority: 'hint',
          tone: 'info'
        });
      } else if (info.taskId === 'analyze-conclude') {
        state.cutPhase = 'observe';
        state.crossCutDone = true;
        state.longCutDone = true;
        state.crossMarked = true;
        state.longMarked = true;
        state.concludeSolved = false;
        updateStep34Tables();
      }

      renderStepView();
    },

    onToggleChange: function (toggleId, checked) {
      if (toggleId === 'sw-compare' && state.taskId === 'predict-soak' && state.soakDone) {
        state.compareBefore = !!checked;
        api.reportDirty(true);
        api.toast({
          message: state.compareBefore
            ? '已展开浸泡前后对比，请观察叶柄和叶脉的颜色变化'
            : '已关闭浸泡前后对比',
          priority: 'hint',
          tone: 'info'
        });
        renderStepView();
        return;
      }

      if (toggleId === 'sw-annotation' && state.crossMarked && state.longMarked) {
        state.showAnnotation = !!checked;
        api.reportDirty(true);
        api.toast({
          message: state.showAnnotation
            ? '已显示参考标注：红色点线即茎内运输水分的导管'
            : '已隐藏参考标注',
          priority: 'hint',
          tone: 'info'
        });
        renderStepView();
      }
    },

    onActionClick: function (actionId) {
      if (actionId === 'btn-soak') {
        handleStartSoak();
      }
    },

    onDropRejected: function (dragId) {
      if (dragId === 'dropper' && state.taskId === 'prepare-ink' && state.drops >= 3) {
        api.toast({ message: '已滴足 3 滴红墨水，请用玻璃棒搅拌均匀', priority: 'feedback', tone: 'warning' });
      } else if (dragId === 'celery-stalk' && state.taskId === 'predict-soak' && !state.predictionId) {
        api.toast({ message: '请先在下方选择你的猜想，再放入芹菜', priority: 'feedback', tone: 'danger' });
      } else if (dragId === 'scalpel' && state.taskId === 'cut-observe') {
        api.toast({ message: '请沿虚线标线平稳切开，注意用刀安全', priority: 'feedback', tone: 'warning' });
      } else {
        api.toast({ message: '请将器材拖至目标区域边缘后松手', priority: 'hint', tone: 'info' });
      }
      layoutScene(api.getViewport());
    },

    onDropAccepted: function (dragId) {
      if (dragId === 'dropper' && state.taskId === 'prepare-ink') {
        layoutScene(api.getViewport());
        handleDripInk();
      } else if (dragId === 'glass-rod' && state.taskId === 'prepare-ink') {
        layoutScene(api.getViewport());
        handleStirBeaker();
      } else if (dragId === 'celery-stalk' && state.taskId === 'predict-soak') {
        handlePlaceCelery();
      } else if (dragId === 'scalpel' && state.taskId === 'cut-observe') {
        layoutScene(api.getViewport());
        handleCutCelery();
      }
    },

    onResetExperiment: function () {
      clearAsyncWork();
      state.taskId = 'prepare-ink';
      state.drops = 0;
      state.stirred = false;
      state.stirPhase = 0;
      state.dropAnim = 0;
      state.mixLevel = 0;
      state.predictionId = null;
      state.predictionLabel = '';
      state.celeryInBeaker = false;
      state.soakDone = false;
      state.soakProgress = 0;
      state.soakMinutes = 0;
      state.compareBefore = false;
      state.cutPhase = 'cut';
      state.crossCutDone = false;
      state.longCutDone = false;
      state.cutAnimKind = '';
      state.cutAnimProgress = 0;
      state.crossMarked = false;
      state.longMarked = false;
      state.wrongCrossPt = null;
      state.wrongLongPt = null;
      state.showAnnotation = false;
      state.concludeSolved = false;
      updateStep1Panel();
      updateStep2Panel();
      updateStep34Tables();
      renderStepView();
    }
  };

  global.ExperimentShell.mount({
    title: content.meta.title,
    resetMode: content.meta.resetMode,
    meta: content.meta,
    tasks: content.tasks,
    summary: content.summary,
    stage: stageHooks
  });
})(window);
