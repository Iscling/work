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

- 自动门禁：静态 `PASS`；运行时 G14 `FAIL`；G18 / G19 `INCOMPLETE`（1.0.0 契约没有器材绑定，量不到器材命中框与响应）；素材核对 `SKIP`（无 `assets/`）。
- 结论：`FAIL`——**这是预期结果，不是回归**。样板是 1.0.0 存量，交互契约未绑定器材，G14 判「未操作即可推进」。
- 退出码：`1`。
- 默认输出即本目录的 `reports/` 与 `shots/`。

> 1.1.0 资源（`lesson.json` 每步带 `operation` / `equipmentRef`，场景带 `data-equipment="eq_xxx"`）才可能拿到 G14 / G18 / G19 全绿。样板升级前，本目录只证明门禁链路能跑，不证明交付合格。

## 不要照抄的地方

- `lesson.json` 的知识点、任务描述、总结卡片都是占位内容，不能直接上课。
- 器材是 CSS 色块，不是真实模型；真实资源需要 WebP / SVG 素材与 `_source/assets.sha256`。
- 没有 `assets/`，因此素材基线与 poster 首帧链路在本样板中未被执行。
