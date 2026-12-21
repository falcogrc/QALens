// Keep primitive tokens intact: converting an API identifier to Number can round it.
function parseDiffJSON(text, excluded) {
  const tokens = jsonTokens(text);
  let index = 0;
  function read(depth) {
    if (depth > 256) throw Error("Больше 256 уровней вложенности");
    const token = tokens[index++];
    if (token === "{") {
      const fields = new Map();
      while (tokens[index] !== "}") {
        const key = JSON.parse(tokens[index++]);
        index++; // colon
        const value = read(depth + 1);
        if (fields.has(key)) throw Error(`Повторяющийся ключ ${JSON.stringify(key)}`);
        if (!excluded.has(key)) fields.set(key, value);
        if (tokens[index] === ",") index++;
      }
      index++;
      return fields;
    }
    if (token === "[") {
      const items = [];
      while (tokens[index] !== "]") {
        items.push(read(depth + 1));
        if (tokens[index] === ",") index++;
      }
      index++;
      return items;
    }
    return token;
  }
  return read(0);
}

function decimalKey(token) {
  const [mantissa, exponent = "0"] = token.split(/[eE]/);
  const [whole, fraction = ""] = mantissa.split(".");
  const digits = (whole.replace("-", "") + fraction).replace(/^0+/, "");
  if (!digits) return "0";
  let end = digits.length;
  while (digits[end - 1] === "0") end--;
  const power = BigInt(exponent) + BigInt(digits.length - end - fraction.length);
  return (whole.startsWith("-") ? "-" : "") + digits.slice(0, end) + "e" + power;
}

