(function (global) {
  'use strict';

  var content = JSON.parse(document.getElementById('tx-content-data').textContent);
  var api = null;
  var sceneEl = null;

  // 舞台元素
  var lightBeamEl = null;
  var trayEl = null;
  var trayBgImg = null;
  var trayCanvas = null;
  var trayEmptyHint = null;
  var zoneBarEl = null;
  var soilBagEl = null;
  var blackBoardEl = null;
  var glassPlateEl = null;
  var dishEl = null;
  var chartCardEl = null;
  var natureBedEl = null;
  var natureCanvas = null;
  var qaBannerEl = null;

  var acclimateTimer = 0;
  var animRaf = 0;

  // 预加载写实棚拍透明精灵图（来自 api.asset）
  var sprites = {
    soilLayer: null,
    woodlouse: null,
    blackBoard: null,
    glassPlate: null,
    natureBed: null
  };

  function loadSprite(name, onReady) {
    return api.loadAssetImage(name, onReady);
  }

  // 10 只鼠妇在 268x186 实验盒内腔的确定性坐标（中线 x=134）
  // 区域划分：明亮一端 x < 118，盒子中间 118..150，黑暗一端 x > 150
  var POSE_CENTER = [
    { x: 128, y: 34, a: -18 }, { x: 140, y: 48, a: 22 }, { x: 124, y: 64, a: 12 },
    { x: 142, y: 78, a: -10 }, { x: 130, y: 92, a: 28 }, { x: 140, y: 108, a: -24 },
    { x: 126, y: 122, a: 8 }, { x: 138, y: 136, a: 16 }, { x: 134, y: 70, a: -6 },
    { x: 132, y: 152, a: -14 }
  ];

  // 第 1 次（2 分钟）：明亮 2 条，中间 1 条，黑暗 7 条
  var POSE_TRIAL_1 = [
    { x: 54, y: 54, a: 152 }, { x: 82, y: 122, a: 18 },
    { x: 134, y: 96, a: 10 },
    { x: 170, y: 38, a: 12 }, { x: 208, y: 54, a: -16 }, { x: 234, y: 80, a: 24 },
    { x: 186, y: 98, a: 6 }, { x: 222, y: 118, a: -22 }, { x: 174, y: 134, a: 18 },
    { x: 242, y: 46, a: -12 }
  ];

  // 第 2 次（4 分钟）：明亮 1 条，中间 1 条，黑暗 8 条
  var POSE_TRIAL_2 = [
    { x: 66, y: 76, a: 24 },
    { x: 136, y: 112, a: 10 },
    { x: 168, y: 34, a: -8 }, { x: 204, y: 44, a: 18 }, { x: 238, y: 62, a: -20 },
    { x: 184, y: 76, a: 12 }, { x: 220, y: 94, a: -14 }, { x: 244, y: 114, a: 26 },
    { x: 172, y: 126, a: -6 }, { x: 206, y: 124, a: 14 }
  ];

  // 第 3 次（6 分钟）：明亮 1 条，中间 0 条，黑暗 9 条（均高于底角标签，完全无遮挡）
  var POSE_TRIAL_3 = [
    { x: 64, y: 90, a: 18 },
    { x: 168, y: 32, a: 14 }, { x: 206, y: 38, a: -10 }, { x: 240, y: 54, a: 20 },
    { x: 182, y: 68, a: -18 }, { x: 220, y: 80, a: 8 }, { x: 244, y: 98, a: -24 },
    { x: 168, y: 106, a: 22 }, { x: 204, y: 118, a: -12 }, { x: 238, y: 124, a: 10 }
  ];

  var TRIAL_DATA = [
    { label: '第1次', light: 2, mid: 1, dark: 7, poses: POSE_TRIAL_1, min: 2 },
    { label: '第2次', light: 1, mid: 1, dark: 8, poses: POSE_TRIAL_2, min: 4 },
    { label: '第3次', light: 1, mid: 0, dark: 9, poses: POSE_TRIAL_3, min: 6 }
  ];

  function clonePoses(arr) {
    var out = [];
    for (var i = 0; i < arr.length; i++) {
      out.push({ x: arr[i].x, y: arr[i].y, a: arr[i].a });
    }
    return out;
  }

  var state = {
    taskId: 'prepare-env',
    soilLaid: false,
    blackPlaced: false,
    glassPlaced: false,
    bugsPlaced: false,
    acclimating: false,
    acclimated: false,
    xrayOn: false,
    recordedCount: 0,
    qaSolved: false,
    released: false,
    bugs: clonePoses(POSE_CENTER)
  };

  function setVisible(el, vis) {
    if (!el) return;
    if (vis) el.classList.remove('is-hidden');
    else el.classList.add('is-hidden');
  }

  function stopBugAnim() {
    if (animRaf) {
      api.cancelRaf(animRaf);
      animRaf = 0;
    }
  }

  function animateBugsTo(targetPoses, durationMs) {
    stopBugAnim();
    if (api.isReducedMotion() || durationMs <= 0) {
      state.bugs = clonePoses(targetPoses);
      renderTrayCanvas();
      return;
    }
    var from = clonePoses(state.bugs);
    var start = api.now();
    function tick(now) {
      var t = (now - start) / durationMs;
      if (t >= 1) {
        state.bugs = clonePoses(targetPoses);
        animRaf = 0;
        renderTrayCanvas();
        return;
      }
      var ease = 1 - (1 - t) * (1 - t);
      for (var i = 0; i < state.bugs.length; i++) {
        var f = from[i];
        var to = targetPoses[i];
        var wobble = Math.sin(t * Math.PI * 4 + i * 1.3) * 3.0 * (1 - t);
        state.bugs[i].x = f.x + (to.x - f.x) * ease;
        state.bugs[i].y = f.y + (to.y - f.y) * ease + wobble;
        state.bugs[i].a = f.a + (to.a - f.a) * ease + wobble * 1.8;
      }
      if (!renderTrayCanvas()) {
        animRaf = 0;
        return;
      }
      animRaf = api.raf(tick);
    }
    animRaf = api.raf(tick);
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

  function drawWoodlouseSprite(ctx, x, y, angleDeg, w, h) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angleDeg * Math.PI / 180);
    // 接触微投影增强真实贴合感
    ctx.fillStyle = 'rgba(0, 0, 0, 0.34)';
    ctx.beginPath();
    ctx.ellipse(0, 2, w * 0.42, h * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    if (sprites.woodlouse && sprites.woodlouse.complete && sprites.woodlouse.naturalWidth > 0) {
      ctx.drawImage(sprites.woodlouse, -w / 2, -h / 2, w, h);
    }
    ctx.restore();
  }

  function renderTrayCanvas() {
    if (!trayCanvas) return true;
    return api.renderCanvas2d(trayCanvas, function (ctx) {
      var W = 268;
      var H = 186;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, W, H);

      // 1. 湿土铺底（真实微距湿土纹理 + 柔和内壁压暗）
      if (state.soilLaid) {
        ctx.save();
        drawRoundedRectPath(ctx, 0, 0, W, H, 8);
        ctx.clip();
        if (sprites.soilLayer && sprites.soilLayer.complete && sprites.soilLayer.naturalWidth > 0) {
          ctx.drawImage(sprites.soilLayer, 0, 0, W, H);
        } else {
          ctx.fillStyle = '#4A3626';
          ctx.fillRect(0, 0, W, H);
        }
        // 柔和内阴影模拟湿土嵌入实验盒深度
        var innerGrad = ctx.createLinearGradient(0, 0, 0, 18);
        innerGrad.addColorStop(0, 'rgba(0,0,0,0.34)');
        innerGrad.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = innerGrad;
        ctx.fillRect(0, 0, W, 18);
        ctx.restore();
      }

      // 2. 盒中央分界虚线
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = state.soilLaid ? 'rgba(255,255,255,0.58)' : 'rgba(11,18,36,0.22)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(W / 2, 6);
      ctx.lineTo(W / 2, H - 6);
      ctx.stroke();
      ctx.restore();

      // 3. 10 只真实鼠妇标本精灵
      if (state.bugsPlaced && !state.released) {
        for (var i = 0; i < state.bugs.length; i++) {
          var b = state.bugs[i];
          drawWoodlouseSprite(ctx, b.x, b.y, b.a, 34, 17);
        }
      }

      // 4. 左半侧真实光学玻璃板（高透玻璃质感，清晰透出湿土与鼠妇）
      if (state.glassPlaced) {
        ctx.save();
        drawRoundedRectPath(ctx, 0, 0, W / 2, H, 6);
        ctx.clip();
        // 柔和日光提亮与对角玻璃高光反射
        var sunTint = ctx.createLinearGradient(0, 0, W / 2, H);
        sunTint.addColorStop(0, 'rgba(255, 252, 232, 0.24)');
        sunTint.addColorStop(0.38, 'rgba(255, 255, 255, 0.16)');
        sunTint.addColorStop(0.50, 'rgba(255, 255, 255, 0.04)');
        sunTint.addColorStop(1, 'rgba(210, 240, 255, 0.10)');
        ctx.fillStyle = sunTint;
        ctx.fillRect(0, 0, W / 2, H);
        if (sprites.glassPlate && sprites.glassPlate.complete && sprites.glassPlate.naturalWidth > 0) {
          ctx.globalAlpha = 0.36;
          ctx.drawImage(sprites.glassPlate, 0, 0, W / 2, H);
        }
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(186, 224, 238, 0.72)';
        ctx.lineWidth = 2;
        ctx.strokeRect(1, 1, W / 2 - 2, H - 2);
        ctx.restore();

        // 左侧玻璃板小标签
        ctx.save();
        drawRoundedRectPath(ctx, 10, H - 28, 66, 20, 10);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
        ctx.fill();
        ctx.fillStyle = '#B86B00';
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('玻璃板·明', 43, H - 18);
        ctx.restore();
      }

      // 5. 右半侧真实哑光黑纸板（遮光 / 透视暗侧双态）
      if (state.blackPlaced) {
        ctx.save();
        drawRoundedRectPath(ctx, W / 2, 0, W / 2, H, 6);
        ctx.clip();
        if (state.xrayOn) {
          ctx.globalAlpha = 0.56;
          if (sprites.blackBoard && sprites.blackBoard.complete && sprites.blackBoard.naturalWidth > 0) {
            ctx.drawImage(sprites.blackBoard, W / 2, 0, W / 2, H);
          } else {
            ctx.fillStyle = '#1E293B';
            ctx.fillRect(W / 2, 0, W / 2, H);
          }
          ctx.globalAlpha = 1;
          ctx.strokeStyle = '#3C94FF';
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(W / 2 + 1, 1, W / 2 - 2, H - 2);
        } else {
          ctx.globalAlpha = 0.98;
          if (sprites.blackBoard && sprites.blackBoard.complete && sprites.blackBoard.naturalWidth > 0) {
            ctx.drawImage(sprites.blackBoard, W / 2, 0, W / 2, H);
          } else {
            ctx.fillStyle = '#1F242B';
            ctx.fillRect(W / 2, 0, W / 2, H);
          }
          ctx.globalAlpha = 1;
          ctx.fillStyle = 'rgba(255,255,255,0.92)';
          ctx.font = 'bold 13px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('不透光黑纸板', W * 0.75, H * 0.45);
          ctx.fillStyle = 'rgba(203,213,225,0.88)';
          ctx.font = '11px sans-serif';
          ctx.fillText('阴暗一端（遮光中）', W * 0.75, H * 0.58);
        }
        ctx.restore();

        if (state.xrayOn) {
          ctx.save();
          drawRoundedRectPath(ctx, W - 86, H - 28, 76, 20, 10);
          ctx.fillStyle = 'rgba(60, 148, 255, 0.92)';
          ctx.fill();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = 'bold 11px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('暗侧·透视中', W - 48, H - 18);
          ctx.restore();
        }
      }

      // 6. 放归自然完成提示胶囊
      if (state.released) {
        ctx.save();
        drawRoundedRectPath(ctx, W / 2 - 78, H / 2 - 17, 156, 34, 17);
        ctx.fillStyle = 'rgba(12, 204, 140, 0.94)';
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('鼠妇已放回自然环境', W / 2, H / 2);
        ctx.restore();
      }
    });
  }

  function renderNatureCanvas() {
    if (!natureCanvas) return true;
    return api.renderCanvas2d(natureCanvas, function (ctx) {
      var W = 204;
      var H = 198;
      ctx.setTransform(2, 0, 0, 2, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (sprites.natureBed && sprites.natureBed.complete && sprites.natureBed.naturalWidth > 0) {
        ctx.drawImage(sprites.natureBed, 4, 2, W - 8, H - 4);
      }
      if (state.released) {
        var pts = [
          { x: 64, y: 78, a: 18 }, { x: 108, y: 90, a: -14 },
          { x: 138, y: 76, a: 28 }, { x: 146, y: 122, a: -22 },
          { x: 82, y: 126, a: 12 }, { x: 118, y: 138, a: -8 }
        ];
        for (var i = 0; i < pts.length; i++) {
          drawWoodlouseSprite(ctx, pts[i].x, pts[i].y, pts[i].a, 30, 15);
        }
      }
    });
  }

  function renderChartCard() {
    chartCardEl.innerHTML =
      '<div class="wl-chart-title">3 次观测平均值对比（总计 10 只）</div>' +
      '<svg width="220" height="148" viewBox="0 0 220 148" fill="none" aria-hidden="true">' +
      '<line x1="22" y1="118" x2="206" y2="118" stroke="#CBD5E1" stroke-width="1.5"/>' +
      '<rect x="38" y="102" width="34" height="16" rx="5" fill="#FFA100"/>' +
      '<text x="55" y="96" text-anchor="middle" font-size="12" font-weight="700" fill="#C77800">1.3条</text>' +
      '<text x="55" y="136" text-anchor="middle" font-size="11" fill="#475569">明亮一端</text>' +
      '<rect x="96" y="109" width="34" height="9" rx="4" fill="#94A3B8"/>' +
      '<text x="113" y="102" text-anchor="middle" font-size="12" font-weight="700" fill="#64748B">0.7条</text>' +
      '<text x="113" y="136" text-anchor="middle" font-size="11" fill="#475569">盒子中间</text>' +
      '<rect x="154" y="26" width="34" height="92" rx="6" fill="#3C94FF"/>' +
      '<text x="171" y="20" text-anchor="middle" font-size="12" font-weight="700" fill="#1F6FD6">8.0条</text>' +
      '<text x="171" y="136" text-anchor="middle" font-size="11" fill="#1E293B">黑暗一端</text>' +
      '</svg>';
  }

  function updateTask1Panel() {
    var lightVal = '待设置明暗对照';
    var lightTone = 'default';
    if (state.blackPlaced && state.glassPlaced) {
      lightVal = '左明 / 右暗（已对照）';
      lightTone = 'success';
    } else if (state.blackPlaced) {
      lightVal = '已盖黑纸板，待盖玻璃板';
      lightTone = 'blue';
    } else if (state.glassPlaced) {
      lightVal = '已盖玻璃板，待盖黑纸板';
      lightTone = 'blue';
    }
    api.updateTaskContent('prepare-env', {
      infoBlock: {
        title: '单一变量控制核查',
        mode: 'kv',
        items: [
          { label: '底土湿度', value: state.soilLaid ? '两侧一致（湿土）' : '待铺设湿土', tone: state.soilLaid ? 'success' : 'blue' },
          { label: '光照条件', value: lightVal, tone: lightTone }
        ]
      }
    });
  }

  function updateTask2Panel() {
    api.updateTaskContent('place-woodlice', {
      infoBlock: {
        title: '实验对象状态',
        mode: 'kv',
        items: [
          { label: '鼠妇数量', value: state.bugsPlaced ? '10 只（已置于中央）' : '10 只（待放入中央）', tone: state.bugsPlaced ? 'success' : 'blue' },
          { label: '环境适应', value: state.acclimated ? '已静置 2 分钟（稳定）' : (state.acclimating ? '正在静置适应...' : '未静置'), tone: state.acclimated ? 'success' : (state.acclimating ? 'blue' : 'default') }
        ]
      }
    });
  }

  function updateTask3Table() {
    var rows = [];
    for (var i = 0; i < 3; i++) {
      if (i < state.recordedCount) {
        var d = TRIAL_DATA[i];
        rows.push({ trial: d.label, light: d.light + '条', mid: d.mid + '条', dark: d.dark + '条' });
      } else {
        rows.push({ trial: TRIAL_DATA[i].label, light: '待测', mid: '待测', dark: '待测' });
      }
    }
    api.updateTaskContent('observe-record', {
      tableBlock: {
        title: '鼠妇分布统计表',
        columns: [
          { key: 'trial', label: '次数' },
          { key: 'light', label: '明亮一端', align: 'center' },
          { key: 'mid', label: '盒子中间', align: 'center' },
          { key: 'dark', label: '黑暗一端', align: 'right' }
        ],
        rows: rows
      }
    });
  }

  function layoutScene(vp) {
    var w = (vp && vp.safeRect && vp.safeRect.width) ? vp.safeRect.width : (sceneEl.clientWidth || 660);
    var h = (vp && vp.safeRect && vp.safeRect.height) ? vp.safeRect.height : (sceneEl.clientHeight || 344);
    var midX = Math.round(w / 2);
    var trayY;

    if (state.taskId === 'observe-record') {
      // 任务 3 无上方光照条，底部需给随动观察计数标签留足 36px 呼吸空间
      trayY = Math.max(28, Math.min(Math.max(28, h - 296), Math.round((h - 14) / 2 - 128)));
    } else if (state.taskId === 'prepare-env' || state.taskId === 'place-woodlice') {
      // 任务 1/2 顶部给自然光照标签预留 56px 净空，杜绝触顶挤压与重叠
      trayY = Math.max(56, Math.min(Math.max(56, h - 262), Math.round((h + 44) / 2 - 128)));
    } else {
      trayY = Math.max(24, Math.min(Math.max(24, h - 262), Math.round(h * 0.50 - 128)));
    }

    if (state.taskId === 'analyze-release') {
      if (!state.qaSolved) {
        var pairStart = Math.max(8, Math.round((w - 600) / 2));
        var qaTrayTop = Math.max(48, Math.min(Math.max(48, h - 262), Math.round((h + 36) / 2 - 128)));
        chartCardEl.style.left = pairStart + 'px';
        chartCardEl.style.top = Math.max(54, Math.min(Math.max(54, h - 204), Math.round(qaTrayTop + 30))) + 'px';
        if (!trayEl.classList.contains('is-dragging')) {
          trayEl.style.left = (pairStart + 264) + 'px';
          trayEl.style.top = qaTrayTop + 'px';
        }
      } else {
        var relStart = Math.max(12, Math.round((w - 570) / 2));
        if (!trayEl.classList.contains('is-dragging')) {
          trayEl.style.left = relStart + 'px';
          trayEl.style.top = trayY + 'px';
        }
        natureBedEl.style.left = (relStart + 356) + 'px';
        natureBedEl.style.top = Math.max(24, Math.min(Math.max(24, h - 230), Math.round(trayY + 16))) + 'px';
      }
    } else {
      if (!trayEl.classList.contains('is-dragging')) {
        trayEl.style.left = Math.round(midX - 168) + 'px';
        trayEl.style.top = trayY + 'px';
      }
    }

    var trayLeft = parseFloat(trayEl.style.left) || Math.round(midX - 168);
    var curTrayTop = parseFloat(trayEl.style.top) || trayY;
    lightBeamEl.style.left = Math.round(trayLeft + 24) + 'px';
    lightBeamEl.style.top = Math.max(6, Math.round(curTrayTop - 50)) + 'px';

    if (!soilBagEl.classList.contains('is-dragging')) {
      soilBagEl.style.left = Math.max(14, Math.round(trayLeft - 124)) + 'px';
      soilBagEl.style.top = Math.max(16, Math.min(Math.max(16, h - 130), Math.round(curTrayTop + 62))) + 'px';
    }
    if (!blackBoardEl.classList.contains('is-dragging')) {
      blackBoardEl.style.left = Math.min(w - 126, Math.round(trayLeft + 350)) + 'px';
      blackBoardEl.style.top = Math.max(10, Math.min(Math.max(10, h - 224), Math.round(curTrayTop + 12))) + 'px';
    }
    if (!glassPlateEl.classList.contains('is-dragging')) {
      glassPlateEl.style.left = Math.min(w - 126, Math.round(trayLeft + 350)) + 'px';
      glassPlateEl.style.top = Math.max(122, Math.min(Math.max(122, h - 108), Math.round(curTrayTop + 132))) + 'px';
    }

    if (!dishEl.classList.contains('is-dragging')) {
      dishEl.style.left = Math.max(12, Math.round(trayLeft - 130)) + 'px';
      dishEl.style.top = Math.max(16, Math.min(Math.max(16, h - 142), Math.round(curTrayTop + 56))) + 'px';
    }
  }

  function relCenter(el) {
    var sr = sceneEl.getBoundingClientRect();
    var r = el.getBoundingClientRect();
    return { x: r.left - sr.left + r.width / 2, y: r.top - sr.top + r.height / 2 };
  }

  function configureDropTargets() {
    if (state.taskId === 'prepare-env' && !state.soilLaid) {
      api.setActiveDropTarget({
        id: 'exp-tray-soil',
        acceptDragIds: ['soil-bag'],
        bleedPx: 10,
        getVisibleRect: function () { return trayEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = trayEl.getBoundingClientRect();
          return { x: r.left - sr.left + 112, y: r.top - sr.top + 64 };
        }
      });
    } else if (state.taskId === 'prepare-env' && state.soilLaid && (!state.blackPlaced || !state.glassPlaced)) {
      var acceptIds = [];
      if (!state.blackPlaced) acceptIds.push('black-board');
      if (!state.glassPlaced) acceptIds.push('glass-plate');
      api.setActiveDropTarget({
        id: 'exp-tray-covers',
        acceptDragIds: acceptIds,
        bleedPx: 10,
        getVisibleRect: function () { return trayEl.getBoundingClientRect(); },
        getSnapPose: function (dragId) {
          var sr = sceneEl.getBoundingClientRect();
          var r = trayEl.getBoundingClientRect();
          if (dragId === 'glass-plate') {
            return { x: r.left - sr.left + 44, y: r.top - sr.top + 74 };
          }
          return { x: r.left - sr.left + 178, y: r.top - sr.top + 74 };
        }
      });
    } else if (state.taskId === 'place-woodlice' && !state.bugsPlaced) {
      api.setActiveDropTarget({
        id: 'exp-tray-center',
        acceptDragIds: ['woodlice-dish'],
        bleedPx: 10,
        getVisibleRect: function () { return trayEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = trayEl.getBoundingClientRect();
          return { x: r.left - sr.left + 108, y: r.top - sr.top + 56 };
        }
      });
    } else if (state.taskId === 'analyze-release' && state.qaSolved && !state.released) {
      api.setActiveDropTarget({
        id: 'nature-bed',
        acceptDragIds: ['exp-tray'],
        bleedPx: 10,
        getVisibleRect: function () { return natureBedEl.getBoundingClientRect(); },
        getSnapPose: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = natureBedEl.getBoundingClientRect();
          var maxX = Math.max(8, sr.width - trayEl.offsetWidth - 8);
          var maxY = Math.max(4, sr.height - trayEl.offsetHeight - 4);
          return {
            x: Math.min(maxX, Math.max(8, r.left - sr.left - 62)),
            y: Math.min(maxY, Math.max(4, r.top - sr.top - 8))
          };
        }
      });
    } else {
      api.setActiveDropTarget(null);
    }
  }

  function updateGuideForStep() {
    if (state.taskId === 'prepare-env' && !state.soilLaid) {
      api.setGuideTarget({
        targetKey: 'wl-drag-soil',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(soilBagEl); },
        getToPoint: function () { return relCenter(trayEl); }
      });
    } else if (state.taskId === 'prepare-env' && state.soilLaid && !state.blackPlaced) {
      api.setGuideTarget({
        targetKey: 'wl-drag-black',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(blackBoardEl); },
        getToPoint: function () {
          var sr = sceneEl.getBoundingClientRect();
          var r = trayEl.getBoundingClientRect();
          return { x: r.left - sr.left + 236, y: r.top - sr.top + 124 };
        }
      });
    } else if (state.taskId === 'prepare-env' && state.soilLaid && state.blackPlaced && !state.glassPlaced) {
      api.setGuideTarget({
        targetKey: 'wl-click-glass',
        type: 'click',
        ready: true,
        getFromPoint: function () { return relCenter(glassPlateEl); }
      });
    } else if (state.taskId === 'place-woodlice' && !state.bugsPlaced) {
      api.setGuideTarget({
        targetKey: 'wl-drag-dish',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(dishEl); },
        getToPoint: function () { return relCenter(trayEl); }
      });
    } else if (state.taskId === 'analyze-release' && state.qaSolved && !state.released) {
      api.setGuideTarget({
        targetKey: 'wl-drag-release',
        type: 'drag',
        ready: true,
        getFromPoint: function () { return relCenter(trayEl); },
        getToPoint: function () { return relCenter(natureBedEl); }
      });
    } else {
      api.setGuideTarget(null);
    }
  }

  function renderStepView() {
    var tid = state.taskId;

    setVisible(lightBeamEl, (tid === 'prepare-env' && state.glassPlaced) || tid === 'place-woodlice');
    setVisible(zoneBarEl, tid === 'observe-record');
    setVisible(trayEmptyHint, tid === 'prepare-env' && !state.soilLaid);
    setVisible(soilBagEl, tid === 'prepare-env' && !state.soilLaid);
    setVisible(blackBoardEl, tid === 'prepare-env' && !state.blackPlaced);
    setVisible(glassPlateEl, tid === 'prepare-env' && !state.glassPlaced);
    setVisible(dishEl, tid === 'place-woodlice' && !state.bugsPlaced);
    setVisible(chartCardEl, tid === 'analyze-release' && !state.qaSolved);
    setVisible(natureBedEl, tid === 'analyze-release' && state.qaSolved);
    setVisible(qaBannerEl, tid === 'analyze-release' && !state.qaSolved);

    if (tid === 'analyze-release' && state.qaSolved && !state.released) {
      trayEl.classList.add('is-drag-ready');
    } else {
      trayEl.classList.remove('is-drag-ready');
    }

    if (!renderTrayCanvas()) return;
    if (!renderNatureCanvas()) return;
    renderChartCard();

    // 右上角二态开关
    if (tid === 'observe-record') {
      api.setTopToggles([
        { id: 'sw-xray', label: '透视暗侧', checked: state.xrayOn, onText: '透视中', offText: '已遮光', disabled: false }
      ]);
    } else {
      api.setTopToggles([]);
    }

    // 底部居中阻断按钮 / 观察计数 / 探究选项
    if (tid === 'place-woodlice' && state.bugsPlaced && !state.acclimated) {
      api.setBottomActions([
        { id: 'btn-acclimate', label: state.acclimating ? '静置适应中...' : '静置适应 2 分钟', kind: 'blocking', disabled: state.acclimating }
      ], { sequential: true });
    } else if (tid === 'observe-record' && state.recordedCount < 3) {
      var nextIdx = state.recordedCount + 1;
      var minLabel = TRIAL_DATA[state.recordedCount].min;
      api.setBottomActions([
        { id: 'btn-record', label: '记录第 ' + nextIdx + ' 次分布（' + minLabel + '分钟）', kind: 'blocking' }
      ], { sequential: true });
    } else if (tid === 'analyze-release' && !state.qaSolved) {
      var qaOpts = [
        { id: 'opt-a', label: 'A. 凑够整数方便计算', kind: 'secondary' },
        { id: 'opt-b', label: 'B. 减小偶然性误差', kind: 'secondary' },
        { id: 'opt-c', label: 'C. 让鼠妇爬行更快', kind: 'secondary' }
      ];
      api.setBottomActions(qaOpts);
      if (typeof api.trackQuizShown === 'function') {
        api.trackQuizShown({ title: '为什么要计算多次实验的平均值？', options: qaOpts });
      }
    } else {
      api.setBottomActions([]);
    }

    // 随动观察标签
    if (tid === 'observe-record' && state.recordedCount > 0) {
      var last = TRIAL_DATA[state.recordedCount - 1];
      api.syncObserverLabel('wl-count', {
        text: last.label + '：明亮 ' + last.light + ' 条 · 中间 ' + last.mid + ' 条 · 黑暗 ' + last.dark + ' 条',
        kind: 'note',
        placement: 'bottom',
        offsetPx: 10,
        getObjectVisibleRect: function () { return trayEl.getBoundingClientRect(); }
      });
    } else {
      api.syncObserverLabel('wl-count', null);
    }

    layoutScene(api.getViewport());
    configureDropTargets();
    updateGuideForStep();
  }

  function checkTask1CoversDone() {
    updateTask1Panel();
    if (state.soilLaid && state.blackPlaced && state.glassPlaced) {
      api.completeSubstep('set-covers');
      api.setFlowButton({ visible: true, mode: 'next' });
      api.toast({ message: '明暗单一变量对照环境已就绪，请点击下一步', priority: 'feedback', tone: 'success' });
    }
  }

  function makePropInner(assetName, tagText) {
    return '<img class="wl-prop-img" src="' + api.asset(assetName) + '" alt="" draggable="false">' +
      '<span class="wl-prop-tag">' + tagText + '</span>';
  }

  var stageHooks = {
    mount: function (stageEl, shellApi, vp) {
      api = shellApi;

      // 加载所有棚拍透明写实素材
      sprites.soilLayer = loadSprite('soil-layer.webp', renderTrayCanvas);
      sprites.woodlouse = loadSprite('woodlouse.webp', function () {
        renderTrayCanvas();
        renderNatureCanvas();
      });
      sprites.blackBoard = loadSprite('black-cardboard.webp', renderTrayCanvas);
      sprites.glassPlate = loadSprite('glass-plate.webp', renderTrayCanvas);
      sprites.natureBed = loadSprite('nature-bed.webp', renderNatureCanvas);

      sceneEl = document.createElement('div');
      sceneEl.className = 'wl-scene';
      stageEl.appendChild(sceneEl);

      // 左侧柔和自然光指示（极简清爽，不破坏棚拍写实感）
      lightBeamEl = document.createElement('div');
      lightBeamEl.id = 'wlLightBeam';
      lightBeamEl.className = 'wl-light-beam is-hidden';
      lightBeamEl.innerHTML =
        '<span class="wl-light-badge">自然光照（明亮侧）</span>' +
        '<svg class="wl-light-rays" viewBox="0 0 120 22" fill="none" aria-hidden="true">' +
        '<path d="M24 2 L14 20 M50 2 L46 20 M70 2 L74 20 M96 2 L106 20" stroke="#F59E0B" stroke-width="1.8" stroke-linecap="round" opacity="0.45"/>' +
        '</svg>';
      sceneEl.appendChild(lightBeamEl);

      // 主体写实实验盒（底图棚拍托盘 + 高清 2x 内部合成画布）
      trayEl = document.createElement('div');
      trayEl.id = 'wlTray';
      trayEl.className = 'wl-equip wl-tray';
      trayEl.setAttribute('data-tx-subject', 'exp-tray');
      trayEl.setAttribute('data-tx-equip', 'exp-tray');

      zoneBarEl = document.createElement('div');
      zoneBarEl.className = 'wl-zone-label-bar is-hidden';
      zoneBarEl.innerHTML =
        '<span class="wl-zone-pill light">明亮一端</span>' +
        '<span class="wl-zone-pill mid">盒子中间</span>' +
        '<span class="wl-zone-pill dark">黑暗一端</span>';
      trayEl.appendChild(zoneBarEl);

      var trayFrame = document.createElement('div');
      trayFrame.className = 'wl-tray-frame';

      trayBgImg = document.createElement('img');
      trayBgImg.className = 'wl-tray-bg';
      trayBgImg.src = api.asset('tray-empty.webp');
      trayBgImg.alt = '';
      trayFrame.appendChild(trayBgImg);

      trayCanvas = document.createElement('canvas');
      trayCanvas.id = 'wlTrayCanvas';
      trayCanvas.className = 'wl-tray-canvas';
      trayCanvas.width = 536;
      trayCanvas.height = 372;
      trayFrame.appendChild(trayCanvas);

      trayEmptyHint = document.createElement('div');
      trayEmptyHint.className = 'wl-tray-empty-hint';
      trayEmptyHint.textContent = '实验盒（拖入潮湿土壤）';
      trayFrame.appendChild(trayEmptyHint);

      trayEl.appendChild(trayFrame);
      sceneEl.appendChild(trayEl);

      // 棚拍写实湿土袋 + 钢铲
      soilBagEl = document.createElement('button');
      soilBagEl.type = 'button';
      soilBagEl.id = 'wlSoilBag';
      soilBagEl.className = 'wl-equip wl-soil-bag';
      soilBagEl.setAttribute('data-tx-equip', 'soil-bag');
      soilBagEl.innerHTML = makePropInner('soil-bag.webp', '潮湿土壤');
      sceneEl.appendChild(soilBagEl);

      // 棚拍写实哑光黑纸板
      blackBoardEl = document.createElement('button');
      blackBoardEl.type = 'button';
      blackBoardEl.id = 'wlBlackBoard';
      blackBoardEl.className = 'wl-equip wl-black-board';
      blackBoardEl.setAttribute('data-tx-equip', 'black-board');
      blackBoardEl.innerHTML = makePropInner('black-cardboard.webp', '黑纸板·遮右侧');
      blackBoardEl.addEventListener('click', function () {
        api.runBoundary(function () {
          if (state.taskId === 'prepare-env' && !state.soilLaid) {
            api.toast({ message: '请先铺匀底层湿土，保证两侧湿度一致后再盖黑纸板', priority: 'feedback', tone: 'danger' });
          }
        });
      });
      sceneEl.appendChild(blackBoardEl);

      // 棚拍写实光学玻璃板
      glassPlateEl = document.createElement('button');
      glassPlateEl.type = 'button';
      glassPlateEl.id = 'wlGlassPlate';
      glassPlateEl.className = 'wl-equip wl-glass-plate is-clickable';
      glassPlateEl.setAttribute('data-tx-equip', 'glass-plate');
      glassPlateEl.setAttribute('aria-label', '透明玻璃板，点击盖在实验盒左半侧');
      glassPlateEl.innerHTML = makePropInner('glass-plate.webp', '玻璃板·拖/点左侧');
      function placeGlassPlate() {
        if (state.taskId !== 'prepare-env' || state.glassPlaced) return;
        if (!state.soilLaid) {
          api.toast({ message: '请先拖入湿土铺匀盒底，再盖上玻璃板和黑纸板', priority: 'feedback', tone: 'danger' });
          return;
        }
        state.glassPlaced = true;
        api.reportDirty(true);
        if (!state.blackPlaced) {
          api.toast({ message: '左侧已盖透明玻璃板，请再将黑纸板拖至右半侧遮光', priority: 'hint', tone: 'info' });
        }
        checkTask1CoversDone();
        renderStepView();
      }
      glassPlateEl.addEventListener('click', function () {
        api.runBoundary(function () {
          if (state.taskId === 'prepare-env' && !state.soilLaid) {
            placeGlassPlate();
          }
        });
      });
      sceneEl.appendChild(glassPlateEl);

      // 棚拍写实装有鼠妇的玻璃培养皿
      dishEl = document.createElement('button');
      dishEl.type = 'button';
      dishEl.id = 'wlDish';
      dishEl.className = 'wl-equip wl-dish is-hidden';
      dishEl.setAttribute('data-tx-equip', 'woodlice-dish');
      dishEl.innerHTML = makePropInner('petri-woodlice.webp', '鼠妇 10 只');
      sceneEl.appendChild(dishEl);

      // 任务 4 平均值对比柱状图卡片
      chartCardEl = document.createElement('div');
      chartCardEl.id = 'wlChartCard';
      chartCardEl.className = 'wl-chart-card is-hidden';
      sceneEl.appendChild(chartCardEl);

      // 任务 4 棚拍写实花坛落叶堆（Canvas 合成放归鼠妇）
      natureBedEl = document.createElement('div');
      natureBedEl.id = 'wlNatureBed';
      natureBedEl.className = 'wl-equip wl-nature-bed is-hidden';
      natureBedEl.setAttribute('data-tx-equip', 'nature-bed');
      natureCanvas = document.createElement('canvas');
      natureCanvas.className = 'wl-nature-canvas';
      natureCanvas.width = 408;
      natureCanvas.height = 396;
      natureBedEl.appendChild(natureCanvas);
      var natureTag = document.createElement('span');
      natureTag.className = 'wl-prop-tag';
      natureTag.textContent = '潮湿阴暗花坛落叶堆';
      natureBedEl.appendChild(natureTag);
      sceneEl.appendChild(natureBedEl);

      // 任务 4 探究问题条
      qaBannerEl = document.createElement('div');
      qaBannerEl.id = 'wlQaBanner';
      qaBannerEl.className = 'wl-qa-banner is-hidden';
      qaBannerEl.textContent = '探究思考：为什么要放入 10 只鼠妇并计算 3 次观测的平均值？';
      sceneEl.appendChild(qaBannerEl);

      // 注册统一拖拽器
      api.registerDraggable({
        id: 'soil-bag',
        el: soilBagEl,
        ariaLabel: '潮湿土壤袋，可拖入实验盒铺匀湿土',
        getVisibleRect: function () { return soilBagEl.getBoundingClientRect(); }
      });

      api.registerDraggable({
        id: 'black-board',
        el: blackBoardEl,
        ariaLabel: '不透光黑纸板，可拖至实验盒右半侧制造阴暗环境',
        getVisibleRect: function () { return blackBoardEl.getBoundingClientRect(); }
      });

      api.registerDraggable({
        id: 'glass-plate',
        el: glassPlateEl,
        ariaLabel: '透明玻璃板，可点击或拖至实验盒左半侧盖住明亮端',
        getVisibleRect: function () { return glassPlateEl.getBoundingClientRect(); },
        onTap: placeGlassPlate
      });

      api.registerDraggable({
        id: 'woodlice-dish',
        el: dishEl,
        ariaLabel: '装有 10 只鼠妇的培养皿，可拖至实验盒中央放入鼠妇',
        getVisibleRect: function () { return dishEl.getBoundingClientRect(); }
      });

      api.registerDraggable({
        id: 'exp-tray',
        el: trayEl,
        ariaLabel: '实验盒，可将鼠妇拖向花坛落叶堆放回自然',
        getVisibleRect: function () { return trayEl.getBoundingClientRect(); }
      });

      layoutScene(vp);
    },

    onViewportResize: function (vp) {
      layoutScene(vp);
    },

    onStepEnter: function (info) {
      api.cancelAfter(acclimateTimer);
      acclimateTimer = 0;
      stopBugAnim();
      state.taskId = info.taskId;

      if (info.taskId === 'place-woodlice') {
        state.soilLaid = true;
        state.blackPlaced = true;
        state.glassPlaced = true;
        updateTask2Panel();
      } else if (info.taskId === 'observe-record') {
        state.soilLaid = true;
        state.blackPlaced = true;
        state.glassPlaced = true;
        state.bugsPlaced = true;
        state.acclimated = true;
        state.xrayOn = false;
        state.recordedCount = 0;
        state.bugs = clonePoses(POSE_CENTER);
        updateTask3Table();
      } else if (info.taskId === 'analyze-release') {
        state.soilLaid = true;
        state.blackPlaced = true;
        state.glassPlaced = true;
        state.bugsPlaced = true;
        state.acclimated = true;
        state.xrayOn = true;
        state.recordedCount = 3;
        state.bugs = clonePoses(POSE_TRIAL_3);
      } else {
        updateTask1Panel();
      }

      renderStepView();
    },

    onToggleChange: function (toggleId, checked) {
      if (toggleId === 'sw-xray' && state.taskId === 'observe-record') {
        state.xrayOn = checked;
        api.reportDirty(true);
        if (checked) {
          api.completeSubstep('enable-xray');
          if (state.recordedCount === 0) {
            animateBugsTo(POSE_TRIAL_1, 520);
            api.toast({ message: '透视已开启，请观察两侧鼠妇分布并点击记录第 1 次', priority: 'hint', tone: 'info' });
          }
        }
        renderStepView();
      }
    },

    onActionClick: function (actionId) {
      if (actionId === 'btn-acclimate' && state.taskId === 'place-woodlice' && state.bugsPlaced && !state.acclimated) {
        state.acclimating = true;
        api.reportDirty(true);
        updateTask2Panel();
        api.toast({ message: '正在静置适应（模拟 2 分钟），避免受惊影响结果', priority: 'feedback', tone: 'info' });
        renderStepView();
        var calmShift = clonePoses(POSE_CENTER);
        for (var i = 0; i < calmShift.length; i++) {
          calmShift[i].x += (i % 2 === 0 ? 4 : -4);
        }
        animateBugsTo(calmShift, 600);
        acclimateTimer = api.after(function () {
          state.acclimating = false;
          state.acclimated = true;
          updateTask2Panel();
          api.completeSubstep('wait-calm');
          api.setFlowButton({ visible: true, mode: 'next' });
          api.toast({ message: '静置适应完成，请点击下一步开始连续观察', priority: 'feedback', tone: 'success' });
          renderStepView();
        }, 700);
        return;
      }

      if (actionId === 'btn-record' && state.taskId === 'observe-record') {
        if (!state.xrayOn) {
          api.toast({ message: '请先开启右上角“透视暗侧”开关，看清暗侧数量后再记录', priority: 'feedback', tone: 'danger' });
          return;
        }
        if (state.recordedCount >= 3) return;
        var curTrial = TRIAL_DATA[state.recordedCount];
        state.recordedCount++;
        api.reportDirty(true);
        animateBugsTo(curTrial.poses, 460);
        updateTask3Table();

        if (state.recordedCount < 3) {
          api.toast({
            message: curTrial.label + '已记录：明亮 ' + curTrial.light + ' 条，黑暗 ' + curTrial.dark + ' 条，请继续记录下一次',
            priority: 'hint',
            tone: 'info'
          });
        } else {
          api.completeSubstep('record-three');
          api.setFlowButton({ visible: true, mode: 'next' });
          api.toast({ message: '3 次观测全部记录完成，请点击下一步分析平均值', priority: 'feedback', tone: 'success' });
        }
        renderStepView();
        return;
      }

      if (state.taskId === 'analyze-release' && !state.qaSolved) {
        var qaLabels = {
          'opt-a': 'A. 凑够整数方便计算',
          'opt-b': 'B. 减小偶然性误差',
          'opt-c': 'C. 让鼠妇爬行更快'
        };
        if (typeof api.trackQuizAnswer === 'function') {
          api.trackQuizAnswer({
            title: '为什么要计算多次实验的平均值？',
            options: [qaLabels['opt-a'], qaLabels['opt-b'], qaLabels['opt-c']],
            choiceLabel: qaLabels[actionId] || actionId,
            passed: actionId === 'opt-b'
          });
        }
        if (actionId === 'opt-b') {
          state.qaSolved = true;
          api.reportDirty(true);
          api.completeSubstep('answer-avg');
          api.toast({ message: '回答正确！请将实验盒拖至右侧花坛落叶堆，把鼠妇放回自然', priority: 'feedback', tone: 'success' });
          renderStepView();
        } else if (actionId === 'opt-a') {
          api.toast({ message: '取平均值不是为了方便计算，而是为了减小偶然误差', priority: 'feedback', tone: 'danger' });
        } else {
          api.toast({ message: '统计平均值不会改变爬行速度，请从实验可靠性角度思考', priority: 'feedback', tone: 'danger' });
        }
      }
    },

    onDropRejected: function (dragId) {
      if (state.taskId === 'prepare-env' && dragId === 'black-board' && !state.soilLaid) {
        api.toast({ message: '请先铺匀底层湿土，保证两侧湿度一致后再盖黑纸板', priority: 'feedback', tone: 'danger' });
      } else {
        api.toast({ message: '请将器材拖至目标区域边缘后松手', priority: 'hint', tone: 'info' });
      }
      layoutScene(api.getViewport());
    },

    onDropAccepted: function (dragId) {
      api.reportDirty(true);

      if (dragId === 'soil-bag' && state.taskId === 'prepare-env') {
        state.soilLaid = true;
        api.completeSubstep('spread-soil');
        updateTask1Panel();
        api.toast({ message: '湿土已铺匀，请拖黑纸板盖右半侧并点玻璃板盖左半侧', priority: 'hint', tone: 'info' });
        renderStepView();
      } else if (dragId === 'black-board' && state.taskId === 'prepare-env') {
        state.blackPlaced = true;
        if (!state.glassPlaced) {
          api.toast({ message: '右侧已遮光，请再点击或拖动透明玻璃板盖住左半侧', priority: 'hint', tone: 'info' });
        }
        checkTask1CoversDone();
        renderStepView();
      } else if (dragId === 'glass-plate' && state.taskId === 'prepare-env') {
        state.glassPlaced = true;
        if (!state.blackPlaced) {
          api.toast({ message: '左侧已盖透明玻璃板，请再将黑纸板拖至右半侧遮光', priority: 'hint', tone: 'info' });
        }
        checkTask1CoversDone();
        renderStepView();
      } else if (dragId === 'woodlice-dish' && state.taskId === 'place-woodlice') {
        state.bugsPlaced = true;
        state.bugs = clonePoses(POSE_CENTER);
        api.completeSubstep('put-center');
        updateTask2Panel();
        api.toast({ message: '10 只鼠妇已置于盒中央，请点击底部“静置适应 2 分钟”', priority: 'hint', tone: 'info' });
        renderStepView();
      } else if (dragId === 'exp-tray' && state.taskId === 'analyze-release') {
        state.released = true;
        api.completeSubstep('release-bugs');
        api.setFlowButton({ visible: true, mode: 'finish' });
        api.toast({ message: '10 只鼠妇已安全放回潮湿阴暗落叶堆，请点击完成', priority: 'feedback', tone: 'success' });
        renderStepView();
      }
    },

    onResetExperiment: function () {
      api.cancelAfter(acclimateTimer);
      acclimateTimer = 0;
      stopBugAnim();
      state.taskId = 'prepare-env';
      state.soilLaid = false;
      state.blackPlaced = false;
      state.glassPlaced = false;
      state.bugsPlaced = false;
      state.acclimating = false;
      state.acclimated = false;
      state.xrayOn = false;
      state.recordedCount = 0;
      state.qaSolved = false;
      state.released = false;
      state.bugs = clonePoses(POSE_CENTER);
      updateTask1Panel();
      updateTask2Panel();
      updateTask3Table();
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
