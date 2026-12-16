---
stepsCompleted: ['step-01-init', 'step-02-discovery', 'step-02b-vision', 'step-02c-executive-summary', 'step-03-success', 'step-04-journeys', 'step-05-domain', 'step-06-innovation']
classification:
  projectType: developer_tool
  domain: edtech
  complexity: medium
  projectContext: brownfield
inputDocuments:
  - "_bmad-output/planning-artifacts/product-brief-science-lab-vendor-skill.md"
  - "_bmad-output/planning-artifacts/product-brief-science-lab-vendor-skill-distillate.md"
  - "specs/task-experiment-design/SKILL.md"
  - "specs/task-experiment-design/references/layout-and-safe-area.md"
  - "specs/task-experiment-design/references/task-panel-and-content.md"
  - "specs/task-experiment-design/references/controls-and-toast.md"
  - "specs/task-experiment-design/references/reset-and-summary.md"
  - "specs/task-experiment-design/references/multi-step-mode.md"
  - "specs/task-experiment-design/references/drag-and-guidance.md"
  - "specs/task-experiment-design/assets/tokens.css"
  - "specs/spec-overrides.md"
  - "specs/jsbridge/小学科学与生物实验-JSBridge协议设计稿.md"
  - "specs/jsbridge/ExperimentHost.v1.d.ts"
  - "specs/jsbridge/ExperimentHost.v1.schema.json"
  - "specs/jsbridge/媒体验收场景.json"
documentCounts:
  briefs: 2
  research: 0
  brainstorming: 0
  projectDocs: 13
  projectContext: 0
workflowType: 'prd'
---

# Product Requirements Document - science-lab-vendor-skill

**Author:** BMad
**Date:** 2026-12-16

## Executive Summary

**`science-lab-vendor-skill`** 是面向学习机科学互动实验外部供应商交付的**技术栈无关合规验证、定向整改与埋点注入标准包（AI Agent Skill + 零依赖参考代码 + 纯 Node 验证工具）**。

随着科学实验研发模式切换为“外包商独立制作、我方把控体验与工程准入”，原有绑定内部 `template/` 锁定壳与 `content.json` 的自研生产工作流已不再适用；若仅靠静态文档交底，外包团队将持续遭遇三重高成本断层：UI 规范原件与工程裁决（`C1–C14`）漂移及门禁隐性红线、埋点缺乏本地脱敏字典且充斥历史命名陷阱（叠加学习机 APK 尚未实装 `ExperimentHost v1.0` 无法真机联调）、以及 Chromium 94 低内核 WebView 离线白屏风险。

本产品将 UI/交互规范、学习机 WebView 环境限制与 `ExperimentHost v1.0` 埋点体系整合为**对外唯一权威真相源（SSOT）**与可执行交付契约，服务于**外包前端开发/AI Coding 助手、外包测试交付 PM 及我方前端/QA/数据/客户端验收团队**。架构采用**「厚通用底座层 + 薄可插拔实验类型层 + 零重依赖两件套验证工具」**——首期（MVP）完整覆盖任务式互动实验（Type 1），同时为另外两类尚未出规范的新实验（Type 2 / Type 3）预留标准插槽与防误套拦截机制，使外包商在不放弃自有技术栈与零重环境负担的前提下，完成开工防呆、合规自检、缺陷修复与无埋点实验的标准化埋点补齐。

### What Makes This Special

1. **可执行交付契约，而非被动阅读手册**：既做三重合规验证，又能通过“两阶段人机协同（先扫源码出状态机↔埋点映射表确认，再最小侵入挂接）”配合两层解耦的零依赖参考适配器，为无埋点实验安全补齐 15 公共字段、FIFO 队列、媒体托管与 14 项业务埋点。
2. **极简“无聊技术”实现零重依赖与零 Mock 残留**：坚决不引入本地 Playwright 浏览器重依赖；纯 Node 静态扫描 CLI 按 **Error 阻断 / Warning 提示** 分级化解第三方压缩库误报，**本地内存注入 Mock 代理（L2+L3 合一）** 既在无真机 APK 阶段实现协议自动烟雾检测与全流程埋点录制审计，又在关闭服务后保证外包产物零源码污染、零 Mock 残留。
3. **双模态兼容与三栏诚实凭证**：通过 `SKILL.md` 渐进式披露放大 Claude Code / Cursor / Codex 等 AI 工具的合规改造效率，同时完整保留无 AI 环境的纯 CLI + 文档降级路径；强制输出带语义化版本号、产物 SHA-256 哈希与时间戳的**「已验证 / 需人工复核 / 未通过」**三栏验收凭证，抗 AI 幻觉并打通外包提测与我方真机 QA 终审。
4. **单源脱敏发布与三类型无侵入演进**：由本仓库脚本化校验版本与清零内网 URL 产出外发包，消除二次漂移；底层通用适配器与任务式埋点层物理隔离，未来接入另外两类实验规范时底座代码零修改。

