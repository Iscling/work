#!/usr/bin/env node
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { resolve, dirname, extname, basename } from 'path';
import { createHash } from 'crypto';
import { ROOT_DIR } from './lib/common.mjs';

const HEADER_ALIASES = {
  studyMachineId: ['学习机实验id', '学习机id', '资源id', '实验id', '素材id', '课程id', 'studymachineid', 'resourceid', 'expid'],
  name: ['实验名称', '实验名称教研', '交互主题', '实验标题', '实验名', '课题名称', 'nb对标', 'name', 'title', 'experimentname', 'experiment'],
  subject: ['学科', '科目', '学科分类', 'subject'],
  gradeBand: ['学段', '年级段', 'gradeband', 'stage'],
  grade: ['年级', '适用年级', 'grade'],
  term: ['册别', '册次', '上下册', '学期', '分册', '册', 'term', 'semester', 'volume'],
  version: ['教材版本', '版本', '出版社', 'version', 'textbookversion', 'edition'],
  unit: ['单元名称', '单元', '模块', 'unit', 'module'],
  chapter: ['章节', '课节', '课题', '节', '课', 'chapter', 'lesson', 'section'],
  priority: ['优先级', '重要程度', '等级', '排期优先级', 'priority'],
  notes: ['备注', '说明', '实验简介', '教学说明', '其他', 'notes', 'description', 'remark']
};

const ARCHETYPE_RULES = [
  {
    archetype: 'microscope',
    keywords: [
      '显微镜', '临时装片', '装片', '切片', '涂片', '洋葱', '表皮细胞', '口腔上皮',
      '叶绿体', '质壁分离', '有丝分裂', '减数分裂', '草履虫', '酵母菌计数', '血涂片',
      '气孔', '小鱼尾鳍', '血液流动', '观察细胞', '观察组织', '保卫细胞', '水绵', '黑藻'
    ]
  },
  {
    archetype: 'webgl-3d',
    keywords: [
      '3d', '三维', '太阳系', '日食', '月食', '月相', '四季', '昼夜交替',
      '地球公转', '地球自转', '板块', '火山', '地震', 'dna双螺旋', '心脏结构',
      '血液循环', '眼球', '耳的结构', '呼吸运动', '星座', '星空', '地月系'
    ]
  },
  {
    archetype: 'turntable-anatomy',
    keywords: [
      '解剖', '花的结构', '桃花', '油菜花', '种子结构', '菜豆种子', '玉米种子',
      '蚕豆', '蚯蚓', '鲫鱼', '鱼鳍', '鸟适于飞翔', '鸡卵', '鸡蛋结构', '果实',
      '叶片结构', '关节', '骨骼', '蝗虫', '青蛙', '果实与种子', '根尖结构'
    ]
  },
  {
    archetype: 'circuit-bench',
    keywords: [
      '电路', '串联', '并联', '点亮小灯泡', '小灯泡', '导体', '绝缘体', '电磁铁',
      '开关', '电流', '电压', '电阻', '小马达', '电路检测器', '电池'
    ]
  },
  {
    archetype: 'reagent-bench',
    keywords: [
      '碘液', '斐林', '双缩脲', '苏丹', '重铬酸钾', '澄清石灰水', '石灰水',
      '酒精脱色', '脱色', '淀粉', '唾液', '酶', '过氧化氢', 'ph', '酸碱',
      '过滤', '蒸发', '溶解', '分离', '食盐', '小苏打', '白醋', '光合作用',
      '呼吸作用', '发酵', '绿叶在光下', '色素提取', '层析', '鉴', '滴定', '还原糖', '蛋白质'
    ]
  },
  {
    archetype: 'variable-lab',
    keywords: [
      '探究', '对照', '影响', '鼠妇', '光照', '温度对', '湿度对', '摆', '斜面',
      '摩擦力', '浮力', '沉浮', '小车', '降落伞', '种子萌发', '霉菌', '发霉',
      '铁生锈', '生锈', '热传递', '导热', '保温', '雨水侵蚀', '水土流失', '声音',
      '蒸发快慢', '溶解快慢', '电磁铁磁力', '滑轮', '杠杆', '蒸腾作用', '水分运输', '细菌菌落'
    ]
  },
  {
    archetype: 'classify-sort',
    keywords: [
      '分类', '辨别', '识别', '食物链', '食物网', '营养成分', '岩石', '矿物',
      '土壤成分', '昆虫', '脊椎动物', '植物分类', '垃圾分类', '磁铁', '杠杆分类', '生物分类'
    ]
  }
];

