const $ = id => document.getElementById(id);
const source = $("source");
const pre = document.querySelector("pre");
const note = $("note");
const modes = {
  json:["json", "minify", "stringify", "escaped"],
  jwt:["json", "minify", "stringify"],
  base64:["decode", "encode"],
  url:["decode", "encode"],
  time:[]
};
let tool = "json";
const choices = {};
let timer;

function choose(next, mode, remember = true) {
  tool = next;
  if (mode) choices[tool] = mode;
  if (remember) {
    $("hint").textContent = "";
    browser.storage.local.set({viewer:{tool, choices}});
  }
  render();
}

function renderJSON(json, mode) {
  if (tool === "json" && mode === "json") return jsonView.show(json);
  const fragment = document.createDocumentFragment();
  const large = json.length > 100000;
  const chunks = [];
  formatJSON(json, (text, type) => {
    if (large) return chunks.push(text);
    if (!type) return fragment.append(text);
    const span = document.createElement("span");
    span.className = type;
    span.textContent = text;
    fragment.append(span);
  }, mode);
  pre.append(large ? chunks.join("") : fragment);
}

function render() {
  clearTimeout(timer);
  jsonView.reset();
  for (const button of $("tools").children)
    button.setAttribute("aria-pressed", String(tool === button.dataset.tool));
  $("single").hidden = tool === "diff";
  $("diff").hidden = tool !== "diff";
  if (tool === "diff") {
    openDiff(source.value);
    return;
  }
  const mode = choices[tool] || modes[tool][0];
  for (const button of $("modes").children) {
    button.hidden = !modes[tool].includes(button.dataset.mode);
    button.setAttribute("aria-pressed", String(mode === button.dataset.mode));
  }
  $("encoding").hidden = tool !== "base64";
  $("reuse").hidden = tool === "time";
  $("variant").hidden = mode !== "encode";
  $("charset").options[0].textContent = mode === "encode" ? "Авто (UTF-8)" : "Авто";
  pre.replaceChildren();
  $("copy").disabled = $("reuse").disabled = true;
  $("copy").textContent = "Копировать";
  note.className = "";
  note.textContent = "";
  if (!source.value || (!source.value.trim() && mode !== "encode")) return;
  try {
    const action = mode === "encode" ? tool + "Encode" : mode === "escaped" ? "escaped" : tool;
    const result = decode(action, source.value, {
      charset:$("charset").value, urlSafe:$("urlSafe").checked
    });
    note.textContent = result.note || "";
    if (result.json !== undefined) renderJSON(result.json, mode);
    else pre.textContent = result.plain;
    $("copy").disabled = $("reuse").disabled = false;
  } catch (error) {
    note.className = "error";
    const position = error.message.match(/line (\d+) column (\d+)/i);
    const location = position ? `Строка ${position[1]}, столбец ${position[2]}. ` : "";
    const reason = position ? error.message.replace(/ at line \d+ column \d+.*$/, "") : error.message;
    note.textContent = "Ошибка: " + location + reason;
  }
}

source.oninput = () => {
  clearTimeout(timer);
  $("hint").textContent = "";
  $("copy").disabled = $("reuse").disabled = true;
  timer = setTimeout(render, 160);
};
for (const button of $("tools").children) button.onclick = () => choose(button.dataset.tool);
for (const button of $("modes").children) button.onclick = () => choose(tool, button.dataset.mode);
$("charset").onchange = $("urlSafe").onchange = render;
$("clear").onclick = () => {
  source.value = "";
  $("hint").textContent = "";
  render();
  source.focus();
};
$("paste").onclick = async () => {
  try {
    source.value = await navigator.clipboard.readText();
    $("hint").textContent = "";
    render();
  } catch {
    source.select();
    $("hint").textContent = "Нажмите Ctrl+V для вставки.";
  }
};
$("reuse").onclick = () => {
  source.value = pre.textContent;
  const previous = choices[tool] || modes[tool][0];
  if (previous === "encode" || previous === "decode")
    choose(tool, previous === "encode" ? "decode" : "encode");
  else if (tool === "jwt" || tool === "json")
    choose("json", previous === "stringify" ? "escaped" : "json");
  source.focus();
};
$("copy").onclick = async () => {
  try {
    await navigator.clipboard.writeText(pre.textContent);
    $("copy").textContent = "Скопировано";
  } catch {
    jsonView.expandAll();
    window.getSelection().selectAllChildren(pre);
    note.textContent = "Текст выделен. Нажмите Ctrl+C для копирования.";
  }
};

async function show() {
  const token = location.hash.slice(1);
  const item = token && await browser.runtime.sendMessage({type:"selection", token});
  const {viewer} = await browser.storage.local.get("viewer");
  if (viewer) Object.assign(choices, viewer.choices);
  if (choices.json === "jsonpath") choices.json = "json";
  source.value = item?.text || "";
  const detected = detectTool(source.value);
  const available = name => [...$("tools").children].some(button =>
    !button.hidden && button.dataset.tool === name);
  if (detected && available(detected.tool)) {
    $("hint").textContent = "Формат определён автоматически";
    choose(detected.tool, detected.mode, false);
  } else {
    choose(available(viewer?.tool) ? viewer.tool : "json", undefined, false);
  }
  if (!source.value) (tool === "diff" ? $("expected") : source).focus();
}
show().catch(error => note.textContent = "Ошибка: " + error.message);
