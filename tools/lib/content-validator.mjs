import { makeIssue } from './common.mjs';

const VALID_EXPERIMENT_TYPES = ['task-experiment'];
const VALID_RESET_MODES = ['experiment', 'step', 'none'];
const VALID_VISUAL_MODES = ['photorealistic', 'schematic-only'];
const VALID_PERSPECTIVES = ['front', 'top-down', 'micro'];
const VALID_SUBJECTS = ['primary-science', 'biology', 'physics', 'chemistry', 'science'];
const VALID_GRADE_BANDS = ['primary-3-6', 'middle-7-9', 'high-10-12'];
const VALID_ENGINES = ['variable-lab', 'lens', 'turntable-anatomy'];
const VALID_REPORT_KEYS = ['purpose', 'process', 'phenomenon', 'conclusion', 'cautions'];
const VALID_INTERACTION_KINDS = [
  'equipment-click',
  'equipment-drag',
  'equipment-draw',
  'top-switch',
  'blocking-button',
  'slider-control',
  'qa'
];
const VALID_TONES = ['default', 'success', 'warning', 'danger', 'blue'];

function normalizeTextForDup(str) {
  return String(str || '').replace(/[\s，。！？、；：,.!?;:（）()【】\[\]“”"']/g, '').trim();
}

function isNearDuplicate(a, b) {
  const na = normalizeTextForDup(a);
  const nb = normalizeTextForDup(b);
  if (na.length < 8 || nb.length < 8) return false;
  if (na === nb) return true;
  const shorter = na.length <= nb.length ? na : nb;
  const longer = na.length <= nb.length ? nb : na;
  if (shorter.length >= 12 && longer.includes(shorter)) return true;
  return longer.includes(shorter) && (shorter.length / longer.length >= 0.72);
}

/**
 * 零依赖 content.json 结构、写实器材与教研规范校验器（v1.3）
 * 返回 { valid, issues, warnings, computedHierarchy }
 */
export function validateContent(content) {
  const issues = [];
  const warnings = [];

  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    issues.push(makeIssue('SCHEMA_ROOT', 'S0', 'root', 'content.json 必须是 JSON 对象', '提供包含 meta、tasks、summary 的对象'));
    return { valid: false, issues, warnings, computedHierarchy: null };
  }

  // 1. meta 校验
  const meta = content.meta;
  if (!meta || typeof meta !== 'object') {
    issues.push(makeIssue('META_MISSING', 'S1', 'meta', '缺少 meta 对象', '补充 meta.id、meta.title、meta.resetMode'));
  } else {
    if (!meta.id || typeof meta.id !== 'string' || !/^[a-z0-9-]+$/.test(meta.id)) {
      issues.push(makeIssue('META_ID', 'S1', 'meta.id', 'meta.id 必须是小写字母/数字/连字符', '例如 "bacteria-colony"'));
    }
    if (!meta.title || typeof meta.title !== 'string' || meta.title.trim().length < 2 || meta.title.trim().length > 24) {
      issues.push(makeIssue('META_TITLE', 'S1', 'meta.title', 'meta.title 长度需为 2–24 字符', '填写精炼的实验名称'));
    }
    if (meta.experimentType !== undefined && VALID_EXPERIMENT_TYPES.indexOf(meta.experimentType) === -1) {
      issues.push(makeIssue(
        'UNSUPPORTED_EXPERIMENT_TYPE',
        'TYPE-SCOPE',
        'meta.experimentType',
        `当前工作流仅提供 task-experiment（任务式互动实验）UI 规范与锁定壳，暂不支持 "${meta.experimentType}"`,
        '先与产品/教研确认是否改按任务式承接，或待补充该类型专属 UI 规范与锁定壳后再接入'
      ));
    }
    if (VALID_RESET_MODES.indexOf(meta.resetMode) === -1) {
      issues.push(makeIssue(
        'RESET_MODE_REQUIRED',
        'R1',
        'meta.resetMode',
        'meta.resetMode 缺失或非法（严禁留空或默认）',
        '必须先向老师询问确认，并设为 "experiment" | "step" | "none"'
      ));
    }
    if (meta.showBackButton !== undefined && typeof meta.showBackButton !== 'boolean') {
      issues.push(makeIssue('META_BACK_BOOL', 'S1', 'meta.showBackButton', 'showBackButton 必须为布尔值', '设为 true 或 false'));
    }
    if (meta.visualMode !== undefined && VALID_VISUAL_MODES.indexOf(meta.visualMode) === -1) {
      issues.push(makeIssue('META_VISUAL_MODE', 'S1', 'meta.visualMode', `非法视觉模式 "${meta.visualMode}"`, `仅允许 ${VALID_VISUAL_MODES.join(' | ')}`));
    }
    if (meta.visualMode === 'schematic-only' && (!meta.schematicReason || String(meta.schematicReason).trim().length < 6)) {
      issues.push(makeIssue(
        'SCHEMATIC_REASON_REQUIRED',
        'EQ-REALISM',
        'meta.schematicReason',
        '声明 visualMode="schematic-only" 时必须填写不少于 6 字的理由（物理/生物/化学实体器材实验严禁使用纯示意图模式）',
        '改为默认写实模式并配置 equipmentAssets，或如实说明纯抽象示意图场景'
      ));
    }
    if (meta.engines !== undefined) {
      if (!Array.isArray(meta.engines) || meta.engines.some(e => typeof e !== 'string' || VALID_ENGINES.indexOf(e) === -1)) {
        issues.push(makeIssue(
          'META_ENGINES',
          'S1',
          'meta.engines',
          `meta.engines 必须是已注册引擎名数组（允许值：${VALID_ENGINES.join(' | ')}）`,
          '检查 template/engines/ 中已注册的可复用引擎名称'
        ));
      }
    }

    // 1.1 教研适配元数据校验（学段、学科、变量控制）
    if (meta.subject !== undefined && VALID_SUBJECTS.indexOf(meta.subject) === -1) {
      issues.push(makeIssue('META_SUBJECT', 'PEDAGOGY', 'meta.subject', `非法学科 "${meta.subject}"`, `仅允许 ${VALID_SUBJECTS.join(' | ')}`));
    }
    if (meta.gradeBand !== undefined && VALID_GRADE_BANDS.indexOf(meta.gradeBand) === -1) {
      issues.push(makeIssue('META_GRADE_BAND', 'PEDAGOGY', 'meta.gradeBand', `非法学段 "${meta.gradeBand}"`, `仅允许 ${VALID_GRADE_BANDS.join(' | ')}`));
    }
    if (meta.variables !== undefined) {
      const v = meta.variables;
      if (!v || typeof v !== 'object' || Array.isArray(v)) {
        issues.push(makeIssue('META_VARIABLES_OBJ', 'PEDAGOGY', 'meta.variables', 'meta.variables 必须是包含 independent/dependent/controlled 的对象', '按教研标准补充实验变量控制声明'));
      } else {
        if (!v.independent || typeof v.independent !== 'string') {
          issues.push(makeIssue('META_VARIABLES_IND', 'PEDAGOGY', 'meta.variables.independent', '变量声明缺少自变量 independent', '写明本实验唯一改变的自变量'));
        }
        if (!v.dependent || typeof v.dependent !== 'string') {
          issues.push(makeIssue('META_VARIABLES_DEP', 'PEDAGOGY', 'meta.variables.dependent', '变量声明缺少因变量 dependent', '写明本实验观察或测量的因变量'));
        }
        if (v.controlled !== undefined && (!Array.isArray(v.controlled) || v.controlled.some(c => typeof c !== 'string' || !c.trim()))) {
          issues.push(makeIssue('META_VARIABLES_CTRL', 'PEDAGOGY', 'meta.variables.controlled', '控制变量 controlled 必须为非空字符串数组', '列出需保持相同且适宜的无关变量'));
        }
      }
    }

    const missingPedMeta = [];
    if (!meta.subject) missingPedMeta.push('subject');
    if (!meta.gradeBand) missingPedMeta.push('gradeBand');
    if (!meta.learningGoal) missingPedMeta.push('learningGoal');
    if (!meta.coreQuestion) missingPedMeta.push('coreQuestion');
    if (missingPedMeta.length > 0) {
      warnings.push(makeIssue(
        'PEDAGOGY_META_INCOMPLETE',
        'PEDAGOGY',
        'meta',
        `建议补齐教研适配字段: ${missingPedMeta.join(', ')}`,
        '参照 specs/pedagogy-and-qa-standard.md 声明学科、学段、教学目标与核心问题'
      ));
    }
  }

  // 2. tasks 校验 + 多步骤模式门禁
  const tasks = content.tasks;
  let computedHierarchy = 'single';
  if (!Array.isArray(tasks) || tasks.length < 1 || tasks.length > 12) {
    issues.push(makeIssue('TASKS_ARRAY', 'S2', 'tasks', 'tasks 必须包含 1–12 个任务/步骤', '补充合法的 tasks 数组'));
  } else {
    const taskIds = new Set();
    const allHaveMultiSub = tasks.every(t => t && Array.isArray(t.substeps) && t.substeps.length >= 2);
    const anyHasSub = tasks.some(t => t && Array.isArray(t.substeps) && t.substeps.length > 0);
    computedHierarchy = allHaveMultiSub ? 'multi-step' : 'single';

    if (anyHasSub && !allHaveMultiSub) {
      issues.push(makeIssue(
        'MULTISTEP_PARTIAL',
        'R-MULTI',
        'tasks[].substeps',
        '存在部分任务含 substeps 但并非所有任务均 >= 2 个内部步骤',
        '按 multi-step-mode.md 门禁：要么确保每个任务都有 >= 2 个 substeps，要么移除全部 substeps 回退单层模式'
      ));
    }

    if (meta && meta.hierarchyMode && meta.hierarchyMode !== computedHierarchy) {
      issues.push(makeIssue(
        'HIERARCHY_MISMATCH',
        'R-MULTI',
        'meta.hierarchyMode',
        `声明的 hierarchyMode="${meta.hierarchyMode}" 与实际任务结构计算结果 "${computedHierarchy}" 不一致`,
        `修改为 "${computedHierarchy}" 或调整任务内部步骤数`
      ));
    }

    let equipDirectCount = 0;
    tasks.forEach((t, idx) => {
      const path = `tasks[${idx}]`;
      if (!t || typeof t !== 'object') {
        issues.push(makeIssue('TASK_OBJ', 'S2', path, '任务项必须是对象', '补充 id、title、interaction'));
        return;
      }
      if (!t.id || typeof t.id !== 'string') {
        issues.push(makeIssue('TASK_ID', 'S2', `${path}.id`, '缺少任务 id', '提供唯一字符串 id'));
      } else if (taskIds.has(t.id)) {
        issues.push(makeIssue('TASK_ID_DUP', 'S2', `${path}.id`, `任务 id "${t.id}" 重复`, '确保所有任务 id 唯一'));
      } else {
        taskIds.add(t.id);
      }

      if (!t.title || typeof t.title !== 'string') {
        issues.push(makeIssue('TASK_TITLE', 'S2', `${path}.title`, '缺少任务标题', '补充简洁标题'));
      }

      // 教研检查：顶部简介与步骤说明不得重复；前置步骤防答案前置
      if (meta && meta.subtitle && t.description && isNearDuplicate(meta.subtitle, t.description)) {
        warnings.push(makeIssue(
          'PEDAGOGY_DUP_COPY',
          'PEDAGOGY',
          `${path}.description`,
          '步骤说明与 meta.subtitle 高度重复（教研审校忌重复提示）',
          '精简为当前步专属的动作指令，去掉与总览重复的句子'
        ));
      }
      if (idx === 0 && t.description && /(结论是|由此得出|证明了|说明.*喜欢|说明.*趋光)/.test(t.description)) {
        warnings.push(makeIssue(
          'PEDAGOGY_SPOILER_RISK',
          'PEDAGOGY',
          `${path}.description`,
          '首步说明疑似提前揭示实验结论（教研红线 07：严禁答案前置）',
          '改写为客观操作引导，让学生在后续观察与记录中自主得出结论'
        ));
      }
      if (t.description && /(实测数据|实测结果)/.test(t.description)) {
        warnings.push(makeIssue(
          'PEDAGOGY_SIMULATED_AS_REAL',
          'PEDAGOGY',
          `${path}.description`,
          '文案出现“实测数据/实测结果”（教研红线 05：不得将模拟结果冒充真实实测）',
          '改为“观察记录”或“实验记录数据”'
        ));
      }

      // 校验 substeps
      if (Array.isArray(t.substeps) && t.substeps.length > 0) {
        const subIds = new Set();
        t.substeps.forEach((sub, sIdx) => {
          const sp = `${path}.substeps[${sIdx}]`;
          if (!sub || !sub.id || !sub.title) {
            issues.push(makeIssue('SUBSTEP_FIELDS', 'S2', sp, '子步骤必须含 id 与 title', '补充子步骤 id 和 title'));
          } else if (subIds.has(sub.id)) {
            issues.push(makeIssue('SUBSTEP_DUP', 'S2', sp, `子步骤 id "${sub.id}" 重复`, '确保子步骤 id 唯一'));
          } else {
            subIds.add(sub.id);
          }
        });
      }

      // C14：进行中卡片严禁同时堆叠 infoBlock 与 tableBlock（每卡至多 1 个数据模块）
      if (t.infoBlock && t.tableBlock) {
        issues.push(makeIssue(
          'TASK_CARD_OVERLOAD',
          'C14-PANEL',
          path,
          '同一任务卡片禁止同时包含 infoBlock 与 tableBlock（违反 task-panel-and-content.md §3 与 C14 信息克制约束）',
          '按教学重点二选一保留信息块或表格块，或拆分为相邻步骤'
        ));
      }

      // 校验嵌入文字信息块
      if (t.infoBlock) {
        const ib = t.infoBlock;
        if (!Array.isArray(ib.items) || ib.items.length === 0) {
          issues.push(makeIssue('INFOBLOCK_ITEMS', 'S3', `${path}.infoBlock`, 'infoBlock.items 不能为空', '至少提供 1 条信息'));
        } else {
          ib.items.forEach((it, ii) => {
            if (!it || typeof it.value !== 'string') {
              issues.push(makeIssue('INFOBLOCK_VAL', 'S3', `${path}.infoBlock.items[${ii}]`, 'infoBlock 项必须含字符串 value', '补充文字值'));
            }
            if (it && it.tone && VALID_TONES.indexOf(it.tone) === -1) {
              issues.push(makeIssue('INFOBLOCK_TONE', 'S3', `${path}.infoBlock.items[${ii}].tone`, `非法语义色 tone="${it.tone}"`, `仅允许 ${VALID_TONES.join('/')}`));
            }
          });
        }
      }

      // 校验嵌入表格块（2-4 列）
      if (t.tableBlock) {
        const tb = t.tableBlock;
        if (!Array.isArray(tb.columns) || tb.columns.length < 2 || tb.columns.length > 4) {
          issues.push(makeIssue('TABLE_COLS', 'S3', `${path}.tableBlock.columns`, '规范要求嵌入表格必须为 2–4 列', '调整 columns 数量至 2–4 列'));
        }
        if (!Array.isArray(tb.rows)) {
          issues.push(makeIssue('TABLE_ROWS', 'S3', `${path}.tableBlock.rows`, 'tableBlock.rows 必须是数组', '提供行数据数组（初始可为空数组）'));
        }
      }

      // Q5：轻量交互保真声明（器材优先，按钮举证）
      if (!t.interaction || typeof t.interaction !== 'object') {
        issues.push(makeIssue(
          'INTERACTION_MISSING',
          'Q5-FIDELITY',
          `${path}.interaction`,
          '缺少轻量 interaction 交互保真声明',
          `补充 { kind: "${VALID_INTERACTION_KINDS.join('|')}", target? / reason? }`
        ));
      } else {
        const k = t.interaction.kind;
        if (VALID_INTERACTION_KINDS.indexOf(k) === -1) {
          issues.push(makeIssue('INTERACTION_KIND', 'Q5-FIDELITY', `${path}.interaction.kind`, `非法交互类型 "${k}"`, `允许值：${VALID_INTERACTION_KINDS.join(', ')}`));
        }
        if (k === 'equipment-click' || k === 'equipment-drag' || k === 'equipment-draw') {
          equipDirectCount++;
          if (!t.interaction.target || typeof t.interaction.target !== 'string') {
            issues.push(makeIssue('INTERACTION_TARGET', 'Q5-FIDELITY', `${path}.interaction.target`, '器材直操步骤必须指明目标器材标识 target', '填写器材元素 data-tx-equip 标识'));
          }
        }
        if (k === 'blocking-button' && (!t.interaction.reason || t.interaction.reason.trim().length < 4)) {
          issues.push(makeIssue(
            'BUTTON_NEEDS_REASON',
            'Q5-FIDELITY',
            `${path}.interaction.reason`,
            '使用 blocking-button 替代直操器材必须填写教学/流程举证 reason',
            '说明为何此步需用底部居中阻断按钮（例如“完成装配后正式开启恒温培养计时”）'
          ));
        }
      }
    });

    if (equipDirectCount === 0) {
      issues.push(makeIssue(
        'NO_EQUIPMENT_INTERACTION',
        'Q5-FIDELITY',
        'tasks',
        '整个实验没有任何一步属于器材直操（equipment-click / drag / draw），存在退化为“全按钮伪互动课件”风险',
        '至少将核心实验动作设计为直接点击/拖拽/绘制右侧安全区器材'
      ));
    }
  }

  // 3. 专业真实实验器材素材清单校验（默认强制 photorealistic，防止退化为简陋卡通 SVG）
  const isSchematicOnly = meta && meta.visualMode === 'schematic-only';
  const equipAssets = content.equipmentAssets;
  if (!isSchematicOnly) {
    if (!Array.isArray(equipAssets) || equipAssets.length === 0) {
      issues.push(makeIssue(
        'EQUIPMENT_ASSETS_REQUIRED',
        'EQ-REALISM',
        'equipmentAssets',
        '实验器材必须模拟真实专业实验室器材：缺少必填的 equipmentAssets 写实器材清单',
        '按 specs/equipment-realism-standard.md 补充真实器材清单并通过 tools/prepare-asset.py 生成透明 .webp/.png 精灵图'
      ));
    } else {
      const assetIds = new Set();
      equipAssets.forEach((ea, idx) => {
        const ep = `equipmentAssets[${idx}]`;
        if (!ea || typeof ea !== 'object') {
          issues.push(makeIssue('EQUIPMENT_ASSET_OBJ', 'EQ-REALISM', ep, '器材声明项必须是对象', '填写 id、name、spec、asset、perspective'));
          return;
        }
        if (!ea.id || typeof ea.id !== 'string') {
          issues.push(makeIssue('EQUIPMENT_ASSET_ID', 'EQ-REALISM', `${ep}.id`, '缺少器材唯一 id', '例如 "beaker-250ml"'));
        } else if (assetIds.has(ea.id)) {
          issues.push(makeIssue('EQUIPMENT_ASSET_DUP', 'EQ-REALISM', `${ep}.id`, `器材 id "${ea.id}" 重复`, '保证唯一 id'));
        } else {
          assetIds.add(ea.id);
        }
        if (!ea.name || typeof ea.name !== 'string' || ea.name.trim().length < 2) {
          issues.push(makeIssue('EQUIPMENT_ASSET_NAME', 'EQ-REALISM', `${ep}.name`, '缺少专业实验室器材名称', '如“250 mL 高硼硅玻璃烧杯”'));
        }
        if (!ea.spec || typeof ea.spec !== 'string' || ea.spec.trim().length < 6) {
          issues.push(makeIssue('EQUIPMENT_ASSET_SPEC', 'EQ-REALISM', `${ep}.spec`, '缺少具体专业形制规格说明（不少于 6 字）', '写明材质与关键实验室结构特征（如倾倒嘴、刻度线、棉塞等）'));
        }
        if (!ea.asset || typeof ea.asset !== 'string' || !/\.(?:webp|png)$/i.test(ea.asset)) {
          issues.push(makeIssue(
            'EQUIPMENT_ASSET_RASTER',
            'EQ-REALISM',
            `${ep}.asset`,
            `器材素材 "${ea.asset || ''}" 必须是棚拍写实透明栅格图（.webp 或 .png），禁止用简陋 .svg 冒充主器材`,
            '通过 image-generator + tools/prepare-asset.py 产出 resources/<id>/assets/*.webp'
          ));
        }
        if (!ea.perspective || VALID_PERSPECTIVES.indexOf(ea.perspective) === -1) {
          issues.push(makeIssue(
            'EQUIPMENT_ASSET_PERSPECTIVE',
            'EQ-REALISM',
            `${ep}.perspective`,
            `器材视角 "${ea.perspective || ''}" 缺失或非法`,
            `必须声明统一视角：${VALID_PERSPECTIVES.join(' | ')}`
          ));
        }
      });
    }
  }

  // 4. summary 完成总结校验（优先支持教研标准实验报告单 summary.report，并向后兼容 conclusionCards）
  const summary = content.summary;
  if (!summary || typeof summary !== 'object') {
    issues.push(makeIssue('SUMMARY_MISSING', 'S4', 'summary', '缺少 summary 完成总结声明', '补充 title、coreConclusion 与 report(实验现象/结论/注意事项)'));
  } else {
    if (!summary.title || typeof summary.title !== 'string') {
      issues.push(makeIssue('SUMMARY_TITLE', 'S4', 'summary.title', '缺少完成总结弹窗标题', '填写实验完成标题'));
    }
    if (!summary.coreConclusion || typeof summary.coreConclusion !== 'string') {
      issues.push(makeIssue('SUMMARY_CORE', 'S4', 'summary.coreConclusion', '缺少核心结论 coreConclusion', '补充一句话核心实验结论'));
    }

    const summaryTexts = [summary.title || '', summary.coreConclusion || ''];
    let cardCount = 0;

    if (summary.report !== undefined) {
      if (!summary.report || typeof summary.report !== 'object' || Array.isArray(summary.report)) {
        issues.push(makeIssue('SUMMARY_REPORT_OBJ', 'S4', 'summary.report', 'summary.report 必须是对象', '按教研标准提供 phenomenon / conclusion / cautions（可选 purpose / process）'));
      } else {
        const keys = Object.keys(summary.report);
        for (const k of keys) {
          if (VALID_REPORT_KEYS.indexOf(k) === -1) {
            issues.push(makeIssue('SUMMARY_REPORT_KEY', 'S4', `summary.report.${k}`, `非法实验报告单字段 "${k}"`, `仅允许 ${VALID_REPORT_KEYS.join(' | ')}`));
            continue;
          }
          const val = summary.report[k];
          if (typeof val !== 'string' || !val.trim()) {
            issues.push(makeIssue('SUMMARY_REPORT_VAL', 'S4', `summary.report.${k}`, `实验报告单字段 "${k}" 必须为非空字符串`, '填写简洁准确的中文内容或移除空字段'));
          } else {
            cardCount++;
            summaryTexts.push(val);
            if (summary.coreConclusion && isNearDuplicate(summary.coreConclusion, val)) {
              warnings.push(makeIssue(
                'PEDAGOGY_DUP_COPY',
                'PEDAGOGY',
                `summary.report.${k}`,
                `summary.report.${k} 与 summary.coreConclusion 文案高度重复`,
                '核心结论一句话点题，卡片正文补充依据/条件/注意事项，避免逐字重复'
              ));
            }
          }
        }
        if (cardCount < 2 || cardCount > 4) {
          issues.push(makeIssue('SUMMARY_CARDS', 'S4', 'summary.report', `标准实验报告单需包含 2–4 个有效板块（实测 ${cardCount}）`, '推荐包含 phenomenon / conclusion / cautions（按需配 purpose）'));
        }
      }
    } else if (Array.isArray(summary.conclusionCards)) {
      cardCount = summary.conclusionCards.length;
      if (cardCount < 2 || cardCount > 4) {
        issues.push(makeIssue('SUMMARY_CARDS', 'S4', 'summary.conclusionCards', '规范要求完成总结包含 2–4 个结论卡片', '调整 conclusionCards 为 2–4 项'));
      } else {
        summary.conclusionCards.forEach((c, idx) => {
          if (!c || !c.title || !c.content) {
            issues.push(makeIssue('SUMMARY_CARD_FIELDS', 'S4', `summary.conclusionCards[${idx}]`, '每张结论卡片必须含 title 与 content', '补全卡片标题和正文'));
          } else {
            summaryTexts.push(c.title, c.content);
          }
        });
      }
      warnings.push(makeIssue(
        'PEDAGOGY_LEGACY_SUMMARY',
        'PEDAGOGY',
        'summary',
        '当前使用自由命名的 conclusionCards，建议升级为教研标准报告单 summary.report（实验现象/实验结论/注意事项）',
        '将 summary.conclusionCards 迁移为 summary.report 结构'
      ));
    } else {
      issues.push(makeIssue('SUMMARY_CARDS', 'S4', 'summary', '缺少 summary.report（或兼容 conclusionCards）', '提供 2–4 项标准实验报告单字段'));
    }

    // 教研红线专项文本扫查（总结页）
    const joinedSummary = summaryTexts.join('\n');
    if (/自由探索/.test(joinedSummary)) {
      issues.push(makeIssue(
        'PEDAGOGY_NO_FREE_EXPLORE',
        'PEDAGOGY',
        'summary',
        '完成总结页禁止出现“自由探索”板块或按钮（教研明确要求移除）',
        '删除“自由探索”文案并收口为标准实验报告单'
      ));
    }
    if (/(实测数据|实测结果)/.test(joinedSummary)) {
      warnings.push(makeIssue(
        'PEDAGOGY_SIMULATED_AS_REAL',
        'PEDAGOGY',
        'summary',
        '总结页出现“实测数据/实测结果”（教研红线 05：不得将模拟结果冒充真实实测）',
        '改为“观察结果/实验记录显示”'
      ));
    }
    const conclusionText = [summary.coreConclusion || '', (summary.report && summary.report.conclusion) || ''].join(' ');
    const hasAbsoluteWord = /(必然|绝对|永远|所有情况下|一定是|一定能|一定朝)/.test(conclusionText);
    const hasConditionWord = /(通常|可能|往往|条件|适宜|适于|相同|一定范围|一般)/.test(conclusionText);
    if (hasAbsoluteWord && !hasConditionWord) {
      warnings.push(makeIssue(
        'PEDAGOGY_ABSOLUTE_CONCLUSION',
        'PEDAGOGY',
        'summary.conclusion',
        '实验结论含绝对化表述且缺少适用条件限定（教研红线 04）',
        '补充前提条件或改为“通常/可能/在相同且适宜条件下”等严谨表述'
      ));
    }

    if (summary.teacherImage) {
      if (!summary.teacherImage.src || !summary.teacherImage.alt) {
        issues.push(makeIssue('SUMMARY_IMG_PAIR', 'S4', 'summary.teacherImage', 'teacherImage 必须成对提供 src 与 alt', '补全图片路径和替代文本'));
      }
    }
  }

  return {
    valid: issues.length === 0,
    issues,
    warnings,
    computedHierarchy
  };
}
