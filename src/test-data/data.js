const $ = id => document.getElementById(id);
const fmt = n => n.toLocaleString("ru-RU");
const partSize = 100000;
const previewSize = 500;
let batch;
let report;
let output = "";
let page = 1;
const types = {
  luhn: {hint:"Введите начальные цифры тестового номера. Последнюю цифру генератор рассчитает по алгоритму Луна."},
  uuid4: {version:4, hint:"Случайные UUID. Проверяются формат, версия и вариант UUID."},
  uuid7: {version:7, hint:"UUID с меткой времени. При проверке показывается время из UUID в UTC."}
};
let type;

function changeType() {
  const next = types[$("type").value];
  if (!type?.version || !next.version) $("numbers").value = "";
  type = next;
  $("description").textContent = type.hint;
  for (const field of [$("bin"), $("length")]) {
    field.disabled = field.parentElement.hidden = Boolean(type.version);
  }
  updateLimit();
}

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
  const quantity = $("quantity");
  if (quantity.readOnly) {
    quantity.readOnly = false;
    quantity.value = quantity.dataset.previous;
  }
  if (type.version) {
    capacity.textContent = "До 10 000 UUID за раз.";
    capacity.className = "";
    return;
  }
  try {
    const max = numberSpace($("bin").value.trim(), $("length").valueAsNumber);
    if (max === 1n) {
      quantity.dataset.previous = quantity.value;
      quantity.value = "1";
      quantity.readOnly = true;
      capacity.textContent = "Возможен один номер: осталось вычислить контрольную цифру.";
    } else {
      const limit = Math.min(Number(max), Number.MAX_SAFE_INTEGER);
      capacity.textContent = `Без повторов в одной партии: до ${fmt(limit)}. Выгрузка частями до ${fmt(partSize)} строк.`;
    }
    capacity.className = "";
  } catch (error) {
    capacity.textContent = error.message;
    capacity.className = "error";
  }
}
$("generator").oninput = updateLimit;
$("validator").oninput = $("validator").onreset = reset;
$("type").onchange = changeType;
changeType();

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
    `${row.number}\t${row.valid ? "Valid" : "Invalid — " + row.reason}${row.timestamp ? "\t" + row.timestamp : ""}`);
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
    const count = $("quantity").valueAsNumber;
    if (!type.version) {
      batch = createBatch($("bin").value.trim(), $("length").valueAsNumber, count);
      $("summary").textContent = `Уникальных номеров: ${fmt(batch.count)}`;
    } else {
      if (!Number.isInteger(count) || count < 1 || count > 10000)
        throw Error("Укажите количество от 1 до 10 000.");
      const lines = Array.from({length:count}, () => generateUUID(type.version));
      batch = {count, slice:(start, size) => lines.slice(start, start + size)};
      $("summary").textContent = `Сгенерировано: ${fmt(count)}`;
    }
    showPart(1);
  } catch (error) {
    $("summary").className = "error";
    $("summary").textContent = error.message;
  }
};
$("validator").onsubmit = event => {
  event.preventDefault();
  reset();
  report = $("numbers").value.split(/[\r\n,;]+/).map(s => s.trim()).filter(Boolean)
    .map(value => type.version ? validateUUID(value, type.version) : validateNumber(value));
  if (!report.length) {
    $("summary").className = "error";
    $("summary").textContent = "Введите хотя бы одно значение.";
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
  link.download = `qalens-${$("type").value}-${batch ? "numbers" : "validation"}-${page}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};
