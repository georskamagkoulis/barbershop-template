// validate.mjs: a tiny JSON-Schema checker (no packages needed).
// It understands only what data/*.schema.json uses: type, required, properties,
// additionalProperties, patternProperties-free objects, items, minItems, maxItems,
// enum, const, pattern, minLength, maxLength, minimum, maximum, format "uri-https".
// Returns a list of readable problems. An empty list means the data is valid.

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isInteger(value)) return 'integer';
  return typeof value;
}

function typeMatches(expected, value) {
  const actual = typeOf(value);
  if (expected === 'number') return actual === 'number' || actual === 'integer';
  return expected === actual;
}

export function validate(schema, value, path = '') {
  const problems = [];
  const where = path === '' ? '(root)' : path;

  if (schema.const !== undefined && value !== schema.const) {
    problems.push(where + ': must be exactly ' + JSON.stringify(schema.const));
    return problems;
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some(t => typeMatches(t, value))) {
      problems.push(where + ': should be ' + types.join(' or ') + ' but is ' + typeOf(value));
      return problems;
    }
  }
  if (schema.enum && !schema.enum.includes(value)) {
    problems.push(where + ': must be one of ' + schema.enum.map(v => JSON.stringify(v)).join(', '));
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      problems.push(where + ': is too short (' + value.length + ' characters, at least ' + schema.minLength + ')');
    }
    if (schema.maxLength !== undefined && value.length > schema.maxLength) {
      problems.push(where + ': is too long (' + value.length + ' characters, at most ' + schema.maxLength + ')');
    }
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) {
      problems.push(where + ': "' + value + '" ' + (schema.patternHint || 'does not match ' + schema.pattern));
    }
    if (schema.format === 'uri-https' && !/^https:\/\/[^\s"'<>]+$/.test(value)) {
      problems.push(where + ': "' + value + '" must be a full https:// address (no spaces)');
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) problems.push(where + ': must be at least ' + schema.minimum);
    if (schema.maximum !== undefined && value > schema.maximum) problems.push(where + ': must be at most ' + schema.maximum);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      problems.push(where + ': needs at least ' + schema.minItems + ' item(s)');
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      problems.push(where + ': can have at most ' + schema.maxItems + ' item(s)');
    }
    if (schema.items) value.forEach((item, i) => problems.push(...validate(schema.items, item, path + '[' + i + ']')));
  }
  if (typeOf(value) === 'object') {
    for (const key of schema.required || []) {
      if (!(key in value)) problems.push((path === '' ? '' : path + '.') + key + ': is missing');
    }
    const known = schema.properties || {};
    for (const key of Object.keys(value)) {
      const sub = path === '' ? key : path + '.' + key;
      if (key in known) {
        problems.push(...validate(known[key], value[key], sub));
      } else if (schema.additionalProperties === false) {
        problems.push(sub + ': is not a known field (typo?)');
      } else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') {
        problems.push(...validate(schema.additionalProperties, value[key], sub));
      }
    }
  }
  return problems;
}
