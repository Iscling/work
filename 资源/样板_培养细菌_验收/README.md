# 样板资源验收包 · 培养并观察细菌菌落

**这是工程样板的验收留档，不是可交付的教学资源。** 上机包在 `资源/样板_培养细菌/`，结论只证明“壳 + 契约 + 自动门禁”能跑通；真实资源必须替换 `lesson.json` 与实验内容，并按 `模板/00–03` 重做设计。

## 两个包

| 包 | 目录 | 内容 |
|---|---|---|
| 上机包 | `资源/样板_培养细菌/` | `index.html`、`lesson.json` |
| 验收包 | `资源/样板_培养细菌_验收/` | 本说明、`shots/`、`reports/` |

上机包内只有运行期文件，不含截图与报告；本目录不进学习机。

## 结构

| 文件 | 说明 |
|---|---|
| `shots/` | 六视口 × 七状态，42 张 |
| `reports/` | `verify` / `runtime` / `acceptance` / `master-diff` 四份 JSON |

上机包的 `lesson.json` 为两个任务、三个步骤，`resetMode=step`，`taskHierarchyMode=single`。

## 期望结果

```bash
node 工具/一键验收.mjs 资源/样板_培养细菌
```

- 自动门禁：15 个 G 门禁 `PASS`；素材核对 `SKIP`（无 `assets/`）。
- 结论：`PENDING_REVIEW`；G00 / G05 / G07 / G17 等独立验收人签字后才可能升 `PASS`。
- 退出码：`0`。
- 默认输出即本目录的 `reports/` 与 `shots/`。

## 不要照抄的地方

- `lesson.json` 的知识点、任务描述、总结卡片都是占位内容，不能直接上课。
- 器材是 CSS 色块，不是真实模型；真实资源需要 WebP / SVG 素材与 `_source/assets.sha256`。
- 没有 `assets/`，因此素材基线与 poster 首帧链路在本样板中未被执行。
