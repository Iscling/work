# 壳（shell）

外壳只负责**布局、导航、任务板块、状态机、Toast、引导、重置、拖拽收尾**，不包含任何学科实验内容。

| 文件 | 作用 |
|---|---|
| `shell.html` | 结构：导航 / 任务板块 / 操作区三区 / 弹窗 / 引导手 |
| `shell.css` | 25:75 双栏、三档响应式、44px 控件、安全区、单行 Toast |
| `shell.js` | 加载 `lesson.json`、渲染、状态机、Toast 优先级、引导、拖拽松手 |

## 用法

1. 把三个文件复制到资源根目录，`shell.html` 改名为 `index.html`。
2. 同级放 `lesson.json`（通过 `schema/lesson.schema.json` 校验）。若资源要用 `file://` 直接打开（打包进客户端），在 `shell.js` 之前内联一份 `window.__LESSON__ = {...}`；壳优先用它，不再发请求。
3. 实验内容用 `Lab.mount(function (container, task, step) { ... })` 挂载；壳在每次状态变化时回调。回调会重复触发（收起 / 展开 / 重置），实现需自身幂等。可在 `lesson.json` 加载完成前调用（此时只登记回调，不立即渲染）。
4. 需要自己清理实验状态时调用 `Lab.onReset(function () { ... })`；壳在「重置实验」确认后、重新渲染前回调。
5. 需要拖拽时调用 `Lab.bindDrag(sourceEl, targetEl, function (hit) { ... })`，壳负责捕获、移动、接触判定、吸附/回位与全部结束路径清理。

```html
<script>
  Lab.mount(function (container, task, step) {
    container.innerHTML = '<div id="target">目标</div><div id="source">器材</div>';
    Lab.bindDrag(document.getElementById('source'), document.getElementById('target'), function (hit) {
      if (hit) { /* 标记成功，调用流程 */ }
    });
  });
</script>
```

## 壳已实现的 v2 约束

- 导航 76px；`64px 1fr 64px` / `132px 1fr 132px`；标题 16px 居中。
- 双栏 25:75；任务板块 320–480 / 300–320 / 280–300；栏间距 16px；内容区最小宽 760px。
- 任务名称 15px、描述 14px、状态 12px；多行 1.5 行高。
- 三区：`lab__top` / `lab__safe` / `lab__bottom`；居中误差可用 `Lab.centered()` 校验。
- Toast：单行、620px、3s、操作反馈优先于提示、同级取最新、不补播。
- 引导手：96px、空闲 5s、点击 3×650ms、拖拽 1×2s、交互即中断。
- 重置：`experiment` / `step` / `none` 三选一，实验重置带确认弹窗。
- 拖拽：Pointer Events + `setPointerCapture` + `touch-action: none`；`pointerup` / `pointercancel` / `lostpointercapture` / `blur` / `visibilitychange` 全部收尾。

## 不包含

- 学科实验内容、具体器材与判定规则（由资源实现）。
- 热区高亮、器材名称展示（外部规范暂不规定，`visual.* = "unspecified"`）。
- 运行时门禁（需浏览器，见 `工具/README.md`）。

## 调试

打开 `壳/shell.html` 会加载同级 `lesson.json`；用 `file://` 打开时回退内置 demo。运行 `Lab.state` 可查看当前状态，`Lab.centered(el, container)` 可测居中误差。
