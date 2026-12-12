# 任务式互动实验制作工作流（science-lab v1.1）

面向 **12–15 岁中学科学/生物/物理/化学** 的离线单文件互动实验生产与验收工程体系。目标运行环境为**学习机 Android WebView（Chromium 53 / WebView 55 基线，零 App 端侧通信）**。

## 单一事实来源（SSOT）

| 维度 | 权威文件 |
|---|---|
| 视觉与交互总规范 | [specs/task-experiment-design/SKILL.md](specs/task-experiment-design/SKILL.md) 及 `references/*.md` |
| 规范与 Figma 工程裁决 | [specs/spec-overrides.md](specs/spec-overrides.md)（C1–C10） |
| 真实专业器材标准 | [specs/equipment-realism-standard.md](specs/equipment-realism-standard.md)（专业形制/视角/棚拍管线） |
| AI 制作主技能（完整流程与 API） | [SKILL.md](SKILL.md) |
| 老师上手与提示词模板 | [使用指南.md](使用指南.md) |
| 锁定外壳与 Cr53 运行时 | [template/](template/)（`shell.html`、`styles/`、`runtime/`、`assets/guide-hand.png`） |

## 仓库目录结构

```text
science-lab/
├── SKILL.md                      # AI 制作与验收总编排技能
├── README.md                     # 本文件（架构总览与命令速查）
├── 使用指南.md                     # 老师零代码使用手册与提示词模板
├── specs/                        # 官方设计规范本地镜像 + C1-C10 裁决
├── template/                     # 锁定视觉外壳、Cr53 CSS 与 5 个零依赖运行时模块
│   ├── shell.html
│   ├── assets/guide-hand.png     # 官方小手原图（G1 SHA-256 校验）
│   ├── styles/                   # tokens.css / tablet-guard.css / shell.css
│   └── runtime/                  # tx-clock / tx-toast / tx-drag / tx-guide / tx-shell
├── tools/                        # 初始化、契约校验、棚拍抠图、确定性构建、8 硬门验收与自测
│   ├── init-experiment.mjs
│   ├── validate.mjs
│   ├── prepare-asset.py          # 写实棚拍白底素材透明抠图与 WebP 压缩（opaque/glass/rect）
│   ├── build.mjs                 # 自动内嵌 resources/<id>/assets/*.webp 生成单文件 HTML
│   ├── verify-all.mjs
│   ├── capture-review.mjs
│   ├── gates/                    # g1 ~ g8 8 道硬门
│   ├── self-test/                # 14 项负向防放水回归测试
│   └── __tests__/                # Node 内置单元测试与 resetMode=none 隔离测试
├── resources/                    # 各实验源工程（仅编辑此处）
│   ├── woodlouse-light/          # 写实棚拍标杆：纯白舞台 + 8 张棚拍 WebP + 多步骤 + 黄底统计表
│   ├── bacteria-colony/          # 标杆：单层模式 + resetMode=step + 信息块/表格/Canvas 划线
│   └── plant-water-transport/    # 标杆：多步骤模式 + resetMode=experiment + 拖拽/滑块/开关
├── dist/                         # 构建产物（自包含单文件 HTML，已 gitignore）
└── reports/                      # 验收报告与多视口截图（已 gitignore）
```

## 常用命令

```bash
# 1. 运行工作流自身单元测试 + 14 项负向门禁自测
npm test

# 2. 初始化新实验脚手架（resetMode 必填：experiment | step | none）
npm run init -- <experiment-id> --title "<实验标题>" --reset-mode <experiment|step|none>

# 3. 校验 content.json 契约（含 resetMode、分层门禁、交互保真）
npm run validate -- <experiment-id>

# 4. 确定性构建离线单文件 dist/<experiment-id>/index.html
npm run build -- <experiment-id>

# 5. 一键运行 8 道硬门 + R1 多视口截图验收
npm run verify -- <experiment-id>
```

## 8 道硬门与人审层（固定分母 8/8）

| 门禁 | 覆盖范围 |
|---|---|
| **G1** | 离线零外链、外壳标记、纯白无桌带、**真实专业器材 `equipmentAssets` 栅格精灵图核验**、禁 emoji/`#FF00CC`/`@font-face`、`guide-hand.png` SHA-256 |
| **G2** | 成品直扫：Acorn ES2016 语法 + AST 18 项 Cr53 禁用 API + CSS53 13 项禁用属性 + 防 HTML5 DnD / 防动态 `<style>` |
| **G3** | 5 视口（960/1280/1024/900/760）几何、16px 壳体约束、大屏不放大器材、窄屏自动收起左栏 |
| **G4** | 中轴对齐 ≤ 2px、点击热区 ≥ 44px、顶/底信息栏与安全区零重叠、Toast 单槽抢占与 3 秒消失 |
| **G5** | 任务卡三态、多步骤/单层严格隔离、320ms 连续无跳位收起/展开与折叠态上下文补偿 |
| **G6** | 器材直操入口、5 秒一次性小手引导（含 reduced-motion 兜底）、边缘接触吸附与异常防卡死 |
| **G7** | `resetMode` 三态严格 DOM 互斥、二次确认弹窗焦点管理与完成总结契约 |
| **G8** | 单实验专属业务通关脚本（含误操作纠偏）+ 产物大小预算 + 零控制台/页面报错 |
| **R1** | 自动输出 4 张多视口人审截图 + 孤字/单字换行扫查提示（不阻断机器硬门） |

> **实机终核声明**：本地 Chromium 无法替代真机上的 `HYZhengYuan` 字体实测宽度、平板真机触控拖拽手感与学科科学性审核，请结合 [使用指南.md](使用指南.md) 完成上线前终核。
