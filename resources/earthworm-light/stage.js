(function (global) {
  'use strict';

  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var api = null;
  var engine = null;
  var zoneCounters = null;
  var sceneEl = null;

  // 舞台 DOM 元素
  var topStatusEl = null;
  var roundBadgeEl = null;
  var timerBadgeEl = null;
  var lightBeamEl = null;
  var boxEl = null;
  var boxFrameEl = null;
  var boxBgImg = null;
  var boxHandleEl = null;
  var boxCanvas = null;
  var zoneBarEl = null;
  var dishEl = null;
  var darkCoverEl = null;
  var clearCoverEl = null;
  var counterBarEl = null;
  var chartCardEl = null;
  var habitatEl = null;
  var habitatCanvas = null;

  // 预加载 7 张写实棚拍精灵图
  var sprites = {
    soilWet: null,
    darkCover: null,
    clearCover: null,
    earthworm: null,
    soilHabitat: null
  };

  function loadSprite(name, onReady) {
    return api.loadAssetImage(name, onReady);
  }

  // 画布内腔坐标系（画布尺寸 290x204，内底湿土区 x=18..272, y=16..188，中线 x=145）
  // 三区等分虚线位于湿土区 33.3%（x=103）与 66.7%（x=187），对称分布于中线两侧
  // 基准姿态按默认“左明右暗”（darkSide = 'right'）定义；对调明暗时按中线 x=145 镜像目标姿态
  var CANVAS_W = 290;
  var CANVAS_H = 204;
  var SOIL_RECT = { x: 18, y: 16, w: 254, h: 172 };
  var DIV_LEFT_X = 103;
  var DIV_RIGHT_X = 187;

  // 10 条蚯蚓初始置于实验盒中央分界线（自然朝向与翻转交错，避免机械克隆感）
  var POSE_CENTER = [
    { x: 140, y: 33, a: -22, flip: false },
    { x: 150, y: 48, a: 28, flip: true },
    { x: 141, y: 64, a: 16, flip: false },
    { x: 149, y: 80, a: -26, flip: true },
    { x: 142, y: 96, a: 32, flip: false },
    { x: 148, y: 112, a: -18, flip: true },
    { x: 140, y: 128, a: 24, flip: false },
    { x: 150, y: 144, a: -30, flip: true },
    { x: 142, y: 159, a: 14, flip: false },
    { x: 148, y: 173, a: -20, flip: true }
  ];

  // 3 轮分布姿态严格落于各自安全区带（左区 x∈[41,81]、中区 x∈[128,162]、右区 x∈[209,249]），
  // 保证每条蚯蚓本体与计数环均远离 33.3%(103) / 66.7%(187) 虚线，无任何跨线歧义
  var ROUND_SPECS = [
    {
      round: 1,
      counts: { light: 1, mid: 1, dark: 8 },
      poses: [
        { x: 58, y: 102, a: -24, flip: false, zone: 'light' },
        { x: 146, y: 94, a: 36, flip: true, zone: 'mid' },
        { x: 214, y: 34, a: 32, flip: false, zone: 'dark' },
        { x: 247, y: 40, a: -44, flip: true, zone: 'dark' },
        { x: 219, y: 70, a: -38, flip: true, zone: 'dark' },
        { x: 248, y: 80, a: 52, flip: false, zone: 'dark' },
        { x: 213, y: 108, a: 46, flip: false, zone: 'dark' },
        { x: 244, y: 118, a: -28, flip: true, zone: 'dark' },
        { x: 217, y: 146, a: -42, flip: true, zone: 'dark' },
        { x: 245, y: 164, a: 22, flip: false, zone: 'dark' }
      ]
    },
    {
      round: 2,
      counts: { light: 1, mid: 0, dark: 9 },
      poses: [
        { x: 64, y: 76, a: 34, flip: true, zone: 'light' },
        { x: 215, y: 31, a: -34, flip: false, zone: 'dark' },
        { x: 248, y: 35, a: 48, flip: true, zone: 'dark' },
        { x: 212, y: 63, a: 42, flip: true, zone: 'dark' },
        { x: 247, y: 70, a: -50, flip: false, zone: 'dark' },
        { x: 220, y: 97, a: -24, flip: false, zone: 'dark' },
        { x: 249, y: 105, a: 38, flip: true, zone: 'dark' },
        { x: 213, y: 132, a: 54, flip: true, zone: 'dark' },
        { x: 246, y: 140, a: -32, flip: false, zone: 'dark' },
        { x: 228, y: 168, a: 16, flip: true, zone: 'dark' }
      ]
    },
    {
      round: 3,
      counts: { light: 2, mid: 1, dark: 7 },
      poses: [
        { x: 54, y: 62, a: 28, flip: false, zone: 'light' },
        { x: 68, y: 138, a: -36, flip: true, zone: 'light' },
        { x: 143, y: 108, a: -28, flip: false, zone: 'mid' },
        { x: 216, y: 36, a: -40, flip: true, zone: 'dark' },
        { x: 247, y: 48, a: 44, flip: false, zone: 'dark' },
        { x: 214, y: 78, a: 34, flip: false, zone: 'dark' },
        { x: 246, y: 92, a: -52, flip: true, zone: 'dark' },
        { x: 218, y: 122, a: -26, flip: true, zone: 'dark' },
        { x: 248, y: 138, a: 30, flip: false, zone: 'dark' },
        { x: 224, y: 166, a: -18, flip: false, zone: 'dark' }
      ]
    }
  ];

  function clonePoses(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      out.push({
        x: arr[i].x,
        y: arr[i].y,
        a: arr[i].a,
        flip: !!arr[i].flip,
        zone: arr[i].zone || 'mid'
      });
    }
    return out;
  }

  function getOrientedRoundPoses(roundIdx, darkSide) {
    var spec = ROUND_SPECS[Math.max(0, Math.min(ROUND_SPECS.length - 1, roundIdx))];
    var out = [];
    for (var i = 0; i < spec.poses.length; i++) {
      var p = spec.poses[i];
      if (darkSide === 'left') {
        out.push({
          x: CANVAS_W - p.x,
          y: p.y,
          a: -p.a,
          flip: !p.flip,
          zone: p.zone
        });
      } else {
        out.push({
          x: p.x,
          y: p.y,
          a: p.a,
          flip: !!p.flip,
          zone: p.zone
        });
      }
    }
    return out;
  }

  var state = {
    taskId: 'setup-env',
    rightDry: false,
    wormsPlaced: false,
    darkPlaced: false,
    clearPlaced: false,
    predicted: false,
    currentRound: 1,
    timerRunning: false,
    timerDone: false,
    coverOpen: false,
    allTrialsDone: false,
    concludeSolved: false,
    released: false,
    worms: clonePoses(POSE_CENTER),
    markedWormIds: []
  };

  function setVisible(el, vis) {
    if (!el) return;
    if (vis) el.classList.remove('is-hidden');
    else el.classList.add('is-hidden');
  }

  function getEnvGroups() {
    var sides = engine ? engine.getSides() : { darkSide: 'right', lightSide: 'left' };
    var leftLight = sides.lightSide === 'left' ? '明亮' : '黑暗';
    var rightLight = sides.lightSide === 'right' ? '明亮' : '黑暗';
    return [
      { id: 'left', label: '盒左侧', conditions: { light: leftLight, moisture: '湿润' } },
      { id: 'right', label: '盒右侧', conditions: { light: rightLight, moisture: state.rightDry ? '干燥' : '湿润' } }
    ];
  }

  function getTrialTableOptions() {
    return {
      title: '蚯蚓分布实验记录表',
      columns: [
        { key: 'round', label: '次数' },
        { key: 'light', label: '明亮端', align: 'center' },
        { key: 'mid', label: '中间', align: 'center' },
        { key: 'dark', label: '黑暗端', align: 'right' }
      ],
      minRows: 3,
      roundKey: 'round',
      placeholderText: '待记录',
      mapRow: function (rec) {
        return {
          round: rec.label || ('第' + rec.round + '次'),
          light: rec.light !== undefined ? String(rec.light) : '',
          mid: rec.mid !== undefined ? String(rec.mid) : '',
          dark: rec.dark !== undefined ? String(rec.dark) : ''
        };
      }
    };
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

  function drawEarthwormSprite(ctx, x, y, angleDeg, w, h, markNum, flipX) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleDeg * Math.PI / 180);
    if (flipX) {
      ctx.scale(-1, 1);
    }

    // 接触微投影增强在湿润腐殖土上的立体贴合感
    ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
    ctx.beginPath();
    ctx.ellipse(0, 2, w * 0.42, h * 0.36, 0, 0, Math.PI * 2);
    ctx.fill();

    if (sprites.earthworm && sprites.earthworm.complete && sprites.earthworm.naturalWidth > 0) {
      ctx.drawImage(sprites.earthworm, -w / 2, -h / 2, w, h);
    }
    ctx.restore();

    if (markNum > 0) {
      ctx.save();
      ctx.strokeStyle = '#3C94FF';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(x, y, 13, 0, Math.PI * 2);
      ctx.stroke();

      // 序号徽章朝远离虚线边界的外侧偏移，杜绝视觉跨区
      var badgeOffsetX = x < DIV_LEFT_X ? -9 : 9;
      var badgeX = x + badgeOffsetX;
      var badgeY = y - 9;

      ctx.fillStyle = '#3C94FF';
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(markNum), badgeX, badgeY);
      ctx.restore();
    }
  }

  function renderBoxCanvas() {
    if (!boxCanvas) return true;
    return api.renderCanvas2d(boxCanvas, function (ctx) {
      var sides = engine ? engine.getSides() : { darkSide: 'right', lightSide: 'left' };
      var darkOnRight = sides.darkSide === 'right';

      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

      // 1. 盒底已铺匀的真实湿润腐殖土（自然嵌入实验盒内腔底面，保留盒壁立体倒角）
      ctx.save();
      drawRoundedRectPath(ctx, SOIL_RECT.x, SOIL_RECT.y, SOIL_RECT.w, SOIL_RECT.h, 6);
      ctx.clip();
      if (sprites.soilWet && sprites.soilWet.complete && sprites.soilWet.naturalWidth > 0) {
        ctx.drawImage(sprites.soilWet, SOIL_RECT.x, SOIL_RECT.y, SOIL_RECT.w, SOIL_RECT.h);
      } else {
        ctx.fillStyle = '#3E2E22';
        ctx.fillRect(SOIL_RECT.x, SOIL_RECT.y, SOIL_RECT.w, SOIL_RECT.h);
      }

      // 若在步骤 1 误将右侧改为干土，右半侧呈浅棕干燥土色以直觉提示双变量干扰
      if (state.taskId === 'setup-env' && state.rightDry) {
        ctx.fillStyle = 'rgba(216, 186, 146, 0.56)';
        ctx.fillRect(CANVAS_W / 2, SOIL_RECT.y, SOIL_RECT.w / 2, SOIL_RECT.h);
        ctx.save();
        drawRoundedRectPath(ctx, CANVAS_W / 2 + 24, SOIL_RECT.y + SOIL_RECT.h - 28, 82, 20, 10);
        ctx.fillStyle = 'rgba(252, 81, 85, 0.90)';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('干燥土壤', CANVAS_W / 2 + 65, SOIL_RECT.y + SOIL_RECT.h - 18);
        ctx.restore();
      }

      // 内壁柔和压暗模拟湿土真实厚度与盒腔景深
      var topShade = ctx.createLinearGradient(0, SOIL_RECT.y, 0, SOIL_RECT.y + 18);
      topShade.addColorStop(0, 'rgba(0, 0, 0, 0.42)');
      topShade.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = topShade;
      ctx.fillRect(SOIL_RECT.x, SOIL_RECT.y, SOIL_RECT.w, 18);

      var leftShade = ctx.createLinearGradient(SOIL_RECT.x, 0, SOIL_RECT.x + 14, 0);
      leftShade.addColorStop(0, 'rgba(0, 0, 0, 0.28)');
      leftShade.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = leftShade;
      ctx.fillRect(SOIL_RECT.x, SOIL_RECT.y, 14, SOIL_RECT.h);
      ctx.restore();

      // 2. 分区参考虚线（放置态显示中央分界线；揭盖计数态及步骤 3 结论分析态保持 33.3%/66.7% 三区等分虚线）
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
      ctx.lineWidth = 1.2;
      if ((state.taskId === 'predict-observe' && state.coverOpen) || state.taskId === 'analyze-conclude') {
        ctx.beginPath();
        ctx.moveTo(DIV_LEFT_X, SOIL_RECT.y + 4);
        ctx.lineTo(DIV_LEFT_X, SOIL_RECT.y + SOIL_RECT.h - 4);
        ctx.moveTo(DIV_RIGHT_X, SOIL_RECT.y + 4);
        ctx.lineTo(DIV_RIGHT_X, SOIL_RECT.y + SOIL_RECT.h - 4);
        ctx.stroke();
      } else {
        ctx.beginPath();
        ctx.moveTo(CANVAS_W / 2, SOIL_RECT.y + 4);
        ctx.lineTo(CANVAS_W / 2, SOIL_RECT.y + SOIL_RECT.h - 4);
        ctx.stroke();
      }
      ctx.restore();

      // 3. 10 条真实蚯蚓标本（体节与环带清晰，自然朝向与翻转交错，随计数标记显示序号环）
      if (state.wormsPlaced && !state.released) {
        for (var i = 0; i < state.worms.length; i++) {
          var w = state.worms[i];
          var markOrder = state.coverOpen && state.taskId === 'predict-observe'
            ? (state.markedWormIds.indexOf(i) + 1)
            : 0;
          drawEarthwormSprite(ctx, w.x, w.y, w.a, 36, 13, markOrder, !!w.flip);
        }
      }

      // 4. 明暗对比盒盖（仅在已盖盖且未揭开时绘制；对调明暗时仅左右互换盒盖，盒体与把手固定不动）
      var showCovers = !state.coverOpen && (state.taskId === 'setup-env' || state.taskId === 'predict-observe');
      var clearX = darkOnRight ? 0 : (CANVAS_W / 2);
      var darkX = darkOnRight ? (CANVAS_W / 2) : 0;

      if (showCovers && state.clearPlaced) {
        ctx.save();
        drawRoundedRectPath(ctx, clearX, 0, CANVAS_W / 2, CANVAS_H, 5);
        ctx.clip();
        var glassGrad = ctx.createLinearGradient(clearX, 0, clearX + CANVAS_W / 2, CANVAS_H);
        glassGrad.addColorStop(0, 'rgba(255, 252, 234, 0.24)');
        glassGrad.addColorStop(0.45, 'rgba(255, 255, 255, 0.14)');
        glassGrad.addColorStop(1, 'rgba(204, 236, 250, 0.12)');
        ctx.fillStyle = glassGrad;
        ctx.fillRect(clearX, 0, CANVAS_W / 2, CANVAS_H);
        if (sprites.clearCover && sprites.clearCover.complete && sprites.clearCover.naturalWidth > 0) {
          ctx.globalAlpha = 0.36;
          ctx.drawImage(sprites.clearCover, clearX, 0, CANVAS_W / 2, CANVAS_H);
        }
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(176, 218, 234, 0.80)';
        ctx.lineWidth = 2;
        ctx.strokeRect(clearX + 1, 1, CANVAS_W / 2 - 2, CANVAS_H - 2);
        ctx.restore();

        ctx.save();
        drawRoundedRectPath(ctx, clearX + 12, CANVAS_H - 28, 72, 20, 10);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.fill();
        ctx.fillStyle = '#B86B00';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('明亮一端', clearX + 48, CANVAS_H - 18);
        ctx.restore();
      }

      if (showCovers && state.darkPlaced) {
        ctx.save();
        drawRoundedRectPath(ctx, darkX, 0, CANVAS_W / 2, CANVAS_H, 5);
        ctx.clip();
        if (sprites.darkCover && sprites.darkCover.complete && sprites.darkCover.naturalWidth > 0) {
          ctx.drawImage(sprites.darkCover, darkX, 0, CANVAS_W / 2, CANVAS_H);
        } else {
          ctx.fillStyle = '#1E232A';
          ctx.fillRect(darkX, 0, CANVAS_W / 2, CANVAS_H);
        }
        ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.font = 'bold 13px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('不透光黑纸盖', darkX + CANVAS_W / 4, CANVAS_H * 0.45);
        ctx.fillStyle = 'rgba(203, 213, 225, 0.88)';
        ctx.font = '11px sans-serif';
        ctx.fillText('黑暗一端', darkX + CANVAS_W / 4, CANVAS_H * 0.57);
        ctx.restore();
      }

      // 5. 步骤 4 放回完成状态提示
      if (state.released) {
        ctx.save();
        drawRoundedRectPath(ctx, CANVAS_W / 2 - 96, CANVAS_H / 2 - 18, 192, 36, 18);
        ctx.fillStyle = 'rgba(12, 204, 140, 0.94)';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('蚯蚓已放回湿润土壤', CANVAS_W / 2, CANVAS_H / 2);
        ctx.restore();
      }
    });
  }

  function renderHabitatCanvas() {
    if (!habitatCanvas) return true;
    return api.renderCanvas2d(habitatCanvas, function (ctx) {
      var W = 192;
      var H = 188;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (sprites.soilHabitat && sprites.soilHabitat.complete && sprites.soilHabitat.naturalWidth > 0) {
        ctx.drawImage(sprites.soilHabitat, 4, 2, W - 8, H - 4);
      }
      if (state.released) {
        var pts = [
          { x: 64, y: 74, a: 16 },
          { x: 112, y: 84, a: -18 },
          { x: 138, y: 112, a: 22 },
          { x: 82, y: 122, a: -12 },
          { x: 118, y: 138, a: 10 }
        ];
        for (var i = 0; i < pts.length; i++) {
          drawEarthwormSprite(ctx, pts[i].x, pts[i].y, pts[i].a, 38, 14, 0);
        }
      }
    });
  }

  function computeAverageStats() {
    var trials = engine ? engine.getTrials() : [];
    if (!trials.length) {
      return { light: 1.3, mid: 0.7, dark: 8.0 };
    }
    var sumL = 0;
    var sumM = 0;
    var sumD = 0;
    for (var i = 0; i < trials.length; i++) {
      var rc = trials[i].rawCounts || {};
      sumL += Number(rc.light) || 0;
      sumM += Number(rc.mid) || 0;
      sumD += Number(rc.dark) || 0;
    }
    var n = trials.length;
    return {
      light: Math.round((sumL / n) * 10) / 10,
      mid: Math.round((sumM / n) * 10) / 10,
      dark: Math.round((sumD / n) * 10) / 10
    };
  }

  function renderChartCard() {
    var avg = computeAverageStats();
    var maxH = 92;
    var hLight = Math.max(8, Math.round((avg.light / 10) * maxH));
    var hMid = Math.max(6, Math.round((avg.mid / 10) * maxH));
    var hDark = Math.max(10, Math.round((avg.dark / 10) * maxH));
    var baseLine = 118;

    chartCardEl.innerHTML =
      '<div class="ew-chart-title">3 次实验记录平均值（共 10 条）</div>' +
      '<svg width="202" height="148" viewBox="0 0 202 148" fill="none" aria-hidden="true">' +
      '<line x1="16" y1="118" x2="188" y2="118" stroke="#CBD5E1" stroke-width="1.5"/>' +
      '<rect x="28" y="' + (baseLine - hLight) + '" width="32" height="' + hLight + '" rx="5" fill="#FFA100"/>' +
      '<text x="44" y="' + (baseLine - hLight - 6) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#B86B00">' + avg.light.toFixed(1) + '条</text>' +
      '<text x="44" y="136" text-anchor="middle" font-size="12" fill="#475569">明亮端</text>' +
      '<rect x="85" y="' + (baseLine - hMid) + '" width="32" height="' + hMid + '" rx="4" fill="#94A3B8"/>' +
      '<text x="101" y="' + (baseLine - hMid - 6) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#64748B">' + avg.mid.toFixed(1) + '条</text>' +
      '<text x="101" y="136" text-anchor="middle" font-size="12" fill="#475569">中间</text>' +
      '<rect x="142" y="' + (baseLine - hDark) + '" width="32" height="' + hDark + '" rx="6" fill="#3C94FF"/>' +
      '<text x="158" y="' + (baseLine - hDark - 6) + '" text-anchor="middle" font-size="12" font-weight="700" fill="#1F6FD6">' + avg.dark.toFixed(1) + '条</text>' +
      '<text x="158" y="136" text-anchor="middle" font-size="12" fill="#1E293B">黑暗端</text>' +
      '</svg>';
  }

  function updateTask1Panel() {
    var soilVal = state.rightDry ? '左湿右干（双变量）' : '两侧湿润相同';
    var soilTone = state.rightDry ? 'danger' : 'success';
    var wormVal = state.wormsPlaced ? '10 条已放盒中央' : '待放入盒中央';
    var wormTone = state.wormsPlaced ? 'success' : 'blue';
    var coverVal = '待盖明暗盒盖';
    var coverTone = 'default';
    if (state.darkPlaced && state.clearPlaced) {
      coverVal = '左明右暗（已盖好）';
      coverTone = 'success';
    } else if (state.darkPlaced || state.clearPlaced) {
      coverVal = state.darkPlaced ? '已盖黑纸盖，待盖玻璃盖' : '已盖玻璃盖，待盖黑纸盖';
      coverTone = 'blue';
    }
    api.updateTaskContent('setup-env', {
      infoBlock: {
        title: '单一变量控制核查',
        mode: 'kv',
        items: [
          { label: '底土湿度', value: soilVal, tone: soilTone },
          { label: '蚯蚓位置', value: wormVal, tone: wormTone },
          { label: '光照对比', value: coverVal, tone: coverTone }
        ]
      }
    });
  }

  function syncStep1Completion() {
    updateTask1Panel();
    var varCheck = engine.validateVariables(getEnvGroups(), { toast: false });
    if (state.wormsPlaced && state.darkPlaced && state.clearPlaced && varCheck.valid) {
      api.completeSubstep();
      api.setFlowButton({ visible: true, mode: 'next', disabled: false });
      return true;
    }
    api.setFlowButton({ visible: false, mode: 'next', disabled: false });
    return false;
  }

  function syncMarkedWormsFromCounts() {
    if (!zoneCounters) return;
    var counts = zoneCounters.getAll();
    var targetIds = [];
    var zones = ['light', 'mid', 'dark'];
    for (var z = 0; z < zones.length; z++) {
      var zKey = zones[z];
      var need = counts[zKey] || 0;
      var added = 0;
      for (var i = 0; i < state.worms.length && added < need; i++) {
        if (state.worms[i].zone === zKey) {
          targetIds.push(i);
          added++;
        }
      }
    }
    state.markedWormIds = targetIds;
    renderBoxCanvas();
  }

  function renderZoneBarAndCounters() {
    var sides = engine ? engine.getSides() : { darkSide: 'right', lightSide: 'left' };
    var darkOnRight = sides.darkSide === 'right';
    var orderedZones = darkOnRight
      ? [
          { key: 'light', label: '明亮一端', cls: 'is-light' },
          { key: 'mid', label: '盒子中间', cls: 'is-mid' },
          { key: 'dark', label: '黑暗一端', cls: 'is-dark' }
        ]
      : [
          { key: 'dark', label: '黑暗一端', cls: 'is-dark' },
          { key: 'mid', label: '盒子中间', cls: 'is-mid' },
          { key: 'light', label: '明亮一端', cls: 'is-light' }
        ];

    zoneBarEl.innerHTML = '';
    for (var i = 0; i < orderedZones.length; i++) {
      var sp = document.createElement('span');
      sp.className = 'ew-zone-pill ' + orderedZones[i].cls;
      sp.setAttribute('data-zone-pill', orderedZones[i].key);
      sp.textContent = orderedZones[i].label;
      zoneBarEl.appendChild(sp);
    }

    counterBarEl.innerHTML = '';
    var curCounts = zoneCounters ? zoneCounters.getAll() : { light: 0, mid: 0, dark: 0 };
    for (var j = 0; j < orderedZones.length; j++) {
      (function (zItem) {
        var card = document.createElement('div');
        card.className = 'ew-zone-counter ' + zItem.cls;
        card.setAttribute('data-zone-card', zItem.key);

        var btnDec = document.createElement('button');
        btnDec.type = 'button';
        btnDec.className = 'ew-step-btn';
        btnDec.setAttribute('data-zone-dec', zItem.key);
        btnDec.setAttribute('aria-label', zItem.label + '减 1 条');
        btnDec.textContent = '-';
        btnDec.disabled = (curCounts[zItem.key] || 0) <= 0;
        btnDec.addEventListener('click', function () {
          api.runBoundary(function () {
            if (!state.coverOpen || state.allTrialsDone) return;
            api.reportDirty(true);
            zoneCounters.dec(zItem.key, 1);
          });
        });

        var readout = document.createElement('div');
        readout.className = 'ew-zone-readout';
        var zName = document.createElement('span');
        zName.className = 'ew-zone-name';
        zName.textContent = zItem.label;
        var zNum = document.createElement('span');
        zNum.className = 'ew-zone-num';
        zNum.setAttribute('data-zone-count', zItem.key);
        zNum.textContent = (curCounts[zItem.key] || 0) + ' 条';
        readout.appendChild(zName);
        readout.appendChild(zNum);

        var btnInc = document.createElement('button');
        btnInc.type = 'button';
        btnInc.className = 'ew-step-btn';
        btnInc.setAttribute('data-zone-inc', zItem.key);
        btnInc.setAttribute('aria-label', zItem.label + '加 1 条');
        btnInc.textContent = '+';
        btnInc.addEventListener('click', function () {
          api.runBoundary(function () {
            if (!state.coverOpen || state.allTrialsDone) return;
            api.reportDirty(true);
            zoneCounters.inc(zItem.key, 1);
          });
        });

        card.appendChild(btnDec);
        card.appendChild(readout);
        card.appendChild(btnInc);
        counterBarEl.appendChild(card);
      })(orderedZones[j]);
    }
  }

  function layoutScene(vp) {
    var w = (vp && vp.safeRect && vp.safeRect.width) ? vp.safeRect.width : (sceneEl.clientWidth || 660);
    var h = (vp && vp.safeRect && vp.safeRect.height) ? vp.safeRect.height : (sceneEl.clientHeight || 390);
    var midX = Math.round(w / 2);
    var boxW = 348;
    var boxH = 228;
    var boxY = Math.max(44, Math.min(Math.max(44, h - boxH - 12), Math.round(h * 0.50 - boxH / 2)));

    if (state.taskId === 'predict-observe') {
      // 步骤 2 预留底部空间给逐区标记计数器（无重叠）
      boxY = Math.max(52, Math.min(Math.max(52, h - boxH - 64), Math.round((h - 56) * 0.50 - boxH / 2 + 12)));
      if (!boxEl.classList.contains('is-dragging')) {
        boxEl.style.left = Math.round(midX - boxW / 2) + 'px';
        boxEl.style.top = boxY + 'px';
      }
      counterBarEl.style.top = Math.min(h - 54, boxY + boxH + 10) + 'px';
    } else if (state.taskId === 'analyze-conclude') {
      var pairW = boxW + 16 + 226;
      var pairLeft = Math.max(8, Math.round((w - pairW) / 2));
      var pairBoxY = Math.max(24, Math.min(Math.max(24, h - boxH - 4), Math.round((h - boxH) / 2) + 8));
      if (!boxEl.classList.contains('is-dragging')) {
        boxEl.style.left = pairLeft + 'px';
        boxEl.style.top = pairBoxY + 'px';
      }
      chartCardEl.style.left = (pairLeft + boxW + 16) + 'px';
      chartCardEl.style.top = Math.max(20, Math.min(Math.max(20, h - 196 - 4), Math.round((h - 196) / 2) + 4)) + 'px';
    } else if (state.taskId === 'release-worms') {
      var relW = boxW + 20 + 206;
      var relLeft = Math.max(8, Math.round((w - relW) / 2));
      var relBoxY = Math.max(4, Math.min(Math.max(4, h - boxH - 4), Math.round((h - boxH) / 2)));
      if (!boxEl.classList.contains('is-dragging')) {
        boxEl.style.left = relLeft + 'px';
        boxEl.style.top = relBoxY + 'px';
      }
      habitatEl.style.left = (relLeft + boxW + 20) + 'px';
      habitatEl.style.top = Math.max(4, Math.min(Math.max(4, h - 214 - 4), Math.round((h - 214) / 2))) + 'px';
    } else {
      if (!boxEl.classList.contains('is-dragging')) {
        boxEl.style.left = Math.round(midX - boxW / 2) + 'px';
        boxEl.style.top = boxY + 'px';
      }
    }

    var curBoxLeft = parseFloat(boxEl.style.left) || Math.round(midX - boxW / 2);
    var curBoxTop = parseFloat(boxEl.style.top) || boxY;
    var sides = engine ? engine.getSides() : { darkSide: 'right', lightSide: 'left' };
    var lightSideLeft = sides.lightSide === 'left'
      ? (curBoxLeft + 46 + 4)
      : (curBoxLeft + 46 + 145 + 4);
    lightBeamEl.style.left = Math.round(lightSideLeft) + 'px';
    lightBeamEl.style.top = Math.max(4, Math.round(curBoxTop - 44)) + 'px';
    // 顶部轮次/计时胶囊始终停靠在阴暗端一侧，确保与明亮端光照标签永不横向碰撞
    if (topStatusEl) {
      if (sides.lightSide === 'left') {
        topStatusEl.style.left = 'auto';
        topStatusEl.style.right = '16px';
      } else {
        topStatusEl.style.right = 'auto';
        topStatusEl.style.left = '16px';
      }
    }

    if (!dishEl.classList.contains('is-dragging')) {
      dishEl.style.left = Math.max(10, Math.round(curBoxLeft - 114)) + 'px';
      dishEl.style.top = Math.max(20, Math.round(curBoxTop + (boxH - 124) / 2)) + 'px';
    }
    if (!darkCoverEl.classList.contains('is-dragging')) {
      darkCoverEl.style.left = Math.min(w - 108, Math.round(curBoxLeft + boxW + 12)) + 'px';
      darkCoverEl.style.top = Math.max(8, Math.round(curBoxTop + 2)) + 'px';
    }
    if (!clearCoverEl.classList.contains('is-dragging')) {
      clearCoverEl.style.left = Math.min(w - 108, Math.round(curBoxLeft + boxW + 12)) + 'px';
      clearCoverEl.style.top = Math.min(Math.max(122, h - 114), Math.round(curBoxTop + 122)) + 'px';
    }
  }

  function relCenter(el) {
    var sr = sceneEl.getBoundingClientRect();
    var r = el.getBoundingClientRect();
    return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
  }

  function configureDropTargets() {
    if (state.taskId === 'setup-env' && !state.wormsPlaced) {
      api.setActiveDropTarget({
        id: 'ew-box-worms',
        acceptDragIds: ['earthworm-dish'],
        bleedPx: 10,
        getVisibleRect: function () { return boxEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = boxEl.getBoundingClientRect();
          return { x: r.left - sr.left + 138, y: r.top - sr.top + 52 };
        }
      });
    } else if (state.taskId === 'setup-env' && state.wormsPlaced && (!state.darkPlaced || !state.clearPlaced)) {
      var acceptIds = [];
      if (!state.darkPlaced) acceptIds.push('dark-cover');
      if (!state.clearPlaced) acceptIds.push('clear-cover');
      api.setActiveDropTarget({
        id: 'ew-box-covers',
        acceptDragIds: acceptIds,
        bleedPx: 10,
        getVisibleRect: function () { return boxEl.getBoundingClientRect(); },
        getSnapPose: function (dragId) {
          var sr = sceneEl.getBoundingClientRect();
          var r = boxEl.getBoundingClientRect();
          if (dragId === 'clear-cover') {
            return { x: r.left - sr.left + 68, y: r.top - sr.top + 60 };
          }
          return { x: r.left - sr.left + 212, y: r.top - sr.top + 60 };
        }
      });
    } else if (state.taskId === 'release-worms' && !state.released) {
      api.setActiveDropTarget({
        id: 'soil-habitat',
        acceptDragIds: ['exp-box'],
        bleedPx: 10,
        getVisibleRect: function () { return habitatEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = habitatEl.getBoundingClientRect();
          var maxX = Math.max(8, sr.width - boxEl.offsetWidth - 8);
          var maxY = Math.max(4, sr.height - boxEl.offsetHeight - 4);
          return {
            x: Math.min(maxX, Math.max(8, r.left - sr.left - 70)),
            y: Math.min(maxY, Math.max(4, r.top - sr.top - 6))
          };
        }
      });
    } else {
      api.setActiveDropTarget(null);
    }
  }

  function updateGuideForStep() {
    if (state.taskId === 'setup-env' && !state.wormsPlaced) {
      api.setGuideTarget({
        targetKey: 'ew-drag-dish',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(dishEl); },
        getToPoint: function () { return relCenter(boxEl); }
      });
    } else if (state.taskId === 'setup-env' && state.wormsPlaced && !state.darkPlaced) {
      api.setGuideTarget({
        targetKey: 'ew-drag-dark',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(darkCoverEl); },
        getToPoint: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = boxEl.getBoundingClientRect();
          return { x: r.left - sr.left + 260, y: r.top - sr.top + 114 };
        }
      });
    } else if (state.taskId === 'setup-env' && state.wormsPlaced && state.darkPlaced && !state.clearPlaced) {
      api.setGuideTarget({
        targetKey: 'ew-click-clear',
        type: 'click',
        ready: true,
        getFromPoint: function () { return relCenter(clearCoverEl); }
      });
    } else if (state.taskId === 'release-worms' && !state.released) {
      api.setGuideTarget({
        targetKey: 'ew-drag-release',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(boxEl); },
        getToPoint: function () { return relCenter(habitatEl); }
      });
    } else {
      api.setGuideTarget(null);
    }
  }

  function renderBottomControls() {
    var tid = state.taskId;
    if (tid === 'predict-observe') {
      if (!state.predicted) {
        engine.renderPredict({
          prompt: '猜想 5 分钟后蚯蚓大多停在：',
          expectedId: 'dark',
          options: [
            { id: 'light', label: '明亮一端' },
            { id: 'mid', label: '盒子中间' },
            { id: 'dark', label: '黑暗一端' }
          ],
          onSelect: function (opt) {
            state.predicted = true;
            api.reportDirty(true);
            api.toast({
              message: '已记录你的猜想（' + opt.label + '），请点击下方「计时」观察 5 分钟变化',
              priority: 'hint',
              tone: 'info'
            });
            renderStepView();
          }
        });
        return;
      }

      if (!state.coverOpen && !state.allTrialsDone) {
        if (!state.timerDone) {
          api.setBottomActions([
            {
              id: 'btn-timer',
              label: state.timerRunning ? '计时中...' : '计时',
              kind: 'blocking',
              disabled: state.timerRunning
            }
          ], { sequential: true });
        } else {
          api.setBottomActions([
            { id: 'btn-uncover', label: '揭开盒盖', kind: 'blocking' }
          ], { sequential: true });
        }
        return;
      }

      if (state.coverOpen && !state.allTrialsDone) {
        api.setBottomActions([
          { id: 'btn-record-trial', label: '记录第 ' + state.currentRound + ' 次', kind: 'blocking' }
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
      engine.renderEvidenceChoice({
        prompt: '根据 3 次数据：',
        options: [
          {
            id: 'opt-light',
            label: 'A. 喜欢明亮环境',
            correct: false,
            feedback: '再看记录表：3 次实验中明亮端蚯蚓很少，黑暗端明显更多。'
          },
          {
            id: 'opt-dark',
            label: 'B. 喜欢黑暗环境',
            correct: true,
            feedback: '3 次实验中，黑暗一端蚯蚓数量明显更多，说明蚯蚓对光照有选择性。'
          },
          {
            id: 'opt-none',
            label: 'C. 对光照无选择',
            correct: false,
            feedback: '3 次实验黑暗端数量均远多于明亮端，请再结合记录表判断。'
          }
        ],
        onChoose: function (res) {
          api.reportDirty(true);
          if (res && res.passed) {
            state.concludeSolved = true;
            api.setBottomActions([]);
            api.completeSubstep();
            api.setFlowButton({ visible: true, mode: 'next' });
          }
          layoutScene(api.getViewport());
        }
      });
      return;
    }

    api.setBottomActions([]);
  }

  function renderStepView() {
    var tid = state.taskId;
    var sides = engine ? engine.getSides() : { darkSide: 'right', lightSide: 'left', swapped: false };

    setVisible(topStatusEl, tid === 'predict-observe');
    if (tid === 'predict-observe') {
      var shownRound = Math.min(3, state.currentRound);
      roundBadgeEl.textContent = '第 ' + shownRound + ' / 3 次实验';
      if (!state.timerRunning && !state.timerDone && !state.coverOpen) {
        timerBadgeEl.textContent = '0 分钟';
      }
      if (state.timerRunning) timerBadgeEl.classList.add('is-running');
      else timerBadgeEl.classList.remove('is-running');
    }

    var showLightBeam = (tid === 'setup-env' && state.clearPlaced) ||
      (tid === 'predict-observe' && !state.coverOpen);
    setVisible(lightBeamEl, showLightBeam);
    setVisible(zoneBarEl, (tid === 'predict-observe' && state.coverOpen) || tid === 'analyze-conclude');
    setVisible(dishEl, tid === 'setup-env' && !state.wormsPlaced);
    setVisible(darkCoverEl, tid === 'setup-env' && !state.darkPlaced);
    setVisible(clearCoverEl, tid === 'setup-env' && !state.clearPlaced);
    setVisible(counterBarEl, tid === 'predict-observe' && state.coverOpen && !state.allTrialsDone);
    setVisible(chartCardEl, tid === 'analyze-conclude');
    setVisible(habitatEl, tid === 'release-worms');

    if (tid === 'release-worms' && !state.released) {
      boxEl.classList.add('is-drag-ready');
    } else {
      boxEl.classList.remove('is-drag-ready');
    }

    if (tid === 'predict-observe' && ((state.timerDone && !state.coverOpen) || (state.coverOpen && !state.allTrialsDone))) {
      boxEl.classList.add('is-mark-ready');
    } else {
      boxEl.classList.remove('is-mark-ready');
    }

    // 右上角二态开关
    if (tid === 'setup-env') {
      api.setTopToggles([
        {
          id: 'sw-dry-soil',
          label: '右侧土壤',
          checked: state.rightDry,
          onText: '干燥（多变量）',
          offText: '湿润（同左侧）',
          disabled: false
        }
      ]);
    } else if (tid === 'predict-observe' && !state.allTrialsDone) {
      api.setTopToggles([
        {
          id: 'sw-swap-sides',
          label: '对调明暗位置',
          checked: !!sides.swapped,
          onText: '左暗右明',
          offText: '左明右暗',
          disabled: state.timerRunning || state.timerDone || state.coverOpen
        }
      ]);
    } else {
      api.setTopToggles([]);
    }

    renderZoneBarAndCounters();
    renderBoxCanvas();
    renderHabitatCanvas();
    if (tid === 'analyze-conclude') {
      renderChartCard();
    }
    renderBottomControls();
    layoutScene(api.getViewport());
    configureDropTargets();
    updateGuideForStep();
  }

  function handlePlaceCover(kind) {
    if (state.taskId !== 'setup-env') return;
    if (!state.wormsPlaced) {
      api.toast({
        message: '请先将 10 条蚯蚓放到盒子中央，再盖好明暗盒盖',
        priority: 'feedback',
        tone: 'danger'
      });
      return;
    }
    api.reportDirty(true);
    if (kind === 'dark' && !state.darkPlaced) {
      state.darkPlaced = true;
      if (!state.clearPlaced) {
        api.toast({ message: '右侧已盖不透光黑纸盖，请再盖上左侧透明玻璃盖', priority: 'hint', tone: 'info' });
      }
    } else if (kind === 'clear' && !state.clearPlaced) {
      state.clearPlaced = true;
      if (!state.darkPlaced) {
        api.toast({ message: '左侧已盖透明玻璃盖，请再盖上右侧不透光黑纸盖', priority: 'hint', tone: 'info' });
      }
    }

    if (syncStep1Completion()) {
      api.toast({ message: '明暗对照盒盖已盖好，请点击下一步开始探究', priority: 'feedback', tone: 'success' });
    } else if (state.wormsPlaced && state.darkPlaced && state.clearPlaced && state.rightDry) {
      engine.validateVariables(getEnvGroups(), { toast: true });
    }
    renderStepView();
  }

  function handleUncoverBox() {
    if (state.taskId !== 'predict-observe' || !state.timerDone || state.coverOpen) return;
    state.coverOpen = true;
    state.markedWormIds = [];
    if (zoneCounters) zoneCounters.reset();
    api.reportDirty(true);
    api.clearToast();
    api.toast({
      message: '已揭开盒盖，请点击盒内蚯蚓或下方按钮逐区标记数量',
      priority: 'hint',
      tone: 'info'
    });
    renderStepView();
  }

  function handleBoxCanvasClick(e) {
    if (state.taskId !== 'predict-observe') return;
    if (state.timerDone && !state.coverOpen) {
      handleUncoverBox();
      return;
    }
    if (!state.coverOpen || state.allTrialsDone) return;

    var rect = boxCanvas.getBoundingClientRect();
    var clickX = ((e.clientX - rect.left) / rect.width) * CANVAS_W;
    var clickY = ((e.clientY - rect.top) / rect.height) * CANVAS_H;

    // 优先命中最近的蚯蚓
    var bestIdx = -1;
    var bestDist = 28;
    for (var i = 0; i < state.worms.length; i++) {
      var dx = state.worms[i].x - clickX;
      var dy = state.worms[i].y - clickY;
      var dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }

    if (bestIdx !== -1) {
      var worm = state.worms[bestIdx];
      var existingPos = state.markedWormIds.indexOf(bestIdx);
      api.reportDirty(true);
      if (existingPos !== -1) {
        zoneCounters.dec(worm.zone, 1);
      } else {
        zoneCounters.inc(worm.zone, 1);
      }
    } else if (clickX >= SOIL_RECT.x && clickX <= SOIL_RECT.x + SOIL_RECT.w &&
               clickY >= SOIL_RECT.y && clickY <= SOIL_RECT.y + SOIL_RECT.h) {
      var zone = engine.getZoneForX(clickX - SOIL_RECT.x, SOIL_RECT.w, 1 / 3);
      api.reportDirty(true);
      zoneCounters.inc(zone, 1);
    }
  }

  function startObservationTimer() {
    if (state.taskId !== 'predict-observe' || !state.predicted || state.timerRunning || state.timerDone || state.coverOpen) {
      return;
    }
    state.timerRunning = true;
    api.reportDirty(true);
    var roundIdx = state.currentRound - 1;
    var sides = engine.getSides();
    var fromPoses = clonePoses(POSE_CENTER);
    var targetPoses = getOrientedRoundPoses(roundIdx, sides.darkSide);
    state.worms = clonePoses(fromPoses);
    renderStepView();

    engine.startTimer({
      totalMinutes: 5,
      startUnit: 0,
      unitLabel: '分钟',
      durationMs: 1100,
      steps: 18,
      checkpoints: [1, 2, 3, 4, 5],
      labelEl: timerBadgeEl,
      onTick: function (tick) {
        var ease = 1 - (1 - tick.progress) * (1 - tick.progress);
        for (var i = 0; i < state.worms.length; i++) {
          var wobble = Math.sin(tick.progress * Math.PI * 4 + i * 1.1) * 2.5 * (1 - tick.progress);
          state.worms[i].x = fromPoses[i].x + (targetPoses[i].x - fromPoses[i].x) * ease;
          state.worms[i].y = fromPoses[i].y + (targetPoses[i].y - fromPoses[i].y) * ease + wobble;
          state.worms[i].a = fromPoses[i].a + (targetPoses[i].a - fromPoses[i].a) * ease;
          state.worms[i].flip = targetPoses[i].flip;
          state.worms[i].zone = targetPoses[i].zone;
        }
        renderBoxCanvas();
      },
      onComplete: function () {
        state.timerRunning = false;
        state.timerDone = true;
        state.worms = clonePoses(targetPoses);
        timerBadgeEl.textContent = '5 分钟';
        api.toast({
          message: '5 分钟计时结束，请点击「揭开盒盖」观察并记录蚯蚓分布',
          priority: 'feedback',
          tone: 'success'
        });
        renderStepView();
      }
    });
  }

  function handleRecordCurrentTrial() {
    if (state.taskId !== 'predict-observe' || !state.coverOpen || state.allTrialsDone) return;
    var counts = zoneCounters.getAll();
    var total = zoneCounters.getTotal();
    if (total < 10) {
      api.toast({
        message: '已标记 ' + total + ' 条，请数清全部 10 条蚯蚓后再记录',
        priority: 'feedback',
        tone: 'danger'
      });
      return;
    }

    var spec = ROUND_SPECS[state.currentRound - 1];
    if (counts.light !== spec.counts.light || counts.mid !== spec.counts.mid || counts.dark !== spec.counts.dark) {
      api.toast({
        message: '请再核对盒内数量：明亮 ' + spec.counts.light + ' 条、中间 ' + spec.counts.mid + ' 条、黑暗 ' + spec.counts.dark + ' 条',
        priority: 'feedback',
        tone: 'danger'
      });
      return;
    }

    var sides = engine.getSides();
    var condText = sides.darkSide === 'right' ? '左明右暗（湿土相同）' : '左暗右明（湿土相同）';
    var doneRound = state.currentRound;
    engine.recordTrial({
      label: '第' + doneRound + '次',
      conditions: condText,
      result: '明亮 ' + counts.light + ' 条，中间 ' + counts.mid + ' 条，黑暗 ' + counts.dark + ' 条',
      light: counts.light + '条',
      mid: counts.mid + '条',
      dark: counts.dark + '条',
      rawCounts: { light: counts.light, mid: counts.mid, dark: counts.dark }
    });
    engine.syncTrialTable('predict-observe', getTrialTableOptions());
    api.reportDirty(true);

    if (engine.getTrialCount() < 3) {
      state.currentRound = engine.getTrialCount() + 1;
      state.timerDone = false;
      state.coverOpen = false;
      state.markedWormIds = [];
      state.worms = clonePoses(POSE_CENTER);
      zoneCounters.reset();
      timerBadgeEl.textContent = '0 分钟';
      api.toast({
        message: '第 ' + doneRound + ' 次已记录，可对调明暗位置再点击「计时」做第 ' + state.currentRound + ' 次',
        priority: 'feedback',
        tone: 'success'
      });
      renderStepView();
    } else {
      state.allTrialsDone = true;
      if (api.inquiry && typeof api.inquiry.resolvePrediction === 'function') {
        api.inquiry.resolvePrediction('dark');
      }
      api.completeSubstep();
      api.setFlowButton({ visible: true, mode: 'next' });
      api.toast({
        message: '3 次实验已全部记录，请点击下一步分析数据',
        priority: 'feedback',
        tone: 'success'
      });
      renderStepView();
    }
  }

  function makePropInner(assetName, tagText) {
    return '<img class="ew-prop-img" src="' + api.asset(assetName) + '" alt="">' +
      '<span class="ew-prop-tag">' + tagText + '</span>';
  }

  var stageHooks = {
    mount: function (stageEl, shellApi, vp) {
      api = shellApi;

      engine = global.TX.createVariableLabEngine(stageEl, api, {
        initialDarkSide: 'right',
        variableLabels: { light: '光照条件', moisture: '土壤湿度' },
        multiVariableMessage: '同时改变了多个条件，无法单独判断单一因素的影响'
      });

      zoneCounters = engine.createZoneCounters({
        max: 10,
        zones: ['light', 'mid', 'dark'],
        limitMessage: '一共只有 10 条蚯蚓，总数不能超过 10 条',
        onChange: function () {
          syncMarkedWormsFromCounts();
          if (state.taskId === 'predict-observe' && state.coverOpen && !state.allTrialsDone) {
            renderZoneBarAndCounters();
          }
        }
      });

      // 加载写实素材
      sprites.soilWet = loadSprite('soil-wet.webp', renderBoxCanvas);
      sprites.darkCover = loadSprite('dark-cover.webp', renderBoxCanvas);
      sprites.clearCover = loadSprite('clear-cover.webp', renderBoxCanvas);
      sprites.earthworm = loadSprite('earthworm.webp', function () {
        renderBoxCanvas();
        renderHabitatCanvas();
      });
      sprites.soilHabitat = loadSprite('soil-habitat.webp', renderHabitatCanvas);

      sceneEl = document.createElement('div');
      sceneEl.className = 'ew-scene';
      stageEl.appendChild(sceneEl);

      // 顶部轮次与显式时间点胶囊
      topStatusEl = document.createElement('div');
      topStatusEl.id = 'ewTopStatus';
      topStatusEl.className = 'ew-top-status is-hidden';
      roundBadgeEl = document.createElement('span');
      roundBadgeEl.id = 'ewRoundBadge';
      roundBadgeEl.className = 'ew-status-pill';
      roundBadgeEl.textContent = '第 1 / 3 次实验';
      timerBadgeEl = document.createElement('span');
      timerBadgeEl.id = 'ewTimerBadge';
      timerBadgeEl.className = 'ew-status-pill is-timer';
      timerBadgeEl.textContent = '0 分钟';
      topStatusEl.appendChild(roundBadgeEl);
      topStatusEl.appendChild(timerBadgeEl);
      sceneEl.appendChild(topStatusEl);

      // 自然光照指示（随明暗对调自动移至明亮一端）
      lightBeamEl = document.createElement('div');
      lightBeamEl.id = 'ewLightBeam';
      lightBeamEl.className = 'ew-light-beam is-hidden';
      lightBeamEl.innerHTML =
        '<span class="ew-light-badge">自然光照</span>' +
        '<svg class="ew-light-rays" viewBox="0 0 104 18" fill="none" aria-hidden="true">' +
        '<path d="M18 2 L10 16 M42 2 L38 16 M62 2 L66 16 M86 2 L94 16" stroke="#F59E0B" stroke-width="1.8" stroke-linecap="round" opacity="0.50"/>' +
        '</svg>';
      sceneEl.appendChild(lightBeamEl);

      // 主体带固定把手的实验盒
      boxEl = document.createElement('div');
      boxEl.id = 'ewBox';
      boxEl.className = 'ew-equip ew-box';
      boxEl.setAttribute('data-tx-subject', 'exp-box');
      boxEl.setAttribute('data-tx-equip', 'exp-box');

      zoneBarEl = document.createElement('div');
      zoneBarEl.id = 'ewZoneBar';
      zoneBarEl.className = 'ew-zone-bar is-hidden';
      boxEl.appendChild(zoneBarEl);

      boxFrameEl = document.createElement('div');
      boxFrameEl.className = 'ew-box-frame';

      boxBgImg = document.createElement('img');
      boxBgImg.className = 'ew-box-bg';
      boxBgImg.src = api.asset('exp-box.webp');
      boxBgImg.alt = '';
      boxFrameEl.appendChild(boxBgImg);

      boxHandleEl = document.createElement('div');
      boxHandleEl.id = 'ewBoxHandle';
      boxHandleEl.className = 'ew-box-handle';
      boxHandleEl.setAttribute('data-tx-handle', 'fixed-left');
      boxFrameEl.appendChild(boxHandleEl);

      boxCanvas = document.createElement('canvas');
      boxCanvas.id = 'ewBoxCanvas';
      boxCanvas.className = 'ew-box-canvas';
      boxCanvas.width = CANVAS_W * 2;
      boxCanvas.height = CANVAS_H * 2;
      boxFrameEl.appendChild(boxCanvas);

      boxEl.appendChild(boxFrameEl);
      boxEl.addEventListener('click', function (ev) {
        api.runBoundary(function () {
          handleBoxCanvasClick(ev);
        });
      });
      sceneEl.appendChild(boxEl);

      // 左侧：装有 10 条活蚯蚓的玻璃培养皿
      dishEl = document.createElement('button');
      dishEl.type = 'button';
      dishEl.id = 'ewDish';
      dishEl.className = 'ew-equip ew-dish';
      dishEl.setAttribute('data-tx-equip', 'earthworm-dish');
      dishEl.innerHTML = makePropInner('earthworm-dish.webp', '活蚯蚓 10 条');
      sceneEl.appendChild(dishEl);

      // 右侧上：不透光黑纸盒盖
      darkCoverEl = document.createElement('button');
      darkCoverEl.type = 'button';
      darkCoverEl.id = 'ewDarkCover';
      darkCoverEl.className = 'ew-equip ew-cover-prop is-dark is-clickable';
      darkCoverEl.setAttribute('data-tx-equip', 'dark-cover');
      darkCoverEl.innerHTML = makePropInner('dark-cover.webp', '不透光黑纸盖');
      darkCoverEl.addEventListener('click', function () {
        api.runBoundary(function () {
          if (state.taskId === 'setup-env' && !state.wormsPlaced) {
            handlePlaceCover('dark');
          }
        });
      });
      sceneEl.appendChild(darkCoverEl);

      // 右侧下：透明玻璃盒盖
      clearCoverEl = document.createElement('button');
      clearCoverEl.type = 'button';
      clearCoverEl.id = 'ewClearCover';
      clearCoverEl.className = 'ew-equip ew-cover-prop is-clickable';
      clearCoverEl.setAttribute('data-tx-equip', 'clear-cover');
      clearCoverEl.innerHTML = makePropInner('clear-cover.webp', '透明玻璃盖');
      clearCoverEl.addEventListener('click', function () {
        api.runBoundary(function () {
          if (state.taskId === 'setup-env' && !state.wormsPlaced) {
            handlePlaceCover('clear');
          }
        });
      });
      sceneEl.appendChild(clearCoverEl);

      // 步骤 2 揭盖后逐区标记计数器栏
      counterBarEl = document.createElement('div');
      counterBarEl.id = 'ewCounterBar';
      counterBarEl.className = 'ew-counter-bar is-hidden';
      sceneEl.appendChild(counterBarEl);

      // 步骤 3 平均值对比图卡片
      chartCardEl = document.createElement('div');
      chartCardEl.id = 'ewChartCard';
      chartCardEl.className = 'ew-chart-card is-hidden';
      sceneEl.appendChild(chartCardEl);

      // 步骤 4 湿润阴暗土壤放归微生境
      habitatEl = document.createElement('div');
      habitatEl.id = 'ewHabitat';
      habitatEl.className = 'ew-equip ew-habitat is-hidden';
      habitatEl.setAttribute('data-tx-equip', 'soil-habitat');
      habitatCanvas = document.createElement('canvas');
      habitatCanvas.className = 'ew-habitat-canvas';
      habitatCanvas.width = 384;
      habitatCanvas.height = 376;
      habitatEl.appendChild(habitatCanvas);
      var habTag = document.createElement('span');
      habTag.className = 'ew-prop-tag';
      habTag.textContent = '湿润阴暗的土壤';
      habitatEl.appendChild(habTag);
      sceneEl.appendChild(habitatEl);

      // 注册拖拽器材
      api.registerDraggable({
        id: 'earthworm-dish',
        el: dishEl,
        ariaLabel: '装有 10 条活蚯蚓的培养皿，可拖至实验盒中央',
        getVisibleRect: function () { return dishEl.getBoundingClientRect(); }
      });

      api.registerDraggable({
        id: 'dark-cover',
        el: darkCoverEl,
        ariaLabel: '不透光黑纸盒盖，可拖至或点击盖住实验盒暗侧',
        getVisibleRect: function () { return darkCoverEl.getBoundingClientRect(); },
        onTap: function () { handlePlaceCover('dark'); }
      });

      api.registerDraggable({
        id: 'clear-cover',
        el: clearCoverEl,
        ariaLabel: '透明玻璃盒盖，可拖至或点击盖住实验盒亮侧',
        getVisibleRect: function () { return clearCoverEl.getBoundingClientRect(); },
        onTap: function () { handlePlaceCover('clear'); }
      });

      api.registerDraggable({
        id: 'exp-box',
        el: boxEl,
        ariaLabel: '实验盒，可将 10 条蚯蚓拖到右侧湿润土壤中放回自然',
        getVisibleRect: function () { return boxEl.getBoundingClientRect(); }
      });

      layoutScene(vp);
      engine.lockGeometry({ boxEl: boxEl, handleEl: boxHandleEl });

      // 暴露只读几何遥测供自动化验收核查蚯蚓三区落位与虚线净距
      global.__EW_STAGE_TELEMETRY__ = function () {
        return {
          taskId: state.taskId,
          coverOpen: state.coverOpen,
          darkSide: engine.getSides().darkSide,
          soilRect: { x: SOIL_RECT.x, y: SOIL_RECT.y, w: SOIL_RECT.w, h: SOIL_RECT.h },
          dividers: { leftX: DIV_LEFT_X, rightX: DIV_RIGHT_X },
          worms: clonePoses(state.worms)
        };
      };
    },

    onViewportResize: function (vp) {
      layoutScene(vp);
    },

    onStepEnter: function (info) {
      if (engine) engine.stopTimer();
      state.timerRunning = false;
      state.taskId = info.taskId;

      if (info.taskId === 'setup-env') {
        updateTask1Panel();
      } else if (info.taskId === 'predict-observe') {
        state.rightDry = false;
        state.wormsPlaced = true;
        state.darkPlaced = true;
        state.clearPlaced = true;
        state.predicted = false;
        state.currentRound = 1;
        state.timerDone = false;
        state.coverOpen = false;
        state.allTrialsDone = false;
        state.markedWormIds = [];
        state.worms = clonePoses(POSE_CENTER);
        if (zoneCounters) zoneCounters.reset();
        engine.setSides('right');
        engine.clearTrials();
        engine.syncTrialTable('predict-observe', getTrialTableOptions());
        timerBadgeEl.textContent = '0 分钟';
      } else if (info.taskId === 'analyze-conclude') {
        state.wormsPlaced = true;
        state.coverOpen = true;
        state.concludeSolved = false;
        state.worms = getOrientedRoundPoses(2, engine.getSides().darkSide);
        engine.syncTrialTable('analyze-conclude', getTrialTableOptions());
      } else if (info.taskId === 'release-worms') {
        state.wormsPlaced = true;
        state.coverOpen = true;
        state.released = false;
        state.worms = getOrientedRoundPoses(2, engine.getSides().darkSide);
      }

      renderStepView();
    },

    onToggleChange: function (toggleId, checked) {
      if (toggleId === 'sw-dry-soil' && state.taskId === 'setup-env') {
        state.rightDry = !!checked;
        api.reportDirty(true);
        if (state.rightDry) {
          engine.validateVariables(getEnvGroups(), { toast: true });
        } else {
          api.toast({
            message: '已恢复两侧湿润相同，仅保留光照这一单一变量',
            priority: 'hint',
            tone: 'info'
          });
        }
        syncStep1Completion();
        renderStepView();
        return;
      }

      if (toggleId === 'sw-swap-sides' && state.taskId === 'predict-observe') {
        if (state.timerRunning || state.timerDone || state.coverOpen || state.allTrialsDone) return;
        api.reportDirty(true);
        var info = engine.swapSides();
        api.toast({
          message: info.darkSide === 'left'
            ? '已对调为左暗右明（实验盒把手不动），可点击「计时」观察'
            : '已对调为左明右暗（实验盒把手不动），可点击「计时」观察',
          priority: 'hint',
          tone: 'info'
        });
        renderStepView();
      }
    },

    onActionClick: function (actionId) {
      if (actionId === 'btn-timer') {
        startObservationTimer();
      } else if (actionId === 'btn-uncover') {
        handleUncoverBox();
      } else if (actionId === 'btn-record-trial') {
        handleRecordCurrentTrial();
      }
    },

    onDropRejected: function (dragId) {
      if (state.taskId === 'setup-env' && (dragId === 'dark-cover' || dragId === 'clear-cover') && !state.wormsPlaced) {
        api.toast({ message: '请先将 10 条蚯蚓放到盒子中央，再盖好明暗盒盖', priority: 'feedback', tone: 'danger' });
      } else {
        api.toast({ message: '请将器材拖至目标区域边缘后松手', priority: 'hint', tone: 'info' });
      }
      layoutScene(api.getViewport());
    },

    onDropAccepted: function (dragId) {
      api.reportDirty(true);

      if (dragId === 'earthworm-dish' && state.taskId === 'setup-env') {
        state.wormsPlaced = true;
        state.worms = clonePoses(POSE_CENTER);
        updateTask1Panel();
        api.toast({
          message: '10 条活蚯蚓已放到盒子中央，请再盖好明暗对比盒盖',
          priority: 'hint',
          tone: 'info'
        });
        renderStepView();
      } else if (dragId === 'dark-cover' && state.taskId === 'setup-env') {
        handlePlaceCover('dark');
      } else if (dragId === 'clear-cover' && state.taskId === 'setup-env') {
        handlePlaceCover('clear');
      } else if (dragId === 'exp-box' && state.taskId === 'release-worms') {
        state.released = true;
        api.completeSubstep();
        api.setFlowButton({ visible: true, mode: 'finish' });
        api.toast({
          message: '10 条蚯蚓已钻回湿润土壤中，要爱护小动物！',
          priority: 'feedback',
          tone: 'success'
        });
        renderStepView();
      }
    },

    onResetExperiment: function () {
      if (engine) engine.reset({ clearTrials: true });
      state.taskId = 'setup-env';
      state.rightDry = false;
      state.wormsPlaced = false;
      state.darkPlaced = false;
      state.clearPlaced = false;
      state.predicted = false;
      state.currentRound = 1;
      state.timerRunning = false;
      state.timerDone = false;
      state.coverOpen = false;
      state.allTrialsDone = false;
      state.concludeSolved = false;
      state.released = false;
      state.worms = clonePoses(POSE_CENTER);
      state.markedWormIds = [];
      if (zoneCounters) zoneCounters.reset();
      updateTask1Panel();
      engine.syncTrialTable('predict-observe', getTrialTableOptions());
      engine.syncTrialTable('analyze-conclude', getTrialTableOptions());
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
