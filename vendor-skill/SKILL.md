---
name: science-lab-learning-pad-adapt
description: 面向学习机科学互动实验（外包/自研通用）的合规验证、定向调整与埋点补齐 Skill。当需要检查或改造实验以满足学习机 UI/交互设计规范、Android WebView（Chromium 94）离线环境限制、JSBridge（ExperimentHost v1.0）协议，或为尚未埋点/埋点不全的实验添加标准化埋点上报时使用本 Skill。
---

# 学习机科学互动实验 · 合规验证与埋点接入 Skill

本 Skill 用于指导开发团队及 AI Coding 助手对已有或开发中的科学互动实验进行**合规核查、最小侵入整改与埋点补齐**，不限制实验自身的前端框架或游戏引擎技术栈。

> **架构与当前支持范围（先看这里）**
> - **通用底座（全部实验类型强制适用）**：学习机 WebView 环境限制（`references/webview-env.md`）+ `ExperimentHost v1.0` 宿主协议、15 个公共字段、媒体生命周期（`references/jsbridge-and-tracking.md` §1–3）+ 零依赖参考桥接模块（`assets/experiment-bridge-ref.js`）。
> - **当前已覆盖 UI/交互与业务埋点的实验类型**：**`task-experiment`（任务式互动实验）**，规范位于 `references/types/task-experiment/`，对应 14 项业务埋点（`FT64773401`–`FT64773414`）。
> - **另外两类待定实验类型**：对应 UI/交互与专属业务埋点规范尚未发布。收到此类实验时，**仅执行通用底座核查与通用协议/媒体接入，严禁硬套任务式左侧面板 UI 或伪造 `FT64773401`–`FT64773414` 任务埋点**，并向用户明确说明该类型的专属规范待后续补充。

---

## 一、按需加载路由表

执行核查或修改前，按当前实验特征主动读取对应参考文件，严禁凭记忆猜测：

| 层次 | 触发条件 | 必读 / 复用文件 |
|---|---|---|
| **通用 · 环境限制** | **所有实验**（Chromium 94 JS/CSS 禁区、离线/ZIP平铺、平板防误触、性能底线） | `references/webview-env.md`、`assets/tablet-guard.css` |
| **通用 · 协议与埋点** | **所有实验**（`ExperimentHost v1.0`、15 公共字段、媒体纪律、任务式 14 埋点与补埋点步骤） | `references/jsbridge-and-tracking.md`、`assets/ExperimentHost.v1.d.ts`、`assets/experiment-bridge-ref.js` |
| **任务式 · UI 总控** | **任务式互动实验**（全局红线、尺寸基准、验收总清单） | `references/types/task-experiment/overview.md`、`assets/tokens.css` |
| **任务式 · 布局安全区** | **任务式互动实验**（唯一顶栏、960×600、窄屏收起、三段安全区、中轴对齐） | `references/types/task-experiment/layout-and-safe-area.md` |
| **任务式 · 左侧面板** | **任务式互动实验**（单行无胶囊头部、三态卡片、模块防过载、二级步骤、信息块与表格） | `references/types/task-experiment/task-panel-and-content.md` |
| **任务式 · 控件与 Toast** | **任务式互动实验**（器材入口、流程按钮、底部禁区、单行 3s 优先级 Toast） | `references/types/task-experiment/controls-and-toast.md` |
| **任务式 · 重置与总结** | **任务式互动实验**（`experiment`/`step`/`none` 三态互斥、完成总结弹窗） | `references/types/task-experiment/reset-and-summary.md` |
| **任务式 · 多步骤** | **仅当**每一个任务都含 `≥ 2` 个内部子步骤时 | `references/types/task-experiment/multi-step-mode.md` |
| **任务式 · 拖拽与引导** | 包含点击/拖拽小手引导、拖拽吸附或非器材观察对象标签时 | `references/types/task-experiment/drag-and-guidance.md`、`assets/guide-hand.png` |

---

## 二、标准作业流程（核查 → 整改/补埋点 → 诚实汇报）

### Step 1：识别类型与前置确认

1. **判别实验类型**：确认目标实验是 **`task-experiment`（任务式互动实验）** 还是尚未出专属规范的其他类型（其他类型仅跑通用底座）。
2. **盘点实验现状**：通读目标实验入口 HTML、样式、核心逻辑与最终输出结构，摸清三件事：
   - 是否存在学习机 WebView 环境与平板交互隐患；
   - （若为任务式）UI 布局、控件、引导与重置是否符合规范；
   - 是否已接入 `window.ExperimentHost`、埋点覆盖到什么程度（无埋点 / 部分埋点 / 已有埋点待核查）。
3. **必问边界不得臆测**：
   - 若为任务式实验且代码中未明确 `resetMode`（`experiment` / `step` / `none`），**严禁自行推断默认**，必须先向开发者/产品确认。
   - 发现规范未覆盖或多种实质影响布局/交互的改造方案（例如安全关键 Toast 单行确实放不下）时，先列出取舍请用户拍板。

### Step 2：分维核查、最小侵入整改与埋点补齐

> **改造原则**：尊重实验原有技术栈与核心教学/动画逻辑，**只做合规所需的最小侵入调整**，不无故推倒重写架构。

