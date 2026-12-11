---
stepsCompleted: [1, 2, 3, 4, 5, 6, 7, 8]
lastStep: 8
status: 'complete'
completedAt: '2026-12-11'
inputDocuments:
  - /Users/iscling/workSpace/science-lab/_bmad-output/任务式实验工作流-PRD.md
  - /Users/iscling/workSpace/scienceResource/任务式实验_设计规范(2).md
workflowType: 'architecture'
project_name: '任务式实验工作流'
user_name: 'iscling'
date: '2026-12-11'
---

# Architecture Decision Document

_This document builds collaboratively through step-by-step discovery. Sections are appended as we work through each architectural decision together._

## 已确认的前置决策

| # | 决策 | 结论 | 影响 |
|---|---|---|---|
| D1 | 960 基准下任务板块宽度 | **固定 266px**，不随视口缩放；内容区 660×512、列间距 10、页边距 12（12+266+10+660+12=960）；视口变宽只扩内容区 | 依据 UI 最新规范（`/Users/iscling/Downloads/task-experiment-design`），**取代**原「25% 取大」规则。760 窄屏下内容区 460，面板仍 266，满足最小内容宽 |
| D2 | 字体 | **系统默认字体**，不随包 HYZhengyuan | 字体栈 `-apple-system, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif`；所有单行文案按系统字体度量校验 |

## Project Context Analysis

### Requirements Overview

**Functional Requirements（8 组）：**

| 组 | 内容 | 架构含义 |
|---|---|---|
| F1 声明 | 学段 + 学科 + 知识点 + 素材 | profile 路由；本期只开初/高中生物 |
| F2 结构 | AI 起草任务/步骤；≤3 必问项 | 结构决策器 + 模板库 |
| F3 内容包 | `content.json` 起草、校验 | schema + 结构校验器 |
| F4 模型 | 每实验的交互与判定 | `model.js` 契约 + 模式模板 |
| F5 构建 | 确定性出包 | 渲染器，零网络、零转译 |
| F6 验收 | 14 道门 | 3 类执行器：静态 / Playwright / 资源钩子 |
| F7 交付 | 包 + 报告 + 截图 + 独立复核 | 产物清单 + 结果锚点 |
| F8 运行时 | 导航/双栏/板块/安全区/Toast/拖拽/引导/重置/完成 | 锁定骨架 + 运行时状态机 |

**Non-Functional Requirements：**

- 内核：Chromium 53 / WebView 55；JS 解析上限 ES2016；CSS 限 53 可用特性。
- 离线：`file://` 直开，无网络、无模块加载、无 `fetch` 本地 JSON。
- 性能：HTML ≤300KB、首屏素材 ≤1.5MB、DOM ≤800、FCP ≤2s。
- 确定性：同一内容包重复构建，产物一致。
- 触控：44px 命中、无滚动/缩放/长按菜单。
- 可维护：单一真源、门禁可版本化、错误可读。

**Scale & Complexity：**

- Primary domain：本地 H5 运行时 + Node 构建/验收工具链
- Complexity level：中低（无后端、无鉴权、无存储、无多租户、无实时协作）
- Estimated architectural components：约 24 个，可合并为 6 个模块

### Technical Constraints & Dependencies

1. **面板宽度固定 266px**：已由 UI 最新规范收口，不再用 25% 缩放；视口变宽时只扩展右侧内容区，避免 760 窄屏下面板内容列不可读。
2. **无 Grid / flex gap / clamp**：双栏、间距、断点全部手写 flex + margin + 媒体查询。
3. **无 ResizeObserver**：展开/收起的逐帧重排必须用 `transition` + `rAF` 自算。
4. **系统默认字体**：字宽随设备变，单行文案必须运行时测量，不能按字数。
5. **`file://` 限制**：内容包必须在构建时内联，不能运行时读取 JSON。
6. **HTML5 DnD 触屏不派发**：API 放开，但点击兜底必须进验收。

### Cross-Cutting Concerns Identified

- **单一真源**：几何、token、行为、内容、判定各只有一个所有者。
- **确定性构建**：校验 → 注入 → 内联 → 输出，顺序固定，无时间戳。
- **可测试性**：模型必须暴露 `window.__TEST__` 钩子，否则拖拽门无法测边缘/未命中/中断。
- **时间可控**：Toast 3s、引导 5s、动画 300ms 需要可注入时钟，否则门禁只能靠 sleep。
- **版本化**：规范版本、schema 版本、门禁版本三者要能对应，否则旧资源无法复验。
- **失败可读**：错误必须写明"哪条规则、哪个字段、怎么改"，不是堆栈。