## Project Classification

- **Project Type（产品类型）**：`developer_tool`（AI Agent Skill 包 + 零依赖 UMD/IIFE 参考适配器 + 纯 Node.js CLI/本地代理验证工具）
- **Domain（业务领域）**：`edtech`（K-12 学习机科学互动实验供应链与端侧合规验收）
- **Complexity（复杂度）**：`medium`（涉及 Chromium 94 低内核离线兼容、未成年学生触控无障碍与数据隐私最小化、多外包异构技术栈适配、APK 滞后仿真及 3 类实验分层演进）
- **Project Context（项目背景）**：`brownfield`（基于现有 `science-lab-workflow` 内部规范与运行时/门禁资产去壳解耦、纠偏脱敏重构为独立外发标准件）

## Success Criteria

### User Success

- **外包前端开发者 / AI Coding 助手**：
  - 拿到 Skill 包后，无需安装 Playwright/Python 等重依赖，仅凭本机 Node.js（或直接由 Claude Code / Cursor / Codex 加载 `SKILL.md`）即可在 **5 分钟内**对已有实验构建包跑出首份 L1 静态合规报告。
  - 为一个已完成但**无埋点**的任务式实验补齐 `ExperimentHost v1.0` 接入与 14 项业务埋点时，通过“源码状态扫描 → 确认映射表 → 引入零依赖两层适配器 → 本地 Mock 代理走查”，单实验适配耗时较人工查阅文档对接压缩 **≥ 50%**（目标 ≤ 0.5–1 人日，具体上限由 2 周试点校准）。
  - 关掉本地 Mock 代理后，实验源码与产物**零 Mock 残留、零框架侵入破坏**，消除“为了过检改坏原有实验或把调试代码打进生产包”的焦虑。
- **外包测试 / 交付 PM**：
  - 提测前一键拿到带 Skill 版本号、产物 SHA-256 哈希与时间戳的**「已验证 / 需人工复核 / 未通过」三栏报告**，未通过项精确到文件、规则码与整改指引，无需多轮群聊口头对口径。
- **我方内部前端 / QA / 数据验收方**：
  - 收到外包 ZIP 后直接核验附带三栏报告与同源 L1 扫描结果，把人力从“重复排查 Cr94 语法、字段拼写与 ZIP 套壳”彻底解放出来，真机 QA 聚焦三栏报告中明确列出的 `HYZhengYuan` 字体宽度、真机触控手感与声学静音终审。

### Business Success

- **2 周零惩罚试点期（1–2 家外包 / 3–5 个涵盖 DOM 框架与 Canvas 引擎的实验）**：
  - 完成外包历史返工轮次与补埋点耗时基线采集；验证有 AI（Claude Code / Cursor / Codex）与无 AI（纯 CLI + 本地代理）双路径均可零阻塞跑通；锁死多文件包分级体积预算（B2）。
- **正式推行 3 个月内（升级为外包提测强制准入凭证后）**：
  - 在工程兼容、UI 规范与埋点维度（剔除教研内容与美术主观审美打回），附带全绿三栏报告提交的外包实验**首次送审通过率 ≥ 90%**。
  - 单实验跨团队规范答疑与返工轮次较试点基线下降 **≥ 60%**。
- **6–12 个月多类型扩展**：
  - 当另外两类新实验的设计规范发布后，无需改动通用底座核心代码，单类扩展插件在 **1–2 人日内**完成接入并发布新版本 Skill，实现一套标准统管全部 3 类外包实验。

### Technical Success

