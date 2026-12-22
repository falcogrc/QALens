// A small JSONPath subset. Parse selectors as data, never as JavaScript.
function parseJSONPath(query) {
  let rest = query.trim();
  const steps = [];
  function fail(reason) {
    throw Error(`JSONPath: ${reason} (позиция ${query.trim().length - rest.length + 1})`);
  }
  function take(re) {
    const token = re.exec(rest)?.[0];
    if (token) rest = rest.slice(token.length);
    return token;
  }
  function requireToken(re, reason) {
    return take(re) || fail(reason);
  }
  function quoted() {
    const token = requireToken(/^(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/, "ожидается строка в кавычках");
    if (token.startsWith('"')) return token;
    return '"' + token.slice(1,-1).replace(/\\.|"/g, c => c === "\\'" ? "'" : c === '"' ? '\\"' : c) + '"';
  }
  function stringValue(token) {
    try { return JSON.parse(token); }
    catch { fail("неверное экранирование строки"); }
  }
  function name() {
    return requireToken(/^[\p{L}_][\p{L}\p{N}_]*/u, "ожидается имя поля или *");
  }
  function integer(text) {
    if (!text) return undefined;
    const n = Number(text);
    if (!Number.isSafeInteger(n)) fail("слишком большой индекс");
    return n;
  }
  function filter() {
    requireToken(/^\?\s*\(\s*@/, "ожидается фильтр вида ?(@.price > 100)");
    const fields = [];
    while (rest.startsWith(".") || rest.startsWith("[")) {
      if (take(/^\./)) fields.push(name());
      else {
        take(/^\[\s*/);
        fields.push(stringValue(quoted()));
        requireToken(/^\s*\]/, "ожидается ]");
      }
    }
    take(/^\s+/);
    const op = requireToken(/^(?:==|!=|>=|<=|>|<)/, "ожидается оператор сравнения");
    take(/^\s+/);
    const literal = /^['"]/.test(rest) ? quoted() :
      requireToken(/^(?:true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?)/, "ожидается значение JSON");
    if (literal.startsWith('"')) stringValue(literal);
    requireToken(/^\s*\)/, "ожидается ) после одного условия");
    return {kind:"filter", fields, op, literal};
  }
  function bracket() {
    if (take(/^\*/)) return {kind:"all"};
    if (/^['"]/.test(rest)) return {kind:"key", key:stringValue(quoted())};
    if (rest.startsWith("?")) return filter();
    const start = integer(take(/^-?(?:0|[1-9]\d*)/));
    if (!take(/^\s*:\s*/)) {
      if (start === undefined) fail("ожидается ключ, индекс, срез, * или фильтр");
      return {kind:"index", index:start};
    }
    const end = integer(take(/^-?(?:0|[1-9]\d*)/));
    return {kind:"slice", start, end};
  }

  requireToken(/^\$/, "начните путь с $");
  while (rest.trimStart()) {
    take(/^\s+/);
    const recursive = !!take(/^\.\./);
    let step;
    if (take(/^\[\s*/)) {
      step = bracket();
      requireToken(/^\s*\]/, "ожидается ]");
    } else {
      if (!recursive) requireToken(/^\./, "ожидается . или [");
      step = take(/^\*/) ? {kind:"all"} : {kind:"key", key:name()};
    }
    steps.push({...step, recursive});
  }
  return steps;
}

// Compare normalized decimal tokens without rounding long IDs to Number.
function comparePathNumbers(a,b) {
  const left = decimalKey(a), right = decimalKey(b);
  if (left === right) return 0;
  if (left.startsWith("-") !== right.startsWith("-")) return left.startsWith("-") ? -1 : 1;
  if (left === "0" || right === "0") return left === "0" ? -1 : 1;
  const sign = left.startsWith("-") ? -1 : 1;
  const [x,e] = left.split("e"), [y,f] = right.split("e");
  const l = BigInt(e) + BigInt(x.length), r = BigInt(f) + BigInt(y.length);
  return sign * (l === r ? (x < y ? -1 : 1) : (l < r ? -1 : 1));
}

function pathMatches(value, {fields,op,literal}) {
  for (const field of fields) {
    if (!(value instanceof Map)) return false;
    value = value.get(field);
  }
  if (typeof value !== "string") return false;
  let cmp;
  if (/^-?\d/.test(value) && /^-?\d/.test(literal)) {
    cmp = comparePathNumbers(value,literal);
  } else if (value.startsWith('"') && literal.startsWith('"')) {
    const a = JSON.parse(value), b = JSON.parse(literal);
    cmp = a === b ? 0 : a < b ? -1 : 1;
  } else {
    if (op === "==") return value === literal;
    if (op === "!=") return value !== literal;
    return false;
  }
  switch (op) {
    case "==": return cmp === 0;
    case "!=": return cmp !== 0;
    case ">": return cmp > 0;
    case ">=": return cmp >= 0;
    case "<": return cmp < 0;
    case "<=": return cmp <= 0;
  }
}

function queryJSONPath(text, query) {
  const steps = parseJSONPath(query);
  // Reuse the lossless JSON tree from Diff: Map, array, or raw primitive.
  let nodes = [parseDiffJSON(text, new Set())];
  // Repeated recursive selectors can amplify even a small input.
  let budget = 1000000;
  function charge(cost = 1) {
    budget -= cost;
    if (budget < 0) throw Error("Слишком большая выборка JSONPath. Уточните путь.");
  }
  for (const step of steps) {
    const next = [];
    function add(value) {
      charge();
      if (value !== undefined) next.push(value);
    }
    function select(node) {
      charge();
      if (typeof node === "string") return;
      const array = Array.isArray(node);
      switch (step.kind) {
        case "key": if (!array) add(node.get(step.key)); break;
        case "index": if (array) add(node.at(step.index)); break;
        case "all": node.forEach(add); break;
        case "slice": if (array) node.slice(step.start,step.end).forEach(add); break;
        case "filter":
          node.forEach(value => {
            charge(1 + step.fields.length);
            if (pathMatches(value,step)) add(value);
          });
          break;
      }
      if (step.recursive) node.forEach(select);
    }
    nodes.forEach(select);
    nodes = next;
  }
  function serialize(value) {
    charge();
    if (typeof value === "string") {
      charge(Math.floor(value.length / 16));
      return value;
    }
    if (Array.isArray(value)) return "[" + value.map(serialize).join(",") + "]";
    const parts = [];
    for (const [k,v] of value) {
      charge(Math.floor(k.length / 16));
      parts.push(JSON.stringify(k) + ":" + serialize(v));
    }
    return "{" + parts.join(",") + "}";
  }
  const single = steps.every(s => !s.recursive && (s.kind === "key" || s.kind === "index"));
  const json = serialize(single && nodes.length ? nodes[0] : nodes);
  return {json, note:`Найдено: ${nodes.length}`};
}