## 起手模板评估

**结论：不采用任何前端框架 starter。** 起手物是自维护的零依赖骨架目录，初始化 = 拷贝，不是 `npx create-*`。

| 候选 | 结论 | 理由 |
|---|---|---|
| Vite + Vanilla TS | 否决 | 默认输出 ES2020+ 与 module preload；`file://` 下动态 import 不可用；为跑测试引入完整构建链，与"源码即产物"的确定性目标冲突 |
| Vite + React/Vue | 否决 | 运行时体积、虚拟 DOM 对 800 DOM 上限无必要；框架默认写法（可选链、对象展开）最易触发 ES2016 解析门 |
| Web Components / Lit | 否决 | Lit 2+ 依赖 class fields/装饰器；Shadow DOM 切断全局 token 与系统字体继承；单页实验无收益 |
| Vue 2 CDN 全量版 | 否决 | 运行时编译器 100KB+，低端机首次编译卡顿；无路由需求 |
| **零依赖手写骨架 + Node 工具链** | **采纳** | 源码即产物；无转译 = 无语法逃逸；`file://` 直开；构建脚本只做"校验 → 内联 → 输出" |

**初始化：**

```bash
node tools/init.mjs <资源目录> --profile junior-biology
```

做三件事：拷贝 `template/` 骨架 → 写入 `content.json` 空骨架 → 生成 `verify_<id>.mjs` 占位。

**工具链（仅 devDependency，不进入产物）：**

| 包 | 版本（2026-12-11 查 npm registry） | 用途 |
|---|---|---|
| acorn | 8.19.0 | ES2016 语法解析门（M11） |
| playwright | 1.66.0 | 行为门 / 截图 / 布局测量（M2–M10） |
| Node | ≥18（开发机 23.11.0） | 构建与门禁脚本 |

**版本策略：**

- devDependency 锁 minor（`acorn@^8.19`、`playwright@1.66.x`），lockfile 入库。
- Playwright 用自带 Chromium 跑**确定性**门禁；Chromium 53 兼容性由**静态门 M11** 保证，不靠降级浏览器模拟。
- 升级 acorn 必须重跑 M11 全量用例，否则语法放过 = 线上整页白屏（判据 #41 原型事故）。

## Core Architectural Decisions

### Decision Priority Analysis

- **Critical（阻塞实现）**：AD-01 ~ AD-06
- **Important（显著影响结构）**：AD-07 ~ AD-12
- **Deferred（P2 再定）**：AD-13、AD-14 的阈值调优

### Data Architecture

| # | 决策 | 结论 | 理由 | 影响 |
|---|---|---|---|---|
| AD-01 | 数据源 | 构建时内联 `content.json`，运行时暴露 `window.__CONTENT__`；内联时把 `<` 替换为 Unicode 转义形式（反斜杠 + `u003c`） | `file://` 下 `fetch` 本地 JSON 被 CORS 拦截；不转义则题干出现 `</script>` 会截断脚本 | 构建脚本、骨架启动 |
| AD-02 | 数据校验 | 构建期 JSON Schema 1.0 + 语义校验；运行期仅在 dev 模式断言 | 失败必须挡在出包前；运行期重复校验只增加低端机开销 | M1 门、`tools/validate.mjs` |
| AD-03 | 数据迁移 | `schemaVersion` 主版本不一致即**拒绝构建**，不自动迁移 | 教材资源是一次性产物，自动迁移会掩盖教研侧结构错误 | M1 门、版本策略 |

无数据库、无缓存、无多租户。

### Authentication & Security

**N/A**——纯本地静态资源，无登录、无接口、无用户数据。

唯一安全边界是**内容注入转义**：`content.json` 的文本一律走 `textContent`，禁止 `innerHTML` 拼接（M1 静态门拦截）。

### API & Communication Patterns

| # | 决策 | 结论 | 理由 |
|---|---|---|---|
| AD-04 | 对外通信 | **无网络通信、无宿主桥**；页面内用单一事件总线 + 显式状态机 | 与探究学的本质差异：不接端上，不需要 `TanjiuBridge` 协议 |
| AD-05 | 模型契约 | `window.ExperimentModel = { mount, enterStep, reset, destroy }`，能力全在 `ctx` 上 | 模型只能通过 `ctx` 拿容器、发 Toast、报完成；不得访问骨架内部节点，否则门禁无法隔离 |
| AD-06 | 错误模型 | 四类：`CONTENT` / `LAYOUT` / `RUNTIME` / `ENV`，每类带 `ruleId` + 字段路径 + 修复建议 | 教研老师看不懂堆栈，错误信息必须能直接改内容包 |

