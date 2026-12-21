const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString("ru-RU");
const partSize = 100000;
const previewSize = 500;
let batch;
let report;
let output = "";
let page = 1;

function reset() {
  batch = report = null;
  output = "";
  page = 1;
  $("parts").hidden = true;
  $("result").replaceChildren();
  $("preview").textContent = "";
  $("summary").textContent = "";
  $("summary").className = "";
  $("copy").textContent = "Копировать";
  $("save").textContent = "Скачать TXT";
  $("save").disabled = $("copy").disabled = true;
}

function switchMode(validation) {
  if ($("generator").hidden === validation) return;
  reset();
  $("generator").hidden = validation;
  $("validator").hidden = !validation;
  $("generate").setAttribute("aria-pressed", String(!validation));
  $("validate").setAttribute("aria-pressed", String(validation));
}
$("generate").onclick = () => switchMode(false);
$("validate").onclick = () => switchMode(true);

function updateLimit() {
  reset();
  const capacity = $("capacity");
  try {
    const max = numberSpace($("bin").value.trim(), $("length").valueAsNumber);
    capacity.textContent = `Максимум без повторов: ${fmt(max)}. Выгрузка частями до ${fmt(partSize)} строк.`;
    capacity.className = "";
  } catch (error) {
    capacity.textContent = error.message;
    capacity.className = "error";
  }
}
$("generator").oninput = updateLimit;
$("validator").oninput = $("validator").onreset = reset;
updateLimit();

function showPart(index) {
  const count = batch ? batch.count : report.length;
  const total = Math.ceil(count / partSize);
  page = Math.min(total, Math.max(1, Math.trunc(index) || 1));
  $("parts").hidden = total === 1;
  $("part").value = page;
  $("part").max = total;
  $("total").textContent = `из ${fmt(total)}`;
  $("previous").disabled = page === 1;
  $("next").disabled = page === total;
  const offset = (page - 1) * partSize;
  const end = Math.min(offset + partSize, count);
  const lines = batch ? batch.slice(offset, partSize) : report.slice(offset, end).map(row =>
    `${row.number}\t${row.valid ? "Valid" : "Invalid — " + row.reason}`);
  output = lines.join("\n");
  const fragment = document.createDocumentFragment();
  for (const [i, line] of lines.slice(0, previewSize).entries()) {
    const span = document.createElement("span");
    if (report) span.className = report[offset + i].valid ? "string" : "error";
    span.textContent = line;
    fragment.append(span, "\n");
  }
  $("result").replaceChildren(fragment);
  $("result").scrollTop = 0;
  $("preview").textContent = lines.length > previewSize || total > 1
    ? `Показано ${fmt(Math.min(previewSize, lines.length))}. Копирование и TXT: строки ${fmt(offset + 1)}–${fmt(end)}.` : "";
  $("copy").textContent = total > 1 ? "Копировать часть" : "Копировать";
  $("save").textContent = total > 1 ? "Часть в TXT" : "Скачать TXT";
  $("save").disabled = $("copy").disabled = false;
}
$("previous").onclick = () => showPart(page - 1);
$("next").onclick = () => showPart(page + 1);
$("part").onchange = () => showPart($("part").valueAsNumber);
$("generator").onsubmit = event => {
  event.preventDefault();
  reset();
  try {
    batch = createBatch($("bin").value.trim(), $("length").valueAsNumber, $("quantity").valueAsNumber);
    $("summary").textContent = `Уникальных номеров: ${fmt(batch.count)}`;
    showPart(1);
  } catch (error) {
    $("summary").className = "error";
    $("summary").textContent = error.message;
  }
};
$("validator").onsubmit = event => {
  event.preventDefault();
  reset();
  report = $("numbers").value.split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean).map(validateNumber);
  if (!report.length) {
    $("summary").className = "error";
    $("summary").textContent = "Введите хотя бы один номер.";
    return;
  }
  const valid = report.reduce((n, row) => n + Number(row.valid), 0);
  $("summary").textContent = `Всего: ${fmt(report.length)} · Valid: ${fmt(valid)} · Invalid: ${fmt(report.length - valid)}`;
  showPart(1);
};
$("copy").onclick = async () => {
  const text = output;
  try {
    await navigator.clipboard.writeText(text);
    if (text === output) $("copy").textContent = "Скопировано";
  } catch {
    $("preview").textContent = "Firefox не разрешил копирование. Скачайте результат в TXT.";
  }
};
$("save").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([output, "\n"], {type:"text/plain;charset=utf-8"}));
  link.download = `qalens-luhn-${batch ? "numbers" : "validation"}-${page}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};