- **L1 静态扫描精准度与零重依赖**：纯 Node.js 单包运行（零 Playwright/Chromium/Python 依赖），对多文件构建目录/ZIP 扫描耗时 **≤ 5 秒**；按 Error/Warning 分级后，对第三方压缩库（React/Vue/Phaser 等）的 **Error 误报率 < 5%**；对 Cr99+ CSS、ESM、外部 `http(s)://`、Mock/`ExperimentHost` 伪造残留、ZIP 套壳等高危项 **阻断命中率 100%**。
- **协议与埋点零阻断级违规**：经 L2+L3 本地内存注入代理验收并采用参考适配器接入的实验，在 15 公共字段组装、跨学科教材过滤、14 项业务埋点历史下划线命名一致性、128 条 FIFO 缓冲顺序、UTF-8 256KiB/`__proto__` 防护及结果页防误报 `FT64773414` 上达到 **0 阻断级违规**。
- **Cr94 真机抽检矩阵零高危语法白屏**：经 L1 扫描放行的外包实验，在我方真实学习机 Cr94 测试矩阵抽检中，因超前 JS/CSS 语法导致的白屏故障为 **0 起**。
- **单源脱敏与防漂移门禁**：对外发布包由本仓库确定性构建脚本生成，自动化断言 **0 条内网域名/飞书链接/内部路径泄露**，每版带唯一 SemVer 版本号。

### Measurable Outcomes

| 维度 | 指标 | 达标阈值 | 测量与采集方式 |
|---|---|---|---|
| 交付质量 | 外包首次送审通过率（工程/UI/埋点维度） | **≥ 90%** | 我方初筛门禁记录（分子：首次通过数；分母：附三栏报告送审总数） |
| 埋点准确度 | 协议与埋点阻断级违规率 | **0%** | 本地 Mock 审计 JSON + 我方抽检回放验证 |
| 接入效率 | 无埋点实验补齐埋点耗时 | 较基线压缩 **≥ 50%**（目标 ≤ 0.5–1 人日） | 2 周试点期采集对照数据 |
| 扫描体验 | L1 第三方压缩库 Error 误报率 | **< 5%** | 试点期 3–5 个异构技术栈真实产物实测 |
| 环境兼容 | Cr94 真机抽检高危语法白屏 | **0 起** | 学习机真机 Cr94 回归矩阵抽检 |
| 扩展效率 | 新增第 2 / 第 3 类实验接入耗时 | **1–2 人日 / 类** | 仅新增类型规范插件，通用底座 0 修改 |
| 脱敏合规 | 外发包内网地址/敏感标识残留 | **0 条** | 发布脚本自动化脱敏断言 |

## Product Scope

### MVP - Minimum Viable Product

1. **轻量化渐进式 Skill 主控与开工防呆**：`SKILL.md`（按实验类型与源码/产物状态按需路由，兼容 Claude Code / Cursor / Codex + 无 AI 降级说明）+ 1 页《第 0 天开工防呆清单》（Vite/Webpack/游戏引擎产出 Cr94 非 ESM 多文件包配置要点 + `tablet-guard.css`）。
2. **分层解耦权威规范（单源纠偏 + 脱敏）**：
   - **通用底座层（全部 3 类实验必检）**：Chromium 94 JS/CSS 允许/禁区清单、离线多文件平铺 ZIP 规范、平板 5 CSS + 3 JS 防误触守卫、禁软键盘与 8 枚 emoji 白名单、`≤ 1s` 响应 / `≤ 10s` 推演、`ExperimentHost v1.0` 协议 + 4 类错误边界决策树 + `MEDIA-01..08` 纪律。
   - **类型 1 任务式实验层（首发完整覆盖）**：融合 `C1–C14` 修正后的单源 UI/交互规范、修正版 `tokens.css`、官方原图 `guide-hand.png`（含 SHA-256 与 `(36,28)` 热点）、本地完整脱敏的 **15 公共字段 + 14 项业务埋点字典与命名陷阱清单**、纯白舞台与总结弹窗底线。
   - **类型 2 & 类型 3 扩展槽位**：识别到尚未出规范的新类型时，执行通用底座全检并显式停步拦截，严禁硬套任务式 UI 或伪造任务埋点。
3. **两层零依赖参考适配器（UMD/IIFE）**：底层 `experiment-bridge-adapter`（显式 `init(...)` 修复早到竞态，含 6 API + 15 字段 + FIFO + 256KiB/`__proto__` + 媒体托管）与上层可选 `task-experiment-tracker` 薄封装物理隔离，支撑“先确认映射表、再最小侵入注入”的两阶段补埋点流程。
4. **纯 Node 零重依赖两件套验证工具**：L1 静态扫描 CLI（Error/Warning 分级、支持目录与 ZIP、强拦 Mock 残留）+ L2/L3 合一本地预览 Mock 注入代理（内存注入零源码污染、自动 L2 协议烟雾 + 交互式 L3 14 埋点/媒体/退出录制审计）+ 带版本号与 SHA-256 哈希的三栏自检报告（Markdown + JSON）。
5. **单源脱敏发布脚手架**：从本仓库确定性构建外发 Skill 压缩包并强制执行内网 URL 清零检查；锁定 B1/B3 书面口径、将 B2 体积阈值设为可配置并在 2 周试点校准。

