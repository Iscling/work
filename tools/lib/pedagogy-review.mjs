import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { basename, resolve } from 'path';
import { ROOT_DIR, WORKFLOW_VERSION } from './common.mjs';
import { validateContent } from './content-validator.mjs';

const GRADE_LABEL = {
  'primary-3-6': '小学科学 3–6 年级',
  'middle-7-9': '初中（7–9 年级）',
  'high-10-12': '高中（10–12 年级）'
};

const SUBJECT_LABEL = {
  'primary-science': '小学科学',
  biology: '生物学',
  physics: '物理学',
  chemistry: '化学',
  science: '综合科学'
};

const REPORT_LABELS = [
  { key: 'purpose', label: '实验目的' },
  { key: 'process', label: '实验过程' },
  { key: 'phenomenon', label: '实验现象' },
  { key: 'conclusion', label: '实验结论' },
  { key: 'cautions', label: '注意事项' }
];

function extractStageToasts(stageJs) {
  if (!stageJs) return [];
  const msgs = [];
  const seen = new Set();
  const re = /message\s*:\s*['"]([^'"]{2,120})['"]/g;
  let m;
  while ((m = re.exec(stageJs)) !== null) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      msgs.push(m[1]);
    }
  }
  return msgs;
}

/**
 * 自动产出面向教研老师的一页《教研审核自查单》reports/<expId>/pedagogy-review.md
 */