### Frontend Architecture

| # | 决策 | 结论 | 理由 |
|---|---|---|---|
| AD-07 | 布局模型 | **流式布局，960 仅为设计基准，不用 `transform: scale` 画布** | 规范 §9 给了 900–959 / 760–899 断点，说明要流式；固定画布缩放会让系统字体在小屏发糊，且与"最小内容宽 760"冲突 |
| AD-08 | 面板宽度 | `width:266px`（固定，取消 `min-width` / `max-width`）；收起时 32px 轨道 | 来自 960×600 UI 规范（`--task-panel-width` / `--task-panel-rail`），**supersede 原 25% 取大规则**。266 下内容宽 242，15px 任务名不折行 |
| AD-09 | 状态管理 | **单一状态机 + 区域级重渲染**（nav / taskPanel / stage / toast 各自 `render(state)`） | 不做虚拟 DOM diff；实验页 DOM ≤800，区域级重渲染足够且可预测 |
| AD-10 | 样式架构 | 三层 CSS：`tokens.css`（自定义属性）→ `base.css`（reset + 骨架）→ `components.css`；`tx-` 前缀 + BEM | 禁用 Grid/gap/clamp 后，间距必须全部来自 token，否则断点处出现魔法数 |
| AD-11 | 时间与动效 | **可注入时钟**：`ctx.now()` / `ctx.after(ms)`；生产用 `performance.now` + `setTimeout`，门禁用假时钟 | 否则 Toast 3s、引导 5s 的门禁只能靠 `sleep`，既慢又不稳 |
| AD-12 | 测试钩子 | 仅 dev/门禁模式挂 `window.__TEST__`，生产构建**静态移除** | 测试钩子是拖拽门唯一能测"未命中/中断/失焦"的入口，但不能进交付物 |

### Infrastructure & Deployment

| # | 决策 | 结论 | 理由 |
|---|---|---|---|
| AD-13 | 构建与部署 | `node tools/build.mjs` 单命令：校验 → 内联 → 输出 `dist/`；**产物目录即交付物**，不打包、不压缩 | 确定性优先；压缩会改字节，与素材零改动红线冲突 |
| AD-14 | 性能测量 | 预算写进门禁：HTML ≤300KB、首屏素材 ≤1.5MB、DOM ≤800、FCP ≤2s（Playwright + `performance.timing`） | 预算不进门禁 = 没有预算 |

### Decision Impact Analysis

**实现顺序（存在硬依赖）：**

1. `tokens.css` + `base.css`（AD-10）——所有断点与间距的唯一来源
2. 状态机 + 四区渲染（AD-09）——骨架能跑空内容
3. `content.json` schema + 校验器（AD-01/02）——内容能进得来
4. 模型契约 + `ctx`（AD-05/11）——实验能交互
5. 门禁执行器（AD-06/12/14）——能证明前四步对
6. Profile 路由 + 构建脚本（AD-13）——能出包

**交叉依赖：**

- AD-07 流式布局 ⇒ 断点处所有几何必须用 token，否则 AD-10 失效。
- AD-11 可注入时钟 ⇒ AD-09 状态机不得直接调 `setTimeout`，必须走 `ctx`。
- AD-12 测试钩子 ⇒ AD-05 模型 API 必须暴露 `setTargets` / `guide`，否则 M6/M7 门无法驱动。
- AD-03 拒绝迁移 ⇒ 内容包版本必须在 `meta.schemaVersion` 显式声明，M1 门校验。

**明确不做的（防范围蔓延）：**

- 不做 SSR、PWA / Service Worker、多语言、数据上报、宿主通信。
- 不做可视化编辑器——教研老师改的是 JSON。

## Implementation Patterns & Consistency Rules

**已识别 18 处 AI 协作冲突点**（命名 4 / 结构 3 / 格式 4 / 通信 4 / 过程 3）。规则目的：两个 agent 各写一半，拼起来不用改。

### Naming Patterns

**文件与目录（kebab-case，禁中文名）**

```
bio-osmosis-01/
├── index.html
├── content.json
├── model.js
├── assets/
│   ├── bg-lab@2x.png
│   └── icon-dropper.svg
└── verify_bio-osmosis-01.mjs
```