### Growth Features (Post-MVP)

- **Type 2 & Type 3 实验插件接入**：待另外两类实验设计规范与埋点表发布后，热插拔挂入 Skill 路由表与薄埋点封装，不改通用底座。
- **存量旧实验批量合规升级指引**：沉淀针对已有存量实验清理旧趣味 Bridge、补齐 `ExperimentHost v1.0` 与 Cr94 加固的迁移手册。
- **试点后锁定强制准入**：将 B2 分级体积上限写死进 `v1.0` 正式版，并把附带全绿三栏报告升级为外包提测必交物（DoD）。

### Vision (Future)

- **新 APK 双向对账回归**：待支持 `ExperimentHost v1.0` 的新版学习机 APK 上线，将本地 Mock 注入代理与真机 APK 逐项对账回归（含 MEDIA-02/03/05 真机声学验证）。
- **内容平台入库服务端 CI 闭环**：将 L1 静态扫描引擎与多视口自动截图拼图（Playwright 跑在服务端，外包端仍零重依赖）集成至我方上传平台，实现“外包本地绿灯 + 平台自动生成视觉评审拼图 = 零返工入库”。
- **跨学科复用**：将通用学习机 WebView + JSBridge 底座横向复制到物理、化学、数学等更多学习机外包互动课件生态。

## User Journeys

### Journey 1：外包前端 + AI 助手，把刚做完的无埋点 Vue 任务式实验一次改造成达标包（主要用户 · 核心正向流）

- **人物**：陈凯（合作外包团队前端开发，习惯用 Vue 3 + Vite + Cursor/Claude Code 快速出稿）。
- **开场（Opening Scene）**：陈凯刚按设计稿做出一版“光对鼠妇生活的影响”任务式实验，画面和交互都很顺，但完全没写埋点，也不知道学习机 WebView 最低内核是 Chromium 94。按以往经验，这种包提测后少不了被甲方在群里按 Cr94 白屏、埋点漏字段、ZIP 打包错反复打回三四轮。
- **推进（Rising Action）**：陈凯把 `science-lab-vendor-skill` 放进工作区，唤起 AI 加载 `SKILL.md`。AI 先识别出这是“任务式互动实验（Type 1）”，按需加载对应规范并对 `dist/` 跑了一遍纯 Node **L1 静态扫描 CLI**——3 秒内报出 2 条阻断 Error（Vite 默认产出了 `<script type="module">`、一处样式用了 `:has()`）和 1 条 Warning（第三方库里存在 `.with()` 调用）。AI 结合《第 0 天防呆清单》帮他改好构建配置产出 classic 相对路径脚本、替换掉 `:has()`，并核实那条 Warning 来自库内部工具方法。接着进入**两阶段补埋点**：AI 扫描 Vue 状态机自动产出《业务状态 ↔ 14 项埋点挂接映射表》（覆盖入场、子步骤、猜想、重做与报告弹窗选择），陈凯花 2 分钟逐条核对无误后拍板确认；AI 引入零依赖 `experiment-bridge-adapter` + `task-experiment-tracker` 完成最小侵入挂接，未破坏原有动画架构。
- **高潮（Climax）**：重新构建后，陈凯执行本地预览命令启动 **L2+L3 合一本地内存注入 Mock 代理**。浏览器一打开，页面顶部浮动审计条瞬间自动跑通 L2 协议底线（早/晚到宿主、`notifyReady` 不等待 `getContext`、5s 超时与 `apiVersion !== 1` 防护）；他顺手走完一遍实验，审计条实时点亮 `FT64773401–14` 全部绿灯，还特意在结果报告弹窗打开时点击代理的“模拟宿主关闭”，确认**未误报 `FT64773414`、未伪造 `FT64773413`**。关闭代理后再跑一次 L1 CLI，确认零 Mock 残留并生成带版本号和产物 SHA-256 的三栏报告。
- **结局（Resolution）**：不到半天，陈凯把零返工、零源码污染的多文件离线 ZIP 连同全绿三栏报告交给测试。
- **暴露出的核心能力需求**：渐进式 `SKILL.md` 路由、主流构建器 Cr94 适配指引、L1 Error/Warning 分级扫包与防 Mock 残留、两阶段埋点映射表人工确认机制、两层零依赖参考适配器、L2+L3 本地内存注入代理、三栏报告生成器。

### Journey 2：无 AI 工具的传统引擎外包，处理“类型 2 待定新实验”与误报恢复（主要用户 · 边缘/降级流）

