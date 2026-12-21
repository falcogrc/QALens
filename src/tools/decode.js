function base64Bytes(text) {
  const encoded = text.trim().replace(/^(["'`])([\s\S]*)\1$/, "$2")
    .replace(/^(?:data:[^,]*;base64,|Basic\s+|base64\s*[:,])/i, "")
    .replace(/%([a-f\d]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\[rnt]|[\s\u200b]/g, "").replace(/\\\//g, "/")
    .replace(/-/g, "+").replace(/_/g, "/");
  if (!encoded) throw Error("Введите данные Base64.");
  if (/[^A-Za-z0-9+/=]/.test(encoded))
    throw Error("Недопустимый символ Base64. Выделите только значение, без имени поля.");
  if (/=[^=]|={3}/.test(encoded) || (encoded.includes("=") && encoded.length % 4))
    throw Error("Проверьте знаки = в конце Base64.");
  if (encoded.length % 4 === 1)
    throw Error("Неверная длина Base64. Проверьте, что выделили всю строку.");
  const raw = atob(encoded);
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

function utf8(bytes) {
  return new TextDecoder("utf-8", {fatal:true}).decode(bytes);
}

function encodeBase64(text, charset, urlSafe) {
  let bytes;
  if (charset === "windows-1251") {
    // TextEncoder only supports UTF-8. Invert the browser's single-byte table.
    const table = new Map();
    const decoder = new TextDecoder(charset);
    for (let i = 0; i < 256; i++) {
      const char = decoder.decode(Uint8Array.of(i));
      if (char !== "\ufffd") table.set(char, i);
    }
    bytes = Uint8Array.from(text, char => {
      if (!table.has(char)) throw Error(`Символ «${char}» отсутствует в Windows-1251. Выберите UTF-8.`);
      return table.get(char);
    });
  } else bytes = new TextEncoder().encode(text);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += 8192)
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  const encoded = btoa(chunks.join(""));
  return {
    plain:urlSafe ? encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : encoded,
    note:charset === "windows-1251" ? "Windows-1251" : "UTF-8"
  };
}

function decodeBase64(text, charset = "auto") {
  const bytes = base64Bytes(text);
  if (charset === "windows-1251")
    return {plain:new TextDecoder(charset).decode(bytes), note:"Windows-1251"};
  let plain;
  try {
    plain = utf8(bytes);
  } catch {
    if (charset === "utf-8") throw Error("Данные не в UTF-8. Попробуйте Windows-1251 или «Авто».");
    const candidate = new TextDecoder("windows-1251").decode(bytes);
    if (/^[\p{Script=Cyrillic}\x20-\x7e\r\n\t№«»–—]+$/u.test(candidate) &&
        /[А-Яа-яЁё]{3}/.test(candidate))
      return {plain:candidate, encoding:"windows-1251", note:"Вероятно, Windows-1251. Кодировка определена приблизительно."};
  }
  if (plain !== undefined && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(plain))
    return {plain, encoding:"utf-8", note:`UTF-8 · Размер в байтах: ${bytes.length}`};
  const lines = [];
  for (let i = 0; i < bytes.length; i += 16) {
    lines.push(Array.from(bytes.subarray(i, i + 16), b => b.toString(16).padStart(2, "0")).join(" "));
  }
  return {plain:lines.join("\n"), note:`HEX · Размер в байтах: ${bytes.length}. Бинарные данные или другая кодировка.`};
}

// Encode literal controls inside strings only. Leave indentation and existing
// escape sequences intact, including escaped quotes and Windows paths.
function escapeControls(text) {
  let quoted = false;
  return text.replace(/\\[^\x00-\x1f]|"|[\x00-\x1f]/g, token => {
    if (token === '"') quoted = !quoted;
    if (quoted && token.charCodeAt(0) < 32) return JSON.stringify(token).slice(1, -1);
    return token;
  });
}

function unescapeJSON(text, remaining = 2) {
  // Validate without reserializing: preserve long numbers and duplicate keys.
  const repaired = escapeControls(text);
  let value;
  try {
    value = JSON.parse(repaired);
  } catch (error) {
    if (!remaining || !text.includes("\\")) throw error;
    const bare = text.startsWith('"') && text.endsWith('"') ? text.slice(1, -1) : text;
    try {
      // Some loggers omit the outer quotes and keep real indentation.
      const inner = JSON.parse(escapeControls(`"${bare}"`));
      return unescapeJSON(inner.trim(), remaining - 1);
    } catch {
      // Other loggers escape only quotes, leaving existing backslashes alone.
      if (!bare.includes('\\"')) throw error;
      return unescapeJSON(bare.replace(/\\"/g, '"'), remaining - 1);
    }
  }
  if (remaining && typeof value === "string") {
    const inner = value.trim();
    if (!/^[\[{"\\]/.test(inner) && remaining < 2) return repaired;
    try {
      return unescapeJSON(inner, remaining - 1);
    } catch {
      // A regular JSON string is already valid input.
    }
  }
  return repaired;
}

function decode(action, selection, {charset = "auto", urlSafe = false} = {}) {
  const text = selection.trim();
  switch (action) {
    case "json":
    case "minify":
    case "stringify":
      return {json:text};
    case "escaped":
      return {json:unescapeJSON(text)};
    case "jwt": {
      const parts = text.replace(/^Bearer\s+/i, "").split(".");
      if (parts.length !== 3) throw Error("Ожидается JWT из трёх частей");
      const [header, payload] = parts.slice(0, 2).map(part => utf8(base64Bytes(part)));
      JSON.parse(header);
      JSON.parse(payload);
      return {json:`{"header":${header},"payload":${payload}}`, note:"Подпись не проверялась. Данные могут быть недостоверны."};
    }
    case "base64":
      return decodeBase64(text, charset);
    case "base64Encode":
      return encodeBase64(selection, charset, urlSafe);
    case "url":
      return {plain:decodeURIComponent(selection)};
    case "urlEncode":
      return {plain:encodeURIComponent(selection)};
    case "time": {
      if (!/^-?\d+(?:\.\d+)?$/.test(text)) throw Error("Ожидается число секунд или миллисекунд");
      const date = new Date(Number(text) * (Math.abs(Number(text)) < 1e11 ? 1000 : 1));
      return {plain:`UTC: ${date.toISOString()}\nМестное время: ${date.toLocaleString("ru-RU", {timeZoneName:"short"})}`};
    }
    default: throw Error("Неизвестная операция");
  }
}

// Only guess on opening a selection, never while the user is editing.
function detectTool(selection) {
  const text = selection.trim();
  if (!text) return null;
  if (/^(?:Bearer\s+)?eyJ[\w-]*\.[\w-]+\.[\w-]*$/i.test(text))
    return {tool:"jwt"};
  if (/^(?:["\\]+\s*)?[\[{]/.test(text)) {
    if (/^["\\]|^[\[{]\s*\\/.test(text)) return {tool:"json", mode:"escaped"};
    return {tool:"json", mode:"json"};
  }
  if (/^[12]\d{9}(?:\d{3})?$/.test(text)) return {tool:"time"};
  if (/^(?:data:[^,]*;base64,|Basic\s+|base64\s*[:,])/i.test(text))
    return {tool:"base64", mode:"decode"};
  if (/%[\da-f]{2}/i.test(text)) return {tool:"url", mode:"decode"};
  if (/^[A-Za-z0-9+/_-]{2,}={1,2}$/.test(text) ||
      (/^[A-Za-z0-9+/_-]{8,}$/.test(text) && /[A-Za-z]/.test(text))) {
    try {
      const result = decodeBase64(text);
      if (text.endsWith("=") || result.encoding === "utf-8" ||
          (/[\d+/_-]/.test(text) && result.encoding === "windows-1251"))
        return {tool:"base64", mode:"decode"};
    } catch { /* An ordinary identifier may look like Base64. */ }
  }
  return null;
}

function jsonTokens(json) {
  JSON.parse(json);
  return json.match(/"(?:\\.|[^"\\])*"|[{}\[\],:]|[^\s{}\[\],:"]+/g);
}

// Validate first, then format original tokens to preserve large integers and duplicate keys.
function formatJSON(json, append, mode = "json") {
  const tokens = jsonTokens(json);
  if (mode === "stringify") return append(JSON.stringify(tokens.join("")), "string");
  const compact = mode === "minify";
  let depth = 0;
  const newline = () => compact ? "" : "\n" + "  ".repeat(Math.min(depth, 80));
  tokens.forEach((token, i) => {
    if (token === "{" || token === "[") {
      depth++;
      append(token + (["}", "]"].includes(tokens[i + 1]) ? "" : newline()));
    } else if (token === "}" || token === "]") {
      depth--;
      append((["{", "["].includes(tokens[i - 1]) ? "" : newline()) + token);
    } else if (token === ",") append("," + newline());
    else if (token === ":") append(compact ? ":" : ": ");
    else append(token, tokens[i + 1] === ":" ? "key" : token.startsWith('"') ? "string" : "value");
  });
}