- 资源文件：`{类型}-{语义}@{倍率}.{ext}`；类型限 `bg` / `img` / `icon` / `audio` / `video`。
- **禁中文文件名**：`file://` 下不同内核 URL 编码行为不一致，实机 404 且难排查。
- 资源 id 与文件名解耦：`content.json` 直接写 `"image": "assets/bg-lab@2x.png"`，不建 id 映射表。

**CSS 命名**

| 类型 | 规则 | 示例 |
|---|---|---|
| 组件 | `tx-` + BEM | `tx-task-panel__step` |
| 状态 | `is-` 前缀，只加在组件根或元素上 | `is-current` / `is-complete` / `is-collapsed` |
| 主题/模式 | `data-` 属性，不用 class | `[data-task-hierarchy="multi-step"]` |
| JS 钩子 | `data-tx-*`，**永不用 class 查询** | `data-tx-step-id="t1s2"` |

> 反模式：`document.querySelector('.is-current')` —— 样式一改就崩。查询只认 `data-tx-*`。

**JS 命名**

- 全局仅四个：`window.TX`（骨架）、`window.ExperimentModel`（模型）、`window.__CONTENT__`（内容）、`window.__TEST__`（门禁，生产移除）。
- 模块用 IIFE 挂载：`(function (TX) { ... })(window.TX);`——不用 ESM（`file://` 下 `type="module"` 受 CORS 限制）。
- 变量 `camelCase`；常量 `UPPER_SNAKE`；布尔量以 `is` / `has` / `can` 开头。

### Structure Patterns

| 关注点 | 规则 |
|---|---|
| 骨架代码 | `template/` 下，**只读**；改骨架必须走版本升级，不能在资源目录里改 |
| 模型代码 | 每资源一个 `model.js`，只实现 `ExperimentModel` 四个方法，不碰骨架内部 |
| 共享逻辑 | 进 `template/` 的 `TX.*`，**不进**单个资源；出现第二次复制即上收 |
| 门禁脚本 | `tools/gates/` 下按门编号一文件：`m01-structure.mjs` … `h01-human.md` |
| 测试 | 每资源根目录 `verify_<id>.mjs`；工具自测放 `tools/__tests__/` |

### Format Patterns

**`content.json`**

- 字段一律 `camelCase`；布尔 `true/false`；缺省用 `null` 不用空字符串。
- id 规则：`^[a-z][a-z0-9-]*$`；`step.id` 在**全资源内唯一**（跨任务也不许重名），否则状态表键冲突。
- 版本：`meta.schemaVersion` 必填，格式 `major.minor`。

**统一错误对象**

```js
{ code: 'CONTENT_MISSING_FIELD', ruleId: 'M1.3', field: 'tasks[0].steps[1].name', message: '步骤缺少名称', fix: '补 name 字段，≤10 字' }
```

四类 `code` 前缀：`CONTENT_` / `LAYOUT_` / `RUNTIME_` / `ENV_`。

**Toast 数据结构**

```js
{ id: 1, text: '再靠近一点', level: 'error' }  // level: info | success | error | warn
```

单条、不排队；新 Toast 直接替换并**重置 3s**。

### Communication Patterns

**事件名（`tx:` + 冒号分段 + 小写连字符）**

```
tx:step:enter  tx:step:leave  tx:task:complete
tx:toast       tx:complete    tx:reset
```

载荷一律是**普通对象**，不传 DOM 节点、不传闭包——门禁要能 `JSON.stringify` 记录。

**状态更新**

- 唯一写入口：`TX.setState(patch)`；浅合并；禁止 `state.xxx =` 直接赋值。
- 每次 `setState` 后触发四区 `render`，**区域自判**是否需要更新（比较 slice 引用），不做全量重绘。
- 状态机阶段：`idle → entering → active → completed → reset`；非法迁移抛 `RUNTIME_INVALID_TRANSITION`。

**模型 ↔ 骨架边界**

- 模型只能通过 `ctx` 与外界交互；`ctx.root` 是模型自己的容器，**不得**向上 `parentElement` 爬。
- 骨架不得查询模型内部节点；需要测量时由模型回调 `ctx.setTargets(list)` 上报（**统一命名，禁止 `reportTargets`**）。

### Process Patterns

**初始化顺序（固定）**

```
解析 __CONTENT__ → 校验 schemaVersion → 构建 state → 挂载四区 → mount 模型 → 进入首个 step
```

