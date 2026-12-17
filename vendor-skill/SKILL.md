---
name: science-lab-learning-pad-adapt
description: 面向学习机科学互动实验（外包/自研通用）的合规验证、定向调整与埋点补齐 Skill。当需要检查或改造实验以满足学习机 UI/交互设计规范、Android WebView（Chromium 94）在线网页环境限制、JSBridge（ExperimentHost v1.0）协议，或为尚未埋点/埋点不全的实验添加标准化埋点上报时使用本 Skill。
---

# 学习机科学互动实验 · 合规验证与埋点接入 Skill

本 Skill 采用 **「不可变通用底座 + 可插拔实验类型目录」** 架构，指导开发团队与 AI Coding 助手对已有或开发中的实验执行**合规核查、最小侵入整改与埋点补齐**，不限制实验自身的前端框架或游戏引擎技术栈。

---

## 一、两层路由与实验类型注册表

执行任何核查或改造前，按 **先底座、再类型插件** 的顺序按需加载文件，严禁凭记忆猜测：

### 1.1 通用底座层（全部实验类型强制加载）

| 维度 | 必读规范 | 通用参考资产 |
|---|---|---|
| **学习机 WebView 环境限制** | `references/base/webview-env.md` | `assets/tablet-guard.css` |
| **JSBridge v1.0 协议、15 公共字段与媒体纪律** | `references/base/jsbridge-core.md` | `assets/ExperimentHost.v1.d.ts`、`assets/experiment-bridge-ref.js` |

### 1.2 实验类型注册表（按当前实验类型条件加载）

| `type` | 实验类型 | 判定特征（何时命中） | 规范状态 | 类型插件入口（自包含 UI + 埋点 + 专属资产） |
|---|---|---|---|---|
| `task-experiment` | 任务式互动实验 | 横屏双栏布局，按明确顺序步骤/任务推进（左侧步骤/任务面板 + 右侧实验操作区 + 完成总结弹窗） | **已就绪** | `references/types/task-experiment/index.md`、`references/types/task-experiment/tracking.md` |
| *(待扩展类型)* | 其他尚未发布设计规范的实验类型 | 非上述形态（如开放自由探究、纯 3D/多角自由观察、故事闯关等） | **未就绪** | **仅执行通用底座层**；严禁套用其他类型的 UI 或业务埋点 |

> **未就绪与歧义类型拦截红线**：
> - 若无法从源码或需求中明确判断实验属于哪一类，**必须先向开发者/产品确认类型，严禁凭猜测套用**；
> - 若实验属于尚未发布规范的“未就绪”类型，只执行 `references/base/` 通用环境核查与 `assets/experiment-bridge-ref.js` 通用协议/媒体接入，**严禁借用 `task-experiment` 的 UI 规范或 `FT64773401–14` 埋点**，并在汇报中明确注明该类型的专属规范待补充。

---

## 二、标准作业流程（核查 → 整改/补埋点 → 三栏汇报）

### Step 1：识别实验类型与现状摸底

1. **匹配类型注册表**：对照《1.2 实验类型注册表》的“判定特征”确认目标实验属于哪个 `type`（拿不准时先问开发者/产品确认，禁止盲猜）。若已就绪，读取该类型目录的 `index.md` 与 `tracking.md`，再按其内部路由表按需读取细则；若未就绪，仅加载通用底座。
2. **盘点实验现状**：通读目标实验入口 HTML、样式、核心逻辑与最终产物，摸清三件事：
   - 是否存在学习机 WebView 环境与平板防误触隐患；
   - （已就绪类型）UI/交互是否满足该类型 `index.md` 及子规范要求；
   - 是否已接入 `window.ExperimentHost`、业务埋点覆盖到什么程度（无埋点 / 不完整 / 待纠偏）。
3. **必问边界不得臆测**：若遇到该类型插件标注的前置必问边界（如任务式实验未明确 `resetMode`）或存在多种实质影响布局/交互的改造方案，先向开发者/产品确认后再修改。

### Step 2：分维核查、最小侵入整改与埋点补齐

> **改造原则**：尊重实验原有技术栈与核心业务逻辑，**只做合规所需的最小侵入调整**，不无故推倒重写架构。

