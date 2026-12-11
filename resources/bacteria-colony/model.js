/**
 * 培养并观察细菌菌落 · 舞台模型
 *
 * 契约：window.ExperimentModel = { mount, enterStep, reset, destroy }
 * 只通过 ctx 触达外壳（toast / advance / setTargets / guide / onLayout），
 * 外壳不感知舞台内部结构。
 *
 * 交互层级：内容包的 7 个步骤 = 本模型内部的 7 个阶段；
 * 每个阶段内部的 2–4 个子动作（原资源的 SUBSTEPS）由本模型的 sub 计数管理，
 * 全部完成才 ctx.advance()，外壳看到的永远是"一步完成"。
 */
(function (global) {
  'use strict';

  /* ------------------------------ 常量 ------------------------------ */

  // 三区划线轨迹（400×400 画布坐标），来源：原资源 STREAK_PATHS
  var STREAKS = {
    1: [
      [{ x: 56, y: 87 }, { x: 200, y: 89 }, { x: 344, y: 87 }],
      [{ x: 54, y: 104 }, { x: 200, y: 106 }, { x: 346, y: 104 }],
      [{ x: 56, y: 121 }, { x: 200, y: 123 }, { x: 344, y: 121 }]
    ],
    2: [
      [{ x: 174, y: 75 }, { x: 242, y: 192 }, { x: 309, y: 309 }],
      [{ x: 187, y: 68 }, { x: 255, y: 185 }, { x: 322, y: 302 }],
      [{ x: 200, y: 60 }, { x: 268, y: 177 }, { x: 335, y: 294 }],
      [{ x: 213, y: 53 }, { x: 280, y: 170 }, { x: 348, y: 287 }]
    ],
    3: [
      [{ x: 344, y: 231 }, { x: 250, y: 289 }, { x: 157, y: 346 }],
      [{ x: 356, y: 250 }, { x: 262, y: 308 }, { x: 168, y: 365 }],
      [{ x: 367, y: 268 }, { x: 274, y: 326 }, { x: 180, y: 384 }]
    ]
  };

  var QA = [
    {
      q: '1. 为什么接种后的培养皿必须倒置放进培养箱？',
      options: [
        { text: 'A. 便于观察菌落生长颜色', correct: false },
        { text: 'B. 防止皿盖冷凝水滴入培养基冲散菌落', correct: true },
        { text: 'C. 促进培养基更直接接触氧气', correct: false }
      ]
    },
    {
      q: '2. 观察培养皿中的细菌菌落，其典型特征是？',
      options: [
        { text: 'A. 菌落较小，表面光滑、湿润、颜色均匀', correct: true },
        { text: 'B. 菌落较大，呈绒毛状、絮状或蛛网状', correct: false }
      ]
    },
    {
      q: '3. 实验前对平板灭菌与实验后对废弃平板灭菌，目的相同吗？',
      options: [
        { text: 'A. 相同，都是为了防止杂菌干扰实验', correct: false },
        { text: 'B. 不同：前者防杂菌干扰，后者防病原菌扩散', correct: true }
      ]
    }
  ];

  // 阶段配置：按内容包 step.id 匹配，顺序与原资源一致
  var STAGES = {
    prepare: 1,
    sterilize: 2,
    dip: 3,
    'streak-zone-1': 4,
    'streak-zone-2-3': 5,
    incubate: 6,
    observe: 7
  };

  var STAGE_HINT = {
    1: '日期要写在皿底，不能写在皿盖上（皿盖可能被调换）。',
    2: '接种环在外焰灼烧至红热，再移到火焰旁冷却，避免烫死菌种。',
    3: '拔开试管塞，试管倾斜，接种环斜插蘸取一环菌液。',
    4: '皿盖只在右侧掀开一条小缝，在皿上方 1/4 处划 3 条平行线。',
    5: '每次划线前重新灼烧灭菌并冷却，逐区引出实现菌体稀释。',
    6: '平板上下翻转（盖朝下）后放入 37℃ 培养箱，防止冷凝水冲散菌落。',
    7: '观察三区菌落差异，完成讨论题后生成实验报告。'
  };

  var STYLE_ID = 'tx-bac-style';
  var CSS = [
    '.tx-bac{position:absolute;top:0;right:0;bottom:0;left:0;background:linear-gradient(#f8fbff,#eef4fb);}',
    '.tx-bac-scene{position:absolute;top:0;right:0;bottom:0;left:0;}',
    '.tx-bac-bench{position:absolute;left:0;right:0;bottom:0;height:26%;background:linear-gradient(#e8eef6,#dbe5f1);}',
    '.tx-bac-dish{position:absolute;left:46%;top:46%;width:calc((100vw - 300px) * .44);max-width:440px;transform:translate(-50%,-50%);transition:transform .5s ease;}',
    '.tx-bac.is-qa .tx-bac-dish{left:26%;}',
    '.tx-bac-dish-inner{position:relative;padding-top:100%;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fffdf5,#f3ead3);box-shadow:0 10px 24px rgba(11,18,36,.16);}',
    '.tx-bac-dish canvas{position:absolute;left:0;top:0;width:100%;height:100%;border-radius:50%;}',
    '.tx-bac-label{position:absolute;left:12%;bottom:16%;font-size:12px;color:rgba(11,18,36,.45);letter-spacing:.5px;opacity:0;transition:opacity .3s ease;}',
    '.tx-bac-dish.is-labeled .tx-bac-label{opacity:1;}',
    '.tx-bac-lid{position:absolute;left:-3%;top:-3%;right:-3%;bottom:-3%;border-radius:50%;border:2px solid rgba(255,255,255,.9);background:radial-gradient(circle at 38% 30%,rgba(255,255,255,.28),rgba(210,225,245,.16) 60%,rgba(160,185,215,.12));box-shadow:inset 0 0 10px rgba(255,255,255,.7);transition:transform .35s ease;}',
    '.tx-bac-dish.is-ajar .tx-bac-lid{transform:translateX(14%) rotate(6deg);}',
    '.tx-bac-dish.is-inverted{transform:translate(-50%,-50%) rotate(180deg);}',
    '.tx-bac-dish.is-flipping{transform:translate(-50%,-50%) scale(.92);}',
    '.tx-bac-lamp{position:absolute;left:4%;bottom:16%;width:78px;}',
    '.tx-bac-lamp-body{position:relative;height:74px;border-radius:14px 14px 10px 10px;background:linear-gradient(#cfe0f2,#9fb6d0);box-shadow:0 6px 14px rgba(11,18,36,.18);}',
    '.tx-bac-lamp-fluid{position:absolute;left:8px;right:8px;bottom:8px;height:42px;border-radius:8px;background:linear-gradient(#bfe3ff,#7fb8ea);opacity:.75;}',
    '.tx-bac-wick{position:absolute;left:50%;bottom:70px;width:10px;height:14px;margin-left:-5px;border-radius:3px;background:#8a7f6a;}',
    '.tx-bac-flame{position:absolute;left:50%;bottom:82px;width:22px;height:34px;margin-left:-11px;border-radius:50% 50% 45% 45%;background:radial-gradient(circle at 50% 70%,#fff6c4,#ffb02e 60%,rgba(255,120,0,.25));opacity:0;transition:opacity .25s ease;animation:tx-bac-flicker 1.1s ease-in-out infinite;}',
    '.tx-bac-lamp.is-lit .tx-bac-flame{opacity:1;}',
    '@keyframes tx-bac-flicker{0%,100%{transform:scaleY(1)}50%{transform:scaleY(1.12)}}',
    '.tx-bac-tube{position:absolute;left:calc(4% + 92px);bottom:27%;width:34px;height:120px;transform:rotate(-12deg);transform-origin:bottom center;}',
    '.tx-bac-tube-body{position:absolute;left:0;right:0;bottom:0;top:12px;border-radius:8px 8px 16px 16px;border:2px solid rgba(140,170,200,.65);background:linear-gradient(90deg,rgba(255,255,255,.5),rgba(220,235,250,.5));}',
    '.tx-bac-liquid{position:absolute;left:4px;right:4px;bottom:4px;height:52px;border-radius:4px 4px 12px 12px;background:linear-gradient(#ffe9a8,#f2c85a);opacity:.85;}',
    '.tx-bac-stopper{position:absolute;left:2px;right:2px;top:0;height:16px;border-radius:4px;background:#d8c6a4;transition:transform .3s ease;}',
    '.tx-bac-tube.is-open .tx-bac-stopper{transform:translate(18px,-20px) rotate(28deg);}',
    '.tx-bac-loop{position:absolute;left:54%;bottom:30%;z-index:2;width:16px;height:120px;opacity:0;transition:opacity .3s ease;}',
    '.tx-bac-loop.is-visible{opacity:1;}',
    '.tx-bac-loop i{position:absolute;left:0;top:0;width:16px;height:16px;border-radius:50%;border:2px solid #9aa7b8;background:rgba(255,255,255,.2);}',
    '.tx-bac-loop i:after{content:"";position:absolute;left:6px;top:16px;width:3px;height:104px;background:linear-gradient(#b9c4d2,#7d8a9c);border-radius:2px;}',
    '.tx-bac-loop.is-hot i{border-color:#ff8a3d;background:rgba(255,138,61,.55);box-shadow:0 0 12px rgba(255,120,40,.85);}',
    '.tx-bac-loop.has-film i{background:rgba(255,232,160,.75);}',
    '.tx-bac-tools{position:absolute;right:12px;top:12px;width:26%;min-width:150px;max-width:220px;max-height:calc(100% - 24px);padding:8px;overflow-y:auto;background:rgba(255,255,255,.88);border:1px solid rgba(11,18,36,.06);border-radius:16px;box-shadow:0 8px 22px rgba(11,18,36,.08);}',
    '.tx-bac-tools:empty{display:none;}',
    '.tx-bac-btn{display:block;width:100%;min-height:44px;margin-top:8px;padding:10px 12px;text-align:left;border:1px solid rgba(60,148,255,.45);border-radius:12px;background:#fff;color:#2b6cb0;font-size:13px;font-weight:600;line-height:1.35;cursor:pointer;}',
    '.tx-bac-btn:first-child{margin-top:0;}',
    '.tx-bac-btn[disabled]{border-color:rgba(11,18,36,.1);background:#f2f5f9;color:rgba(11,18,36,.3);cursor:not-allowed;}',
    '.tx-bac-btn.is-primary{border-color:#3c94ff;background:#3c94ff;color:#fff;}',
    '.tx-bac-btn.is-primary[disabled]{border-color:rgba(11,18,36,.1);background:#f2f5f9;color:rgba(11,18,36,.3);}',
    '.tx-bac-guide{position:absolute;left:16px;right:29%;bottom:12px;text-align:center;font-size:13px;line-height:1.5;color:rgba(11,18,36,.6);pointer-events:none;}',
    '.tx-bac-qa{position:absolute;right:12px;top:12px;width:40%;min-width:300px;max-width:420px;max-height:calc(100% - 24px);overflow-y:auto;padding:16px 18px;border-radius:18px;background:#fff;box-shadow:0 18px 48px rgba(11,18,36,.22);}',
    '.tx-bac-qa h4{margin:0 0 12px;font-size:15px;color:#1e293b;}',
    '.tx-bac-block{margin-bottom:12px;padding:12px;border-radius:12px;background:#f6f9fd;border:1px solid rgba(11,18,36,.06);}',
    '.tx-bac-block[hidden]{display:none;}',
    '.tx-bac-q{font-size:14px;color:#1e293b;margin-bottom:8px;line-height:1.5;}',
    '.tx-bac-opt{display:block;width:100%;margin-top:6px;padding:10px 12px;text-align:left;border:1px solid rgba(11,18,36,.12);border-radius:10px;background:#fff;font-size:13px;color:#334155;cursor:pointer;}',
    '.tx-bac-opt.is-correct{border-color:#67c23a;background:#f0f9eb;color:#3d7a1c;}',
    '.tx-bac-opt.is-wrong{border-color:#ff6868;background:#fef0f0;color:#b02a2a;}',
    '.tx-bac-incubator{position:absolute;left:0;top:0;right:0;bottom:0;display:flex;align-items:center;justify-content:center;background:rgba(11,18,36,.35);}',
    '.tx-bac-incubator[hidden]{display:none;}',
    '.tx-bac-inc-box{width:76%;max-width:420px;border-radius:18px;background:#fff;overflow:hidden;box-shadow:0 20px 50px rgba(11,18,36,.3);}',
    '.tx-bac-inc-head{display:flex;justify-content:space-between;align-items:center;padding:14px 16px;background:#eef6ff;font-size:14px;color:#1e293b;}',
    '.tx-bac-led{font-family:monospace;color:#009efb;font-weight:700;}',
    '.tx-bac-chamber{padding:18px;background:linear-gradient(#f7fbff,#e9f2fb);text-align:center;}',
    '.tx-bac-mini{display:inline-block;width:96px;height:96px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fffdf5,#efe4c9);border:3px solid rgba(255,255,255,.9);box-shadow:0 8px 18px rgba(11,18,36,.16);}',
    '.tx-bac-inc-foot{padding:14px 16px;}',
    '.tx-bac-inc-label{font-size:13px;color:#475569;margin-bottom:8px;text-align:center;}',
    '.tx-bac-bar{height:10px;border-radius:999px;background:#e8eef6;overflow:hidden;}',
    '.tx-bac-bar span{display:block;height:100%;width:0;border-radius:999px;background:linear-gradient(90deg,#3c94ff,#009efb);transition:width .12s linear;}',
    // 小视口（760x540）：舞台只有 460px 宽，器材面板 min 150px，培养皿收小并略左移，避免压到面板
    '@media (max-width: 800px){',
    '  .tx-bac-dish{left:48%;width:calc((100vw - 300px) * .33);}',
    '  .tx-bac.is-qa .tx-bac-dish{left:19%;width:36%;}',
    '  .tx-bac.is-qa .tx-bac-qa{width:calc(100% - 176px);min-width:0;}',
    '}'
  ].join('\n');

  /* ------------------------------ 工具 ------------------------------ */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clamp01(value) {
    return value < 0 ? 0 : value > 1 ? 1 : value;
  }

  /** 把 3 个控制点插值成密集点列（与原资源 densify 同义） */
  function densify(points) {
    var out = [];
    for (var i = 0; i < points.length - 1; i++) {
      var a = points[i];
      var b = points[i + 1];
      var steps = Math.max(2, Math.round(Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y)) / 6));
      for (var s = 0; s < steps; s++) {
        var t = s / steps;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    out.push(points[points.length - 1]);
    return out;
  }

  /** 可复现的伪随机（mulberry32）：菌落布局每次构建一致，便于回归对比 */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ------------------------------ 模型 ------------------------------ */

  function BacteriaModel() {
    this.ctx = null;
    this.root = null;
    this.nodes = {};
    this.state = null;
    this.timers = [];
    this.raf = null;
  }

  BacteriaModel.prototype.mount = function (ctx) {
    this.ctx = ctx;
    this.injectStyle();

    var root = el('div', 'tx-bac');
    var scene = el('div', 'tx-bac-scene');
    scene.appendChild(el('div', 'tx-bac-bench'));

    // 试管
    var tube = el('div', 'tx-bac-tube');
    tube.setAttribute('data-target', 'tube');
    tube.appendChild(el('div', 'tx-bac-stopper'));
    tube.appendChild(el('div', 'tx-bac-tube-body'));
    tube.appendChild(el('div', 'tx-bac-liquid'));
    scene.appendChild(tube);

    // 酒精灯
    var lamp = el('div', 'tx-bac-lamp');
    lamp.setAttribute('data-target', 'lamp');
    lamp.appendChild(el('div', 'tx-bac-flame'));
    var lampBody = el('div', 'tx-bac-lamp-body');
    lampBody.appendChild(el('div', 'tx-bac-lamp-fluid'));
    lamp.appendChild(lampBody);
    lamp.appendChild(el('div', 'tx-bac-wick'));
    scene.appendChild(lamp);

    // 接种环
    var loop = el('div', 'tx-bac-loop');
    loop.setAttribute('data-target', 'loop');
    loop.appendChild(el('i'));
    scene.appendChild(loop);

    // 培养皿
    var dish = el('div', 'tx-bac-dish');
    dish.setAttribute('data-target', 'dish');
    var inner = el('div', 'tx-bac-dish-inner');
    var canvas = el('canvas');
    canvas.width = 400;
    canvas.height = 400;
    inner.appendChild(canvas);
    inner.appendChild(el('span', 'tx-bac-label', '2026-09-20'));
    dish.appendChild(inner);
    dish.appendChild(el('div', 'tx-bac-lid'));
    scene.appendChild(dish);

    var guide = el('p', 'tx-bac-guide');
    scene.appendChild(guide);

    // 问答
    var qa = el('div', 'tx-bac-qa');
    qa.hidden = true;

    // 培养箱
    var incubator = el('div', 'tx-bac-incubator');
    incubator.hidden = true;
    var box = el('div', 'tx-bac-inc-box');
    var head = el('div', 'tx-bac-inc-head');
    head.appendChild(el('span', null, '智能恒温培养箱'));
    head.appendChild(el('span', 'tx-bac-led', '37.0 ℃'));
    box.appendChild(head);
    var chamber = el('div', 'tx-bac-chamber');
    chamber.appendChild(el('div', 'tx-bac-mini'));
    box.appendChild(chamber);
    var foot = el('div', 'tx-bac-inc-foot');
    var incLabel = el('p', 'tx-bac-inc-label', '培养进度：0 / 24 小时');
    var bar = el('div', 'tx-bac-bar');
    var fill = el('span');
    bar.appendChild(fill);
    foot.appendChild(incLabel);
    foot.appendChild(bar);
    box.appendChild(foot);
    incubator.appendChild(box);

    root.appendChild(scene);
    root.appendChild(el('div', 'tx-bac-tools'));
    root.appendChild(qa);
    root.appendChild(incubator);
    ctx.root.appendChild(root);

    this.root = root;
    this.nodes = {
      scene: scene,
      dish: dish,
      canvas: canvas,
      ctx2d: canvas.getContext('2d'),
      tube: tube,
      lamp: lamp,
      loop: loop,
      guide: guide,
      tools: root.querySelector('.tx-bac-tools'),
      qa: qa,
      incubator: incubator,
      incLabel: incLabel,
      incFill: fill
    };

    this.reset(ctx);
  };

  BacteriaModel.prototype.enterStep = function (step, ctx) {
    this.ctx = ctx;
    var stage = STAGES[step.id] || 1;
    this.state.stage = stage;
    this.state.sub = 0;
    this.state.stepDone = false;

    this.nodes.guide.textContent = STAGE_HINT[stage] || step.hint || '';

    // 阶段差异：接种环只在划线相关阶段出现
    this.toggleClass(this.nodes.loop, 'is-visible', stage >= 2 && stage <= 5);
    this.toggleClass(this.root, 'is-qa', stage === 7);
    this.nodes.qa.hidden = stage !== 7;
    if (stage !== 7) this.clearQa();
    else this.renderQa();

    this.renderTools();
    this.drawPlate();

    // 阶段 7 无工具按钮，直接渲染问答
    if (stage === 7) this.focusQa();
    else this.focusFirstEnabled();
  };

  BacteriaModel.prototype.reset = function (ctx) {
    this.ctx = ctx || this.ctx;
    this.clearTimers();
    this.state = {
      stage: 1,
      sub: 0,
      stepDone: false,
      dishLabeled: false,
      lampLit: false,
      loopHot: false,
      hasBacteria: false,
      lidAjar: false,
      zoneProgress: { 1: 0, 2: 0, 3: 0 },
      inverted: false,
      coloniesGrown: false,
      colonies: [],
      qaAnswered: [false, false, false],
      busy: false
    };

    if (!this.nodes.dish) return;
    this.toggleClass(this.root, 'is-qa', false);
    this.toggleClass(this.nodes.dish, 'is-labeled', false);
    this.toggleClass(this.nodes.dish, 'is-ajar', false);
    this.toggleClass(this.nodes.dish, 'is-inverted', false);
    this.toggleClass(this.nodes.dish, 'is-flipping', false);
    this.toggleClass(this.nodes.lamp, 'is-lit', false);
    this.toggleClass(this.nodes.tube, 'is-open', false);
    this.toggleClass(this.nodes.loop, 'is-hot', false);
    this.toggleClass(this.nodes.loop, 'has-film', false);
    this.nodes.incubator.hidden = true;
    this.nodes.qa.hidden = true;
    this.clearQa();
    this.drawPlate();
  };

  BacteriaModel.prototype.destroy = function () {
    this.clearTimers();
    if (this.raf) {
      global.cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    if (this.root && this.root.parentNode) this.root.parentNode.removeChild(this.root);
    var style = document.getElementById(STYLE_ID);
    if (style && style.parentNode) style.parentNode.removeChild(style);
    this.root = null;
    this.nodes = {};
  };

  /* --------------------------- 工具条渲染 --------------------------- */

  BacteriaModel.prototype.renderTools = function () {
    var self = this;
    var state = this.state;
    var list = [];

    if (state.stage === 1) {
      list.push({ id: 'turn-dish', label: '① 翻转培养皿（露出皿底）', disabled: state.sub > 0, run: function () { self.turnDish(); } });
      list.push({ id: 'label-dish', label: '② 标注日期并翻回', disabled: state.sub < 1, primary: true, run: function () { self.labelDish(); } });
    } else if (state.stage === 2) {
      list.push({ id: 'light-lamp', label: state.lampLit ? '酒精灯已点燃' : '① 点燃酒精灯', disabled: state.lampLit, run: function () { self.lightLamp(); } });
      list.push({ id: 'burn-loop', label: '② 外焰灼烧接种环至红热', disabled: !state.lampLit || state.loopHot, run: function () { self.burnLoop(); } });
      list.push({ id: 'cool-loop', label: '③ 移到火焰旁冷却', disabled: !state.loopHot, primary: true, run: function () { self.coolLoop(); } });
    } else if (state.stage === 3) {
      list.push({ id: 'open-tube', label: '① 拔开试管塞', disabled: state.sub > 0, run: function () { self.openTube(); } });
      list.push({ id: 'dip', label: '② 倾斜试管并蘸取菌液', disabled: state.sub < 1, primary: true, run: function () { self.dip(); } });
    } else if (state.stage === 4) {
      list.push({ id: 'open-lid', label: '① 右侧掀开皿盖小缝', disabled: state.sub > 0, run: function () { self.openLid(); } });
      list.push({ id: 'streak-1', label: '② 一区划 3 条平行线', disabled: state.sub < 1, primary: true, run: function () { self.streak(1, true); } });
    } else if (state.stage === 5) {
      list.push({ id: 'burn-2', label: '① 灼烧灭菌 → 冷却（二区前）', disabled: state.sub > 0, run: function () { self.burnAndCool(0); } });
      list.push({ id: 'streak-2', label: '② 二区划线（4 条）', disabled: state.sub < 1, run: function () { self.streak(2, false); } });
      list.push({ id: 'burn-3', label: '③ 灼烧灭菌 → 冷却（三区前）', disabled: state.sub < 2, run: function () { self.burnAndCool(2); } });
      list.push({ id: 'streak-3', label: '④ 三区划线（3 条）', disabled: state.sub < 3, primary: true, run: function () { self.streak(3, true); } });
    } else if (state.stage === 6) {
      list.push({ id: 'invert', label: '① 倒置平板（盖朝下）', disabled: state.sub > 0, run: function () { self.invertDish(); } });
      list.push({ id: 'incubate', label: '② 放入 37℃ 培养箱', disabled: state.sub < 1, primary: true, run: function () { self.incubate(); } });
    }

    this.nodes.tools.innerHTML = '';
    for (var i = 0; i < list.length; i++) {
      var item = list[i];
      var btn = el('button', 'tx-bac-btn' + (item.primary ? ' is-primary' : ''), item.label);
      btn.type = 'button';
      btn.setAttribute('data-action', item.id);
      btn.setAttribute('data-target', item.id);
      btn.disabled = item.disabled || this.state.stepDone;
      btn.addEventListener('click', this.makeHandler(item));
      this.nodes.tools.appendChild(btn);
    }
  };

  BacteriaModel.prototype.makeHandler = function (item) {
    var self = this;
    return function () {
      if (self.state.busy || self.state.stepDone || item.disabled) return;
      item.run();
    };
  };

  /** 子动作完成：同步按钮，最后一步才通知外壳推进 */
  BacteriaModel.prototype.finishSub = function (advance) {
    this.state.sub += 1;
    this.state.busy = false;
    this.ctx.setDirty(true);
    if (advance) {
      // 阶段操作完成：冻结工具，保留最终帧，等待外壳「下一步 / 完成」
      this.state.stepDone = true;
      this.renderTools();
      this.drawPlate();
      this.ctx.advance();
      return;
    }
    this.renderTools();
    this.drawPlate();
    this.focusFirstEnabled();
  };

  BacteriaModel.prototype.focusFirstEnabled = function () {
    var buttons = this.nodes.tools.querySelectorAll('.tx-bac-btn:not([disabled])');
    if (!buttons.length) {
      this.ctx.setTargets([]);
      return;
    }
    var id = buttons[0].getAttribute('data-target');
    this.ctx.setTargets([{ id: id }]);
    this.ctx.guide('click', id);
  };

  /* ----------------------------- 各阶段动作 ----------------------------- */

  BacteriaModel.prototype.turnDish = function () {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.dish, 'is-flipping', true);
    this.toast('正在把培养皿翻转过来，露出皿底……');
    this.later(function () {
      self.toggleClass(self.nodes.dish, 'is-flipping', false);
      self.toggleClass(self.nodes.dish, 'is-inverted', true);
      self.finishSub(false);
    }, this.dur(600));
  };

  BacteriaModel.prototype.labelDish = function () {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.dish, 'is-inverted', false);
    this.later(function () {
      self.toggleClass(self.nodes.dish, 'is-labeled', true);
      self.state.dishLabeled = true;
      self.toast('日期已标注在皿底，标完后要翻回盖子朝上。');
    }, this.dur(400));
    this.later(function () {
      self.finishSub(true);
    }, this.dur(1100));
  };

  BacteriaModel.prototype.lightLamp = function () {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.lamp, 'is-lit', true);
    this.state.lampLit = true;
    this.toast('酒精灯已点燃，请用外焰灼烧接种环。');
    this.later(function () { self.finishSub(false); }, this.dur(350));
  };

  BacteriaModel.prototype.burnLoop = function () {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.loop, 'is-visible', true);
    this.toast('接种环伸入外焰，灼烧至红热……');
    this.later(function () {
      self.toggleClass(self.nodes.loop, 'is-hot', true);
      self.state.loopHot = true;
      self.finishSub(false);
    }, this.dur(900));
  };

  BacteriaModel.prototype.coolLoop = function () {
    var self = this;
    this.state.busy = true;
    this.toast('移到火焰旁冷却，避免烫死菌种……');
    this.later(function () {
      self.toggleClass(self.nodes.loop, 'is-hot', false);
      self.state.loopHot = false;
      self.finishSub(true);
    }, this.dur(1200));
  };

  BacteriaModel.prototype.openTube = function () {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.tube, 'is-open', true);
    this.toast('试管已打开，请尽快蘸取，避免空气杂菌落入。');
    this.later(function () { self.finishSub(false); }, this.dur(300));
  };

  BacteriaModel.prototype.dip = function () {
    var self = this;
    this.state.busy = true;
    this.toast('倾斜试管，接种环斜插入菌液蘸取一环……');
    this.later(function () {
      self.toggleClass(self.nodes.loop, 'has-film', true);
      self.state.hasBacteria = true;
      self.finishSub(true);
    }, this.dur(900));
  };

  BacteriaModel.prototype.openLid = function () {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.dish, 'is-ajar', true);
    this.state.lidAjar = true;
    this.toast('皿盖右侧掀开一条小缝，缝隙越小越能防止杂菌沉降。');
    this.later(function () { self.finishSub(false); }, this.dur(250));
  };

  /**
   * 划线动画：按 zone 的点列逐条"长出来"。
   * 一整个 zone 的进度用 0→1 表示，第 i 条线的进度 = 总进度 × 条数 − i。
   */
  BacteriaModel.prototype.streak = function (zone, isLast) {
    var self = this;
    var lines = STREAKS[zone];
    var duration = this.dur(600 * lines.length);
    this.state.busy = true;
    this.toggleClass(this.nodes.loop, 'is-visible', true);
    this.toggleClass(this.nodes.dish, 'is-ajar', true);
    this.toast('接种环从右侧缝隙伸入，正在划第 ' + zone + ' 区……');

    var start = null;
    function frame(now) {
      if (start === null) start = now;
      var progress = duration === 0 ? 1 : clamp01((now - start) / duration);
      self.state.zoneProgress[zone] = progress;
      self.drawPlate();
      if (progress < 1) {
        self.raf = global.requestAnimationFrame(frame);
        return;
      }
      self.raf = null;
      self.state.lidAjar = false;
      self.toggleClass(self.nodes.dish, 'is-ajar', false);
      self.toast(isLast ? '最后一条划线完成，菌体已逐级稀释，三区能长出单菌落。' : '第 ' + zone + ' 区划线完成，合上皿盖。');
      self.finishSub(isLast);
    }
    this.raf = global.requestAnimationFrame(frame);
  };

  /** 二区/三区前的"灼烧 + 冷却"合成一个子动作，减少点击次数 */
  BacteriaModel.prototype.burnAndCool = function (nextSub) {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.loop, 'is-visible', true);
    this.toggleClass(this.nodes.loop, 'is-hot', true);
    this.toast('灼烧接种环至红热……');
    this.later(function () {
      self.toggleClass(self.nodes.loop, 'is-hot', false);
      self.toast('移到火焰旁冷却，准备划下一区。');
      self.later(function () {
        self.state.sub = nextSub;
        self.finishSub(false);
      }, self.dur(700));
    }, this.dur(900));
  };

  BacteriaModel.prototype.invertDish = function () {
    var self = this;
    this.state.busy = true;
    this.toggleClass(this.nodes.dish, 'is-inverted', true);
    this.state.inverted = true;
    this.toast('培养皿已倒置，皿盖朝下，冷凝水不会滴到琼脂上。');
    this.later(function () { self.finishSub(false); }, this.dur(700));
  };

  BacteriaModel.prototype.incubate = function () {
    var self = this;
    var hours = 0;
    this.state.busy = true;
    this.nodes.incubator.hidden = false;
    this.nodes.incFill.style.width = '0%';
    this.nodes.incLabel.textContent = '培养进度：0 / 24 小时';
    this.toast('培养箱密闭，恒温 37.0℃，开始计时。');

    this.repeat(function () {
      hours += 1;
      self.nodes.incFill.style.width = (hours / 24 * 100) + '%';
      self.nodes.incLabel.textContent = '培养进度：' + hours + ' / 24 小时';
      if (hours < 24) return;
      self.growColonies();
      self.toast('24 小时培养完成，已生成肉眼可见的细菌菌落。');
      self.later(function () {
        self.nodes.incubator.hidden = true;
        // 取出培养皿时恢复盖子朝上，方便观察菌落（与原资源一致）
        self.state.inverted = false;
        self.toggleClass(self.nodes.dish, 'is-inverted', false);
        self.finishSub(true);
      }, self.dur(700));
    }, this.dur(90), 24);
  };

  BacteriaModel.prototype.growColonies = function () {
    var random = rng(20260920);
    var colonies = [];
    function seedAlong(zone, count, rMin, rMax, jitter) {
      for (var i = 0; i < STREAKS[zone].length; i++) {
        var pts = densify(STREAKS[zone][i]);
        for (var c = 0; c < count; c++) {
          var t = 0.06 + (c / Math.max(1, count - 1)) * 0.92;
          var p = pts[Math.min(pts.length - 1, Math.round(t * (pts.length - 1)))];
          colonies.push({
            x: p.x + (random() * 2 - 1) * jitter,
            y: p.y + (random() * 2 - 1) * jitter,
            r: rMin + random() * (rMax - rMin)
          });
        }
      }
    }
    // 一区密集连片 → 二区串珠 → 三区稀疏单菌落
    seedAlong(1, 26, 4.2, 7.0, 3.5);
    seedAlong(2, 13, 5.0, 7.8, 4.5);
    seedAlong(3, 3, 6.5, 9.5, 5.0);

    this.state.colonies = colonies;
    this.state.coloniesGrown = true;
    this.drawPlate();
  };

  /* ------------------------------- 问答 ------------------------------- */

  BacteriaModel.prototype.clearQa = function () {
    if (this.nodes.qa) this.nodes.qa.innerHTML = '';
  };

  BacteriaModel.prototype.renderQa = function () {
    this.clearQa();
    var box = this.nodes.qa;
    box.appendChild(el('h4', null, '核心探究问题讨论'));

    for (var i = 0; i < QA.length; i++) {
      var block = el('div', 'tx-bac-block');
      block.setAttribute('data-qa-block', String(i));
      if (i > 0) block.hidden = true;
      block.appendChild(el('p', 'tx-bac-q', QA[i].q));

      for (var o = 0; o < QA[i].options.length; o++) {
        var option = QA[i].options[o];
        var btn = el('button', 'tx-bac-opt', option.text);
        btn.type = 'button';
        btn.setAttribute('data-qa-option', String(i) + '-' + String(o));
        btn.setAttribute('data-correct', option.correct ? '1' : '0');
        btn.addEventListener('click', this.makeQaHandler(i, o, option.correct));
        block.appendChild(btn);
      }
      box.appendChild(block);
    }
  };

  BacteriaModel.prototype.makeQaHandler = function (qIndex, optionIndex, correct) {
    var self = this;
    return function () {
      var block = self.nodes.qa.querySelector('[data-qa-block="' + qIndex + '"]');
      if (!block || self.state.qaAnswered[qIndex]) return;
      var buttons = block.querySelectorAll('.tx-bac-opt');
      var chosen = block.querySelector('[data-qa-option="' + qIndex + '-' + optionIndex + '"]');

      if (!correct) {
        self.toggleClass(chosen, 'is-wrong', true);
        self.toast('回答有偏差，请结合无菌操作与生物安全再想想。', 'error');
        return;
      }

      self.toggleClass(chosen, 'is-correct', true);
      for (var i = 0; i < buttons.length; i++) buttons[i].disabled = true;
      self.state.qaAnswered[qIndex] = true;
      self.state.sub = qIndex + 1;
      self.toast('问题 ' + (qIndex + 1) + ' 回答正确。');

      var next = self.nodes.qa.querySelector('[data-qa-block="' + (qIndex + 1) + '"]');
      if (next) {
        next.hidden = false;
        self.focusQa();
      } else {
        self.later(function () { self.finishSub(true); }, self.dur(500));
      }
    };
  };

  BacteriaModel.prototype.focusQa = function () {
    var all = this.nodes.qa.querySelectorAll('[data-target]');
    for (var i = 0; i < all.length; i++) all[i].removeAttribute('data-target');

    var block = this.nodes.qa.querySelector('.tx-bac-block:not([hidden])');
    if (!block) return;
    var first = block.querySelector('.tx-bac-opt');
    if (!first) return;
    var id = 'qa-answer';
    first.setAttribute('data-target', id);
    this.ctx.setTargets([{ id: id }]);
    this.ctx.guide('click', id);
  };

  /* ------------------------------ 绘制 ------------------------------ */

  BacteriaModel.prototype.drawPlate = function () {
    var g = this.nodes.ctx2d;
    if (!g) return;
    var state = this.state;
    g.clearRect(0, 0, 400, 400);

    g.beginPath();
    g.arc(200, 200, 190, 0, Math.PI * 2);
    g.fillStyle = 'rgba(254, 243, 199, 0.16)';
    g.fill();

    g.lineWidth = 4;
    g.lineCap = 'round';
    g.lineJoin = 'round';

    var alphas = { 1: 0.68, 2: 0.58, 3: 0.48 };
    for (var zone = 1; zone <= 3; zone++) {
      var progress = state.zoneProgress[zone] || 0;
      if (progress <= 0) continue;
      this.drawZone(g, zone, progress, alphas[zone]);
    }

    if (state.coloniesGrown) this.drawColonies(g);
  };

  BacteriaModel.prototype.drawZone = function (g, zone, progress, alpha) {
    var lines = STREAKS[zone];
    for (var i = 0; i < lines.length; i++) {
      var local = clamp01(progress * lines.length - i);
      if (local <= 0) continue;
      var pts = densify(lines[i]);
      var last = Math.max(1, Math.round(local * (pts.length - 1)));
      g.strokeStyle = 'rgba(255, 255, 255, ' + alpha + ')';
      g.shadowColor = 'rgba(255, 255, 255, 0.8)';
      g.shadowBlur = zone === 1 ? 4 : 2.5;
      g.beginPath();
      for (var p = 0; p <= last; p++) {
        if (p === 0) g.moveTo(pts[p].x, pts[p].y);
        else g.lineTo(pts[p].x, pts[p].y);
      }
      g.stroke();
    }
    g.shadowBlur = 0;
  };

  BacteriaModel.prototype.drawColonies = function (g) {
    var colonies = this.state.colonies;
    for (var i = 0; i < colonies.length; i++) {
      var col = colonies[i];
      g.beginPath();
      g.arc(col.x + 1, col.y + 2, col.r, 0, Math.PI * 2);
      g.fillStyle = 'rgba(0,0,0,0.18)';
      g.fill();

      var grad = g.createRadialGradient(col.x - col.r * 0.35, col.y - col.r * 0.35, 1, col.x, col.y, col.r);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.4, '#fefcf0');
      grad.addColorStop(0.9, '#f6e7b0');
      grad.addColorStop(1, 'rgba(200, 180, 140, 0.8)');
      g.beginPath();
      g.arc(col.x, col.y, col.r, 0, Math.PI * 2);
      g.fillStyle = grad;
      g.fill();

      g.beginPath();
      g.arc(col.x - col.r * 0.38, col.y - col.r * 0.38, col.r * 0.22, 0, Math.PI * 2);
      g.fillStyle = 'rgba(255, 255, 255, 0.75)';
      g.fill();
    }
  };

  /* ------------------------------ 杂项 ------------------------------ */

  BacteriaModel.prototype.injectStyle = function () {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  };

  BacteriaModel.prototype.toggleClass = function (node, name, on) {
    if (!node) return;
    if (on) node.classList.add(name);
    else node.classList.remove(name);
  };

  BacteriaModel.prototype.toast = function (text, type) {
    if (this.ctx) this.ctx.toast(text, type);
  };

  BacteriaModel.prototype.dur = function (ms) {
    return this.ctx && this.ctx.prefersReducedMotion ? 0 : ms;
  };

  BacteriaModel.prototype.later = function (fn, ms) {
    var self = this;
    var id = global.setTimeout(function () {
      var index = self.timers.indexOf(id);
      if (index > -1) self.timers.splice(index, 1);
      if (!self.root) return; // destroy 之后不再执行
      fn();
    }, ms);
    this.timers.push(id);
    return id;
  };

  /** 定时重复执行 count 次（培养计时用），可被 clearTimers 打断 */
  BacteriaModel.prototype.repeat = function (fn, interval, count) {
    var self = this;
    var times = 0;
    function tick() {
      if (!self.root) return;
      times += 1;
      fn();
      if (times >= count) return;
      self.later(tick, interval);
    }
    this.later(tick, interval);
  };

  BacteriaModel.prototype.clearTimers = function () {
    for (var i = 0; i < this.timers.length; i++) global.clearTimeout(this.timers[i]);
    this.timers = [];
    if (this.raf) {
      global.cancelAnimationFrame(this.raf);
      this.raf = null;
    }
    if (this.state) this.state.busy = false;
  };

  global.ExperimentModel = new BacteriaModel();
})(window);