export function generatePedagogyReview({ expId, content, stageJsPath, assetSheetPath, zipPath, zipBytes, stepShots = [], g8Metrics, hardPassed, hardTotal }) {
  const reportDir = resolve(ROOT_DIR, 'reports', expId);
  mkdirSync(reportDir, { recursive: true });
  const outPath = resolve(reportDir, 'pedagogy-review.md');

  const meta = (content && content.meta) || {};
  const tasks = (content && content.tasks) || [];
  const equipAssets = (content && content.equipmentAssets) || [];
  const summary = (content && content.summary) || {};
  const validation = validateContent(content);
  const warnings = validation.warnings || [];

  let stageJs = '';
  if (stageJsPath && existsSync(stageJsPath)) {
    stageJs = readFileSync(stageJsPath, 'utf8');
  }
  const toasts = extractStageToasts(stageJs);

  const lines = [];
  lines.push(`# 教研审核自查单 · ${meta.title || expId}`);
  lines.push('');
  lines.push(`> 自动生成自 \`science-lab-workflow\` 工作流（v${WORKFLOW_VERSION}），对照 [specs/pedagogy-and-qa-standard.md](../../specs/pedagogy-and-qa-standard.md) 与 [specs/equipment-realism-standard.md](../../specs/equipment-realism-standard.md)。`);
  lines.push('');

  // 1. 基础信息与变量控制
  lines.push('## 一、学段适配、教学目标与变量控制');
  lines.push('');
  lines.push('| 项目 | 内容 |');
  lines.push('| --- | --- |');
  lines.push(`| 实验名称 / ID | **${meta.title || '未填'}** (\`${meta.id || expId}\`) |`);
  lines.push(`| 学科 / 学段 | ${SUBJECT_LABEL[meta.subject] || meta.subject || '待补充'} / ${GRADE_LABEL[meta.gradeBand] || meta.gradeBand || '待补充'} |`);
  lines.push(`| 参考教材章节 | ${meta.textbookRef || '待补充（小科优先教科/苏教/大象版，生物按最新课标）'} |`);
  lines.push(`| 教学目标 | ${meta.learningGoal || '待补充'} |`);
  lines.push(`| 核心探究问题 | ${meta.coreQuestion || '待补充'} |`);
  lines.push(`| 顶部总览简介 | ${meta.subtitle || '（无）'} |`);
  lines.push(`| 层级 / 重置 / 视觉模式 | \`${validation.computedHierarchy || 'single'}\` / \`${meta.resetMode || '?'}\` / \`${meta.visualMode || 'photorealistic'}\` |`);

  if (meta.variables && typeof meta.variables === 'object') {
    lines.push(`| 自变量（改变条件） | ${meta.variables.independent || '未填'} |`);
    lines.push(`| 因变量（观察指标） | ${meta.variables.dependent || '未填'} |`);
    const ctrl = Array.isArray(meta.variables.controlled) ? meta.variables.controlled.join('；') : '';
    lines.push(`| 控制变量（相同且适宜） | ${ctrl || '未填'} |`);
  } else {
    lines.push('| 变量控制声明 | 未声明 `meta.variables`（若为对照探究实验请补充自变量/因变量/控制变量） |');
  }
  lines.push('');

  // 2. AI 器材素材复核
  lines.push('## 二、实验器材与 AI 素材科学复核（教研红线 10）');
  lines.push('');
  if (meta.visualMode === 'schematic-only') {
    lines.push(`- 视觉模式为 \`schematic-only\`（理由：${meta.schematicReason || '未填'}）。请确认本实验是否确实属于纯抽象示意而非实体实验室器材。`);
  } else {
    if (assetSheetPath && existsSync(assetSheetPath)) {
      lines.push(`- **素材科学核验拼图板**：\`reports/${expId}/assets-review-sheet.png\`（请逐件确认形制、试剂色、液位、取材部位、比例与零 AI 伪影）`);
    } else {
      lines.push('- **素材科学核验拼图板**：尚未生成，请运行 `python3 tools/make-asset-review-sheet.py ' + expId + '`');
    }
    lines.push('');
    lines.push('| # | 器材名称 | 专业形制规格 | 视角 | 素材文件 |');
    lines.push('| --- | --- | --- | --- | --- |');
    equipAssets.forEach((ea, i) => {
      lines.push(`| ${i + 1} | ${ea.name || ''} | ${ea.spec || ''} | \`${ea.perspective || ''}\` | \`${ea.asset || ''}\` |`);
    });
  }
  lines.push('');

  // 3. 逐步文案与防答案前置全览
  lines.push('## 三、步骤交互与文本全览（防答案前置 / 防机械操作 / 术语统一）');
  lines.push('');
  lines.push('| 步骤 | 标题 | 交互原语 | 学生可见操作指引 | 子步骤 / 数据块 |');
  lines.push('| --- | --- | --- | --- | --- |');
  tasks.forEach((t, idx) => {
    const kind = t.interaction ? `${t.interaction.kind}${t.interaction.target ? `(${t.interaction.target})` : ''}` : '未声明';
    const subText = Array.isArray(t.substeps) && t.substeps.length
      ? t.substeps.map((s, si) => `${si + 1}.${s.title}`).join(' / ')
      : '单层步骤';
    const extras = [];
    if (t.infoBlock) extras.push(`信息块:${t.infoBlock.title || '有'}`);
    if (t.tableBlock) extras.push(`表格:${t.tableBlock.title || '有'}`);
    const desc = String(t.description || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    lines.push(`| ${idx + 1} | ${t.title || ''} | \`${kind}\` | ${desc} | ${subText}${extras.length ? ' [' + extras.join(', ') + ']' : ''} |`);
  });
  lines.push('');

  if (toasts.length > 0) {
    lines.push('### 舞台误操作防呆与提示语（Toast 列表）');
    lines.push('');
    toasts.forEach((msg, i) => {
      lines.push(`${i + 1}. ${msg}`);
    });
    lines.push('');
  }

  // 4. 实验报告单（总结页）原文
  lines.push('## 四、实验报告单（完成总结页）原文核对');
  lines.push('');
  lines.push(`- **报告标题**：${summary.title || '未填'}`);
  lines.push(`- **一句话核心结论**：${summary.coreConclusion || '未填'}`);
  if (summary.report && typeof summary.report === 'object') {
    for (const slot of REPORT_LABELS) {
      if (summary.report[slot.key]) {
        lines.push(`- **${slot.label}**：${summary.report[slot.key]}`);
      }
    }
  } else if (Array.isArray(summary.conclusionCards)) {
    summary.conclusionCards.forEach((c) => {
      lines.push(`- **${c.title}**：${c.content}`);
    });
  }
  lines.push('');

  // 5. 自动扫描结果与智慧教育平台响应指标
  lines.push('## 五、自动化门禁与教研自查线索');
  lines.push('');
  lines.push(`- **离线单页成品**：\`dist/${expId}/index.html\``);
  if (zipPath) {
    lines.push(`- **平台交付压缩包**：\`dist/${expId}/${expId}.zip\`（${(zipBytes / 1024).toFixed(1)} KB，根目录平铺含 \`index.html\`）`);
  }
  lines.push(`- **工程硬门通过情况**：\`${hardPassed}/${hardTotal}\``);
  if (g8Metrics) {
    lines.push(`- **首屏加载耗时**：\`${g8Metrics.loadMs} ms\`（标准 ≤ 180,000 ms）`);
    lines.push(`- **人机交互响应耗时**：\`${g8Metrics.interactionMs} ms\`（标准 ≤ 1,000 ms）`);
    lines.push(`- **舞台脚本最大单次推演延时**：\`${g8Metrics.maxTimerMs} ms\`（标准 ≤ 10,000 ms）`);
    lines.push(`- **单页体积 / DOM 节点数**：\`${(g8Metrics.bytes / 1024).toFixed(1)} KB\` / \`${g8Metrics.domCount}\` 节点`);
  }
  if (Array.isArray(stepShots) && stepShots.length > 0) {
    lines.push(`- **关键交互态/试错态自动截图**：\`reports/${expId}/shots/\`（${stepShots.map(s => '`' + basename(s) + '`').join('、')}）`);
  }
  lines.push('');
  if (warnings.length === 0) {
    lines.push('- **自动化教研语义告警**：0 项（学段元数据、防重复、防绝对化、防模拟冒充实测均已通过初步机检）。');
  } else {
    lines.push(`- **自动化教研语义告警（共 ${warnings.length} 项，请人工核对）**：`);
    warnings.forEach((w) => {
      lines.push(`  - \`[${w.code}]\` (${w.field}) ${w.message} → ${w.fix}`);
    });
  }
  lines.push('');

  // 6. 教研人工终审签核清单
  lines.push('## 六、教研审核签核清单（P0 / P1 / P2）');
  lines.push('');
  lines.push('- [ ] **P0 科学准确性**：概念、原理、器材结构（试剂色/酒精液位/取材部位/比例/方向）、现象趋势、结论适用边界准确无误。');
  lines.push('- [ ] **P0 红线 04–05**：结论未将条件性规律绝对化；未将程序模拟结果冒充真实实测数据。');
  lines.push('- [ ] **P0 红线 06–08**：关键变量控制完整；学生观察记录前无**答案前置**；系统未替代学生自主观察与判断。');
  lines.push('- [ ] **P0 红线 09–10**：无诱导危险操作设计；已逐件复核 `assets-review-sheet.png` 确认 AI 生成素材科学无误。');
  lines.push('- [ ] **P1 交互与文本**：每步交互紧扣教学目标、无机械凑步与无关工具、异常操作试错反馈合理、无语病及重复提示、总结报告单无“自由探索”。');
  lines.push('- [ ] **P2 视觉与端测**：对照 `reports/' + expId + '/shots/*.png` 确认排版无遮挡截断，并安排学习机实机 `HYZhengYuan` 字体与触控终核。');
  lines.push('');

  writeFileSync(outPath, lines.join('\n'), 'utf8');
  return { outPath, warnings };
}