#### A. 学习机 WebView 环境核查与调整（全类型必做）
对照 `references/base/webview-env.md` 逐项核查并修复：
- **Chromium 94 兼容**：替换 Cr97+ 高版本 JS API 与 10 项 Cr99+ CSS 特性；允许 Cr94 原生 ES Modules；禁 `#FF00CC`，优先复用宿主预装字体避免大体积字体拖慢首屏。
- **在线 HTTPS 与资源稳定性**：确保实验作为 HTTPS 顶层文档运行（非子 `<iframe>` 嵌套直连宿主），清零明文 `http://` 混合内容，核心静态资源建议使用相对路径同域部署，避免依赖外包不可控的第三方公网 CDN。
- **平板防误触**：补齐 `viewport` 禁缩放、`assets/tablet-guard.css` 5 项 CSS 守卫与 `contextmenu`/`dragstart`/`gesturestart` 3 项 JS 拦截；移除 HTML5 `draggable="true"`、文本 `<input>`/`<textarea>`、嵌套 `<button>` 与非白名单 Emoji。
- **时效底线**：交互响应 `≤ 1s`，单次推演等待 `≤ 10s`（长过程快进压缩并显标时间尺度）。

#### B. 类型专属 UI 与交互核查与调整（仅已就绪类型）
- 按 `references/types/<type>/index.md` 的子路由按需加载具体 UI 细则与专属 `assets/`；
- 逐状态（初始、操作中、完成、禁用、长文案、弹窗、多视口缩放与展开/收起）排查并修复违规项，核对完成该类型 `index.md` 中的验收清单。

#### C. JSBridge 核查与「无埋点实验添加埋点上报」
结合 `references/base/jsbridge-core.md`（通用层）与 `references/types/<type>/tracking.md`（已就绪类型专属层）执行：
- **场景 1 · 实验已有埋点（核查纠偏）**：
  - 通用底座必查：禁止创建/伪造 `window.ExperimentHost`；先监听 `experimentHostReady` 再同步检对象；`apiVersion === 1`；5s 超时独立可玩；`notifyReady()` 不等 `getContext()`；15 公共字段与跨学科教材过滤；FIFO 队列；256 KiB UTF-8 与 `__proto__` 防护；媒体隐藏暂停/回前台不误播/`requestClose` 保留/`onBeforeClose` 同步停播归零；
  - （已就绪类型）按 `references/types/<type>/tracking.md` 逐条核查操作码触发时机、去重互斥边界与易错字段陷阱。
- **场景 2 · 实验没有埋点或埋点不全（两阶段安全补齐）**：
  1. **先出映射表确认**：通读实验源码状态机，先输出一份简洁的**《源码状态/交互位置 ↔ 埋点操作码映射表》**（标明适用项与因无对应功能而不适用的项），经开发者确认无误挂后再动代码；
  2. **引入通用参考桥接代码最小侵入挂接**：直接复制 `assets/experiment-bridge-ref.js`（入口最早处调 `ExperimentBridgeRef.init({ title, subject })`），接好 `ready()` / `error()` / `requestClose()` / `onBeforeClose()` / 媒体托管；已就绪类型再在真实业务状态变化点调用 `bridge.track(opCode, fields)`，**严禁伪造不存在的交互埋点**。

### Step 3：三栏式诚实汇报

每次完成验证、调整或补埋点后，必须按以下三栏如实汇报（**严禁把未实测项说成已通过**）：

1. **已验证 / 已修复项**：逐条列出核对通过或已落地修改的具体文件与条款（覆盖环境限制、类型 UI 规范、JSBridge 底座与业务埋点）。
2. **未适用项**：如实注明哪些条款或埋点不适用（如待定新类型暂不适用专属 UI/业务埋点、无音频实验不适用 H5 音频托管、无对应交互模块不上报对应操作码等）。
3. **未验证项（需实机与人工终审）**：明确列出静态审查与普通浏览器无法替代的项——学习机真机 Chromium 94 运行表现、`HYZhengYuan` 真机字体宽度与单行文案实测、真机触控手感，以及新版 APK 实装 `ExperimentHost v1.0` 后的真实端侧联调与声学静音验收。

---

## 三、新增其他实验类型的标准扩展步骤

以后新增任意新实验类型（如类型 2、类型 3 等），只需 **3 步、零改动底座**：
1. 复制 `references/types/_template/` 为 `references/types/<new-type-id>/`；
2. 在新目录内补齐 `index.md`（含按需子路由与红线清单）、`tracking.md`（该类型专属操作码与陷阱），按需放入该类型专属 `ui/*.md` 与 `assets/`；
3. 在本文件《1.2 实验类型注册表》中追加 1 行登记，将状态标为 **已就绪** 即可。

> **扩展隔离原则**：不要把任何新实验类型的专属 UI 规则、Token 或业务操作码写进 `references/base/` 或根 `assets/experiment-bridge-ref.js`，确保各实验类型彼此独立、增删互不影响。
