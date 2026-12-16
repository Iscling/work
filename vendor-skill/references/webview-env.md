# 学习机场景与 WebView 环境限制

本规范适用于**全部实验类型**，定义实验在学习机 Android WebView 离线运行必须满足的内核兼容、平板交互、打包结构与性能底线。

---

## 1. WebView 最低内核基线（Chromium 94）

学习机 Android WebView 客户端确认的**最低内核为 Chromium 94**。产出的最终运行代码必须严格兼容 Cr94，避免在老机型白屏。

### 1.1 JavaScript 规则

- **允许**：ES2022 经典脚本及 Cr94 原生 API（如 `async/await`、`?.`、`??`、`{...obj}`、类字段、`Object.values/entries/fromEntries/hasOwn`、`ResizeObserver`、`AbortController`、`PointerEvent` 等）。
- **禁止（Cr97+ 高版本语法与 API，触发即可能白屏）**：
  - `<script type="module">`、ESM `import`/`export`、顶层 `await`（离线 WebView 下存在 CORS 阻断风险，须产出经典脚本）。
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
  8. CSS 原生 `&` 嵌套语法（Cr112+/120+，预处理展开后的产物除外）
  9. `text-wrap: balance` / `text-wrap: pretty`（Cr114+）
  10. `@scope` / `:popover-open`（Cr114+/118+）
- **其他样式禁令**：
  - 禁止随包通过 `@font-face` 嵌入字体文件（直接复用学习机预装的 `HYZhengYuan` 及系统回退字体栈，避免包体膨胀）。
  - 禁止将设计稿标注色 `#FF00CC` 带入最终界面。
  - 尽量避免在运行时通过 `document.createElement('style')` 动态拼接未校验的高版本 CSS。

---

## 2. 离线运行与交付打包规范

- **零外部网络依赖**：最终产物内严禁存在任何 `http://` 或 `https://` 外链资源（CDN 脚本、外链字体、在线图片、接口请求），确保纯离线完整可玩。
- **相对路径引用**：允许单文件或包含 `js/`、`css/`、`assets/`、`audio/` 等子目录的多文件离线包，所有资源均使用相对路径（如 `./assets/...`）。
- **离线加载说明**：若学习机侧按 `file://` 加载离线包，浏览器可能会限制相对路径 `fetch()` 及跨源 Canvas `getImageData()`，编写纯本地数据或像素读取逻辑时需留意或提前与我方确认加载方式。
- **ZIP 根目录平铺**：交付压缩包须为标准 PKZIP（UTF-8 编码），解压根目录**直接可见 `index.html`**；严禁在最外层多包一层目录、严禁包含 `..` 路径穿越、`.DS_Store`、`Thumbs.db` 或嵌套 `.zip`。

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

- **加载时效**：离线首屏目标 `< 3s`（硬上限 `≤ 180s`）。
- **交互响应**：用户操作后的主线程响应 `≤ 1s`（1,000 ms）。
- **推演等待**：单次实验模拟/静置等待动画时长 `≤ 10s`（10,000 ms）；若模拟真实长耗时过程（如静置 2 分钟、观察数天），须用快进压缩在 10 秒内并在界面明确标注时间尺度。
- **包体与渲染控制**：图片资源优先使用压缩后的 `.webp` / `.png`，避免冗余未引用素材随包打包，保持 DOM 与动画轻量化流畅运行。

---

## 5. 环境验证核对清单

- [ ] 最终产物零外部 `http(s)://` 链接，无 `<script type="module">` 与顶层 `await`。
- [ ] JS 无 Cr97+ 高版本 API（`structuredClone`、`Object.groupBy`、`Promise.withResolvers`、`AbortSignal.timeout/any`、`.inert`、`showPopover` 等）；数组/Set 新方法已确认兼容或已转译。
- [ ] CSS 无 10 项 Cr99+ 禁区特性，无随包 `@font-face`，无 `#FF00CC`。
- [ ] Viewport 禁缩放、5 项 CSS 守卫、3 项 JS 拦截齐全；无 HTML5 DnD、无文本输入控件、无嵌套按钮、无非白名单 Emoji。
- [ ] 交互响应 `≤ 1s`，单次推演等待 `≤ 10s`。
- [ ] 交付 ZIP 为根目录平铺（直接见 `index.html`），无多余顶层文件夹与系统垃圾文件。
