# 科学互动实验制作与教研验收工作流（science-lab-workflow v1.3）

面向 **小学科学（3–6 年级）与初高中生物学/科学** 的学习机离线单文件互动实验生产与验收工程体系。目标运行环境为 **学习机 Android WebView（客户端确认最低内核 Chromium 94，零外链依赖）**。

> **实验类型范围声明**：工作流采用 **「跨类型通用底座 + 分类型 UI 规范与锁定壳」** 架构。当前已完成 UI 规范与锁定壳落地的类型为 **`task-experiment`（任务式互动实验，适用 7–15 岁 UI 规范 + 扩展初高中教研口径）**；自由探究、3D 自由观察、趣味故事等其他实验类型待补充专属 UI 规范后按 [SKILL.md](SKILL.md) 第五节扩展接入。

---

## 单一事实来源（SSOT）

| 维度 | 权威文件 |
|---|---|
| 老师/教研从 0 到 1 完整操作手册与提示词库 | [使用指南.md](使用指南.md) |
| AI 制作与验收总控技能（完整流程、路由表与 API） | [SKILL.md](SKILL.md) |
| 教研审核验收与交互逻辑设计标准（10 条红线/报告单/≤10s/≤1s） | [specs/pedagogy-and-qa-standard.md](specs/pedagogy-and-qa-standard.md) |
| 真实专业实验器材与 AI 素材科学复核标准（红线 10） | [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md) |
| 任务式实验 UI/UX 规范（7–15 岁） | [specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md) 及 `references/*.md` |
| 规范与 Figma/Cr94/跨学段/卡片组合工程裁决 | [specs/spec-overrides.md](specs/spec-overrides.md)（C1–C14） |
| 任务式锁定外壳与运行时 | [template/](template/)（`shell.html`、`styles/`、`runtime/`、`assets/guide-hand.png`） |

---

## 仓库目录结构

```text
science-lab-workflow/
├── 使用指南.md                     # 老师/教研从 0 到 1 七步实战手册 + 7 类提示词模板库
├── SKILL.md                        # AI 制作与验收总编排技能（含按需加载路由表与扩展架构）
├── README.md                       # 本文件（架构总览、命令与门禁速查）
├── specs/                          # 单一事实来源（SSOT）
│   ├── pedagogy-and-qa-standard.md # 小科 3-6 年级 + 初高中生物教研标准与 10 条红线
│   ├── equipment-realism-standard.md # 写实棚拍器材形制、学科科学细节与红线 10 核验板规范
│   ├── spec-overrides.md           # 工程裁决登记表（C1–C14）
│   ├── jsbridge/                   # 小学科学与生物实验 JSBridge v1.0 协议（ExperimentHost.v1.d.ts / schema / 设计稿）
│   └── task-experiment-design/     # 任务式互动实验官方 UI/UX 规范（7–15 岁）
├── template/                       # 任务式锁定视觉外壳、零依赖运行时与按需公共引擎
│   ├── shell.html
│   ├── assets/guide-hand.png       # 官方小手原图（G1 SHA-256 校验）
│   ├── styles/                     # tokens.css / tablet-guard.css / shell.css（含 .tx-inquiry-*）
│   ├── runtime/                    # tx-bridge(ExperimentHost v1) / tx-clock / tx-toast / tx-drag / tx-guide / tx-shell（含 FT64773401-414 埋点）
│   └── engines/                    # 按 meta.engines 按需注入：variable-lab / lens / turntable-anatomy
├── tools/                          # 环境体检、初始化、契约校验、棚拍抠图、核验板、构建、9 门验收与自测
│   ├── doctor.mjs                  # 一键体检 7 项环境依赖并自动输出对应平台安装命令（零外部依赖）
│   ├── init-experiment.mjs         # 生成含学段/变量/标准报告单的源码脚手架
│   ├── validate.mjs                # 校验结构契约 + 教研语义告警扫描
│   ├── prepare-asset.py            # 写实棚拍白底素材透明抠图与 WebP 压缩（opaque/glass/rect）
│   ├── make-asset-review-sheet.py  # 自动生成 AI 器材素材科学复核拼图板（红线 10）
│   ├── make-ux-review-sheet.py     # 自动拼装 4 视口 + 全流程中间态/纠偏态/报告单 UX 复核拼图板
│   ├── build.mjs                   # 确定性构建（默认 ZIP 外置 assets/ 适配平台上传，--inline 切单文件 HTML）+ 死素材与边界检测
│   ├── verify-all.mjs              # 一键跑满 G1–G9（含 ZIP 验包、连续 UX/Bridge 哨兵与 JSBridge 协议门禁）+ UX/素材拼图板 + 教研自查单
│   ├── review.mjs                  # 制作完成后一键复核总入口（npm run review / review:all，产出 one-click-review.md + ux-review-sheet.png）
│   ├── run-all.mjs                 # 全仓批量构建与 9 门回归脚本（npm run build:all / verify:all）
│   ├── capture-review.mjs          # 4 视口截图与孤字换行扫查
│   ├── lib/                        # verify-harness.mjs（连续UX+Bridge哨兵）/ content-validator.mjs / pedagogy-review.mjs / zip-pack.mjs / common.mjs
│   ├── gates/                      # g1 ~ g9（含 g2-cr94-baseline、g8 推演时长与连续哨兵、g9 ExperimentHost v1.0 协议与故障边界）
│   ├── self-test/                  # 负向防放水回归测试（22 项）
│   └── __tests__/                  # Node 内置单元测试（11 组用例）
├── resources/                      # 各实验源工程（仅编辑此处）
│   ├── woodlouse-light/            # 多步骤对照标杆：8 件写实棚拍透明器材 + 多步骤 + 统计表 + 标准 3 卡报告单
│   ├── earthworm-light/            # 单层对照标杆：7 件写实器材 + 猜想/计时/逐区标记/明暗对调 + 柱状图 + 标准 3 卡报告单
│   └── animal-skeletons/           # 透视解剖标杆：10 件写实标本 + X 光透视镜/多角旋转/放大镜/脊柱描画/6 种分类 + 标准 4 卡报告单
├── dist/                           # 构建产物（dist/<id>/index.html + 平台交付包 dist/<id>/<id>.zip，已 gitignore）
└── reports/                        # 验收 JSON、4 视口截图、素材核验板、教研自查单（已 gitignore）
```

