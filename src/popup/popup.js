const $ = id => document.getElementById(id);
function row(container, label, count, level) {
  const item = document.createElement("div");
  item.className = "row";
  if (level) item.dataset.level = level;
  const number = document.createElement("b");
  number.textContent = count;
  item.append(label, number);
  $(container).append(item);
}
async function show(step = 0) {
  const [tab] = await browser.tabs.query({active:true, currentWindow:true});
  const stats = await browser.tabs.sendMessage(tab.id, {type:"stats", step}, {frameId:0})
    .catch(() => null);
  const {enabled, allow, deny} = await browser.storage.local.get({enabled:true, allow:[], deny:[]});
  $("enabled").checked = enabled;
  $("enabled").disabled = false;
  const host = stats?.host;
  $("host").textContent = host || "Нет доступа к странице. Проверьте разрешения и обновите вкладку.";
  const inherited = host && (deny.some(d => host.endsWith("." + d)) ||
    (allow.length && !allow.some(d => host === d || host.endsWith("." + d))));
  $("siteLabel").hidden = !host || host === "file:" || host.startsWith("[");
  $("site").disabled = !enabled || !!inherited;
  $("site").checked = !!stats?.enabled;
  $("site").onchange = async () => {
    const {deny} = await browser.storage.local.get({deny:[]});
    const next = deny.filter(d => d !== host);
    if (!$("site").checked) next.push(host);
    await browser.storage.local.set({deny:next});
    window.close();
  };
  $("notice").textContent = !enabled ? "Подсветка выключена." :
    inherited ? "Сайт исключён правилами доменов в настройках." :
    stats && !stats.enabled ? "Подсветка отключена для этого сайта." : "";
  document.querySelector("main").hidden = !stats?.enabled;
  $("counts").replaceChildren();
  $("next").disabled = $("prev").disabled = !stats?.enabled || !stats.total;
  if (!stats?.enabled) return;
  $("empty").hidden = !!stats.total;
  document.querySelector("details").hidden = $("navigation").hidden = !stats.total;
  $("reasons").replaceChildren();
  const names = {levels:"ERROR / FATAL", exceptions:"Исключения", status:"HTTP 5xx", tests:"Проваленные тесты"};
  for (const [key, count] of Object.entries(stats.reasons || {})) row("reasons", names[key], count);
  for (const [level, count] of Object.entries(stats.counts)) {
    row("counts", level.toUpperCase(), count, level);
  }
  $("errors").textContent = `${stats.index ? stats.index + " / " : ""}${stats.total}`;
}
$("prev").onclick = () => show(-1);
$("next").onclick = () => show(1);
$("options").onclick = () => browser.runtime.openOptionsPage();
$("tools").onclick = () => openTool("src/tools/viewer.html", 640);
$("data").onclick = () => openTool("src/test-data/data.html", 720);
$("enabled").onchange = async () => {
  await browser.storage.local.set({enabled:$("enabled").checked});
  window.close();
};
show();
