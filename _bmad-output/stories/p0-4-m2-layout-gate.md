# Story P0-4: M2 布局门 + Playwright 夹具

## Status

Ready for Review

## Story

作为框架维护者，
我要一条在真浏览器里量四区几何的布局门，
以便"面板压住舞台 / 页面出滚动条 / 面板宽度跑偏"这类只有渲染后才暴露的问题在交付前被拦住，而不是靠读 CSS 猜。

## 依据

- 架构 M2（四区不重叠、无滚动条、960/1280/720 三档视口）
- 架构 AD-08 / D1：面板宽度"取大"规则 `width:25%; min-width:280; max-width:480`
- P0-2 遗留欠账：骨架只有 CSS 意图，没有任何浏览器级验证
- 判据 #35 / #40：学习机 WebView 视口窄，横向滚动条不可操作

## Acceptance Criteria

1. **AC1** `template/index.html` 在 720 / 960 / 1280 / 1920 四视口下 M2 退出码 0，`RESULT=PASS`。
2. **AC2** 面板被改成绝对定位压住舞台时，M2 报 `panel/stage` 重叠并给出两区几何。
3. **AC3** 面板宽度偏离期望值时被拦下，消息含实际值与期望值。
4. **AC4** 纵向或横向溢出时分别报出，并说明 `body` 已 `overflow:hidden`（溢出会被裁掉）。
5. **AC5** `toast` 无提示时尺寸为 0 不算错误；节点缺失仍算错误。
6. **AC6** Playwright 不可用 / 浏览器未安装 / 页面不存在 → 退出码 2（`ENV_NOT_READY`），不得报 PASS。
7. **AC7** `npm test` 全绿（含 2 条真浏览器集成用例）。

## Tasks / Subtasks

- [x] T1 装 `playwright@1.66.0`，`npx playwright install chromium --only-shell`
- [x] T2 写 `tools/harness/layout.mjs`（只测量：四区 rect、主区内容宽、scroll/client、body overflow）
- [x] T3 写 `tools/gates/m2-layout.mjs`（纯断言 `assertLayout` + 取大规则 `expectedPanelWidth` + CLI 退出码）
- [x] T4 写 `tools/__tests__/m2.test.mjs`（10 条纯函数 + 2 条真浏览器，含反例）
- [x] T5 加 `gate:m2` 脚本，跑 `npm test` 与 `npm run gate:m2`

## Dev Notes

- **测与判分离**：`harness/layout.mjs` 只负责"量"，`gates/m2-layout.mjs` 只负责"判"。断言是纯函数，10 条边界用例全程不开浏览器（<1ms）；只有 2 条集成用例真跑 Chromium。
- **重叠判定用面积**：`overlapArea > 1px²` 才算重叠，避免亚像素舍入造成假报警。
- **toast 例外**：toast 是浮层容器，没有提示时 `0x0` 是正确状态；只校验节点存在。若按"区域必须非零"处理，会把正确实现判成错误。
- **面板期望值按实测反推**：`expectedPanelWidth(viewportWidth, mainContentWidth)` 用主区**内容宽**算 25%（不是视口宽），因为 `.tx-main` 有 24px 内边距。实测值：720→240、960→280、1280→308、1920→468。
- **反例用改 CSS 副本**：把 `template/` 拷到临时目录再追加覆盖样式，不污染仓库，也不需要为测试维护第二份模板。
- **Playwright 浏览器是环境依赖**：未装浏览器时 gate 报 `ENV_NOT_READY`（退出码 2），不误报 PASS。

## Dev Agent Record

### File List

**新增**

- `tools/harness/layout.mjs`
- `tools/gates/m2-layout.mjs`
- `tools/__tests__/m2.test.mjs`

**修改**

- `package.json`（+ `playwright` devDep、+ `gate:m2` 脚本）

### Completion Notes

- 测试：`npm test` → **69/69 通过**（本故事新增 12 条：10 纯函数 + 2 真浏览器）。
- `npm run gate:m2` → 四视口全 PASS：

  | 视口 | 面板 | 舞台 |
  |---|---|---|
  | 720x540 | 240px | 436x432 |
  | 960x720 | 280px | 616x596 |
  | 1280x800 | 308px | 908x676 |
  | 1920x1080 | 468px | 1388x956 |

- 首次运行即发现并修正一处**判据设计错误**：初版要求 toast 区域尺寸非零，真浏览器实测 `0x0` → 差点把正确实现判成错。已改为"只校验存在"，并补用例锁死该语义。
- 已知限制：
  - 只覆盖四区骨架的几何关系，不覆盖区内元素（导航按钮、面板条目、舞台热点）的重叠与溢出——交给 M13 资源行为断言与各资源自己的 M2 扩展。
  - 断点只测了 4 档，767/759/1920/1921 等边界值靠 `expectedPanelWidth` 单测覆盖，未逐档跑浏览器。
