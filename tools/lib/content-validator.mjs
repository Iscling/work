import { makeIssue } from './common.mjs';

const VALID_RESET_MODES = ['experiment', 'step', 'none'];
const VALID_VISUAL_MODES = ['photorealistic', 'schematic-only'];
const VALID_PERSPECTIVES = ['front', 'top-down', 'micro'];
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

/**
 * 零依赖 content.json 结构与语义校验器
 * 严格落实 task-experiment-design 规范红线与 Q5 器材直操保真契约
 */
export function validateContent(content) {
  const issues = [];

  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    issues.push(makeIssue('SCHEMA_ROOT', 'S0', 'root', 'content.json 必须是 JSON 对象', '提供包含 meta、tasks、summary 的对象'));
    return { valid: false, issues, computedHierarchy: null };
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

    // 如果部分任务写了 substeps 但并非全部任务都 >= 2，则直接提示违背多步骤门禁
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

  // 4. summary 完成总结校验（2-4 张结论卡 + teacherImage alt 成对）
  const summary = content.summary;
  if (!summary || typeof summary !== 'object') {
    issues.push(makeIssue('SUMMARY_MISSING', 'S4', 'summary', '缺少 summary 完成总结声明', '补充 title、coreConclusion、conclusionCards(2-4张)'));
  } else {
    if (!summary.title || typeof summary.title !== 'string') {
      issues.push(makeIssue('SUMMARY_TITLE', 'S4', 'summary.title', '缺少完成总结弹窗标题', '填写实验完成标题'));
    }
    if (!summary.coreConclusion || typeof summary.coreConclusion !== 'string') {
      issues.push(makeIssue('SUMMARY_CORE', 'S4', 'summary.coreConclusion', '缺少核心结论 coreConclusion', '补充一句话核心实验结论'));
    }
    if (!Array.isArray(summary.conclusionCards) || summary.conclusionCards.length < 2 || summary.conclusionCards.length > 4) {
      issues.push(makeIssue('SUMMARY_CARDS', 'S4', 'summary.conclusionCards', '规范要求完成总结包含 2–4 个结论卡片', '调整 conclusionCards 为 2–4 项'));
    } else {
      summary.conclusionCards.forEach((c, idx) => {
        if (!c || !c.title || !c.content) {
          issues.push(makeIssue('SUMMARY_CARD_FIELDS', 'S4', `summary.conclusionCards[${idx}]`, '每张结论卡片必须含 title 与 content', '补全卡片标题和正文'));
        }
      });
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
    computedHierarchy
  };
}
