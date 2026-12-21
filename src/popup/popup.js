const $ = id => document.getElementById(id);
async function show(step = 0) {
  const [tab] = await browser.tabs.query({active:true, currentWindow:true});
  const stats = await browser.tabs.sendMessage(tab.id, {type:"stats", step}, {frameId:0})
    .catch(() => null);
  $("host").textContent = stats ? stats.host + (stats.enabled ? "" : " · выключено") :
    "Нет доступа к странице. Проверьте разрешения и обновите вкладку.";
  $("counts").replaceChildren();
  $("next").disabled = $("prev").disabled = !stats?.enabled || !stats.total;
  $("errors").textContent = "Ошибки";
  if (!stats?.enabled) return;
  for (const [level, count] of Object.entries(stats.counts)) {
    const row = document.createElement("div");
    row.className = "row";
    const number = document.createElement("b");
    number.textContent = count;
    row.append(level.toUpperCase(), number);
    $("counts").append(row);
  }
  $("errors").textContent = `Ошибки: ${stats.index ? stats.index + " / " : ""}${stats.total}`;
}
$("prev").onclick = () => show(-1);
$("next").onclick = () => show(1);
$("options").onclick = () => browser.runtime.openOptionsPage();
$("tools").onclick = () => browser.windows.create({
  type:"popup", width:760, height:640, url:browser.runtime.getURL("src/tools/viewer.html")
});
$("data").onclick = () => browser.windows.create({
  type:"popup", width:760, height:720, url:browser.runtime.getURL("src/test-data/data.html")
});
$("enabled").onchange = async () => {
  await browser.storage.local.set({enabled:$("enabled").checked});
  window.close();
};
browser.storage.local.get({enabled:true}).then(s => $("enabled").checked = s.enabled);
show();
