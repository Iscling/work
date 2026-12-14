# 科学 / 生物互动实验制作与验收工作流（science-lab v2.0）

面向 **小学科学（3–6 年级）+ 初高中生物（7–12 年级）** 的多 Agent 互动实验生产与自动化验收工程体系。目标运行环境为**学习机 Android WebView（Chromium 94+ 基线，零 App 端侧通信）**，默认交付**自包含离线目录包 `dist/<id>/index.html + assets/`**（零外链，支持跨实验共享素材 `@shared/`、环拍序列帧与 WebGL2 / GLB）。

## 单一事实来源（SSOT）

| 维度 | 权威文件 |
|---|---|
| 视觉与交互总规范 | [specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md) 及 `references/*.md` |
| 全学段教研验收标准 | [specs/pedagogical-standards.md](specs/pedagogical-standards.md)（3 学段、3 范式 × 25 细分、十大教研红线、四段式报告单、性能指标） |
| 规范与 Figma 工程裁决 | [specs/spec-overrides.md](specs/spec-overrides.md) |
| 真实专业器材标准 | [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md) |
| 跨实验共享签核资产库 | [shared-assets/manifest.json](shared-assets/manifest.json)（`@shared/` 一次签核、全库复用） |
| AI 多 Agent 制作主技能 | [SKILL.md](SKILL.md)（4 角色协作 SOP、API 速查与 10 硬门） |
| 老师零代码上手手册 | [使用指南.md](使用指南.md) |
| 锁定外壳与 Cr94 运行时 | [template/](template/)（`shell.html`、`styles/`、`runtime/`、`assets/guide-hand.png`） |

## 仓库目录结构

```text
science-lab/
├── SKILL.md                      # v2.0 AI 四角色多 Agent 制作与验收总技能
├── README.md                     # 本文件（架构总览与命令速查）
├── 使用指南.md                     # 老师/教研零代码使用手册与提示词模板
├── specs/                        # 官方视觉规范镜像 + 教研标准 SSOT + 工程裁决 + 器材标准
├── shared-assets/                # 跨实验共享写实器材/标本/显微/环拍/3D 资产库（@shared/）
│   └── manifest.json             # 共享资产登记与教研审签清单
├── template/                     # 锁定视觉外壳、Cr94 CSS、零依赖运行时与按需实验族引擎
│   ├── shell.html
│   ├── assets/guide-hand.png     # 官方小手原图（G1 SHA-256 校验）
│   ├── styles/                   # tokens.css / tablet-guard.css / shell.css
│   └── runtime/                  # tx-clock / tx-toast / tx-drag / tx-guide / tx-shell（含 trials/inquiry/report）
├── tools/                        # 初始化、契约校验、素材处理、预审看板、目录同步、离线构建、10 硬门验收
│   ├── init-experiment.mjs       # 支持 --grade/--paradigm/--archetype/--engine 与默认 report 报告单
│   ├── validate.mjs              # content.json 契约与语义校验
│   ├── prepare-asset.py          # 写实抠图与打包（opaque / glass / rect / turntable / micro-fov）
│   ├── asset-review-board.mjs    # Stage 1.5 《素材科学性预审看板》生成器
│   ├── sync-catalog.mjs          # 课程表 CSV / i讯飞 JSON 去重聚合与实验族自动分类器
│   ├── build.mjs                 # 确定性构建（默认离线目录包 + @shared/ 解析 + meta.engine 按需注入）
│   ├── verify-all.mjs            # 10 道硬门（G1–G10）+ R1 审阅包一键验收（支持 --release）
│   ├── capture-review.mjs        # R1 多视口截图 + 孤字扫描 + 《教研可视化审阅包》review-pack.html
│   ├── gates/                    # g1 ~ g10 十道硬门
│   ├── self-test/                # 负向防放水回归测试
│   └── __tests__/                # Node 内置单元测试与运行时隔离测试
├── resources/                    # 各实验源工程（仅编辑此处）
│   ├── woodlouse-light/          # 写实棚拍标杆：纯白舞台 + 8 张棚拍 WebP + 多步骤 + 统计表
│   ├── bacteria-colony/          # 标杆：单层模式 + resetMode=step + 信息块/表格/Canvas 划线
│   └── plant-water-transport/    # 标杆：多步骤模式 + resetMode=experiment + 拖拽/滑块/开关
├── dist/                         # 构建产物（默认离线目录包 index.html + assets/，已 gitignore）
└── reports/                      # 验收报告、预审看板、多视口/步骤截图与 review-pack.html（已 gitignore）
```

## 常用命令