// Each aligned row has two independent line numbers. One logical difference
// may span many rows (for example, when a whole object was removed).
function compareJSON(expected, actual, {ignoreKeys, ignoreArrays}) {
  const lines = [], changes = [], numbers = [0, 0];
  const canonical = new WeakMap();
  function serialize(value, normalize = false) {
    if (value === undefined) return "отсутствует";
    if (typeof value === "string") {
      if (!normalize) return value;
      return /^-?\d/.test(value) ? decimalKey(value) : JSON.stringify(JSON.parse(value));
    }
    if (normalize && canonical.has(value)) return canonical.get(value);
    const array = Array.isArray(value);
    const parts = array ? value.map(v => serialize(v, normalize)) :
      [...value].map(([k,v]) => JSON.stringify(k) + ":" + serialize(v, normalize));
    if (normalize && (array ? ignoreArrays : ignoreKeys)) parts.sort();
    const result = (array ? "[" : "{") + parts.join(",") + (array ? "]" : "}");
    if (normalize) canonical.set(value, result);
    return result;
  }

  function cell(side, depth, key, token, comma) {
    return {number:++numbers[side], depth, key, token, comma};
  }
  function both(depth, key, token, commas, change) {
    lines.push({cells:commas.map((comma, side) => cell(side, depth, key, token, comma)), change});
  }
  function expand(value, side, depth, key, comma, cells) {
    if (value === undefined) return;
    if (typeof value === "string") {
      cells.push(cell(side, depth, key, value, comma));
      return;
    }
    const array = Array.isArray(value);
    cells.push(cell(side, depth, key, array ? "[" : "{", false));
    let remaining = array ? value.length : value.size;
    value.forEach((v,k) => expand(v, side, depth + 1, array ? null : k, --remaining > 0, cells));
    cells.push(cell(side, depth, null, array ? "]" : "}", comma));
  }
  function change(kind, path, before, after) {
    const item = {kind, path:path || "$", before, after, index:changes.length, line:lines.length};
    changes.push(item);
    return item;
  }

  function arrayPairs(left, right) {
    if (!ignoreArrays) {
      return Array.from({length:Math.max(left.length, right.length)}, (_, i) => [left[i],right[i],i]);
    }
    // Match a multiset, consuming each occurrence only once.
    const available = new Map();
    const used = new Set();
    for (let i = right.length - 1; i >= 0; i--) {
      const key = serialize(right[i], true);
      if (!available.has(key)) available.set(key, []);
      available.get(key).push(i);
    }
    const pairs = left.map((v,i) => {
      const j = available.get(serialize(v, true))?.pop();
      if (j !== undefined) used.add(j);
      return [v,right[j],i];
    });
    right.forEach((v,i) => { if (!used.has(i)) pairs.push([undefined,v,i]); });
    return pairs;
  }

  // The longest increasing sequence of right-side positions gives the
  // largest set of common keys we can align without reordering either JSON.
  function alignedKeys(left, positions) {
    const tails = [], previous = new Map();
    for (const key of left.keys()) {
      if (!positions.has(key)) continue;
      let lo = 0, hi = tails.length;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (positions.get(tails[mid]) < positions.get(key)) lo = mid + 1;
        else hi = mid;
      }
      previous.set(key, tails[lo-1]);
      tails[lo] = key;
    }
    const aligned = new Set();
    for (let k = tails.at(-1); k !== undefined; k = previous.get(k)) aligned.add(k);
    return aligned;
  }

  function orderedFields(left, right, order, visitField) {
    const keys = [...right.keys()];
    const positions = new Map(keys.map((k,i) => [k,i]));
    const aligned = alignedKeys(left,positions);
    const moved = new Map();
    const lastLeft = [...left.keys()].at(-1);
    function render(k) {
      visitField(left.get(k),right.get(k),k,
        [k !== lastLeft, positions.get(k) < keys.length-1]);
    }
    // Compare moved fields once by name, then show each half at its own position.
    for (const k of left.keys()) {
      if (!right.has(k) || aligned.has(k)) continue;
      const start = lines.length;
      render(k);
      moved.set(k,lines.splice(start));
    }
    function emit(k,side) {
      if (!moved.has(k)) return render(k);
      for (const row of moved.get(k)) {
        if (!row.cells[side]) continue;
        const cells = [undefined,undefined];
        cells[side] = row.cells[side];
        lines.push({cells,change:row.change || order});
      }
    }
    let cursor = 0;
    for (const k of left.keys()) {
      if (aligned.has(k)) {
        while (keys[cursor] !== k) emit(keys[cursor++],1);
        cursor++;
      }
      emit(k,0);
    }
    while (cursor < keys.length) emit(keys[cursor++],1);
  }

  function visit(left, right, path, depth, key, commas) {
    const array = Array.isArray(left) && Array.isArray(right);
    if (array || (left instanceof Map && right instanceof Map)) {
      let order;
      if (!array && !ignoreKeys) {
        const before = [...left.keys()].filter(k => right.has(k));
        const after = [...right.keys()].filter(k => left.has(k));
        if (before.some((k,i) => k !== after[i])) {
          order = change("changed", (path || "$") + " (порядок ключей)", JSON.stringify(before), JSON.stringify(after));
        }
      }
      both(depth, key, array ? "[" : "{", [false,false], order);
      function visitField(a,b,k,childCommas) {
        const child = array ? `${path}[${k}]` : /^[\p{L}_$][\p{L}\d_$]*$/u.test(k)
          ? (path ? path + "." : "") + k : `${path}[${JSON.stringify(k)}]`;
        visit(a,b,child,depth+1,array ? null : k,childCommas);
      }
      if (!array && !ignoreKeys) {
        orderedFields(left,right,order,visitField);
      } else {
        const pairs = array ? arrayPairs(left,right) :
          [...new Set([...left.keys(), ...right.keys()])].map(k => [left.get(k),right.get(k),k]);
        let l = array ? left.length : left.size, r = array ? right.length : right.size;
        for (const [a,b,k] of pairs)
          visitField(a,b,k,[a !== undefined && --l > 0,b !== undefined && --r > 0]);
      }
      both(depth, null, array ? "]" : "}", commas);
      return;
    }
    let item;
    if (left !== right && (typeof left !== "string" || typeof right !== "string" ||
        serialize(left,true) !== serialize(right,true))) {
      const kind = left === undefined ? "added" : right === undefined ? "removed" : "changed";
      item = change(kind,path,serialize(left),serialize(right));
    }
    const a = [], b = [];
    expand(left,0,depth,key,commas[0],a);
    expand(right,1,depth,key,commas[1],b);
    for (let i=0; i<Math.max(a.length,b.length); i++)
      lines.push({cells:[a[i],b[i]], change:item});
  }
  visit(expected,actual,"",0,null,[false,false]);
  if (!ignoreKeys) {
    numbers.fill(0);
    changes.length = 0;
    const seen = new Set();
    lines.forEach(({cells,change},i) => {
      cells.forEach((cell,side) => { if (cell) cell.number = ++numbers[side]; });
      if (!change || seen.has(change)) return;
      seen.add(change);
      change.index = changes.length;
      change.line = i;
      changes.push(change);
    });
  }
  return {lines,changes};
}