const ENGINE_BY_ARCHETYPE = {
  microscope: 'microscope',
  'turntable-anatomy': 'turntable-anatomy',
  'webgl-3d': 'webgl-3d',
  'variable-lab': 'variable-lab'
};

const PRIORITY_RANK = { P0: 0, P1: 1, P2: 2, unspecified: 9 };

function parseArgs(argv) {
  const args = { inputs: [], out: 'catalog/experiments.json' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if ((a === '--input' || a === '-i') && argv[i + 1]) {
      args.inputs.push(...argv[++i].split(',').map(s => s.trim()).filter(Boolean));
    } else if (a.startsWith('--input=')) {
      args.inputs.push(...a.slice('--input='.length).split(',').map(s => s.trim()).filter(Boolean));
    } else if ((a === '--out' || a === '-o') && argv[i + 1]) {
      args.out = argv[++i];
    } else if (a.startsWith('--out=')) {
      args.out = a.slice('--out='.length);
    } else if (!a.startsWith('-')) {
      args.inputs.push(a);
    }
  }
  return args;
}

/**
 * 兼容飞书/i讯飞电子表格单元格值（纯文本、数字、富文本数组、对象）
 */
function cellToString(val) {
  if (val == null) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (Array.isArray(val)) {
    return val.map(cellToString).filter(Boolean).join('').trim();
  }
  if (typeof val === 'object') {
    if (typeof val.text === 'string') return val.text.trim();
    if (typeof val.value === 'string' || typeof val.value === 'number') return String(val.value).trim();
    if (typeof val.name === 'string') return val.name.trim();
  }
  return '';
}

/**
 * 零依赖 RFC-4180 CSV 解析器（支持 UTF-8 BOM、双引号转义、字段内逗号与换行）
 */
export function parseCsv(rawText) {
  const text = rawText.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = i + 1 < text.length ? text[i + 1] : '';
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(field.trim());
        field = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(field.trim());
        rows.push(row);
        row = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows.filter(r => r.some(c => c !== ''));
}

function mapHeaderToField(headerText) {
  const norm = cellToString(headerText).toLowerCase().replace(/[\s_\-（）()【】\[\]:：]/g, '');
  if (!norm) return null;
  // Pass 1: exact alias match (prevents e.g. 学习机实验id colliding with 实验名称)
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      const na = alias.toLowerCase().replace(/[\s_\-（）()【】\[\]:：]/g, '');
      if (norm === na) return field;
    }
  }
  // Pass 2: substring match for aliases length >= 3 (or explicit 2-char Chinese headers)
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    for (const alias of aliases) {
      const na = alias.toLowerCase().replace(/[\s_\-（）()【】\[\]:：]/g, '');
      if (na.length >= 3 && norm.includes(na)) return field;
    }
  }
  return null;
}

function tableToRecordObjects(matrix) {
  if (!Array.isArray(matrix) || matrix.length < 2) return [];
  // 在前 5 行中查找包含至少 1 个可识别表头的标题行
  let headerRowIdx = 0;
  let colMap = [];
  for (let r = 0; r < Math.min(5, matrix.length); r++) {
    const row = Array.isArray(matrix[r]) ? matrix[r] : [];
    const mapped = row.map(mapHeaderToField);
    const hits = mapped.filter(Boolean).length;
    if (hits >= 1 && mapped.includes('name')) {
      headerRowIdx = r;
      colMap = mapped;
      break;
    }
    if (hits > colMap.filter(Boolean).length) {
      headerRowIdx = r;
      colMap = mapped;
    }
  }

  const records = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const row = Array.isArray(matrix[r]) ? matrix[r] : [];
    const rec = {};
    for (let c = 0; c < row.length; c++) {
      const key = colMap[c];
      if (!key) continue;
      const val = cellToString(row[c]);
      if (val && !rec[key]) rec[key] = val;
    }
    if (rec.name) records.push(rec);
  }
  return records;
}