---

## 常用命令

```bash
# 0. 一键体检 7 项运行环境（缺项自动给出对应平台安装命令）
npm run doctor

# 1. 运行工作流自身单元测试（11 组）+ 负向门禁自测（22 项）
npm test

# 2. 初始化新实验脚手架（resetMode 必填：experiment | step | none）
npm run init -- <experiment-id> --title "<实验标题>" --reset-mode <experiment|step|none> --subject biology --grade middle-7-9

# 3. 校验 content.json 契约与教研语义告警
npm run validate -- <experiment-id>

# 4. 生成 AI 器材素材科学复核拼图板 reports/<id>/assets-review-sheet.png（红线 10）
npm run review-assets -- <experiment-id>

# 5. 确定性构建离线单文件 dist/<id>/index.html + 根目录平铺压缩包 dist/<id>/<id>.zip
npm run build -- <experiment-id>

# 6. 制作完成后一键复核（推荐：构建 + 9 道硬门 + 全流程连续UX/Bridge哨兵 + 全流程UX拼图板 + 一页复核报告）
npm run review -- <experiment-id>

# 7. 全仓一键复核所有实验（改动公共 template/ 或 tools/ 后必跑）
npm run review:all

# 8. 仅运行 9 门验收（不重新构建）
npm run verify -- <experiment-id>

# 9. 生成干净的对外发布工作流压缩包（自动剔除 .DS_Store / dist / reports / node_modules）
npm run pack:workflow
```

---

## 9 道硬门 + 人审/教研交付包（固定分母 9/9）

| 门禁 | 覆盖范围 |
|---|---|
| **G1** | 离线零外链、外壳标记、纯白无桌带、**真实专业器材 `equipmentAssets` 栅格精灵图核验**、单卡数据块防过载（C14）、禁“自由探索”/emoji/`#FF00CC`/`@font-face`、**禁篡改 `ExperimentHost` / 旧桥 / 舞台裸调 `getContext` & `new Image` & `requestAnimationFrame`**、`guide-hand.png` SHA-256、**`dist/<id>/<id>.zip` 根目录平铺完整性与字节一致校验** |
| **G2** | **Chromium 94 基线直扫**：Acorn ES2022 经典脚本解析 + AST 拦截 Cr97+ JS API + 10 项 Cr99–123+ CSS 禁用特性 + 禁 HTML5 DnD / 禁动态 `<style>` + 平板防误触守卫 |
| **G3** | 5 视口（`960 / 1280 / 1024 / 900 / 760`）几何、大屏不放大组件、窄屏自动收起左栏 |
| **G4** | 中轴对齐 `<= 2px`、点击热区 `>= 44×44px`、顶/底信息栏与安全区零重叠、Toast 单行 3 秒抢占 |
| **G5** | 任务卡三态、单行无状态胶囊头部、斜叶圆角、虚线连线、多步骤严格隔离、320ms 连续无跳位收起与折叠态子步骤补偿 |
| **G6** | 器材直操入口、5 秒一次性小手引导（含 reduced-motion 兜底）、边缘接触吸附与异常防卡死 |
| **G7** | `resetMode` 三态严格 DOM 互斥、二次确认弹窗焦点管理与标准实验报告单（`summary.report` / `conclusionCards`）契约 |
| **G8** | 单实验专属业务通关脚本（基于 `verify-harness.mjs`，拒绝 `TX_VERIFY_STUB` 占位假绿）+ **全流程连续 UX 规范哨兵（每帧检测安全区零垂直抖动、标签/胶囊零重叠、零裁切、热区≥44px、Toast单行避让、面板纯净）** + **全流程 `ExperimentHost v1.0` 埋点与报告页防误报 414 审计** + HTML/ZIP/DOM/响应`<=1s`/推演`<=10s`预算 |
| **G9** | **`ExperimentHost API v1.0` 协议与异步故障边界门禁**：直接验证交付 ZIP/产物，覆盖早/晚到宿主、Ready 不等 `getContext`、慢上下文 FIFO 与 15 字段完整、未回提前关闭、TIMEOUT/`apiVersion!==1`、跨学科教材过滤、256KiB/`__proto__`、`unsupported_environment`/`init_failed`、**延迟素材异步回调持续绘制失败零操作报 `runtime_fatal`** 与普通图片失败局部降级不误报 |
| **R1–R3 + 一键复核** | 自动产出 4 视口截图 + 孤字扫查 + **`ux-review-sheet.png` 全流程 UX 复核拼图板** + `assets-review-sheet.png` 素材核验板 + `pedagogy-review.md` 教研自查单 + **`one-click-review.md` 一页复核总览报告** |

> **实机与教研终核声明**：本地自动化验收无法替代学习机真机 `HYZhengYuan` 字体宽度、真机触控手感与教研 P0 科学/AI 素材复核，请按 [使用指南.md](使用指南.md) 完成上线前终审。
