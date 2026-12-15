(function (global) {
  'use strict';

  const content = JSON.parse(document.getElementById('tx-content-data').textContent);

  let api = null;
  let rootEl = null;
  let benchLayer = null;
  let microLayer = null;

  // 制片台 DOM
  let slideZoneEl = null;
  let slideCanvas = null;
  let waterBottleEl = null;
  let iodineBottleEl = null;
  let coverslipEl = null;
  let onionWrapEl = null;
  let onionInnerBtn = null;
  let onionOuterBtn = null;
  let tweezersEl = null;
  let paperEl = null;

  // 显微镜台 DOM
  let microRigEl = null;
  let lensPillEl = null;
  let eyepieceWrapEl = null;
  let eyepieceCanvas = null;
  let eyepieceBadgeEl = null;
  let microCtrlEl = null;
  let btnLens10 = null;
  let btnLens40 = null;
  let focusTitleEl = null;
  let focusValEl = null;
  let focusRangeEl = null;
  let idHotspotsEl = null;
  let spotWallBtn = null;
  let spotNucleusBtn = null;
  let spotVacuoleBtn = null;

  let animTimer = 0;
  let animRaf = 0;

  const TARGET_COARSE = 72;
  const TARGET_FINE = 64;
  const FOCUS_TOL = 14;

  // 初始状态：目标细胞位于 10x 视野右下方边缘（imgX=+56, imgY=+42）
  // 倒立成像规律：装片向右移(+dx) -> 像向左移(-dx)；装片向下移(+dy) -> 像向上移(-dy)
  function createInitialState() {
    return {
      taskId: 'drop-peel',
      // 任务 1
      waterDrops: 0,       // 0 未滴, 1 适量, >=2 过多（盖片时触发真实溢水试错）
      peeled: false,
      // 任务 2
      coverslipReady: false,
      coverStyle: 'none',  // 'none' | 'flat-bubbles' | 'angle-45'
      coverProgress: 0,    // 0 -> 1 盖片过渡
      overflowBlotted: false,
      iodineAdded: false,
      stained: false,
      stainProgress: 0,    // 0 -> 1 碘液扩散进度
      // 任务 3
      lens: 10,            // 10 | 40
      coarseFocus: 22,     // 0..100, 目标 72
      fineFocus: 18,       // 0..100, 目标 64
      imgX: 56,            // 目标细胞相对视野中心偏移（+右 / +下）
      imgY: 42,
      lowFocused: false,
      lowCentered: false,
      highLostOutOfView: false,
      highFocused: false,
      // 任务 4
      foundWall: false,
      foundNucleus: false,
      showRefLabels: false,
      reasoningDone: false
    };
  }

  let state = createInitialState();

  function cancelPendingMotion() {
    if (api && animTimer) {
      api.cancelAfter(animTimer);
      animTimer = 0;
    }
    if (animRaf) {
      global.TX.clock.cancelAnimationFrame(animRaf);
      animRaf = 0;
    }
  }

  function isFocusedOnLens(lensVal) {
    if (lensVal === 10) {
      return Math.abs(state.coarseFocus - TARGET_COARSE) <= FOCUS_TOL;
    }
    return Math.abs(state.fineFocus - TARGET_FINE) <= FOCUS_TOL;
  }

  function isTargetCentered() {
    return Math.hypot(state.imgX, state.imgY) <= 22;
  }

  function hasExcessWaterOverflow() {
    return state.waterDrops >= 2 && state.coverStyle === 'angle-45' && !state.overflowBlotted;
  }

  // === 左侧当前任务数据块同步 ===
  function syncTask1Panel() {
    let waterText = '待滴加（建议 1 滴）';
    let waterTone = 'blue';
    if (state.waterDrops === 1) {
      waterText = '1 滴清水（适量）';
      waterTone = 'success';
    } else if (state.waterDrops >= 2) {
      waterText = `${state.waterDrops} 滴（偏多，盖片可能溢水）`;
      waterTone = 'warning';
    }
    api.updateTaskContent('drop-peel', {
      infoBlock: {
        title: '制片状态核查',
        mode: 'kv',
        items: [
          { label: '清水用量', value: waterText, tone: waterTone },
          {
            label: '取材部位',
            value: state.peeled ? '鳞片叶内侧表皮（已展平）' : '待从凹面内侧取材',
            tone: state.peeled ? 'success' : 'default'
          }
        ]
      }
    });
  }

  function syncTask2Panel() {
    let coverText = '待拖盖玻片并 45° 缓盖';
    let coverTone = 'blue';
    if (state.coverStyle === 'flat-bubbles') {
      coverText = '有气泡（平扣导致）';
      coverTone = 'danger';
    } else if (state.coverStyle === 'angle-45' && hasExcessWaterOverflow()) {
      coverText = '无气泡，边缘溢水待吸除';
      coverTone = 'warning';
    } else if (state.coverStyle === 'angle-45') {
      coverText = '45° 缓盖完成（无气泡）';
      coverTone = 'success';
    }

    let stainText = '待一侧滴碘液并吸引';
    let stainTone = 'default';
    if (state.stained) {
      stainText = '碘液已均匀浸润';
      stainTone = 'success';
    } else if (state.iodineAdded) {
      stainText = '已滴碘液，待另一侧吸引';
      stainTone = 'blue';
    }

    api.updateTaskContent('cover-stain', {
      infoBlock: {
        title: '装片质量核查',
        mode: 'kv',
        items: [
          { label: '盖片与气泡', value: coverText, tone: coverTone },
          { label: '碘液染色', value: stainText, tone: stainTone }
        ]
      }
    });
  }

  function syncTask3Panel() {
    api.updateTaskContent('focus-magnify', {
      tableBlock: {
        title: '不同物镜视野对比',
        columns: [
          { key: 'lens', label: '物镜' },
          { key: 'size', label: '细胞体积', align: 'center' },
          { key: 'count', label: '细胞数量', align: 'right' }
        ],
        rows: [
          {
            lens: '10×低倍',
            size: state.lowFocused ? '较小' : '待调焦',
            count: state.lowCentered ? '较多（已居中）' : (state.lowFocused ? '较多' : '待观察')
          },
          {
            lens: '40×高倍',
            size: state.highFocused ? '较大' : (state.highLostOutOfView ? '目标移出' : '待换镜'),
            count: state.highFocused ? '较少' : (state.highLostOutOfView ? '切回10×' : '待观察')
          }
        ]
      }
    });
  }

  function syncTask4Panel() {
    api.updateTaskContent('identify-verify', {
      infoBlock: {
        title: '自主识别记录',
        mode: 'kv',
        items: [
          {
            label: '细胞壁',
            value: state.foundWall ? '已识别（外层边界）' : '待视野内点选',
            tone: state.foundWall ? 'success' : 'blue'
          },
          {
            label: '细胞核',
            value: state.foundNucleus ? '已识别（深染圆核）' : (state.foundWall ? '待视野内点选' : '待先辨认细胞壁'),
            tone: state.foundNucleus ? 'success' : (state.foundWall ? 'blue' : 'default')
          },
          {
            label: '移片推理',
            value: state.reasoningDone ? '同向移片居中（正确）' : '像偏右下往哪移片？',
            tone: state.reasoningDone ? 'success' : (state.foundNucleus ? 'blue' : 'default')
          }
        ]
      }
    });
  }

  // === Canvas 1：载玻片动态物理层（清水滴 / 表皮展平 / 45°盖片 / 气泡 / 溢水 / 碘液扩散） ===
  function drawSlideCanvas() {
    if (!slideCanvas) return;
    const dpr = global.devicePixelRatio || 1;
    const w = slideCanvas.clientWidth || 276;
    const h = slideCanvas.clientHeight || 110;
    if (slideCanvas.width !== Math.round(w * dpr) || slideCanvas.height !== Math.round(h * dpr)) {
      slideCanvas.width = Math.round(w * dpr);
      slideCanvas.height = Math.round(h * dpr);
    }
    const ctx = slideCanvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);

    const cx = w * 0.5;
    const cy = h * 0.52;

    // 1. 清水液滴（1滴规整圆珠，>=2滴明显偏大）
    if (state.waterDrops > 0) {
      const rx = state.waterDrops >= 2 ? 38 : 22;
      const ry = state.waterDrops >= 2 ? 17 : 10;
      const grad = ctx.createRadialGradient(cx - 5, cy - 3, 2, cx, cy, rx);
      grad.addColorStop(0, 'rgba(225, 245, 254, 0.85)');
      grad.addColorStop(0.7, 'rgba(147, 197, 253, 0.45)');
      grad.addColorStop(1, 'rgba(96, 165, 250, 0.18)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(59, 130, 246, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();

      // 高光
      ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.beginPath();
      ctx.ellipse(cx - rx * 0.28, cy - ry * 0.3, rx * 0.2, ry * 0.22, -0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. 洋葱内表皮薄膜（半透明细格）
    if (state.peeled) {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = state.stainProgress > 0
        ? `rgba(217, 148, 42, ${0.16 + state.stainProgress * 0.36})`
        : 'rgba(250, 245, 232, 0.56)';
      ctx.strokeStyle = state.stainProgress > 0
        ? `rgba(161, 98, 7, ${0.42 + state.stainProgress * 0.35})`
        : 'rgba(148, 163, 184, 0.52)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.rect(-24, -11, 48, 22);
      ctx.fill();
      ctx.stroke();

      // 细微细胞网纹
      ctx.strokeStyle = state.stainProgress > 0 ? 'rgba(146, 64, 14, 0.26)' : 'rgba(148, 163, 184, 0.25)';
      for (let gx = -16; gx <= 16; gx += 8) {
        ctx.beginPath();
        ctx.moveTo(gx, -11);
        ctx.lineTo(gx, 11);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(-24, 0);
      ctx.lineTo(24, 0);
      ctx.stroke();
      ctx.restore();
    }

    // 3. 滴水过多时的边缘真实溢水（盖片后可见）
    if (hasExcessWaterOverflow()) {
      ctx.save();
      const spillGrad = ctx.createRadialGradient(cx, cy, 24, cx, cy, 62);
      spillGrad.addColorStop(0, 'rgba(96, 165, 250, 0.14)');
      spillGrad.addColorStop(0.6, 'rgba(56, 189, 248, 0.34)');
      spillGrad.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
      ctx.fillStyle = spillGrad;
      ctx.beginPath();
      ctx.ellipse(cx + 4, cy + 2, 60, 24, 0.06, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.55)';
      ctx.lineWidth = 1.2;
      ctx.setLineDash([4, 3]);
      ctx.stroke();
      ctx.restore();
    }

    // 4. 盖玻片（含 45° 斜放下落动画与已盖好玻璃方片）
    if (state.coverStyle !== 'none') {
      const p = state.coverProgress;
      ctx.save();
      if (state.coverStyle === 'angle-45' && p < 1) {
        // 45° 一侧接触液滴缓缓放下
        const angle = -(Math.PI / 4) * (1 - p);
        ctx.translate(cx - 34, cy + 16);
        ctx.rotate(angle);
        ctx.fillStyle = 'rgba(224, 242, 254, 0.36)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.fillRect(0, -34, 68, 34);
        ctx.strokeRect(0, -34, 68, 34);
      } else {
        ctx.fillStyle = 'rgba(224, 242, 254, 0.28)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.82)';
        ctx.lineWidth = 1.5;
        ctx.fillRect(cx - 34, cy - 17, 68, 34);
        ctx.strokeRect(cx - 34, cy - 17, 68, 34);

        // 玻璃斜高光
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx - 26, cy - 13);
        ctx.lineTo(cx - 10, cy - 13);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 5. 平扣产生的粗黑边气泡（真实教研试错后果）
    if (state.coverStyle === 'flat-bubbles') {
      const bubbles = [
        { x: cx - 14, y: cy - 4, r: 7 },
        { x: cx + 10, y: cy + 3, r: 8.5 },
        { x: cx + 2, y: cy - 7, r: 4.5 },
        { x: cx - 4, y: cy + 6, r: 5.5 }
      ];
      for (let i = 0; i < bubbles.length; i++) {
        const b = bubbles[i];
        ctx.save();
        ctx.beginPath();
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.86)';
        ctx.stroke();
        ctx.restore();
      }
    }

    // 6. 棕色碘液一侧滴加与吸水纸另一侧扩散
    if (state.iodineAdded) {
      ctx.save();
      const spreadW = 10 + state.stainProgress * 62;
      const stainGrad = ctx.createLinearGradient(cx - 42, cy, cx - 42 + spreadW, cy);
      stainGrad.addColorStop(0, 'rgba(180, 83, 9, 0.72)');
      stainGrad.addColorStop(0.75, 'rgba(217, 119, 6, 0.45)');
      stainGrad.addColorStop(1, 'rgba(245, 158, 11, 0.08)');
      ctx.fillStyle = stainGrad;
      ctx.beginPath();
      ctx.ellipse(cx - 40 + spreadW * 0.45, cy, spreadW * 0.55, 15, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  // === Canvas 2：真实光学显微镜视野（10x 低倍 & 40x 高倍洋葱内表皮细胞，零 AI 伪影） ===
  function drawMicroCanvas() {
    if (!eyepieceCanvas) return;
    const dpr = global.devicePixelRatio || 1;
    const size = eyepieceCanvas.clientWidth || 236;
    if (eyepieceCanvas.width !== Math.round(size * dpr) || eyepieceCanvas.height !== Math.round(size * dpr)) {
      eyepieceCanvas.width = Math.round(size * dpr);
      eyepieceCanvas.height = Math.round(size * dpr);
    }
    const ctx = eyepieceCanvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, size, size);

    const cx = size / 2;
    const cy = size / 2;
    const radius = size / 2 - 2;

    // 圆形光学视野裁剪
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.clip();

    const isHigh = state.lens === 40;
    // 真实光学明暗差异：10x 较亮，40x 较暗
    const bgGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, radius);
    if (isHigh) {
      bgGrad.addColorStop(0, '#FDF3D7');
      bgGrad.addColorStop(0.82, '#F5E4B7');
      bgGrad.addColorStop(1, '#D9C28B');
    } else {
      bgGrad.addColorStop(0, '#FFFDF2');
      bgGrad.addColorStop(0.84, '#FBF3D5');
      bgGrad.addColorStop(1, '#E5D6A8');
    }
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    // 计算当前倍率模糊度（Task 4 默认已调清晰）
    let blurPx = 0;
    if (state.taskId === 'focus-magnify') {
      const targetVal = isHigh ? TARGET_FINE : TARGET_COARSE;
      const curVal = isHigh ? state.fineFocus : state.coarseFocus;
      const diff = Math.abs(curVal - targetVal);
      blurPx = diff <= FOCUS_TOL ? 0 : Math.min(8, ((diff - FOCUS_TOL) / 55) * 8);
    }

    // 视野坐标放大比例：40x 相对 10x 放大 3.2 倍，放大同时放大偏心量（真实造成未居中脱靶！）
    const zoom = isHigh ? 3.2 : 1.0;
    const targetScreenX = cx + state.imgX * zoom;
    const targetScreenY = cy + state.imgY * zoom;

    const cellW = 46 * zoom;
    const cellH = 22 * zoom;

    ctx.save();
    if (blurPx > 0.2) {
      ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
    }

    // 绘制紧密排列的长方形/六边形洋葱鳞片叶内表皮细胞网格（以目标细胞 (0,0) 为锚点）
    for (let row = -8; row <= 8; row++) {
      const rowShift = (Math.abs(row) % 2 === 1) ? cellW * 0.48 : 0;
      for (let col = -6; col <= 6; col++) {
        const x = targetScreenX + col * cellW + rowShift;
        const y = targetScreenY + row * cellH;
        if (x + cellW < -30 || x - cellW > size + 30 || y + cellH < -30 || y - cellH > size + 30) {
          continue;
        }
        const isTargetCell = (row === 0 && col === 0);
        const halfW = cellW * 0.5;
        const halfH = cellH * 0.5;
        const cut = Math.min(8 * zoom, halfW * 0.16);

        // 细胞多边形轮廓（微带自然有机弧度的长六边形）
        ctx.beginPath();
        ctx.moveTo(x - halfW + cut, y - halfH);
        ctx.lineTo(x + halfW - cut, y - halfH);
        ctx.lineTo(x + halfW, y);
        ctx.lineTo(x + halfW - cut, y + halfH);
        ctx.lineTo(x - halfW + cut, y + halfH);
        ctx.lineTo(x - halfW, y);
        ctx.closePath();

        // 细胞质与大液泡层次
        ctx.fillStyle = isTargetCell
          ? 'rgba(252, 232, 166, 0.55)'
          : 'rgba(250, 236, 186, 0.36)';
        ctx.fill();

        // 细胞壁（双层质感外框）
        ctx.lineWidth = isHigh ? 2.4 : 1.1;
        ctx.strokeStyle = isTargetCell ? 'rgba(133, 77, 14, 0.88)' : 'rgba(146, 96, 28, 0.62)';
        ctx.stroke();

        // 高倍下呈现细微内壁/液泡区
        if (isHigh) {
          ctx.beginPath();
          ctx.ellipse(x - halfW * 0.08, y, halfW * 0.62, halfH * 0.56, 0, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255, 251, 235, 0.44)';
          ctx.fill();
          ctx.strokeStyle = 'rgba(180, 128, 48, 0.24)';
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // 碘液深染细胞核（偏贴细胞壁内侧的椭圆形深黄褐结构）
        const seed = ((row * 31 + col * 17) & 7) - 3;
        const nucX = isTargetCell ? (x + halfW * 0.36) : (x + (seed >= 0 ? 1 : -1) * halfW * 0.32);
        const nucY = isTargetCell ? (y - halfH * 0.12) : (y + seed * 0.9 * zoom * 0.35);
        const nucRx = (isTargetCell ? 5.2 : 4.2) * zoom;
        const nucRy = (isTargetCell ? 3.8 : 3.2) * zoom;

        const nucGrad = ctx.createRadialGradient(nucX - zoom, nucY - zoom, 0.5, nucX, nucY, nucRx);
        nucGrad.addColorStop(0, '#B45309');
        nucGrad.addColorStop(0.65, '#92400E');
        nucGrad.addColorStop(1, '#78350F');
        ctx.fillStyle = nucGrad;
        ctx.beginPath();
        ctx.ellipse(nucX, nucY, nucRx, nucRy, 0.15, 0, Math.PI * 2);
        ctx.fill();

        // 核仁高倍微光点
        if (isHigh) {
          ctx.fillStyle = 'rgba(69, 26, 3, 0.72)';
          ctx.beginPath();
          ctx.arc(nucX + 2, nucY - 1, 2.4, 0, Math.PI * 2);
          ctx.fill();
        }

        // 任务 3 仅标出目标细胞微弱虚线框（不出现任何文字答案，仅引导居中操作）
        if (isTargetCell && state.taskId === 'focus-magnify') {
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = isTargetCentered() ? 'rgba(12, 204, 140, 0.9)' : 'rgba(60, 148, 255, 0.85)';
          ctx.lineWidth = isHigh ? 2 : 1.5;
          ctx.strokeRect(x - halfW - 3, y - halfH - 3, cellW + 6, cellH + 6);
          ctx.restore();
        }
      }
    }

    ctx.restore(); // 结束 blur 滤镜

    // 光学十字准星（仅任务 3 帮助判断视野中央）
    if (state.taskId === 'focus-magnify') {
      ctx.save();
      ctx.strokeStyle = isTargetCentered() ? 'rgba(12, 204, 140, 0.55)' : 'rgba(15, 23, 42, 0.2)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - 14, cy);
      ctx.lineTo(cx + 14, cy);
      ctx.moveTo(cx, cy - 14);
      ctx.lineTo(cx, cy + 14);
      ctx.stroke();
      ctx.restore();

      // 若在 40x 下脱靶，标明中性光学提示（不剧透细胞名）
      if (isHigh && state.highLostOutOfView) {
        ctx.save();
        ctx.fillStyle = 'rgba(15, 23, 42, 0.68)';
        ctx.fillRect(cx - 82, cy - 16, 164, 32);
        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('目标已移出 40× 视野', cx, cy);
        ctx.restore();
      }
    }

    // 任务 4：已自主点击识别的绿勾定位钉（与中心细胞 cellW/cellH 真实绘制几何对齐）
    if (state.taskId === 'identify-verify') {
      const wallPinX = cx - cellW * 0.40;
      const wallPinY = cy - cellH * 0.50;
      const nucPinX = cx + cellW * 0.18;
      const nucPinY = cy - cellH * 0.06;

      if (state.foundWall) {
        drawCheckPin(ctx, wallPinX, wallPinY);
      }
      if (state.foundNucleus) {
        drawCheckPin(ctx, nucPinX, nucPinY);
      }

      // 仅当学生自主辨认完细胞壁与细胞核且主动开启“参考标注”开关时，才绘制中文结构标注（严守红线 07/08）
      if (state.foundWall && state.foundNucleus && state.showRefLabels) {
        drawRefCallout(ctx, wallPinX, wallPinY, cx - 76, cy - 66, '细胞壁');
        drawRefCallout(ctx, nucPinX, nucPinY, cx + 68, cy - 58, '细胞核');
        drawRefCallout(ctx, cx - 10, cy + 4, cx - 64, cy + 68, '液泡');
        drawRefCallout(ctx, cx + 22, cy + 20, cx + 68, cy + 66, '细胞质');
      }
    }

    // 光学暗角外圈
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.32)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  }

  function drawCheckPin(ctx, x, y) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, 9, 0, Math.PI * 2);
    ctx.fillStyle = '#0CCC8C';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - 3.5, y + 0.5);
    ctx.lineTo(x - 1, y + 3);
    ctx.lineTo(x + 4, y - 2.5);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    ctx.restore();
  }

  function drawRefCallout(ctx, ax, ay, lx, ly, text) {
    ctx.save();
    ctx.strokeStyle = '#1D6FE8';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(lx, ly);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(ax, ay, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#1D6FE8';
    ctx.fill();

    ctx.font = 'bold 12px sans-serif';
    const tw = ctx.measureText(text).width + 14;
    const rx = lx - tw / 2;
    const ry = ly - 11;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = '#3C94FF';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.rect(rx, ry, tw, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#0B1224';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, lx, ly);
    ctx.restore();
  }

  // === 核心交互逻辑 ===
  function handleDropWater() {
    if (state.taskId !== 'drop-peel') return;
    api.reportDirty(true);
    state.waterDrops += 1;
    if (state.waterDrops === 1) {
      api.completeSubstep('drop-water');
      api.toast({ message: '已在中央滴加 1 滴清水，请从洋葱凹面内侧取材', priority: 'hint', tone: 'info' });
    } else {
      api.toast({ message: `已滴加 ${state.waterDrops} 滴清水，水量偏多，盖片时注意溢水`, priority: 'feedback', tone: 'info' });
    }
    syncTask1Panel();
    renderStepView();
  }

  function handlePeelInner() {
    if (state.taskId !== 'drop-peel') return;
    if (state.waterDrops === 0) {
      api.toast({ message: '请先在载玻片中央滴 1 滴清水，再撕取内表皮', priority: 'feedback', tone: 'danger' });
      return;
    }
    if (state.peeled) return;
    api.reportDirty(true);
    state.peeled = true;
    api.completeSubstep('peel-inner');
    api.toast({ message: '已从内侧撕取薄层内表皮并展平，请点击下一步', priority: 'feedback', tone: 'success' });
    syncTask1Panel();
    renderStepView();
  }

  function handleClickOnionOuter() {
    if (state.taskId !== 'drop-peel') return;
    api.reportDirty(true);
    api.toast({ message: '外侧紫皮较厚，请从凹面内侧撕取透明内表皮', priority: 'feedback', tone: 'danger' });
  }

  function handleBringCoverslip() {
    if (state.taskId !== 'cover-stain' || state.coverStyle === 'angle-45') return;
    api.reportDirty(true);
    state.coverslipReady = true;
    api.toast({ message: '请选择盖放方式：45° 一侧接触液滴缓放或直接平扣', priority: 'hint', tone: 'info' });
    renderStepView();
  }

  function handleApplyCover(mode) {
    if (state.taskId !== 'cover-stain') return;
    api.reportDirty(true);
    cancelPendingMotion();

    if (mode === 'flat') {
      state.coverStyle = 'flat-bubbles';
      state.coverProgress = 1;
      api.toast({ message: '平扣易产生气泡，请改用 45° 一侧接触液滴缓缓放下', priority: 'feedback', tone: 'danger' });
      syncTask2Panel();
      renderStepView();
      return;
    }

    state.coverStyle = 'angle-45';
    state.coverProgress = api.isReducedMotion() ? 1 : 0;
    if (state.coverProgress >= 1) {
      finishAngleCover();
      return;
    }
    const start = api.now();
    const dur = 520;
    function stepAnim(now) {
      const t = Math.min(1, (now - start) / dur);
      state.coverProgress = t;
      drawSlideCanvas();
      if (t < 1) {
        animRaf = global.TX.clock.requestAnimationFrame(stepAnim);
      } else {
        animRaf = 0;
        finishAngleCover();
      }
    }
    animRaf = global.TX.clock.requestAnimationFrame(stepAnim);
  }

  function finishAngleCover() {
    state.coverProgress = 1;
    if (hasExcessWaterOverflow()) {
      api.toast({ message: '滴水过多导致边缘溢水，请先拖吸水纸吸除多余水分', priority: 'feedback', tone: 'danger' });
    } else {
      api.completeSubstep('cover-45');
      api.toast({ message: '45° 缓盖完成无气泡，请用棕色碘液瓶在一侧滴染', priority: 'feedback', tone: 'success' });
    }
    syncTask2Panel();
    renderStepView();
  }

  function handleAddIodine() {
    if (state.taskId !== 'cover-stain') return;
    if (state.coverStyle !== 'angle-45') {
      api.toast({ message: '请先用 45° 斜放盖好盖玻片，再滴加碘液染色', priority: 'feedback', tone: 'danger' });
      return;
    }
    if (hasExcessWaterOverflow()) {
      api.toast({ message: '请先用吸水纸吸除边缘多余溢水，再滴加碘液', priority: 'feedback', tone: 'danger' });
      return;
    }
    if (state.iodineAdded) return;
    api.reportDirty(true);
    state.iodineAdded = true;
    state.stainProgress = 0.18;
    api.toast({ message: '已在一侧滴加稀碘液，请拖吸水纸从另一侧吸引', priority: 'hint', tone: 'info' });
    syncTask2Panel();
    renderStepView();
  }

  function handleApplyPaper() {
    if (state.taskId !== 'cover-stain') return;
    api.reportDirty(true);

    // 教学试错分支：先吸除因滴水过多导致的溢水
    if (hasExcessWaterOverflow()) {
      state.overflowBlotted = true;
      api.completeSubstep('cover-45');
      api.toast({ message: '已用吸水纸吸除多余水分，请再用棕色碘液瓶滴染', priority: 'feedback', tone: 'success' });
      syncTask2Panel();
      renderStepView();
      return;
    }

    if (state.coverStyle !== 'angle-45') {
      api.toast({ message: '请先 45° 缓盖盖玻片并滴加碘液，再用吸水纸吸引', priority: 'feedback', tone: 'danger' });
      return;
    }
    if (!state.iodineAdded) {
      api.toast({ message: '请先在盖玻片一侧滴加碘液，再从另一侧吸水纸吸引', priority: 'feedback', tone: 'danger' });
      return;
    }
    if (state.stained) return;

    cancelPendingMotion();
    const dur = api.isReducedMotion() ? 20 : 620;
    const start = api.now();
    function stepStain(now) {
      const t = Math.min(1, (now - start) / dur);
      state.stainProgress = 0.18 + 0.82 * t;
      drawSlideCanvas();
      if (t < 1) {
        animRaf = global.TX.clock.requestAnimationFrame(stepStain);
      } else {
        animRaf = 0;
        state.stained = true;
        state.stainProgress = 1;
        api.completeSubstep('stain-absorb');
        api.toast({ message: '碘液已均匀浸润内表皮，请点击下一步观察', priority: 'feedback', tone: 'success' });
        syncTask2Panel();
        renderStepView();
      }
    }
    animRaf = global.TX.clock.requestAnimationFrame(stepStain);
  }

  // 任务 3：显微镜调焦、倒立成像移片与换高倍试错
  function handleMoveSlide(dir) {
    if (state.taskId !== 'focus-magnify') return;
    api.reportDirty(true);
    const step = state.lens === 40 ? 4 : 14;
    // 严格遵守显微镜倒立成像规律：装片左移像右移，装片右移像左移，装片上移像下移，装片下移像上移
    if (dir === 'left') state.imgX += step;
    else if (dir === 'right') state.imgX -= step;
    else if (dir === 'up') state.imgY += step;
    else if (dir === 'down') state.imgY -= step;

    state.imgX = Math.max(-96, Math.min(96, state.imgX));
    state.imgY = Math.max(-84, Math.min(84, state.imgY));

    checkTask3Progress();
    drawMicroCanvas();
    syncTask3Panel();
    renderStepView();
  }

  function handleFocusInput(val) {
    if (state.taskId !== 'focus-magnify') return;
    api.reportDirty(true);
    const num = Number(val);
    if (state.lens === 10) {
      state.coarseFocus = num;
    } else {
      state.fineFocus = num;
    }
    checkTask3Progress();
    drawMicroCanvas();
    syncTask3Panel();
    renderStepView();
  }

  function handleSwitchLens(targetLens) {
    if (state.taskId !== 'focus-magnify') return;
    if (state.lens === targetLens) return;
    api.reportDirty(true);
    state.lens = targetLens;

    if (targetLens === 40) {
      if (!isTargetCentered()) {
        // 真实教学试错后果：未居中直接换高倍 -> 目标细胞移出 40x 视野
        state.highLostOutOfView = true;
        state.highFocused = false;
        api.toast({ message: '目标偏离中心已移出 40× 视野，请切回 10× 居中再换镜', priority: 'feedback', tone: 'danger' });
      } else {
        state.highLostOutOfView = false;
        api.toast({ message: '已切至 40× 高倍镜，请微调细准焦螺旋看清细胞', priority: 'hint', tone: 'info' });
      }
    } else {
      state.highLostOutOfView = false;
      api.toast({ message: '已切回 10× 低倍镜，请移动装片将目标移至视野中央', priority: 'hint', tone: 'info' });
    }

    checkTask3Progress();
    drawMicroCanvas();
    syncTask3Panel();
    renderStepView();
  }

  function checkTask3Progress() {
    if (state.lens === 10) {
      if (isFocusedOnLens(10)) {
        state.lowFocused = true;
      }
      if (state.lowFocused && isTargetCentered() && !state.lowCentered) {
        state.lowCentered = true;
        api.completeSubstep('low-center');
        api.toast({ message: '低倍目标已清晰居中，请点击 40× 转换高倍物镜', priority: 'feedback', tone: 'success' });
      }
    } else if (state.lens === 40 && !state.highLostOutOfView && state.lowCentered) {
      if (isFocusedOnLens(40) && !state.highFocused) {
        state.highFocused = true;
        api.completeSubstep('switch-high');
        api.toast({ message: '40× 高倍视野已调清，请点击下一步辨认结构', priority: 'feedback', tone: 'success' });
      }
    }
  }

  // 任务 4：无标注视野自主辨认细胞壁与细胞核
  function handleIdentifyClick(part) {
    if (state.taskId !== 'identify-verify') return;
    api.reportDirty(true);

    if (!state.foundWall) {
      if (part === 'wall') {
        state.foundWall = true;
        api.toast({ message: '细胞壁识别正确！请继续点击深染的圆形细胞核', priority: 'feedback', tone: 'success' });
        syncTask4Panel();
        drawMicroCanvas();
        renderStepView();
      } else if (part === 'nucleus') {
        api.toast({ message: '这是深黄褐色圆形结构，请先点击最外层框状细胞壁', priority: 'feedback', tone: 'danger' });
      } else {
        api.toast({ message: '这是细胞内部区域，请点击最外层规则的细胞壁边界', priority: 'feedback', tone: 'danger' });
      }
      return;
    }

    if (!state.foundNucleus) {
      if (part === 'nucleus') {
        state.foundNucleus = true;
        api.completeSubstep('mark-structures');
        api.toast({ message: '自主辨认完成！可开启右上角参考标注并作答移片题', priority: 'feedback', tone: 'success' });
        syncTask4Panel();
        drawMicroCanvas();
        renderStepView();
      } else {
        api.toast({ message: '请点击细胞内被碘液染成深黄褐色的椭圆形细胞核', priority: 'feedback', tone: 'danger' });
      }
    }
  }

  // === 布局与坐标重算（严格固定器材尺寸，仅随 safeRect 居中重排） ===
  function layoutScene(vp) {
    if (!rootEl) return;
    const sw = (vp && vp.safeRect && vp.safeRect.width) || rootEl.clientWidth || 660;
    const sh = (vp && vp.safeRect && vp.safeRect.height) || rootEl.clientHeight || 350;
    const cx = Math.round(sw / 2);
    const cy = Math.round(sh / 2);

    // 任务 1–2：实验制片台布局（所有器材不随大屏放大，安全留白）
    const slideW = 270;
    const slideH = 104;
    const slideX = Math.round(cx - slideW / 2);
    const slideY = Math.round(cy - slideH / 2 + 18);
    slideZoneEl.style.left = `${slideX}px`;
    slideZoneEl.style.top = `${slideY}px`;
    slideZoneEl.style.width = `${slideW}px`;
    slideZoneEl.style.height = `${slideH}px`;

    // 左侧滴瓶（任务 1 清水瓶 / 任务 2 棕色碘液瓶）
    const bottleW = 64;
    const bottleH = 138;
    const leftX = Math.max(18, slideX - bottleW - 44);
    const bottleY = Math.round(cy - bottleH / 2 + 4);
    waterBottleEl.style.left = `${leftX}px`;
    waterBottleEl.style.top = `${bottleY}px`;
    waterBottleEl.style.width = `${bottleW}px`;
    waterBottleEl.style.height = `${bottleH}px`;

    iodineBottleEl.style.left = `${leftX}px`;
    iodineBottleEl.style.top = `${bottleY}px`;
    iodineBottleEl.style.width = `${bottleW}px`;
    iodineBottleEl.style.height = `${bottleH}px`;

    // 盖玻片（任务 2 待盖时位于载玻片正上方，清晰区分长矩形载玻片与小方形盖玻片）
    const covW = 78;
    const covH = 50;
    coverslipEl.style.left = `${Math.round(cx - covW / 2)}px`;
    coverslipEl.style.top = `${Math.max(12, slideY - covH - 32)}px`;
    coverslipEl.style.width = `${covW}px`;
    coverslipEl.style.height = `${covH}px`;

    // 右侧：洋葱鳞片叶 + 镊子（任务 1） / 吸水纸条（任务 2）
    const rightX = Math.min(sw - 156, slideX + slideW + 32);
    const onionW = 140;
    const onionH = 96;
    const onionY = Math.max(8, Math.round(cy - onionH - 14));
    onionWrapEl.style.left = `${rightX}px`;
    onionWrapEl.style.top = `${onionY}px`;
    onionWrapEl.style.width = `${onionW}px`;
    onionWrapEl.style.height = `${onionH}px`;

    // 内侧凹面热区（靠左上白色弧形凹面）与外侧紫皮热区（靠右下深紫背壳），均 >= 44×44
    onionInnerBtn.style.left = '20px';
    onionInnerBtn.style.top = '10px';
    onionInnerBtn.style.width = '76px';
    onionInnerBtn.style.height = '48px';

    onionOuterBtn.style.left = '64px';
    onionOuterBtn.style.top = '48px';
    onionOuterBtn.style.width = '68px';
    onionOuterBtn.style.height = '44px';

    const twW = 114;
    const twH = 70;
    tweezersEl.style.left = `${Math.round(rightX + 12)}px`;
    tweezersEl.style.top = `${Math.min(sh - twH - 22, onionY + onionH + 28)}px`;
    tweezersEl.style.width = `${twW}px`;
    tweezersEl.style.height = `${twH}px`;

    const papW = 116;
    const papH = 66;
    paperEl.style.left = `${Math.round(rightX + 10)}px`;
    paperEl.style.top = `${Math.round(cy - papH / 2 + 10)}px`;
    paperEl.style.width = `${papW}px`;
    paperEl.style.height = `${papH}px`;

    // 任务 3–4：显微镜台与目镜视野布局
    const isTask4 = state.taskId === 'identify-verify';
    const eyeSize = Math.min(isTask4 ? 256 : 236, Math.max(188, sh - 54));
    const eyeY = Math.round(cy - eyeSize / 2 + 6);

    if (isTask4) {
      // 任务 4：目镜居中展示，显微镜实体居左辅助
      const eyeX = Math.round(cx - eyeSize / 2 + 36);
      eyepieceWrapEl.style.left = `${eyeX}px`;
      eyepieceWrapEl.style.top = `${eyeY}px`;
      eyepieceWrapEl.style.width = `${eyeSize}px`;
      eyepieceWrapEl.style.height = `${eyeSize}px`;

      const rigW = 128;
      const rigH = Math.min(242, sh - 46);
      microRigEl.style.left = `${Math.max(20, eyeX - rigW - 36)}px`;
      microRigEl.style.top = `${Math.round(cy - rigH / 2 + 2)}px`;
      microRigEl.style.width = `${rigW}px`;
      microRigEl.style.height = `${rigH}px`;

      // 任务 4 细胞结构无障碍热区同步到真实 40x 细胞绘制位置
      const innerSize = eyeSize - 12;
      const zoom = 3.2;
      const cellW = 46 * zoom;
      const cellH = 22 * zoom;
      const mid = innerSize / 2;

      spotWallBtn.style.left = `${Math.round(mid - cellW * 0.40 - 24)}px`;
      spotWallBtn.style.top = `${Math.round(mid - cellH * 0.50 - 24)}px`;
      spotWallBtn.style.width = '48px';
      spotWallBtn.style.height = '48px';

      spotNucleusBtn.style.left = `${Math.round(mid + cellW * 0.18 - 24)}px`;
      spotNucleusBtn.style.top = `${Math.round(mid - cellH * 0.06 - 24)}px`;
      spotNucleusBtn.style.width = '48px';
      spotNucleusBtn.style.height = '48px';

      spotVacuoleBtn.style.left = `${Math.round(mid - 42)}px`;
      spotVacuoleBtn.style.top = `${Math.round(mid - 16)}px`;
      spotVacuoleBtn.style.width = '44px';
      spotVacuoleBtn.style.height = '44px';
    } else {
      // 任务 3：左显微镜 + 中光学目镜 + 右紧凑操纵台（总宽 ~560px，安全容纳于 660px 与窄屏）
      const ctrlW = 160;
      const rigW = 114;
      const gap = sw < 600 ? 14 : 24;
      const totalW = rigW + gap + eyeSize + gap + ctrlW;
      const startX = Math.max(12, Math.round(cx - totalW / 2));

      const rigH = Math.min(220, sh - 52);
      microRigEl.style.left = `${startX}px`;
      microRigEl.style.top = `${Math.round(cy - rigH / 2 + 2)}px`;
      microRigEl.style.width = `${rigW}px`;
      microRigEl.style.height = `${rigH}px`;

      const eyeX = startX + rigW + gap;
      eyepieceWrapEl.style.left = `${eyeX}px`;
      eyepieceWrapEl.style.top = `${eyeY}px`;
      eyepieceWrapEl.style.width = `${eyeSize}px`;
      eyepieceWrapEl.style.height = `${eyeSize}px`;

      const ctrlX = eyeX + eyeSize + gap;
      microCtrlEl.style.left = `${ctrlX}px`;
      microCtrlEl.style.width = `${ctrlW}px`;
      const ctrlH = microCtrlEl.offsetHeight || 262;
      microCtrlEl.style.top = `${Math.max(8, Math.round(cy - ctrlH / 2))}px`;
    }

    drawSlideCanvas();
    drawMicroCanvas();
  }

  function snapPoseOverSlide(dragId) {
    const sx = parseFloat(slideZoneEl.style.left) || 195;
    const sy = parseFloat(slideZoneEl.style.top) || 130;
    const sw = parseFloat(slideZoneEl.style.width) || 270;
    if (dragId === 'water-bottle' || dragId === 'iodine-bottle') {
      return { x: Math.round(sx + sw * 0.5 - 32), y: Math.max(6, Math.round(sy - 88)) };
    }
    if (dragId === 'coverslip') {
      return { x: Math.round(sx + sw * 0.5 - 39), y: Math.round(sy + 18) };
    }
    if (dragId === 'absorbent-paper') {
      return { x: Math.round(sx + sw * 0.62), y: Math.round(sy + 18) };
    }
    return { x: Math.round(sx + sw * 0.42), y: Math.round(sy - 18) };
  }

  // === 视图与壳控件统一渲染 ===
  function renderStepView() {
    const isBench = state.taskId === 'drop-peel' || state.taskId === 'cover-stain';
    benchLayer.classList.toggle('is-hidden', !isBench);
    microLayer.classList.toggle('is-hidden', isBench);

    // 清空非当前步骤顶部开关与底栏按钮
    api.setTopToggles([]);
    api.setBottomActions([]);
    api.setActiveDropTarget(null);
    api.setGuideTarget(null);
    slideZoneEl.classList.remove('is-drop-ready');
    onionInnerBtn.classList.remove('is-inner-hint');

    if (state.taskId === 'drop-peel') {
      waterBottleEl.classList.remove('is-hidden');
      onionWrapEl.classList.remove('is-hidden');
      tweezersEl.classList.remove('is-hidden');
      iodineBottleEl.classList.add('is-hidden');
      coverslipEl.classList.add('is-hidden');
      paperEl.classList.add('is-hidden');

      waterBottleEl.classList.toggle('is-active-hint', state.waterDrops === 0);
      tweezersEl.classList.toggle('is-active-hint', state.waterDrops > 0 && !state.peeled);
      onionInnerBtn.classList.toggle('is-inner-hint', state.waterDrops > 0 && !state.peeled);

      if (state.waterDrops === 0) {
        slideZoneEl.classList.add('is-drop-ready');
        api.setActiveDropTarget({
          id: 'slide-water-target',
          acceptDragIds: ['water-bottle'],
          bleedPx: 10,
          getVisibleRect: () => slideZoneEl.getBoundingClientRect(),
          getSnapPose: snapPoseOverSlide
        });
        api.setGuideTarget({
          targetKey: 't1-drop-water',
          type: 'drag',
          ready: true,
          getFromPoint: () => centerOf(waterBottleEl),
          getToPoint: () => centerOf(slideZoneEl)
        });
      } else if (!state.peeled) {
        // 允许继续拖清水瓶体验“滴水过多”试错，或拖镊子/点内侧取材
        slideZoneEl.classList.add('is-drop-ready');
        api.setActiveDropTarget({
          id: 'slide-peel-target',
          acceptDragIds: ['water-bottle', 'tweezers'],
          bleedPx: 10,
          getVisibleRect: () => slideZoneEl.getBoundingClientRect(),
          getSnapPose: snapPoseOverSlide
        });
        api.setGuideTarget({
          targetKey: 't1-peel-inner',
          type: 'click',
          ready: true,
          getFromPoint: () => centerOf(onionInnerBtn)
        });
      }

      api.setFlowButton({
        visible: state.waterDrops > 0 && state.peeled,
        mode: 'next',
        disabled: false
      });
    } else if (state.taskId === 'cover-stain') {
      waterBottleEl.classList.add('is-hidden');
      onionWrapEl.classList.add('is-hidden');
      tweezersEl.classList.add('is-hidden');
      iodineBottleEl.classList.remove('is-hidden');
      paperEl.classList.remove('is-hidden');
      coverslipEl.classList.toggle('is-hidden', state.coverStyle === 'angle-45');

      const needBlot = hasExcessWaterOverflow();
      const needCover = state.coverStyle !== 'angle-45';
      const needIodine = !needCover && !needBlot && !state.iodineAdded;
      const needPaper = needBlot || (!needCover && state.iodineAdded && !state.stained);

      coverslipEl.classList.toggle('is-active-hint', needCover && !state.coverslipReady);
      iodineBottleEl.classList.toggle('is-active-hint', needIodine);
      paperEl.classList.toggle('is-active-hint', needPaper);

      if (needCover) {
        if (!state.coverslipReady) {
          slideZoneEl.classList.add('is-drop-ready');
          api.setActiveDropTarget({
            id: 'slide-cover-target',
            acceptDragIds: ['coverslip'],
            bleedPx: 10,
            getVisibleRect: () => slideZoneEl.getBoundingClientRect(),
            getSnapPose: snapPoseOverSlide
          });
          api.setGuideTarget({
            targetKey: 't2-drag-coverslip',
            type: 'drag',
            ready: true,
            getFromPoint: () => centerOf(coverslipEl),
            getToPoint: () => centerOf(slideZoneEl)
          });
        } else {
          // 盖玻片到位后，选择 45° 斜放缓盖 或 水平直扣（教学试错）
          api.setBottomActions([
            { id: 'cover-45', label: '45° 一侧触液缓放', kind: 'blocking' },
            { id: 'cover-flat', label: '水平直接平扣盖下', kind: 'secondary' }
          ]);
        }
      } else if (needBlot) {
        slideZoneEl.classList.add('is-drop-ready');
        api.setActiveDropTarget({
          id: 'slide-blot-target',
          acceptDragIds: ['absorbent-paper'],
          bleedPx: 10,
          getVisibleRect: () => slideZoneEl.getBoundingClientRect(),
          getSnapPose: snapPoseOverSlide
        });
        api.setGuideTarget({
          targetKey: 't2-blot-overflow',
          type: 'drag',
          ready: true,
          getFromPoint: () => centerOf(paperEl),
          getToPoint: () => centerOf(slideZoneEl)
        });
      } else if (needIodine) {
        slideZoneEl.classList.add('is-drop-ready');
        api.setActiveDropTarget({
          id: 'slide-iodine-target',
          acceptDragIds: ['iodine-bottle', 'absorbent-paper'],
          bleedPx: 10,
          getVisibleRect: () => slideZoneEl.getBoundingClientRect(),
          getSnapPose: snapPoseOverSlide
        });
        api.setGuideTarget({
          targetKey: 't2-add-iodine',
          type: 'drag',
          ready: true,
          getFromPoint: () => centerOf(iodineBottleEl),
          getToPoint: () => centerOf(slideZoneEl)
        });
      } else if (needPaper) {
        slideZoneEl.classList.add('is-drop-ready');
        api.setActiveDropTarget({
          id: 'slide-paper-target',
          acceptDragIds: ['absorbent-paper'],
          bleedPx: 10,
          getVisibleRect: () => slideZoneEl.getBoundingClientRect(),
          getSnapPose: snapPoseOverSlide
        });
        api.setGuideTarget({
          targetKey: 't2-draw-stain',
          type: 'drag',
          ready: true,
          getFromPoint: () => centerOf(paperEl),
          getToPoint: () => centerOf(slideZoneEl)
        });
      }

      api.setFlowButton({
        visible: state.coverStyle === 'angle-45' && !needBlot && state.stained,
        mode: 'next',
        disabled: false
      });
    } else if (state.taskId === 'focus-magnify') {
      microCtrlEl.classList.remove('is-hidden');
      idHotspotsEl.classList.add('is-hidden');
      btnLens10.classList.toggle('is-active', state.lens === 10);
      btnLens40.classList.toggle('is-active', state.lens === 40);
      lensPillEl.textContent = state.lens === 10 ? '当前：10× 低倍物镜' : '当前：40× 高倍物镜';
      eyepieceBadgeEl.textContent = state.lens === 10 ? '10× 低倍视野（倒立成像）' : '40× 高倍视野';

      focusTitleEl.textContent = state.lens === 10 ? '粗准焦螺旋' : '细准焦螺旋';
      const curF = state.lens === 10 ? state.coarseFocus : state.fineFocus;
      focusRangeEl.value = String(curF);
      focusValEl.textContent = isFocusedOnLens(state.lens) ? '清晰' : '模糊';

      if (!state.lowFocused) {
        api.setGuideTarget({
          targetKey: 't3-focus-low',
          type: 'click',
          ready: true,
          getFromPoint: () => centerOf(focusRangeEl)
        });
      } else if (!state.lowCentered) {
        api.setGuideTarget({
          targetKey: 't3-center-slide',
          type: 'click',
          ready: true,
          getFromPoint: () => centerOf(microCtrlEl.querySelector('[data-dir="right"]'))
        });
      } else if (state.lens === 10) {
        api.setGuideTarget({
          targetKey: 't3-switch-40',
          type: 'click',
          ready: true,
          getFromPoint: () => centerOf(btnLens40)
        });
      }

      api.setFlowButton({
        visible: state.lowCentered && state.highFocused,
        mode: 'next',
        disabled: false
      });
    } else if (state.taskId === 'identify-verify') {
      microCtrlEl.classList.add('is-hidden');
      idHotspotsEl.classList.remove('is-hidden');
      lensPillEl.textContent = '当前：40× 高倍物镜';
      eyepieceBadgeEl.textContent = !state.foundWall
        ? '40× 清晰视野：请点击「细胞壁」'
        : (!state.foundNucleus ? '40× 清晰视野：请点击「细胞核」' : '40× 清晰视野（已完成自主辨认）');

      // 严守红线 07/08：自主完成结构辨认后才解锁右上角“参考标注”开关
      if (state.foundWall && state.foundNucleus) {
        api.setTopToggles([
          {
            id: 'sw-labels',
            label: '参考标注',
            checked: state.showRefLabels,
            onText: '已开',
            offText: '已关'
          }
        ]);
        if (!state.reasoningDone) {
          api.setBottomActions([
            { id: 'opt-ul', label: 'A. 装片向左上方移', kind: 'secondary' },
            { id: 'opt-dr', label: 'B. 装片向右下方移', kind: 'secondary' },
            { id: 'opt-up', label: 'C. 装片只向上方移', kind: 'secondary' }
          ]);
        }
      } else if (!state.foundWall) {
        api.setGuideTarget({
          targetKey: 't4-find-wall',
          type: 'click',
          ready: true,
          getFromPoint: () => centerOf(spotWallBtn)
        });
      } else if (!state.foundNucleus) {
        api.setGuideTarget({
          targetKey: 't4-find-nucleus',
          type: 'click',
          ready: true,
          getFromPoint: () => centerOf(spotNucleusBtn)
        });
      }

      api.setFlowButton({
        visible: state.foundWall && state.foundNucleus && state.reasoningDone,
        mode: 'finish',
        disabled: false
      });
    }

    layoutScene(api.getViewport());
  }

  function centerOf(el) {
    if (!el) return { x: 200, y: 160 };
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  function createImgProp(assetName, altText) {
    const img = document.createElement('img');
    img.className = 'oe-prop-img';
    img.src = api.asset(assetName);
    img.alt = altText;
    return img;
  }

  function attachKeyActivate(el, fn) {
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        fn();
      }
    });
  }

  // === Shell 生命周期钩子 ===
  const stageHooks = {
    mount: function (stageEl, shellApi, vp) {
      api = shellApi;

      rootEl = document.createElement('div');
      rootEl.className = 'oe-scene';

      // --- Layer A: 任务 1 & 任务 2 制片实验台 ---
      benchLayer = document.createElement('div');
      benchLayer.className = 'oe-layer';

      // 载玻片中心操作台
      slideZoneEl = document.createElement('div');
      slideZoneEl.id = 'oeSlideZone';
      slideZoneEl.className = 'oe-slide-zone';
      slideZoneEl.setAttribute('data-tx-equip', 'glass-slide');
      slideZoneEl.appendChild(createImgProp('glass-slide.webp', '洁净矩形载玻片'));
      slideCanvas = document.createElement('canvas');
      slideCanvas.id = 'oeSlideCanvas';
      slideCanvas.className = 'oe-slide-canvas';
      slideZoneEl.appendChild(slideCanvas);
      const slideTag = document.createElement('span');
      slideTag.className = 'oe-tag';
      slideTag.textContent = '载玻片';
      slideZoneEl.appendChild(slideTag);
      benchLayer.appendChild(slideZoneEl);

      // 透明清水滴瓶
      waterBottleEl = document.createElement('div');
      waterBottleEl.id = 'oeWaterBottle';
      waterBottleEl.className = 'oe-equip';
      waterBottleEl.setAttribute('role', 'button');
      waterBottleEl.setAttribute('tabindex', '0');
      waterBottleEl.setAttribute('aria-label', '透明清水滴瓶，拖动或点击在载玻片中央滴清水');
      waterBottleEl.setAttribute('data-tx-equip', 'water-bottle');
      waterBottleEl.appendChild(createImgProp('water-dropper-bottle.webp', '透明清水滴瓶'));
      const wLabel = document.createElement('span');
      wLabel.className = 'oe-bottle-label';
      wLabel.textContent = '清水';
      waterBottleEl.appendChild(wLabel);
      const wTag = document.createElement('span');
      wTag.className = 'oe-tag';
      wTag.textContent = '清水滴瓶';
      waterBottleEl.appendChild(wTag);
      benchLayer.appendChild(waterBottleEl);

      // 棕色碘液滴瓶
      iodineBottleEl = document.createElement('div');
      iodineBottleEl.id = 'oeIodineBottle';
      iodineBottleEl.className = 'oe-equip is-hidden';
      iodineBottleEl.setAttribute('role', 'button');
      iodineBottleEl.setAttribute('tabindex', '0');
      iodineBottleEl.setAttribute('aria-label', '棕色碘液滴瓶，拖动或点击在盖玻片一侧滴加稀碘液');
      iodineBottleEl.setAttribute('data-tx-equip', 'iodine-bottle');
      iodineBottleEl.appendChild(createImgProp('iodine-dropper-bottle.webp', '棕色碘液滴瓶'));
      const iLabel = document.createElement('span');
      iLabel.className = 'oe-bottle-label is-iodine';
      iLabel.textContent = '碘液';
      iodineBottleEl.appendChild(iLabel);
      const iTag = document.createElement('span');
      iTag.className = 'oe-tag';
      iTag.textContent = '棕色碘液瓶';
      iodineBottleEl.appendChild(iTag);
      benchLayer.appendChild(iodineBottleEl);

      // 超薄方形盖玻片
      coverslipEl = document.createElement('div');
      coverslipEl.id = 'oeCoverslip';
      coverslipEl.className = 'oe-equip is-hidden';
      coverslipEl.setAttribute('role', 'button');
      coverslipEl.setAttribute('tabindex', '0');
      coverslipEl.setAttribute('aria-label', '方形盖玻片，拖动至载玻片准备盖片');
      coverslipEl.setAttribute('data-tx-equip', 'coverslip');
      coverslipEl.appendChild(createImgProp('coverslip.webp', '超薄方形盖玻片'));
      const cTag = document.createElement('span');
      cTag.className = 'oe-tag';
      cTag.textContent = '方形盖玻片';
      coverslipEl.appendChild(cTag);
      benchLayer.appendChild(coverslipEl);

      // 新鲜洋葱鳞片叶（区分内侧凹面与外侧紫皮）
      onionWrapEl = document.createElement('div');
      onionWrapEl.id = 'oeOnionWrap';
      onionWrapEl.className = 'oe-onion-wrap';
      onionWrapEl.setAttribute('data-tx-equip', 'onion-scale');
      onionWrapEl.appendChild(createImgProp('onion-scale.webp', '新鲜洋葱鳞片叶'));
      onionInnerBtn = document.createElement('button');
      onionInnerBtn.id = 'oeOnionInner';
      onionInnerBtn.type = 'button';
      onionInnerBtn.className = 'oe-onion-zone';
      onionInnerBtn.setAttribute('aria-label', '洋葱鳞片叶凹面内侧，点击撕取内表皮');
      onionOuterBtn = document.createElement('button');
      onionOuterBtn.id = 'oeOnionOuter';
      onionOuterBtn.type = 'button';
      onionOuterBtn.className = 'oe-onion-zone';
      onionOuterBtn.setAttribute('aria-label', '洋葱鳞片叶紫红外侧');
      onionWrapEl.appendChild(onionInnerBtn);
      onionWrapEl.appendChild(onionOuterBtn);
      const oTag = document.createElement('span');
      oTag.className = 'oe-tag';
      oTag.textContent = '洋葱鳞片叶';
      onionWrapEl.appendChild(oTag);
      benchLayer.appendChild(onionWrapEl);

      // 不锈钢尖头解剖镊
      tweezersEl = document.createElement('div');
      tweezersEl.id = 'oeTweezers';
      tweezersEl.className = 'oe-equip';
      tweezersEl.setAttribute('role', 'button');
      tweezersEl.setAttribute('tabindex', '0');
      tweezersEl.setAttribute('aria-label', '不锈钢尖头镊子，拖动至载玻片完成撕取展平');
      tweezersEl.setAttribute('data-tx-equip', 'tweezers');
      tweezersEl.appendChild(createImgProp('tweezers.webp', '不锈钢尖头解剖镊'));
      const twTag = document.createElement('span');
      twTag.className = 'oe-tag';
      twTag.textContent = '尖头镊子';
      tweezersEl.appendChild(twTag);
      benchLayer.appendChild(tweezersEl);

      // 实验室吸水纸条
      paperEl = document.createElement('div');
      paperEl.id = 'oeAbsorbentPaper';
      paperEl.className = 'oe-equip is-hidden';
      paperEl.setAttribute('role', 'button');
      paperEl.setAttribute('tabindex', '0');
      paperEl.setAttribute('aria-label', '实验室吸水纸条，拖动至盖玻片另一侧吸引染液或吸除溢水');
      paperEl.setAttribute('data-tx-equip', 'absorbent-paper');
      paperEl.appendChild(createImgProp('absorbent-paper.webp', '实验室吸水纸条'));
      const pTag = document.createElement('span');
      pTag.className = 'oe-tag';
      pTag.textContent = '吸水纸';
      paperEl.appendChild(pTag);
      benchLayer.appendChild(paperEl);

      // --- Layer B: 任务 3 & 任务 4 显微镜观察台 ---
      microLayer = document.createElement('div');
      microLayer.className = 'oe-layer is-hidden';

      microRigEl = document.createElement('div');
      microRigEl.id = 'oeMicroRig';
      microRigEl.className = 'oe-micro-rig';
      microRigEl.appendChild(createImgProp('microscope.webp', '单目光学显微镜'));
      lensPillEl = document.createElement('span');
      lensPillEl.className = 'oe-lens-pill';
      lensPillEl.textContent = '当前：10× 低倍物镜';
      microRigEl.appendChild(lensPillEl);
      microLayer.appendChild(microRigEl);

      eyepieceWrapEl = document.createElement('div');
      eyepieceWrapEl.id = 'oeEyepiece';
      eyepieceWrapEl.className = 'oe-eyepiece-wrap';
      eyepieceWrapEl.setAttribute('data-tx-equip', 'microscope-view');
      eyepieceBadgeEl = document.createElement('span');
      eyepieceBadgeEl.id = 'oeEyepieceBadge';
      eyepieceBadgeEl.className = 'oe-eyepiece-badge';
      eyepieceWrapEl.appendChild(eyepieceBadgeEl);
      eyepieceCanvas = document.createElement('canvas');
      eyepieceCanvas.id = 'oeMicroCanvas';
      eyepieceCanvas.className = 'oe-eyepiece-canvas';
      eyepieceWrapEl.appendChild(eyepieceCanvas);

      // 任务 4 无标注结构辨认热区（不泄露结构名给视觉层）
      idHotspotsEl = document.createElement('div');
      idHotspotsEl.id = 'oeIdHotspots';
      idHotspotsEl.className = 'oe-id-hotspots is-hidden';

      spotWallBtn = document.createElement('button');
      spotWallBtn.id = 'oeSpotWall';
      spotWallBtn.type = 'button';
      spotWallBtn.className = 'oe-id-btn';
      spotWallBtn.setAttribute('aria-label', '点击视野中细胞外层边界区域');

      spotNucleusBtn = document.createElement('button');
      spotNucleusBtn.id = 'oeSpotNucleus';
      spotNucleusBtn.type = 'button';
      spotNucleusBtn.className = 'oe-id-btn';
      spotNucleusBtn.setAttribute('aria-label', '点击视野中深染椭圆形结构区域');

      spotVacuoleBtn = document.createElement('button');
      spotVacuoleBtn.id = 'oeSpotVacuole';
      spotVacuoleBtn.type = 'button';
      spotVacuoleBtn.className = 'oe-id-btn';
      spotVacuoleBtn.setAttribute('aria-label', '点击视野中细胞中央透亮区域');

      idHotspotsEl.appendChild(spotVacuoleBtn);
      idHotspotsEl.appendChild(spotWallBtn);
      idHotspotsEl.appendChild(spotNucleusBtn);
      eyepieceWrapEl.appendChild(idHotspotsEl);
      microLayer.appendChild(eyepieceWrapEl);

      // 右侧显微镜操作面板（转换器 + 倒立成像移片方向盘 + 准焦螺旋）
      microCtrlEl = document.createElement('div');
      microCtrlEl.id = 'oeMicroControls';
      microCtrlEl.className = 'oe-micro-controls';

      const lensLabel = document.createElement('p');
      lensLabel.className = 'oe-ctrl-title';
      lensLabel.textContent = '物镜转换器';
      microCtrlEl.appendChild(lensLabel);

      const lensGroup = document.createElement('div');
      lensGroup.className = 'oe-lens-group';
      btnLens10 = document.createElement('button');
      btnLens10.id = 'oeLens10';
      btnLens10.type = 'button';
      btnLens10.className = 'oe-lens-btn is-active';
      btnLens10.textContent = '10× 低倍';
      btnLens40 = document.createElement('button');
      btnLens40.id = 'oeLens40';
      btnLens40.type = 'button';
      btnLens40.className = 'oe-lens-btn';
      btnLens40.textContent = '40× 高倍';
      lensGroup.appendChild(btnLens10);
      lensGroup.appendChild(btnLens40);
      microCtrlEl.appendChild(lensGroup);

      const dpadLabel = document.createElement('p');
      dpadLabel.className = 'oe-ctrl-title';
      dpadLabel.textContent = '移动装片方向';
      microCtrlEl.appendChild(dpadLabel);

      const dpad = document.createElement('div');
      dpad.className = 'oe-dpad';
      const dirs = [
        { dir: 'up', cls: 'pos-up', label: '上移装片', text: '↑' },
        { dir: 'left', cls: 'pos-left', label: '左移装片', text: '←' },
        { dir: 'right', cls: 'pos-right', label: '右移装片', text: '→' },
        { dir: 'down', cls: 'pos-down', label: '下移装片', text: '↓' }
      ];
      for (let i = 0; i < dirs.length; i++) {
        const d = dirs[i];
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `oe-dpad-btn ${d.cls}`;
        b.setAttribute('data-dir', d.dir);
        b.setAttribute('aria-label', d.label);
        b.textContent = d.text;
        b.addEventListener('click', () => handleMoveSlide(d.dir));
        dpad.appendChild(b);
      }
      const dpadCenter = document.createElement('span');
      dpadCenter.className = 'oe-dpad-center';
      dpadCenter.textContent = '片';
      dpad.appendChild(dpadCenter);
      microCtrlEl.appendChild(dpad);

      const focusBox = document.createElement('div');
      focusBox.className = 'oe-focus-box';
      const focusHead = document.createElement('div');
      focusHead.className = 'oe-focus-head';
      focusTitleEl = document.createElement('span');
      focusTitleEl.textContent = '粗准焦螺旋';
      focusValEl = document.createElement('span');
      focusValEl.textContent = '模糊';
      focusHead.appendChild(focusTitleEl);
      focusHead.appendChild(focusValEl);
      focusRangeEl = document.createElement('input');
      focusRangeEl.id = 'oeFocusRange';
      focusRangeEl.type = 'range';
      focusRangeEl.min = '0';
      focusRangeEl.max = '100';
      focusRangeEl.value = '22';
      focusRangeEl.className = 'oe-focus-range';
      focusRangeEl.setAttribute('aria-label', '准焦螺旋清晰度调节');
      focusBox.appendChild(focusHead);
      focusBox.appendChild(focusRangeEl);
      microCtrlEl.appendChild(focusBox);

      microLayer.appendChild(microCtrlEl);

      rootEl.appendChild(benchLayer);
      rootEl.appendChild(microLayer);
      stageEl.appendChild(rootEl);

      // 绑定拖拽（统一走 ShellAPI.registerDraggable + 键盘/点击等价操作）
      api.registerDraggable({
        id: 'water-bottle',
        el: waterBottleEl,
        ariaLabel: '透明清水滴瓶',
        getVisibleRect: () => waterBottleEl.getBoundingClientRect()
      });
      api.registerDraggable({
        id: 'tweezers',
        el: tweezersEl,
        ariaLabel: '不锈钢尖头镊子',
        getVisibleRect: () => tweezersEl.getBoundingClientRect()
      });
      api.registerDraggable({
        id: 'coverslip',
        el: coverslipEl,
        ariaLabel: '超薄方形盖玻片',
        getVisibleRect: () => coverslipEl.getBoundingClientRect()
      });
      api.registerDraggable({
        id: 'iodine-bottle',
        el: iodineBottleEl,
        ariaLabel: '棕色碘液滴瓶',
        getVisibleRect: () => iodineBottleEl.getBoundingClientRect()
      });
      api.registerDraggable({
        id: 'absorbent-paper',
        el: paperEl,
        ariaLabel: '实验室吸水纸条',
        getVisibleRect: () => paperEl.getBoundingClientRect()
      });

      // 非拖拽点击与无障碍等价交互（注意：拖拽器材由 tx-drag 统一接管拖放与点源→点目标，此处仅处理非拖拽区及越序误点提醒）
      onionInnerBtn.addEventListener('click', handlePeelInner);
      onionOuterBtn.addEventListener('click', handleClickOnionOuter);
      attachKeyActivate(waterBottleEl, handleDropWater);
      attachKeyActivate(tweezersEl, handlePeelInner);
      attachKeyActivate(coverslipEl, handleBringCoverslip);
      attachKeyActivate(iodineBottleEl, handleAddIodine);
      attachKeyActivate(paperEl, handleApplyPaper);

      // 未到顺序点击越序器材时直接给出防呆纠偏提示
      tweezersEl.addEventListener('click', () => {
        if (state.taskId === 'drop-peel' && state.waterDrops === 0) handlePeelInner();
      });
      iodineBottleEl.addEventListener('click', () => {
        if (state.taskId === 'cover-stain' && (state.coverStyle !== 'angle-45' || hasExcessWaterOverflow())) {
          handleAddIodine();
        }
      });
      paperEl.addEventListener('click', () => {
        if (state.taskId === 'cover-stain' && state.coverStyle !== 'angle-45') {
          handleApplyPaper();
        }
      });

      btnLens10.addEventListener('click', () => handleSwitchLens(10));
      btnLens40.addEventListener('click', () => handleSwitchLens(40));
      focusRangeEl.addEventListener('input', (e) => handleFocusInput(e.target.value));

      spotWallBtn.addEventListener('click', () => handleIdentifyClick('wall'));
      spotNucleusBtn.addEventListener('click', () => handleIdentifyClick('nucleus'));
      spotVacuoleBtn.addEventListener('click', () => handleIdentifyClick('vacuole'));

      layoutScene(vp);
    },

    onViewportResize: function (vp) {
      layoutScene(vp);
    },

    onStepEnter: function (ctx) {
      cancelPendingMotion();
      state.taskId = ctx.taskId;

      if (ctx.taskId === 'drop-peel') {
        syncTask1Panel();
      } else if (ctx.taskId === 'cover-stain') {
        if (state.waterDrops === 0) state.waterDrops = 1;
        state.peeled = true;
        syncTask2Panel();
      } else if (ctx.taskId === 'focus-magnify') {
        state.lens = 10;
        state.highLostOutOfView = false;
        syncTask3Panel();
      } else if (ctx.taskId === 'identify-verify') {
        state.lens = 40;
        state.imgX = 0;
        state.imgY = 0;
        state.highFocused = true;
        syncTask4Panel();
      }

      renderStepView();
    },

    onDropAccepted: function (dragId) {
      if (dragId === 'water-bottle') handleDropWater();
      else if (dragId === 'tweezers') handlePeelInner();
      else if (dragId === 'coverslip') handleBringCoverslip();
      else if (dragId === 'iodine-bottle') handleAddIodine();
      else if (dragId === 'absorbent-paper') handleApplyPaper();
    },

    onDropRejected: function () {
      api.toast({ message: '请将器材拖至载玻片操作区域后再松手', priority: 'hint', tone: 'info' });
    },

    onActionClick: function (actionId) {
      if (actionId === 'cover-45') {
        handleApplyCover('angle-45');
      } else if (actionId === 'cover-flat') {
        handleApplyCover('flat');
      } else if (actionId === 'opt-dr') {
        api.reportDirty(true);
        state.reasoningDone = true;
        api.completeSubstep('verify-reasoning');
        api.toast({ message: '回答正确！像偏哪方就向哪方移片可移回视野中央', priority: 'feedback', tone: 'success' });
        syncTask4Panel();
        renderStepView();
      } else if (actionId === 'opt-ul') {
        api.reportDirty(true);
        api.toast({ message: '显微镜呈倒立像，向左上方移片会使物像更偏右下', priority: 'feedback', tone: 'danger' });
      } else if (actionId === 'opt-up') {
        api.reportDirty(true);
        api.toast({ message: '仅向上移片无法校正水平偏移，请结合倒立成像思考', priority: 'feedback', tone: 'danger' });
      }
    },

    onToggleChange: function (toggleId, checked) {
      if (toggleId === 'sw-labels' && state.taskId === 'identify-verify') {
        api.reportDirty(true);
        state.showRefLabels = checked;
        drawMicroCanvas();
        renderStepView();
      }
    },

    onResetExperiment: function () {
      cancelPendingMotion();
      state = createInitialState();
    }
  };

  global.ExperimentShell.mount({
    meta: content.meta,
    tasks: content.tasks,
    summary: content.summary,
    stage: stageHooks
  });
})(window);