function normalizeObjectRow(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const rec = {};
  for (const [k, v] of Object.entries(obj)) {
    const mapped = HEADER_ALIASES[k] ? k : mapHeaderToField(k);
    if (!mapped) continue;
    const val = cellToString(v);
    if (val && !rec[mapped]) rec[mapped] = val;
  }
  return rec.name ? rec : null;
}

/**
 * 从单个 JSON 或 CSV 输入文件提取标准化原始实验行
 */
export function extractRowsFromInput(filePath) {
  const absPath = resolve(filePath);
  if (!existsSync(absPath)) {
    throw new Error(`找不到输入文件: ${absPath}`);
  }
  const raw = readFileSync(absPath, 'utf8');
  const ext = extname(absPath).toLowerCase();

  if (ext === '.csv') {
    const matrix = parseCsv(raw);
    return tableToRecordObjects(matrix);
  }

  const parsed = JSON.parse(raw);

  // 1. i讯飞 / 飞书原始 sheet JSON: { valueRange: { values: [[...]] } } 或 { data: { valueRange: { values: [[...]] } } }
  if (parsed && parsed.valueRange && Array.isArray(parsed.valueRange.values)) {
    return tableToRecordObjects(parsed.valueRange.values);
  }
  if (parsed && parsed.data && parsed.data.valueRange && Array.isArray(parsed.data.valueRange.values)) {
    return tableToRecordObjects(parsed.data.valueRange.values);
  }
  // 2. 多 sheet 集合: { sheets: [{ values: [[...]] }] }
  if (parsed && Array.isArray(parsed.sheets)) {
    const all = [];
    for (const sh of parsed.sheets) {
      const vals = sh && (sh.values || (sh.valueRange && sh.valueRange.values));
      if (Array.isArray(vals)) all.push(...tableToRecordObjects(vals));
    }
    return all;
  }
  // 3. 顶层二维数组 [[header...], [row...]]
  if (Array.isArray(parsed) && parsed.length > 0 && Array.isArray(parsed[0])) {
    return tableToRecordObjects(parsed);
  }
  // 4. 对象数组 或 { experiments / items / rows / data: [...] }
  const arr = Array.isArray(parsed)
    ? parsed
    : (parsed && (parsed.experiments || parsed.items || parsed.rows || (Array.isArray(parsed.data) ? parsed.data : null)));
  if (Array.isArray(arr)) {
    return arr.map(normalizeObjectRow).filter(Boolean);
  }

  throw new Error(`无法识别输入 JSON 结构: ${absPath}（支持 valueRange.values、二维数组、对象数组或 CSV）`);
}

/**
 * 归一化实验名称用于跨教材版本去重
 */
