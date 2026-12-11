/**
 * 极简 JSON Schema 子集校验器（零依赖）。
 * 支持：type / required / properties / additionalProperties / enum / pattern /
 *       minLength / maxLength / minItems / maxItems / items
 * 不支持 $ref / allOf / oneOf / 条件——需要时再补，不为"万一"预置。
 */

const CODE = 'CONTENT_SCHEMA_VIOLATION';

/**
 * @param {object} schema
 * @param {unknown} data
 * @param {string} [path] 字段路径，如 tasks[0].steps[1]
 * @returns {Array<{code:string,ruleId:string,field:string,message:string,fix:string}>}
 */
export function validateSchema(schema, data, path = '') {
  const issues = [];
  check(schema, data, path || '(root)', issues);
  return issues;
}

function check(schema, data, path, issues) {
  if (!schema || typeof schema !== 'object') return;

  if (schema.type && !matchesType(schema.type, data)) {
    issues.push(issue(path, `类型应为 ${schema.type}，实际为 ${describe(data)}`, `改为 ${schema.type}`));
    return;
  }

  if (schema.enum && !schema.enum.includes(data)) {
    issues.push(issue(path, `取值 ${JSON.stringify(data)} 不在允许集合内`, `可用值：${schema.enum.join(' / ')}`));
  }

  if (typeof data === 'string') {
    if (typeof schema.minLength === 'number' && data.length < schema.minLength) {
      issues.push(issue(path, `长度 ${data.length} < ${schema.minLength}`, `补足到 ${schema.minLength} 字以上`));
    }
    if (typeof schema.maxLength === 'number' && data.length > schema.maxLength) {
      issues.push(issue(path, `长度 ${data.length} > ${schema.maxLength}`, `压缩到 ${schema.maxLength} 字以内`));
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(data)) {
      issues.push(issue(path, `"${data}" 不匹配 ${schema.pattern}`, '按 id 规则改为小写字母开头、仅含小写字母/数字/连字符'));
    }
  }

  if (Array.isArray(data)) {
    if (typeof schema.minItems === 'number' && data.length < schema.minItems) {
      issues.push(issue(path, `元素数 ${data.length} < ${schema.minItems}`, `至少 ${schema.minItems} 个`));
    }
    if (typeof schema.maxItems === 'number' && data.length > schema.maxItems) {
      issues.push(issue(path, `元素数 ${data.length} > ${schema.maxItems}`, `最多 ${schema.maxItems} 个`));
    }
    if (schema.items) {
      data.forEach((item, index) => check(schema.items, item, `${path}[${index}]`, issues));
    }
  }

  if (data && typeof data === 'object' && !Array.isArray(data)) {
    for (const key of schema.required || []) {
      if (!Object.prototype.hasOwnProperty.call(data, key)) {
        issues.push(issue(`${path}.${key}`, '缺少必填字段', `补 ${key}`));
      }
    }

    const properties = schema.properties || {};
    for (const key of Object.keys(data)) {
      if (properties[key]) {
        check(properties[key], data[key], `${path}.${key}`, issues);
      } else if (schema.additionalProperties === false) {
        issues.push(issue(`${path}.${key}`, '未知字段', '删除该字段，或先更新 schema.json'));
      }
    }
  }
}

function matchesType(type, data) {
  if (type === 'object') return data !== null && typeof data === 'object' && !Array.isArray(data);
  if (type === 'array') return Array.isArray(data);
  if (type === 'string') return typeof data === 'string';
  if (type === 'number') return typeof data === 'number';
  if (type === 'boolean') return typeof data === 'boolean';
  return false;
}

function describe(data) {
  if (data === null) return 'null';
  if (Array.isArray(data)) return 'array';
  return typeof data;
}

function issue(field, message, fix) {
  return { code: CODE, ruleId: 'CONTENT', field, message, fix };
}
