# 学习机场景与 WebView 环境限制

本规范适用于**全部实验类型**，定义实验作为**在线 HTTPS 网页**在学习机 Android WebView 中运行必须满足的内核兼容、网络与部署安全、平板交互与性能底线。

---

## 1. WebView 最低内核基线（Chromium 94）

学习机 Android WebView 客户端确认的**最低内核为 Chromium 94**。产出的最终运行代码必须严格兼容 Cr94，避免在老机型白屏。

### 1.1 JavaScript 规则

- **允许**：ES2022 语法、Chromium 94 原生支持的 ES Modules（`<script type="module">`、`import`/`export`、模块内顶层 `await` 等）及 Cr94 原生 API（`async/await`、`?.`、`??`、`{...obj}`、类字段、`Object.values/entries/fromEntries/hasOwn`、`ResizeObserver`、`AbortController`、`PointerEvent` 等）。
- **禁止（Cr97+ 高版本语法与 API，触发即可能白屏）**：
  - RegExp `/v` 标志（Cr112+）。
  - 全局/静态方法：`structuredClone`（Cr98+）、`Object.groupBy` / `Map.groupBy`（Cr117+）、`Promise.withResolvers`（Cr119+）、`AbortSignal.timeout`（Cr103+）、`AbortSignal.any`（Cr116+）。
  - 原生实例方法与属性：数组 `.findLast` / `.findLastIndex`（Cr97+）、`.toSorted` / `.toReversed` / `.toSpliced` / `.with`（Cr110+）；DOM `element.inert`（Cr102+）、`.checkVisibility()`（Cr105+）、`.showPopover()` / `.hidePopover()` / `.togglePopover()`（Cr114+）；`Set` 集合运算 `.union` / `.intersection` / `.difference` / `.symmetricDifference` / `.isSubsetOf` / `.isSupersetOf` / `.isDisjointFrom`（Cr122+）。
  - *(注：验证压缩产物时，若第三方库自定义了同名方法如 `.with`/`.union`，需核实调用对象并非原生 `Array`/`Set`，确认安全即可。)*

### 1.2 CSS 规则

- **允许**：CSS Grid、Flexbox `gap`、`clamp()`、`inset`、`aspect-ratio`、`backdrop-filter`、`:is()` / `:where()` / `:focus-visible`。
- **禁止（10 项 Cr99–123+ 高版本特性）**：
  1. `:has()`（Cr105+）
  2. `dvh` / `svh` / `lvh` / `dvw` / `svw` / `lvw` 动态视口单位（Cr108+）
  3. `color-mix()`（Cr111+）
  4. `oklch()` / `oklab()` / `lch()` / `lab()` / `light-dark()`（Cr111+/123+）
  5. `@container` / `container-type` / `container-name` / `cqw` / `cqh` / `cqi` / `cqb`（Cr105+）
  6. `@layer`（Cr99+）
  7. `subgrid`（Cr117+）
  8. CSS 原生 `&` 嵌套语法（Cr112+/120+，经预处理器展开后的产物除外）
  9. `text-wrap: balance` / `text-wrap: pretty`（Cr114+）
  10. `@scope` / `:popover-open`（Cr114+/118+）
- **其他样式要求**：
  - 优先直接复用学习机预装的 `HYZhengYuan` 及系统回退字体栈，避免引入大体积外链或随包 `@font-face` 字体文件拖慢首屏加载。
  - 禁止将设计稿标注色 `#FF00CC` 带入最终界面。

---

## 2. 在线 HTTPS 加载与部署规范

- **HTTPS 顶层文档（防混合内容与子框架限制）**：
  - 实验页面以 **HTTPS 顶层文档**运行（同时也是宿主提供 `window.ExperimentHost` 的前提）；**严禁将实验核心界面嵌套在子 `<iframe>` 中尝试直连宿主**（宿主拒绝子框架调用）。
  - 严禁在 HTTPS 页面中混用任何明文 `http://` 资源或接口（避免触发 Android WebView Mixed Content 拦截导致加载失败）。