任一步失败：`ENV` / `CONTENT` 错误 → 渲染错误页（可读文案 + 字段路径），**不留白屏**。

**错误处理**

- 同步抛错只允许在启动期；交互期一律 `try/catch` 后转 Toast，**不吞**：`TX.log('error', code, data)` 记一条。
- 生产环境 `TX.log` 静默；门禁环境写 `window.__TEST__.logs`。
- 禁止 `alert` / `confirm`——重置确认用页面内模态。

**加载态**

本项目**无异步加载**（素材同步、内容内联）。因此禁止出现 loading 骨架/转圈；素材未就绪即视为 `ENV` 错误。

**销毁**

`destroy()` 必须解绑：事件监听、`rAF`、定时器、拖拽捕获。M10 门会在切换步骤后检查监听器数量不增长。

### Enforcement Guidelines

**所有 agent 必须：**

1. 新增全局变量前先问：能不能挂在 `TX` 上。
2. 查询 DOM 只用 `data-tx-*`。
3. 新增间距/颜色/字号只用 token，禁止字面量（M2 门 grep 拦截白名单外的 `px` 字面量）。
4. 改 `template/` 必须同时升 `templateVersion` 并跑全量门禁。

**校验方式：** M1 静态门（命名、全局、`innerHTML`、中文文件名、token 字面量）+ code review 清单。

**Good：**

```js
var panel = root.querySelector('[data-tx-task-panel]');
TX.setState({ currentStepIndex: next });
ctx.toast('取一片洋葱表皮', 'info');
```

**Anti-Patterns：**

```js
document.querySelector('.task-panel .active').style.marginTop = '16px'; // class 查询 + 魔法数
window.currentStep = 2;                                                  // 全局污染
root.innerHTML = '<span>' + step.name + '</span>';                        // 注入风险
setTimeout(function () { ctx.toast('...'); }, 3000);                      // 绕过注入时钟
```

## Project Structure & Boundaries

### Complete Project Directory Structure

```text
science-lab/
├── package.json                     # 仅 devDependencies：acorn、playwright；测试用 node --test（零新增依赖）
├── package-lock.json
├── .gitignore                       # dist/、node_modules/、*.log
├── README.md                        # 老师怎么用（非开发文档）
│
├── docs/                            # 三份规范的仓库内副本（唯一被门禁读取的版本）
│   ├── 设计规范.md
│   ├── 交互规范.md
│   └── 教学规范.md                   # 待提供，缺省时 M 门降级为 WARN
│
├── template/                        # 锁定骨架（只读，改动须升版本 + 全量门禁）
│   ├── template.json                # { templateVersion, compatibleSchema: "1.x" }
│   ├── index.html                   # 四区 DOM 结构 + 资源占位
│   ├── styles/
│   │   ├── tokens.css               # 颜色/字号/间距/圆角/时长 唯一来源
│   │   ├── base.css                 # reset + 骨架 + 断点
│   │   └── components.css           # 任务板块/步骤/Toast/引导/弹窗
│   └── runtime/
│       ├── tx-core.js               # window.TX：注册、setState、日志
│       ├── tx-state.js              # 状态机与阶段迁移
│       ├── tx-dom.js                # 安全构建（textContent，禁 innerHTML）
│       ├── tx-layout.js             # 断点、安全区、居中与遮挡测量
│       ├── tx-task-panel.js         # 任务板块渲染 + 折叠
│       ├── tx-toast.js              # 单条 Toast + 3s 重置
│       ├── tx-guide.js              # 小手引导
│       ├── tx-drag.js               # 拖拽封装（pointer + touch 双通道）
│       ├── tx-completion.js         # 完成总结模态 + 焦点陷阱
│       └── tx-test-hooks.js         # 仅 dev/门禁注入，生产静态移除
│
├── profiles/                        # 学科规范路由（声明 → 规则集）
│   ├── junior-biology/
│   │   ├── profile.json             # 学段、学科、默认 config、术语表
│   │   └── norms.md                 # 教学规范摘要（供 agent 读取）
│   └── senior-biology/
│       ├── profile.json
│       └── norms.md
│
├── resources/                       # 内容层：每个实验一个目录
│   └── bio-osmosis-01/
│       ├── content.json             # 内容包（唯一内容真源）
│       ├── model.js                 # 实验交互与判定
│       ├── assets/                  # 素材原字节，禁改
│       └── verify_bio-osmosis-01.mjs # 行为断言（交付物，不进 bundle）
│
├── tools/
│   ├── init.mjs                     # 拷贝骨架 → 新资源目录
│   ├── build.mjs                    # 校验 → 内联 → 输出 dist/
│   ├── validate.mjs                 # schema + 语义校验（构建前置）
│   ├── lib/
│   │   ├── harness.mjs             # Playwright 启动、file:// 打开、截图
│   │   ├── clock.mjs                # 假时钟注入
│   │   ├── report.mjs               # 六种 RESULT 锚点与 JSON 报告
│   │   └── schema.json              # content.json 的 JSON Schema 1.0
│   └── gates/
│       ├── run-all.mjs              # 顺序执行 14 门，汇总
│       ├── m01-structure.mjs
│       ├── m02-layout.mjs
│       ├── m03-safety.mjs
│       ├── m04-toast.mjs
│       ├── m05-center.mjs
│       ├── m06-drag.mjs
│       ├── m07-guide.mjs
│       ├── m08-reset.mjs
│       ├── m09-completion.mjs
│       ├── m10-state.mjs
│       ├── m11a-syntax.mjs         # acorn ES2016 解析
│       ├── m11b-runtime-api.mjs    # ES2017+ 运行时 API 黑名单
│       ├── m12-perf.mjs
│       ├── m13-assets.mjs
│       └── h01-human.md
│
├── reports/                         # 门禁输出（git 忽略内容，保留 .gitkeep）
│   └── <resourceId>/
│       ├── result.json
│       └── shots/
│
└── dist/                            # 构建产物 = 交付物（git 忽略）
    └── bio-osmosis-01/
        ├── index.html               # 单文件：骨架 + 内容 + 模型内联
        └── assets/
```