#### A. 学习机场景与 WebView 环境核查与整改
对照 `references/webview-env.md` 逐项核查并修复：
- **Chromium 94 兼容**：替换 Cr97+ 高版本 JS API 与 10 项 Cr99+ CSS 特性；确保最终运行产物无 `<script type="module">`、无顶层 `await`、无随包 `@font-face`、无 `#FF00CC`。
- **离线与打包**：清零所有外部 `http(s)://` 资源引用；确保交付 ZIP 根目录直接平铺见 `index.html`，无外层套壳文件夹与系统垃圾文件。
- **平板防误触**：补齐 `viewport` 禁缩放、`assets/tablet-guard.css` 5 项 CSS 守卫与 `contextmenu`/`dragstart`/`gesturestart` 3 项 JS 拦截；移除 HTML5 `draggable="true"`、文本 `<input>`/`<textarea>`、嵌套 `<button>` 与非白名单 Emoji。
- **时效底线**：确保交互响应 `≤ 1s`、单次推演等待 `≤ 10s`（长过程快进压缩并显标时间尺度）。

#### B. UI 与交互规范核查与整改（仅任务式实验）
对照 `references/types/task-experiment/` 逐状态（初始、操作中、完成、禁用、长文案、弹窗、`960 / 1280 / 760` 视口、侧栏展开/收起）检查并调整：
- 修正尺寸与布局偏差（`960×600 1×` 基准、`10 px` 栏距、大屏不放大、窄屏收起左栏、纯白舞台无桌带、下方信息区稳态槽位防垂直抖动、中轴居中误差 `≤ 2 px`）。
- 核对左侧面板纯净性（头部单行无状态胶囊、单卡不同时放信息块与表格块、仅当前卡展开、多步骤严格全任务 `≥ 2` 门禁）。
- 核对热区 `≥ 44 × 44 px`、底部按钮上下禁区、单行 3 秒优先级 Toast、互斥 `resetMode`、居中完成总结弹窗（禁 Toast 替代、禁“自由探索”）以及官方原图 `assets/guide-hand.png`（宽 `96 px`，热点 `36, 28`）与拖拽全路径防卡死。

#### C. JSBridge 核查与「无埋点实验添加埋点上报」
对照 `references/jsbridge-and-tracking.md` 执行：
- **场景 1 · 实验已有埋点（核查纠偏）**：
  - 逐项核对：禁止创建/伪造 `window.ExperimentHost`；先监听 `experimentHostReady` 再同步检对象；`apiVersion === 1`；5s 超时独立可玩；`notifyReady()` 不等待 `getContext()`；15 公共字段与跨学科教材过滤；FIFO 队列；256 KiB UTF-8 与 `__proto__` 防护；媒体隐藏暂停/回前台不误播/`requestClose` 保留/`onBeforeClose` 同步停播归零；以及任务式 14 项操作码的 **5 个常见字段陷阱**（`i_sub_task_*` vs `i_subtask_*`、`i_gradecode` 无下划线、`i_answer_result` vs `i_choice_result`、`task_num` 填任务名、`413/414/409` 互斥防误报）。
- **场景 2 · 实验没有埋点或埋点不全（两阶段安全补齐）**：
  1. **先出映射表确认**：通读实验源码状态机，先整理一份简洁的**《源码状态/交互位置 ↔ 埋点操作码映射表》**（标明哪些操作码适用、哪些因无该功能而不适用），经开发者确认无误挂后再动代码；
  2. **引入参考桥接代码最小侵入挂接**：直接复制复用 `assets/experiment-bridge-ref.js`（入口最早处调 `ExperimentBridgeRef.init({ title, subject })`），接好 `ready()` / `error()` / `requestClose()` / `onBeforeClose()` / 媒体托管，再在真实业务状态变化点调用 `bridge.track(opCode, fields)`，**严禁为凑事件数伪造不存在的交互埋点**。

### Step 3：三栏式诚实汇报

每次完成验证、调整或补埋点后，必须按以下三栏向用户输出清晰结果（**严禁把未验证项写成已通过**）：

1. **已验证 / 已修复项**：逐条列出核对通过或已修改落地的具体文件与条款（环境兼容、UI 交互、JSBridge 与埋点逐项覆盖清单）。
2. **未适用项**：如实注明哪些条款或埋点不适用（如单层模式不适用多步骤规范、无音频实验不适用 H5 音频托管、无猜想环节不上报 `FT64773406–408`、`resetMode=none` 不适用重置入口等）。
3. **未验证项（需实机与人工终审）**：明确标出静态审查与普通浏览器无法替代的项——学习机真机 Chromium 94 运行表现、`HYZhengYuan` 真机字体宽度与单行 Toast 实测、真机触控手感，以及新版 APK 实装 `ExperimentHost v1.0` 后的真实端侧联调与声学静音验收。

---

## 三、后续扩展另外两类实验规范

待另外两类实验的设计规范与专属业务埋点定稿后，按以下方式无侵入扩展：
1. 在 `references/types/<new-experiment-type>/` 下新增对应 UI/交互规范目录；
2. 在 `references/jsbridge-and-tracking.md` 追加该类型的专属业务埋点章节（**底层 `ExperimentHost v1.0` 通用协议与 `assets/experiment-bridge-ref.js` 零改动**）；
3. 在本文件《一、按需加载路由表》登记新类型入口即可。