- **人物**：林涛（游戏化互动工作室开发，在受限 Windows 机器上用 Canvas/游戏引擎开发，**不使用 AI Coding 工具**）。
- **开场（Opening Scene）**：林涛这批承接的是**尚未发布专属 UI 规范的第 2 类新实验**，而且他电脑没装 Playwright，也没有 Cursor/Claude Code。他最担心两件事：一是工具必须靠 AI 才能用，二是扫描器把游戏引擎压缩包扫出一百个莫名其妙的报错。
- **推进（Rising Action）**：林涛按包内《无 AI 纯 CLI 速查手册》打开命令行，用本机 Node 对交付 ZIP 执行 L1 静态扫描（指定通用模式）。CLI 明确输出拦截提示：“**类型 2 专属 UI 与业务埋点规范暂未发布，本次仅执行通用学习机底座校验，严禁硬套任务式左侧面板或伪造 `FT64773401–14`**”。扫描报出 1 条阻断 Error（ZIP 根目录多套了一层项目文件夹）和 3 条 Warning（引擎内部方法 `.union()`）。
- **高潮（Climax）**：林涛把 ZIP 改为根目录直接见 `index.html` 平铺打包，引入**纯通用底座适配器 `experiment-bridge-adapter`**（不加载任务层）接好 `notifyReady`、`notifyError`、`requestClose` 和背景音效的 `visibilitychange`/`onBeforeClose` 清理；启动本地预览代理，点击模拟“切后台”“取消退出”“真正关闭”，亲眼确认音效暂停、回前台不误播、关闭同步归零全部通过，并将 3 条引擎库 Warning 在三栏报告中标明已核查。
- **结局（Resolution）**：即便无 AI、用游戏引擎、做的是尚未出规范的新类型，林涛依然顺畅完成了学习机底座合规。
- **暴露出的核心能力需求**：无 AI 纯 CLI + 文档完整降级路径、类型 2/3 防误套拦截与通用底座独立验证模式、ZIP 平铺校验、Warning 分级降噪与人工备注机制、通用底层适配器独立可用性、代理内置媒体与退出模拟控制条。

### Journey 3：外包交付 PM 提测 → 我方真机 QA 终审（次要用户 · 验收交接流）

- **人物**：周敏（外包交付 PM）与沈佳（我方学习机真机 QA 工程师）。
- **开场（Opening Scene）**：过去周敏发来一个实验压缩包，沈佳得先花近两小时手工排查 Cr94 白屏、抓包核对 15 个公共字段下划线拼写和 ZIP 目录结构，真正只有真机才能测的 `HYZhengYuan` 字体宽度和触控手感反而总是被压缩到上线前夜。
- **推进（Rising Action）**：现在周敏提测前只核对三件事：三栏报告中**「未通过 = 0」**、报告中 Skill 版本号匹配我方当期要求版本、报告中的 **ZIP SHA-256 哈希**与待提交压缩包一致，随即把 ZIP + 三栏报告一起提交。
- **高潮（Climax）**：沈佳用我方同源 L1 CLI 3 秒复核 ZIP 哈希与静态绿灯无篡改，直接跳过全部基础机械排查，照着三栏报告的**「需人工复核」**清单把包推上学习机真机，15 分钟内聚焦终审真实字体断行、Toast 单行极限宽度、真机边缘触控手感和扬声器静音。
- **结局（Resolution）**：甲乙双方从“靠聊天记录反复扯皮”变为“凭证驱动、分工清晰的流水线验收”。
- **暴露出的核心能力需求**：带 SemVer 版本号 + 产物 SHA-256 + 时间戳的三栏凭证（Markdown + JSON）、我方初筛同源复核能力、清晰透明的「已验证 / 需人工复核 / 未通过」职责边界。

### Journey 4：我方维护者单源脱敏发版与接入第 2 类实验规范（运维/管理用户 · 演进流）