### Architectural Boundaries

**API 边界**

- 对外：**无**。无 HTTP、无宿主桥、无 WebSocket。
- 对内：4 个全局符号是唯一契约面——`TX`（骨架）、`ExperimentModel`（模型）、`__CONTENT__`（数据）、`__TEST__`（门禁）。跨边界只能走这 4 个。

**组件边界（四区渲染）**

| 区域 | 所有者 | 可读状态 | 可写 |
|---|---|---|---|
| `[data-tx-nav]` | `tx-core` | 当前任务/步骤 | 否 |
| `[data-tx-task-panel]` | `tx-task-panel` | tasks、currentStep | 折叠态 |
| `[data-tx-stage]` | 模型（`model.js`） | 仅 `ctx` | 容器内自由 |
| `[data-tx-toast]` | `tx-toast` | 当前 toast | 否 |

模型**不得**跨出 `[data-tx-stage]`；骨架**不得**查询 stage 内部节点（测量需求走 `ctx.reportTargets()`）。

**服务边界（构建流水线）**

```
init.mjs → resources/ → validate.mjs → build.mjs → dist/ → gates/run-all.mjs
                ↑                          ↑
            profiles/                  docs/（规则来源）
```

每段只依赖上一段的**文件产物**，不共享内存状态——任一段可单独重跑。

**数据边界**

- `content.json` 是唯一内容真源；`dist/index.html` 里的 `__CONTENT__` 是**派生物**，禁止手改。
- `assets/` 原字节只读，M13 用 SHA-256 对照。
- `dist/` 不回流到 `resources/`。

### Requirements to Structure Mapping

| 需求组 | 落点 |
|---|---|
| F1 声明 | `profiles/*/profile.json` + `tools/init.mjs` |
| F2 结构 | `tools/lib/schema.json`（tasks/steps 约束）+ `profiles/*/norms.md` |
| F3 内容包 | `resources/<id>/content.json` + `tools/validate.mjs` |
| F4 模型 | `resources/<id>/model.js` + `template/runtime/tx-*.js` |
| F5 构建 | `tools/build.mjs` |
| F6 验收 | `tools/gates/m01…m13` + `h01-human.md` + `resources/<id>/verify_*.mjs` |
| F7 交付 | `dist/<id>/` + `reports/<id>/` |
| F8 运行时 | `template/runtime/*` + `template/styles/*` |

**跨切关注点：**

- token → `template/styles/tokens.css`（唯一）
- 安全区/遮挡 → `tx-layout.js`（测量）+ M3 门（断言）
- 时间 → `tools/lib/clock.mjs`（门禁）↔ `tx-core.js`（生产）
- 版本 → `template/template.json` + `content.json#meta.schemaVersion` + 门禁版本号三者对齐

### Integration Points

**内部通信**