```bash
# 1. 运行工作流自身单元测试 + 负向门禁自测
npm test

# 2. 同步课程表（CSV / i讯飞 JSON）生成去重且自动分族的 catalog/experiments.json
npm run sync-catalog -- --input path/to/sheet.csv --out catalog/experiments.json

# 3. 初始化新实验脚手架（resetMode 必填：experiment | step | none）
npm run init -- <experiment-id> --title "<实验标题>" --reset-mode <experiment|step|none> \
  --grade <primary-3-6|middle-7-9|high-10-12> \
  --paradigm <task-standard|task-semi-open|immersive> \
  --archetype <microscope|variable-lab|turntable-anatomy|webgl-3d|circuit-bench|reagent-bench|classify-sort|custom>

# 4. 校验 content.json 契约（含 resetMode、分层门禁、交互保真、四段式报告单）
npm run validate -- <experiment-id>

# 5. 生成 Stage 1.5 《素材科学性预审看板》 reports/<id>/asset-review.html
npm run asset-board -- <experiment-id>

# 6. 确定性构建离线目录包 dist/<experiment-id>/index.html + assets/（可选 --inline-assets 单文件）
npm run build -- <experiment-id>

# 7. 一键运行 10 道硬门 + R1 审阅包验收（正式上线加 --release 强拦未签核素材）
npm run verify -- <experiment-id>
npm run verify -- <experiment-id> --release
```

## 4 角色多 Agent 生产协作流

1. **Agent 1 · 教研规格师**：冻结一页蓝图与 `content.json`（学段、范式、教材映射、剧透词禁区、四段式实验报告单）。
2. **Agent 2 · 科学器材美术师**（与 Agent 3 并行）：优先复用 `shared-assets/`（`@shared/`），处理缺失棚拍/环拍/显微素材并产出 `reports/<id>/asset-review.html` 供教研前置签核。
3. **Agent 3 · 舞台交互工程师**（与 Agent 2 并行）：按 `meta.engine` 注入实验族引擎，使用 `api.trials` / `api.inquiry` 实现舞台交互与 `verify_<id>.mjs`（含 `captureStep` 留帧），跑通 10 道硬门。
4. **Agent 4 · 独立教研红队盲审**：脱离开发上下文直接审查 `reports/<id>/review-pack.html`（全流程截图 + 文案 + 十大教研红线自查表），最多 2 轮精准增量返工后执行 `--release` 签核上线。

## 10 道硬门与人审层（固定分母 10/10）

| 门禁 | 覆盖范围 |
|---|---|
| **G1** | 离线零外链、锁定外壳标记、纯白舞台无桌带、`equipmentAssets`（含 `@shared/` 与 3D）落盘核验、禁 emoji/`#FF00CC`/`@font-face`、`guide-hand.png` SHA-256 |
| **G2** | **Chromium 94+ 成品直扫**：允许 Grid/gap/clamp/ResizeObserver，严禁 Cr95+ 缺失 JS/CSS（如 `:has()`、`dvh/svh`、`color-mix()`、`@container`、`@layer`、CSS 嵌套、`structuredClone`、`toSorted`）、防 HTML5 DnD / 防动态 `<style>` |
| **G3** | 5 视口（960/1280/1024/900/760）几何、16px 壳体约束、大屏不放大器材、窄屏自动收起左栏 |
| **G4** | 中轴对齐 ≤ 2px、点击热区 ≥ 44px、顶/底信息栏与安全区零重叠、Toast 单槽抢占与 3 秒消失 |
| **G5** | 任务卡三态、多步骤/单层严格隔离、320ms 连续无跳位收起/展开与折叠态上下文补偿 |
| **G6** | 器材直操入口、5 秒一次性小手引导（含 reduced-motion 兜底）、边缘接触吸附与异常防卡死 |
| **G7** | `resetMode` 三态严格 DOM 互斥、二次确认弹窗焦点管理与四段式报告单/总结弹窗契约 |
| **G8** | 单实验专属业务通关脚本（含误操作纠偏）+ 离线包与 DOM 体积预算 + 零控制台/页面报错 |
| **G9** | **教研合规与口径**：反答案前置（`spoilerKeywords` 首屏实扫）、反绝对化表述、反虚拟数据冒充“实测数据”、量纲规范（`mL`）、四段式报告单完整性、`--release` 强制阻断未签核素材（红线 10） |
| **G10** | **交互性能与响应**：对齐《智慧教育平台》指标，本地离线冷启动 `load` ≤ 5000 ms、真实交互响应至下一帧 ≤ 1000 ms、零资源请求失败 |
| **R1** | 自动输出 4 张多视口截图 + 孤字换行扫查 + 汇总全流程实拍帧生成离线《教研可视化审阅包》`reports/<id>/review-pack.html` |

> **实机终核声明**：本地 Chromium 无法替代真机上的 `HYZhengYuan` 字体实测宽度、平板真机触控手感与学科科学性终审，请结合 [使用指南.md](使用指南.md) 完成上线前终核。
