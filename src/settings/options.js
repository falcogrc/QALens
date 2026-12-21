const $ = id => document.getElementById(id);
const output = document.querySelector("output");
function addRule({pattern = "", regex = false, color = "#de5682"} = {}) {
  const row = document.querySelector("template").content.firstElementChild.cloneNode(true);
  const [text, check, picker] = row.querySelectorAll("input");
  text.value = pattern;
  check.checked = regex;
  picker.value = color;
  row.querySelector("button").onclick = () => { row.remove(); output.value = ""; };
  $("custom").append(row);
}
browser.storage.local.get({...QALens.defaults, openInTab:false}).then(settings => {
  $(settings.openInTab ? "openTab" : "openWindow").checked = true;
  for (const [id, name] of Object.entries(QALens.groups)) {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.id = id;
    input.checked = !settings.disabled.includes(id);
    label.append(input, name);
    $("groups").append(label);
  }
  for (const key of ["warn", "slow"]) $(key).value = settings[key];
  for (const key of ["allow", "deny"]) $(key).value = settings[key].join(", ");
  settings.custom.forEach(addRule);
});
$("add").onclick = () => { addRule(); output.value = ""; };
function domains(key) {
  return $(key).value.toLowerCase().split(/[\s,;]+/).filter(Boolean).map(domain => {
    if (domain === "file:") return domain;
    if (!/^[\p{L}\d._-]+$/u.test(domain)) throw Error("Укажите домен без протокола, пути и порта");
    return new URL("https://" + domain).hostname;
  });
}
document.querySelector("form").oninput = () => output.value = "";
document.querySelector("form").onsubmit = async event => {
  event.preventDefault();
  output.className = "";
  try {
    const disabled = Object.keys(QALens.groups).filter(key => !$(key).checked);
    const warn = +$("warn").value, slow = +$("slow").value;
    if (slow <= warn) throw Error("Красный порог должен быть выше оранжевого");
    const custom = [...$("custom").children].map(row => {
      const [text, check, picker] = row.querySelectorAll("input");
      const rule = {pattern:text.value, regex:check.checked, color:picker.value};
      QALens.customPattern(rule);
      return rule;
    });
    await browser.storage.local.set({
      openInTab:$("openTab").checked,
      disabled, warn, slow, custom, allow:domains("allow"), deny:domains("deny")
    });
    output.value = "Сохранено";
  } catch (error) {
    output.className = "error";
    output.value = error.message;
  }
};