```
__CONTENT__ ──parse──▶ TX.setState ──slice diff──▶ 四区 render
                            ▲                        │
                            │                        ▼
                     model.js ◀── ctx 回调 ───── 用户交互
                            │
                            └── ctx.complete() ──▶ tx-completion
```

单向数据流；模型只上抛事件，骨架只下发状态。

**外部集成：无。** 唯一接触面是学习机 WebView 的 `file://` 加载——因此 `dist/` 必须自包含（无外链、无 CDN、无网络字体）。

**数据流**

```
content.json (源) → validate → build 内联 → index.html (__CONTENT__)
                                                    ↓
                                            TX 状态机 → DOM
```

### File Organization Patterns

**配置**：根 `package.json` 只放脚本与 devDeps；无 `.env`、无多环境配置——本项目只有一个运行环境（离线 WebView）。

**源码**：`template/` 是"库"，`resources/` 是"应用"。**禁止**在 `resources/` 内复制 `template/` 的逻辑；需要新能力就升 `templateVersion`。

**测试**：门禁 = `tools/gates/`（通用规则）；资源断言 = `resources/<id>/verify_*.mjs`（本资源行为）。前者由框架维护者改，后者由制作方写。

**素材**：`resources/<id>/assets/` 平铺，不建子目录（减少路径复杂度）；构建时原样拷贝到 `dist/<id>/assets/`。

### Development Workflow Integration

| 阶段 | 命令 | 产物 |
|---|---|---|
| 新建 | `node tools/init.mjs bio-xxx --profile junior-biology` | `resources/bio-xxx/` |
| 编辑 | 改 `content.json` + `model.js` + 放素材 | — |
| 自检 | `node tools/validate.mjs bio-xxx` | 字段级错误 |
| 构建 | `node tools/build.mjs bio-xxx` | `dist/bio-xxx/` |
| 验收 | `node tools/gates/run-all.mjs bio-xxx` | `reports/bio-xxx/result.json` |
| 交付 | 拷贝 `dist/bio-xxx/` 到学习机 | — |

无 dev server——用 `file://` 直开 `dist/index.html`，与实机一致。

## Architecture Validation Results

### Coherence Validation ✅

**Decision Compatibility**

零框架 + IIFE 挂载 + `file://` 自包含，三者互相支撑；ES2016 解析门、CSS 53 禁用清单、无 `ResizeObserver` 与流式布局决策兼容（改用 `transition` + `rAF` 自算）。无版本冲突——运行时零依赖，devDependency 仅 acorn 8.19 / playwright 1.66。

**Pattern Consistency**

`data-tx-*` 查询约定、四区渲染、单向数据流、`ctx` 边界四条规则互相闭合：模型不可跨出 stage，骨架不可查询 stage 内部，测量走 `ctx.setTargets`。

**Structure Alignment**

`template/`（库）与 `resources/`（应用）的二分，使"五条实现顺序"可在目录上直接读出来；14 门与 `tools/gates/` 一文件一门一一对应。

### Requirements Coverage Validation ✅

| 需求组 | 架构支撑 | 状态 |
|---|---|---|
| F1 声明 | `profiles/*/profile.json` + `init.mjs` | 覆盖 |
| F2 结构 | `schema.json`（tasks/steps 约束）+ `norms.md` | 覆盖 |
| F3 内容包 | `content.json` + `validate.mjs` | 覆盖 |
| F4 模型 | `ExperimentModel` 四方法 + `ctx` | 覆盖 |
| F5 构建 | `build.mjs`（校验 → 转义内联 → 输出） | 覆盖 |
| F6 验收 | M1–M13 + H1 | 覆盖 |
| F7 交付 | `dist/<id>/` + `reports/<id>/result.json` | 覆盖 |
| F8 运行时 | `template/runtime/*` + `styles/*` | 覆盖 |

**NFR 覆盖**

- 内核：M11a（ES2016 解析）+ M11b（ES2017+ 运行时 API 黑名单）+ CSS 特性清单。
- 离线：构建期内联，`dist/` 自包含，无外链/CDN/网络字体。
- 性能：M12 四条预算（HTML ≤300KB、首屏素材 ≤1.5MB、DOM ≤800、FCP ≤2s）。
- 确定性：构建无时间戳、无并发写、无网络。
- 触控：M6 指针路径 + 点击兜底自动化；真实触屏归 H1 并标注 `UNVERIFIED`。
- 可维护：单一真源 + 版本三元组（template / schema / gate）。

### Implementation Readiness Validation ✅

