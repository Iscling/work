(function (global) {
  'use strict';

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
          api.runBoundary(function () {
            api.reportDirty(true);
            if (activeController && typeof activeController.getLens === 'function') {
              var lens = activeController.getLens();
              if (lens) lens.inspectZone(zone.id);
            }
          });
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
          api.runBoundary(function () {
            if (!isPhaseUnlocked(st, pd.id)) return;
            if (st.phase === pd.id) return;
            st.phase = pd.id;
            st.magOn = false;
            renderAnimalStep(animalId);
          });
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
    if (!api.renderCanvas2d(canvasEl, function (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
    })) return;
    api.loadAssetImage(spec.skeletonAsset, function (img) {
      api.renderCanvas2d(canvasEl, function (ctx) {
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
      });
    });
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
          api.runBoundary(function () {
            state.compareSelectedId = id;
            api.reportDirty(true);
            syncCompareDisplay();
          });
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

    if (state.compareSolved) {
      api.setBottomActions([]);
    } else {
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
    }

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
      api = shellApi;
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