- **人物**：阿杰（我方前端架构与 Skill 仓库维护者）。
- **开场（Opening Scene）**：产品刚定稿了第 2 类实验的 UI 规范与新埋点表，客户端与数据组也分别书面签核了 B1 加载协议与 B2 分级体积阈值。过去靠手动复制粘贴文档发外包，既容易漏同步 `C1–C14` 修正，又曾险些把内网飞书链接发出去。
- **推进（Rising Action）**：阿杰在 `science-lab-workflow` 仓库中新增 Type 2 规范子目录与薄埋点封装，在 `SKILL.md` 路由表注册新类型，更新 L1 配置里的分级体积阈值——全程**未修改 `experiment-bridge-adapter` 通用内核一行代码**。
- **高潮（Climax）**：阿杰运行仓库内的**单源发布与脱敏脚本**：脚本自动从权威源装配外发 Skill 目录、升级 SemVer 版本号，并执行自动化脱敏断言——自动拦截并阻断任何残留的内网域名（如 `yf2ljykclb.xfchat.iflytek.com`）、内部 `template/` 路径或未清理的内部标识，全部通过后输出干净的可分发 Skill ZIP 及校验摘要。
- **结局（Resolution）**：1.5 人日内零失误发出 `v1.1.0`，各外包商按明确版本号升级，彻底消除二次漂移与内网泄露风险。
- **暴露出的核心能力需求**：单源确定性打包脚本、自动化脱敏门禁（黑名单域名/内网路径零残留检查）、实验类型插件化路由与薄层挂载点、可配置体积预算表、语义化版本管理。

### Journey 5：客户端 APK 团队与数据组基于契约沙盒并行对账（跨团队协作者 · 协议集成流）

- **人物**：周磊（学习机客户端 Android 工程师）与韩雪（数据埋点研发工程师）。
- **开场（Opening Scene）**：支持 `ExperimentHost v1.0` 的新版学习机 APK 还在排期开发，外包商却已经在做实验。三方最怕“外包先按理解写完，等新 APK 和数据表上线一联调全员大返工”。
- **推进（Rising Action）**：周磊直接将 Skill 包中的 `ExperimentHost.v1.d.ts`、`.schema.json`、脱敏版 `MEDIA-01..08` 用例及本地 Mock 代理里的 6 类协议边界情景（早/晚到、慢上下文、5s 超时、300ms `onBeforeClose`、跨学科教材过滤、`__proto__`/256KiB）作为原生桥实现对照基准；韩雪直接拿 Mock 代理导出的标准事件流 JSON 校验 15 公共字段与 `i_achieve_task_info` 格式。
- **高潮（Climax）**：新 APK 提测当天，三方用同一批通过本地代理验证的实验包在真机上逐项回归，迅速收口真机原生静音（`MEDIA-02/05`）与退出时机细节，外包侧 14 项业务埋点逻辑几乎零改动通过。
- **结局（Resolution）**：打破“等 APK → 改 H5 → 核数据”的漫长串行链路，实现三方同源并行收口。
- **暴露出的核心能力需求**：标准化机器可读契约（`.d.ts` / `.schema.json`）、Mock 代理全边界情景切换面板、结构化事件流与协议日志 JSON 导出能力。

### Journey Requirements Summary

上述 5 条旅程共同揭示出必须落地的 **7 大核心能力域**：

1. **渐进式 Skill 路由与双模态文档体系**：轻量化 `SKILL.md`（按类型+源码/产物路由）+ 第 0 天防呆清单 + 无 AI 纯 CLI 手册 + 类型 2/3 防误套拦截。
2. **两阶段 AI 补埋点人机协同工作流**：源码状态扫描 → 产出《状态机 ↔ 埋点挂接映射表》确认 → 最小侵入代码注入。
3. **两层物理隔离的零依赖参考适配器（UMD/IIFE）**：底层通用协议/媒体/15 字段内核（显式初始化修复早到竞态）+ 上层任务式 14 埋点薄封装。
4. **L1 纯 Node 零重依赖静态扫描 CLI**：支持构建目录与平铺 ZIP、Error/Warning 分级、Cr94 禁区与平板守卫检查、强拦 Mock/`ExperimentHost` 伪造残留、可配置 B2 体积预算。
5. **L2+L3 合一本地内存注入 Mock 代理**：纯 Node `http` 零侵入内存注入、自动 L2 协议烟雾检查、交互式 L3 14 埋点/FIFO/媒体/关闭边界审计与 6 类异常情景切换、JSON 导出。
6. **带版本戳与产物哈希的三栏验收凭证**：标准化 Markdown + JSON 输出，固化「已验证 / 需人工复核 / 未通过」，衔接外包提测与我方真机 QA。
7. **内部单源构建与自动化脱敏发版机制**：从本仓库权威源装配外发 Skill，自动阻断内网 URL/内部标识泄露并签发 SemVer 版本。

## Domain-Specific Requirements

### Compliance & Regulatory