- **核心静态资源同域可控**：脚本、样式、图片、音视频等核心资源建议使用相对路径随实验站点同域部署，**避免依赖外包不可控的第三方公网 CDN**（防止外网波动或学习机域名白名单策略导致白屏或超时）。
- **静态构建包交付（若以 ZIP 交付部署）**：根目录直接可见 `index.html`，资源使用相对路径，清除 `.DS_Store`、`Thumbs.db` 等系统垃圾文件即可，无需为了兼容强行内联为单文件 HTML。

---

## 3. 学习机平板场景与防误触守卫

实验运行于 7–15 岁学生使用的横屏触控学习机，必须消除普通网页的缩放、选中、弹框与误触体验：

1. **Viewport 禁缩放**：`<head>` 必须包含标准声明：
   ```html
   <!DOCTYPE html>
   <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no">
   ```
2. **5 项平板去网页感 CSS 守卫**（可直接引入 `assets/tablet-guard.css`）：
   - `-webkit-tap-highlight-color: transparent`（消除点击灰块）
   - `-webkit-user-select: none; user-select: none`（禁止长按选字）
   - `-webkit-touch-callout: none`（禁止长按呼出系统菜单）
   - `overscroll-behavior: none`（禁止边缘回弹拉动）
   - 全局与按钮 `touch-action: manipulation`；**可拖拽元素与绘画画布设为 `touch-action: none`**
   - 图片 / SVG / Canvas 附加 `-webkit-user-drag: none; user-drag: none`。
3. **3 项全局 JS 事件拦截**：在 `document` 上对 `contextmenu`、`dragstart`、`gesturestart` 调用 `preventDefault()`。
4. **触控与表单硬禁令**：
   - **禁止使用 HTML5 原生拖拽**（`draggable="true"` / `dataTransfer` 在 Android WebView 触屏不可靠），请使用 Pointer / Touch + Mouse 事件实现拖拽，并注意避免 Android 触控中误用 `lostpointercapture` 导致 `touchend` 前意外中断；做好多指取消、失焦/切后台清理及点击/键盘等价操作。
   - **禁止使用文本输入控件**（`<input type="text|number|search|email|tel|password">`、`<textarea>`），防止唤起系统软键盘顶坏学习机横屏布局；数值输入请改用步进按钮、滑块或点选控件。
   - **禁止嵌套 `<button>`**。
   - **禁止装饰性 Emoji 与高位特殊字符**（老机型系统字体缺字会显示方块 tofu）；仅允许使用 8 枚安全字符：`★ ☆ ✓ ✔ ✗ ✘ ✕ ✖`，其余图标请使用 SVG 或图片。
5. **减少动态效果双轨**：响应 `prefers-reduced-motion: reduce`，开启时缩短或取消非必要过渡动画，确保布局重排与交互结果一致。

---

## 4. 体验性能与资源底线

- **加载时效**：在线首屏目标 `< 3s`（硬上限 `≤ 180s`），避免首屏拉取未压缩大图或大体积字体。
- **交互响应**：用户操作后的主线程响应 `≤ 1s`（1,000 ms）。
- **推演等待**：单次实验模拟/静置等待动画时长 `≤ 10s`（10,000 ms）；若模拟真实长耗时过程（如静置 2 分钟、观察数天），须用快进压缩在 10 秒内并在界面明确标注时间尺度。
- **资源与渲染控制**：图片资源优先使用压缩后的 `.webp` / `.png`，避免冗余未引用素材，保持 DOM 与动画轻量化流畅运行。

---

## 5. 环境验证核对清单

- [ ] 页面作为 HTTPS 顶层文档运行，无明文 `http://` 混合内容，未依赖不可控的第三方公网 CDN，未在子 `<iframe>` 中直连宿主。
- [ ] JS 无 Cr97+ 高版本 API（`structuredClone`、`Object.groupBy`、`Promise.withResolvers`、`AbortSignal.timeout/any`、RegExp `/v`、`.inert`、`showPopover` 等）；数组/Set 新方法已确认兼容或已转译。
- [ ] CSS 无 10 项 Cr99+ 禁区特性，无 `#FF00CC`，优先复用宿主预装字体。
- [ ] Viewport 禁缩放、5 项 CSS 守卫、3 项 JS 拦截齐全；无 HTML5 DnD、无文本输入控件、无嵌套按钮、无非白名单 Emoji。
- [ ] 首屏加载轻快，交互响应 `≤ 1s`，单次推演等待 `≤ 10s`。