**Decision Completeness**：14 条 ADR 均含结论、理由、影响面；版本经 npm registry 核实（2026-12-11）。

**Structure Completeness**：目录树到文件级；每个文件有单一职责；集成点以数据流图明确。

**Pattern Completeness**：18 处冲突点全部给出规则 + 正反例；命名、结构、格式、通信、过程五类均有强制项。

### Gap Analysis Results

**已收口的 5 个阻塞项：**

| # | 问题 | 处置 |
|---|---|---|
| C1 | 960 下 25%（232px）与 `min-width:280px` 矛盾 | 已由 UI 最新规范收口：960 面板固定 266px，不再使用 25% 取大规则；D1/AD-08 已同步 |
| C2 | `setTargets` 与 `reportTargets` 双命名 | 统一为 `ctx.setTargets(list)`，`reportTargets` 禁用 |
| C3 | 内联内容含 `</script>` 会截断 | 构建时把 `<` 替换为 Unicode 转义形式（反斜杠 + `u003c`）；M11 增加断言 |
| C4 | ES2016 解析挡不住 ES2017+ 运行时 API | M11 拆为 `m11a-syntax`（acorn）+ `m11b-runtime-api`（AST 黑名单），两段都过才 PASS |
| C5 | 测试运行器未指定 | 用内置 `node --test`，零新增依赖 |

**重要项（不阻塞，已定处置）：**

| # | 问题 | 处置 |
|---|---|---|
| I1 | 教学规范未提供 | 门禁输出 `PENDING_REVIEW`，**不得报 PASS**；H1 必须签字 |
| I2 | 面板折叠后宽度 | 保留 32px 控制轨道，右侧内容区随宽度过渡（320ms）自动扩展；实验对象视觉大小保持不变、连续重新居中，禁止动画结束瞬间跳位 |
| I3 | 字体度量门置信度 | M2 只判"明显溢出"；临界溢出进 H1 实机项，报告写明局限 |
| I4 | 触屏拖拽无法自动验证 | M6 只验指针路径 + 点击兜底；触屏手感归 H1 并标 `UNVERIFIED` |

**次要项：**

- `reports/<id>/result.json` 强制入库（评审证据），`dist/` 保持忽略。
- `build.mjs` 读取 `profile.json` 校验 `meta.stage/subject` 与目录一致，防资源错配。

### Architecture Completeness Checklist

**✅ Requirements Analysis**

- [x] Project context thoroughly analyzed
- [x] Scale and complexity assessed
- [x] Technical constraints identified
- [x] Cross-cutting concerns mapped

**✅ Architectural Decisions**

- [x] Critical decisions documented with versions
- [x] Technology stack fully specified
- [x] Integration patterns defined
- [x] Performance considerations addressed

**✅ Implementation Patterns**

- [x] Naming conventions established
- [x] Structure patterns defined
- [x] Communication patterns specified
- [x] Process patterns documented

**✅ Project Structure**

- [x] Complete directory structure defined
- [x] Component boundaries established
- [x] Integration points mapped
- [x] Requirements to structure mapping complete

### Architecture Readiness Assessment

**Overall Status:** READY FOR IMPLEMENTATION

**Confidence Level:** 高（技术栈极简、无外部依赖、门禁可执行）；中（教学规范缺席，教学维度仅人工兜底）

**Key Strengths:**

- 运行时零依赖，`file://` 直开即交付，无需构建产物之外的任何东西。
- 门禁与规范条款一一对应，失败信息可直接指导改内容包。
- 单一真源 + 版本三元组，旧资源可复验。

**Areas for Future Enhancement:**

- 教学规范到位后，把 `PENDING_REVIEW` 升为可机检项。
- 真实学习机上补一条字体度量基线（当前只能判明显溢出）。
- 资源量上来后，考虑把 14 门并行化（当前串行足够）。

### Implementation Handoff

**AI Agent Guidelines:**

- 严格按 14 条 ADR 实现，不得自行替换技术选型。
- 所有 DOM 查询只用 `data-tx-*`；所有间距/颜色/字号只用 token。
- 实现顺序：tokens → 状态机 → schema → 模型契约 → 门禁 → 构建。
- 任何架构疑问以本文档为准；发现文档与规范冲突，先停下报告，不自行裁决。

**First Implementation Priority:**

先用 `template/` 跑通一个"空内容"资源，确认 M1（缺 tasks 报错）与 M11a/M11b（语法门）能正确 FAIL/PASS——门禁先可信，再写业务。