- **未成年学生数据隐私最小化**：严禁 H5 资产通过 `ExperimentHost`、URL 参数或本地存储采集、拼接或透传敏感 PII（token、密钥、手机号、真实姓名、设备 ID、堆栈信息）；`BridgeError` 对象严格限定仅包含 `{ code }`，严禁附带 URL、用户信息或异常文本；无宿主或 `getContext` 失败时严禁伪造 `i_user_id` / `i_experiment_id`。
- **外部供应链信息安全与脱敏合规**：对外发布的 Skill 包、示例文件与文档严禁包含任何内网域名（如 `yf2ljykclb.xfchat.iflytek.com`）、内部飞书业务表链接、内部仓库专有脚本路径或未授权的内部资产；每次发版必须通过自动化脱敏断言清零。
- **7–15 岁学生触控无障碍与学习机交互标准**：关键操作触控热区必须 `≥ 44 × 44 px`（视觉小尺寸按钮须用透明热区兜底）；状态必须以文字 + 图形 + 颜色多模态表达（禁仅靠颜色）；拖拽必须提供点击或键盘等价操作；遵循 `prefers-reduced-motion: reduce` 减动效双轨。
- **教育数字资源性能规范对齐**：遵循《智慧教育平台数字教育资源技术要求》核心体验指标——首次加载 `≤ 180s`（离线目标 `< 3s`）、人机交互主线程响应 `≤ 1s`、单次推演/静置等待 `≤ 10s`。

### Technical Constraints

- **Android 学习机 WebView 最低内核硬约束（Chromium 94）**：
  - JS 仅允许 ES2022 经典脚本及 Cr94 原生 API；硬阻断 `<script type="module">`、顶层 `await`、RegExp `/v`、`structuredClone`、`Object.groupBy`/`Map.groupBy`、`Promise.withResolvers`、`AbortSignal.timeout/any`、`.inert`、`.checkVisibility`、`showPopover`；对可能与第三方库重名的实例方法（`.findLast`/`.toSorted`/`.with`/`Set` 新集合方法）做 Warning 分级提示。
  - CSS 硬阻断 10 项 Cr99–123+ 特性（`:has()`、`dvh/svh/lvh`、`color-mix()`、`oklch/oklab/light-dark()`、`@container/cqw/cqh`、`@layer`、`subgrid`、原生 `&` 嵌套、`text-wrap: balance/pretty`、`@scope/:popover-open`）、动态 `createElement('style')` 及随包 `@font-face` 字体。
- **学习机平板防误触与去网页感约束**：强制 `viewport` 禁用缩放；落地 5 项 CSS 守卫（`-webkit-tap-highlight-color: transparent`、`user-select: none`、`-webkit-touch-callout: none`、`overscroll-behavior: none`、`touch-action: manipulation/none`）与 3 项 JS 守卫（拦截 `contextmenu`/`dragstart`/`gesturestart`）；禁 HTML5 DnD；禁文本 `<input>`/`<textarea>` 防系统软键盘顶坏页面；禁非白名单 emoji（仅留 8 枚安全符号 `★☆✓✔✗✘✕✖` 防学习机缺字变 tofu）。
- **音视频媒体生命周期约束（`MEDIA-01..08`）**：v1 严禁在 `ExperimentHost` 上新增任何音频或前后台控制 API，严禁借 `trackEvent`/`notifyError` 变相发音频指令；H5 须用标准 `<audio>`/`<video>`/WebAudio，隐藏时（`visibilitychange`）暂停并保进度、回前台绝不自动误播、`requestClose` ACK 保留现场、`onBeforeClose` 同步停播归零并清理 WebAudio；可选音频失败须局部降级绝不报 `runtime_fatal`。
- **离线打包与跨学科准确性约束**：产物必须为根目录平铺 PKZIP（直接见 `index.html`，禁套壳文件夹与 `.DS_Store`/嵌套 `.zip`），零外部 `http(s)://` 引用；教材字段严格按学科匹配（科学 `19` / 生物 `13`），跨学科或学科未知时必须整组省略 5 个教材字段，绝不混用。

### Integration Requirements

- **宿主通信契约（`window.ExperimentHost` v1.0）**：固定 6 项 API（`getContext`、`trackEvent`、`notifyReady`、`notifyError`、`requestClose`、`onBeforeClose`），`apiVersion === 1` 强校验；先监听 `experimentHostReady` 再同步检对象；5,000 ms 宿主等待与 RPC 超时、不 reject 不自动重试；单条日志 `JSON.stringify({ opCode, fields })` UTF-8 字节 `≤ 262,144 B`（256 KiB）且以 `Object.create(null)` 防 `__proto__` 原型污染；上下文未落定前统一走 128 条 FIFO 队列。
- **多方解耦协同契约**：在真机 APK 尚未实装 v1.0 协议期间，本地 Mock 注入代理作为“外包实验 ↔ APK 原生桥 ↔ 数据组埋点校验”三方共享契约沙盒；保留 B1（离线加载协议 `file://` vs 虚拟 `https://` 及 `fetch`/`getImageData` 权限）、B2（多文件分级体积上限）、B3（15 公共字段全量 vs 按事件裁剪）为外发前书面签核门禁。