export function normalizeName(raw) {
  return String(raw || '')
    .trim()
    .replace(/[\u3000\s]+/g, ' ')
    .replace(/^(?:第?[一二三四五六七八九十\d]+[、.．:：\s]+|\(\d+\)\s*|（\d+）\s*|实验[一二三四五六七八九十\d]*[、.．:：\s]*)/u, '')
    .replace(/[《》“”"'【】\[\]（）()]/g, '')
    .replace(/[。！!？?；;，,]+$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

function normalizePriority(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return 'unspecified';
  if (/^(P0|S|高|必做|核心|紧急|1)$/.test(s)) return 'P0';
  if (/^(P1|A|中|重要|常规|2)$/.test(s)) return 'P1';
  if (/^(P2|B|C|低|选做|拓展|3)$/.test(s)) return 'P2';
  return s;
}

function inferGradeBand(rec, sourceHint = '') {
  const combined = `${rec.gradeBand || ''} ${rec.grade || ''} ${rec.term || ''} ${rec.subject || ''} ${sourceHint}`;
  if (/primary-3-6|小学|三上|三下|四上|四下|五上|五下|六上|六下|[三四五六3-6]年级/i.test(combined)) {
    return 'primary-3-6';
  }
  if (/high-10-12|高中|高一|高二|高三|选择性必修|必修[12一二]|1[0-2]年级/i.test(combined)) {
    return 'high-10-12';
  }
  if (/middle-7-9|初中|初一|初二|初三|七上|七下|八上|八下|九上|九下|[七八九7-9]年级/i.test(combined)) {
    return 'middle-7-9';
  }
  return 'unspecified';
}

/**
 * 确定性关键词规则自动分类实验族（archetype）与交互范式（paradigm）
 */
export function classifyExperiment(name, notes = '') {
  const text = `${name || ''} ${notes || ''}`.toLowerCase();

  let archetype = 'custom';
  for (const rule of ARCHETYPE_RULES) {
    if (rule.keywords.some(kw => text.includes(kw.toLowerCase()))) {
      archetype = rule.archetype;
      break;
    }
  }

  let paradigm = 'task-standard';
  if (
    archetype === 'webgl-3d' ||
    archetype === 'turntable-anatomy' ||
    /虚拟漫游|全景|模型观察|结构观察|模拟天体/.test(text)
  ) {
    paradigm = 'immersive';
  } else if (
    archetype === 'variable-lab' ||
    archetype === 'circuit-bench' ||
    /探究|设计对照|自主选择变量|多组对比/.test(text)
  ) {
    paradigm = 'task-semi-open';
  }

  return {
    archetype,
    paradigm,
    engine: ENGINE_BY_ARCHETYPE[archetype] || null
  };
}

function makeCatalogKey(normName) {
  const hash = createHash('sha256').update(normName, 'utf8').digest('hex').slice(0, 8);
  return `exp-${hash}`;
}

function makeRefFingerprint(ref) {
  return [ref.version, ref.grade, ref.term, ref.unit, ref.chapter, ref.studyMachineId].join('|');
}

function incCount(map, key) {
  const k = key || 'unspecified';
  map[k] = (map[k] || 0) + 1;
}

/**
 * 汇总同步一个或多个课程表，去重聚合 1-to-N textbookRefs 并输出 catalog/experiments.json
 */
export function syncCatalog({ inputs, outPath }) {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error('请至少指定一个 --input <file.json|csv>');
  }

  const byNorm = new Map();
  let totalRawRows = 0;

  for (const inp of inputs) {
    const sourceHint = basename(inp);
    const rows = extractRowsFromInput(inp);
    totalRawRows += rows.length;

    for (const rec of rows) {
      const displayName = rec.name.replace(/^(?:第?[一二三四五六七八九十\d]+[、.．:：\s]+)/u, '').trim() || rec.name.trim();
      const normName = normalizeName(rec.name);
      if (!normName) continue;

      const gradeBand = inferGradeBand(rec, sourceHint);
      const priority = normalizePriority(rec.priority);
      const ref = {
        version: rec.version || '',
        grade: rec.grade || '',
        term: rec.term || '',
        unit: rec.unit || '',
        chapter: rec.chapter || '',
        studyMachineId: rec.studyMachineId || ''
      };
      const hasRefData = Object.values(ref).some(Boolean);

      if (!byNorm.has(normName)) {
        const cls = classifyExperiment(displayName, rec.notes);
        byNorm.set(normName, {
          catalogKey: makeCatalogKey(normName),
          name: displayName,
          normalizedName: normName,
          subject: rec.subject || (gradeBand === 'primary-3-6' ? '小学科学' : '生物'),
          gradeBand,
          priority,
          suggestedParadigm: cls.paradigm,
          suggestedArchetype: cls.archetype,
          suggestedEngine: cls.engine,
          textbookRefs: hasRefData ? [ref] : [],
          _refSet: new Set(hasRefData ? [makeRefFingerprint(ref)] : []),
          notes: rec.notes || ''
        });
      } else {
        const entry = byNorm.get(normName);
        if (hasRefData) {
          const fp = makeRefFingerprint(ref);
          if (!entry._refSet.has(fp)) {
            entry._refSet.add(fp);
            entry.textbookRefs.push(ref);
          }
        }
        // 取更高优先级
        const curRank = PRIORITY_RANK[entry.priority] ?? 5;
        const newRank = PRIORITY_RANK[priority] ?? 5;
        if (newRank < curRank) entry.priority = priority;
        // 补全缺失学段或备注
        if (entry.gradeBand === 'unspecified' && gradeBand !== 'unspecified') {
          entry.gradeBand = gradeBand;
        }
        if (rec.notes && !entry.notes.includes(rec.notes)) {
          entry.notes = entry.notes ? `${entry.notes}；${rec.notes}` : rec.notes;
        }
      }
    }
  }

  const experiments = Array.from(byNorm.values())
    .map(({ _refSet, ...rest }) => rest)
    .sort((a, b) => {
      const pa = PRIORITY_RANK[a.priority] ?? 5;
      const pb = PRIORITY_RANK[b.priority] ?? 5;
      if (pa !== pb) return pa - pb;
      if (a.gradeBand !== b.gradeBand) return a.gradeBand.localeCompare(b.gradeBand);
      if (a.suggestedArchetype !== b.suggestedArchetype) {
        return a.suggestedArchetype.localeCompare(b.suggestedArchetype);
      }
      return a.name.localeCompare(b.name, 'zh-CN');
    });

  const byGradeBand = {};
  const byPriority = {};
  const byArchetype = {};
  const byParadigm = {};

  for (const exp of experiments) {
    incCount(byGradeBand, exp.gradeBand);
    incCount(byPriority, exp.priority);
    incCount(byArchetype, exp.suggestedArchetype);
    incCount(byParadigm, exp.suggestedParadigm);
  }

  const catalog = {
    schemaVersion: '2.0',
    sourceFiles: inputs.map(p => basename(p)),
    summary: {
      totalRawRows,
      uniqueExperiments: experiments.length,
      byGradeBand,
      byPriority,
      byArchetype,
      byParadigm
    },
    experiments
  };

  const resolvedOut = resolve(ROOT_DIR, outPath || 'catalog/experiments.json');
  mkdirSync(dirname(resolvedOut), { recursive: true });
  writeFileSync(resolvedOut, JSON.stringify(catalog, null, 2) + '\n', 'utf8');

  return { outPath: resolvedOut, catalog };
}

if (process.argv[1] && process.argv[1].endsWith('sync-catalog.mjs')) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.inputs.length) {
    console.error('用法: node tools/sync-catalog.mjs --input <file.json|csv> [--input <file2.csv>] [--out catalog/experiments.json]');
    process.exit(2);
  }
  try {
    const { outPath, catalog } = syncCatalog({ inputs: args.inputs, outPath: args.out });
    const s = catalog.summary;
    console.log(`实验目录已同步: ${outPath}`);
    console.log(`  原始条目: ${s.totalRawRows} -> 去重后唯一实验: ${s.uniqueExperiments}`);
    console.log(`  按学段分布: ${JSON.stringify(s.byGradeBand)}`);
    console.log(`  按优先级分布: ${JSON.stringify(s.byPriority)}`);
    console.log(`  按实验族分布: ${JSON.stringify(s.byArchetype)}`);
    console.log(`  按范式分布: ${JSON.stringify(s.byParadigm)}`);
    process.exit(0);
  } catch (err) {
    console.error('同步实验目录失败:', err.message);
    process.exit(1);
  }
}