### Risk Mitigations

- **“先写 H5 后出 APK”的契约偏移风险**：对外明确交付顺序（先发新 APK 再切 H5），通过本地 Mock 注入代理固化全部边界情景（早/晚到、慢上下文、提前关闭、跨学科教材、退出取消），并在 Phase 3 设立“新 APK 实装后与 Mock 逐项对账回归”里程碑。
- **Mock 调试代码误打进生产包风险**：采用本地 Node `http` 内存注入代理实现零源码侵入调试，同时在 L1 静态扫描 CLI 内置 Error 级拦截（检出任何对 `window.ExperimentHost` 的赋值/创建或 Mock 残留直接阻断）。
- **AI 补埋点语义错挂与数据污染风险**：强制执行“两阶段人机协同”（先扫源码出状态机↔埋点映射表经开发确认，再最小侵入接入零依赖两层适配器），并在 L3 代理中强检结果报告页关闭不误报 `FT64773414`、不伪造 `FT64773413`。
- **未来 2 类新实验误套风险**：在 `SKILL.md` 与 L1 CLI 中固化类型识别门禁，遇到未发布规范的实验类型仅运行通用底座校验并显式停步拦截，杜绝 AI 擅自套用任务式左侧面板或任务埋点。

## Innovation & Novel Patterns

### Detected Innovation Areas

1. **AI 时代“双模态可执行合规契约 + 两阶段人机协同补埋点”范式**：打破传统“甲方发静态文档 → 外包手工啃规则 → 提测多轮返工”的线性模式，将设计规范、环境红线与埋点协议封装为面向 AI Coding 工具的渐进式 `SKILL.md`；针对 AI 在陌生外包代码中容易“盲改逻辑、错挂埋点”的痛点，首创**“状态机扫描出映射表人工确认 → 引入零依赖两层适配器最小侵入注入”**两阶段护栏，并保持无 AI 环境的纯 CLI 完整降级。
2. **零侵入内存注入 Mock 代理（In-Memory Host Injection Proxy）**：在真机 APK 尚未上线 `ExperimentHost v1.0` 的窗口期，摒弃“让外包手动引入 Mock JS 并在发版前删掉”的高风险做法，改用纯 Node 本地预览代理在内存 HTTP 响应中动态注入仿真宿主与浮动审计条——**零源码修改、零浏览器重依赖、关服务即零 Mock 残留**，单次本地预览同步完成 L2 通用协议烟雾与 L3 业务埋点录制审计。

### Market Context & Competitive Landscape

- 行业内常规外包前端治理多依赖“静态规范文档 + 重型服务端 CI（ESLint/Stylelint/Playwright 视觉回归）”，前者在 AI 辅助编码下易出现上下文漏读与 Cr97+ 语法漂移，后者对外部多技术栈工作室接入成本过高。
- 当前 AI Agent Skill 生态正在形成 **“轻路由 `SKILL.md` 管柔性规范 + 确定性 CLI 锁刚性红线 + Drop-in 代码托底”** 的最佳实践，本产品将其首次完整落地到 K-12 离线硬件 WebView + 跨端 JSBridge 外包供应链场景。

### Validation Approach

- **2 周试点对比验证**：在 1–2 家覆盖 DOM 框架与 Canvas/游戏引擎的外包团队中，用 3–5 个真实实验实测“两阶段补埋点”在真实陌生代码库中的映射准确率、总耗时压缩比，以及内存注入代理在不同前端路由/CSP/本地预览场景下的稳定性。
- **反作弊与零残留验证**：在试点交付包上执行 L1 静态扫描，实测零 Mock 残留拦截率与第三方压缩库 Error 误报率（目标 `< 5%`）。

### Risk Mitigation

- **若部分外包团队不使用 AI Coding 工具或 AI 映射不准**：完整提供《无 AI 纯 CLI 速查手册》与标准代码挂接范例，外包工程师可完全脱离 AI 手动引入两层适配器并用同款 L1 CLI + 本地代理完成验证。
- **若个别外包构建产物因特殊内联逻辑无法被内存代理注入**：提供标准离线 Mock 注入诊断说明，并由 L1 CLI 在最终提测包中兜底强拦截任何手工调试残留。
