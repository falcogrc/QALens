const openDiff = (() => {
  const el = id => document.getElementById(id);
  const root = el("diff");
  const panes = [...root.querySelectorAll(".pane")];
  const fields = panes.map(p => p.querySelector("textarea"));
  const views = panes.map(p => p.querySelector(".code"));
  const info = el("diffInfo");
  const copy = el("copyDiff");
  const labels = {added:"Добавлено", removed:"Удалено", changed:"Изменено"};
  const height = 23;
  const markers = el("markers");
  const track = document.createElement("div");
  markers.append(track);
  const expanded = new Set();
  let lines = [], changes = [], visible = [], selected = -1;
  let timer, first = -1, initialized = false;

  function node(tag, name, text) {
    const n = document.createElement(tag);
    n.className = name;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function emphasize(span, token, other) {
    let start = 0, end = 0;
    const limit = Math.min(token.length, other.length);
    while (start < limit && token[start] === other[start]) start++;
    while (end < limit - start && token[token.length-1-end] === other[other.length-1-end]) end++;
    // Keep surrogate pairs together at the boundaries of a changed fragment.
    if (start && /[\uDC00-\uDFFF]/.test(token.charAt(start))) start--;
    if (/[\uD800-\uDBFF]/.test(token.charAt(token.length-1-end)) && end) end--;
    const stop = token.length - end;
    span.append(token.slice(0,start),node("mark","",token.slice(start,stop)),token.slice(stop));
  }
  function renderLine(line, side) {
    if (line.fold) {
      const fold = node("button","fold",`↕  ${line.count} одинаковых строк`);
      fold.onclick = () => {
        expanded.add(line.fold);
        const top = views[side].scrollTop;
        layout();
        scroll(top);
      };
      return fold;
    }
    const {cells, change} = line;
    const data = cells[side];
    const row = node("div","line");
    if (change) {
      row.classList.add(data ? change.kind : "gap");
      if (change.index === selected) row.classList.add("current");
      row.title = change.path;
    }
    if (!data) return row;
    const {number,depth,key,token,comma} = data;
    row.append(node("span","gutter",number),"  ".repeat(depth));
    if (key !== null) row.append(node("span","key",JSON.stringify(key)),": ");
    const value = node("span",token.startsWith('"') ? "string" : /^[\[\]{}]$/.test(token) ? "" : "value");
    const other = cells[1-side]?.token;
    if (change?.kind === "changed" && other && token !== other)
      emphasize(value,token,other);
    else value.textContent = token;
    row.append(value,comma ? "," : "");
    return row;
  }

  // Keep the DOM bounded even when thousands of lines differ.
  function paint(top, force = false) {
    const start = Math.max(0, Math.floor(top / height) - 12);
    track.style.transform = `translateY(${-top}px)`;
    if (first === start && !force) return;
    first = start;
    const viewport = views[0].clientHeight;
    markers.style.top = views[0].offsetTop + "px";
    markers.style.height = viewport + "px";
    const count = Math.ceil(viewport / height) + 32;
    const slice = visible.slice(first, first + count);
    track.replaceChildren();
    slice.forEach(({change},i) => {
      if (!change || change.position !== first + i) return;
      const tick = node("span",change.kind);
      tick.style.top = (first + i + .5) * height + "px";
      tick.onclick = () => go(change.index);
      track.append(tick);
    });
    views.forEach((view,side) => {
      const content = node("div","lines");
      content.style.paddingTop = first * height + "px";
      content.style.paddingBottom = (visible.length - first - slice.length) * height + "px";
      for (const line of slice) content.append(renderLine(line,side));
      view.replaceChildren(content);
    });
  }
  function scroll(top) {
    top = Math.max(0,Math.min(top,visible.length * height - views[0].clientHeight));
    paint(top,true);
    for (const view of views) view.scrollTop = top;
  }
  views.forEach((view,i) => {
    view.onscroll = () => {
      if (view.hidden) return;
      const other = views[1-i];
      if (other.scrollTop !== view.scrollTop) other.scrollTop = view.scrollTop;
      paint(view.scrollTop);
    };
  });
  new ResizeObserver(() => {
    if (!root.hidden && !views[0].hidden) paint(views[0].scrollTop,true);
  }).observe(views[0]);

  function layout() {
    visible = [];
    for (let i=0; i<lines.length;) {
      if (lines[i].change) {
        const change = lines[i].change;
        if (change.line === i) change.position = visible.length;
        visible.push(lines[i++]);
        continue;
      }
      const begin = i;
      while (i < lines.length && !lines[i].change) i++;
      const fold = String(begin);
      const collapse = el("collapse").checked && changes.length && !expanded.has(fold) && i-begin > 10;
      for (let j=begin; j<i; j++) {
        if (collapse && j === begin + 3) {
          visible.push({fold,count:i-begin-6});
          j = i-4;
        } else visible.push(lines[j]);
      }
    }
  }

  function go(index) {
    if (!changes.length) return;
    selected = (index + changes.length) % changes.length;
    const current = changes[selected];
    el("position").textContent = `${selected + 1} / ${changes.length}`;
    info.textContent = current.path;
    if (current.path.endsWith("(порядок ключей)")) info.textContent += `: ${current.before} → ${current.after}`;
    scroll((current.position + .5) * height - views[0].clientHeight / 2);
    for (const view of views) {
      const mark = view.querySelector(".current mark");
      const offset = mark && mark.getBoundingClientRect().left - view.getBoundingClientRect().left;
      if (mark && (offset < 0 || offset + mark.offsetWidth > view.clientWidth))
        view.scrollLeft += offset - view.clientWidth / 3;
      else if (!mark) view.scrollLeft = 0;
    }
  }
  el("nextDiff").onclick = () => go(selected+1);
  el("prevDiff").onclick = () => go(selected-1);
  document.addEventListener("keydown", event => {
    if (root.hidden || event.key !== "F7") return;
    event.preventDefault();
    go(selected + (event.shiftKey ? -1 : 1));
  });

  function editing() {
    clearTimeout(timer);
    for (let i=0; i<2; i++) {
      views[i].hidden = true;
      views[i].replaceChildren();
      fields[i].hidden = false;
      panes[i].querySelector(".edit").hidden = true;
    }
    track.replaceChildren();
    el("diffStatus").textContent = "Вставьте два JSON";
    info.textContent = "";
    info.className = "";
    el("position").textContent = "0 / 0";
    copy.disabled = el("prevDiff").disabled = el("nextDiff").disabled = true;
    copy.textContent = "Копировать различия";
    lines = []; visible = []; changes = []; selected = first = -1;
  }

  function compare(pastedLeft = false) {
    editing();
    const skip = new Set(el("excluded").value.split(",").map(key => key.trim()).filter(Boolean));
    const parsed = [];
    for (const [i,field] of fields.entries()) {
      if (!field.value.trim()) continue;
      try {
        parsed.push(parseDiffJSON(field.value,skip));
      } catch (error) {
        info.className = "error";
        info.textContent = `${i ? "Получено" : "Ожидалось"}: ${error.message}`;
        el("diffStatus").textContent = "Проверьте JSON";
        return;
      }
    }
    if (parsed.length !== 2) {
      if (pastedLeft && parsed.length === 1 && !fields[1].value.trim() &&
          document.activeElement === fields[0]) fields[1].focus();
      return;
    }
    const result = compareJSON(...parsed,{
      ignoreKeys:el("ignoreKeys").checked, ignoreArrays:el("ignoreArrays").checked
    });
    lines = result.lines;
    changes = result.changes;
    expanded.clear();
    const status = el("diffStatus");
    status.replaceChildren();
    for (const [kind,label] of Object.entries(labels)) {
      const count = changes.filter(c => c.kind === kind).length;
      if (count) status.append(node("strong",kind,`${label}: ${count}`));
    }
    if (!changes.length) status.textContent = "Различий нет";
    for (let i=0; i<2; i++) {
      fields[i].hidden = true;
      views[i].hidden = false;
      views[i].scrollLeft = 0;
      panes[i].querySelector(".edit").hidden = false;
    }
    layout();
    if (changes.length) {
      copy.disabled = el("prevDiff").disabled = el("nextDiff").disabled = false;
      go(0);
    } else scroll(0);
  }

  function edit(i) {
    editing();
    fields[i].focus();
    fields[i].select();
  }
  panes.forEach((pane,i) => {
    const field = fields[i];
    field.oninput = event => {
      clearTimeout(timer);
      const pasted = event.inputType === "insertFromPaste";
      timer = setTimeout(() => compare(pasted && i === 0), pasted ? 0 : 650);
    };
    views[i].ondblclick = pane.querySelector(".edit").onclick = () => edit(i);
    views[i].onpaste = event => {
      event.preventDefault();
      field.value = event.clipboardData.getData("text/plain");
      compare();
    };
    pane.querySelector(".erase").onclick = () => {
      field.value = "";
      edit(i);
    };
  });
  el("clearDiff").onclick = () => {
    fields.forEach(field => field.value = "");
    edit(0);
  };
  el("swap").onclick = () => {
    [fields[0].value,fields[1].value] = [fields[1].value,fields[0].value];
    compare();
  };
  el("settingsDiff").onclick = () => {
    const options = el("diffOptions");
    options.hidden = !options.hidden;
    el("settingsDiff").setAttribute("aria-expanded",String(!options.hidden));
    el("settingsDiff").textContent = "Настройки сравнения " + (options.hidden ? "▾" : "▴");
  };
  el("diffOptions").oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(compare,150);
  };
  el("expand").onclick = async () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (root.classList.contains("expanded")) {
      root.classList.remove("expanded");
      el("expand").setAttribute("aria-pressed","false");
      return;
    }
    try { await root.requestFullscreen(); }
    catch { root.classList.toggle("expanded"); }
    el("expand").setAttribute("aria-pressed",String(Boolean(document.fullscreenElement) || root.classList.contains("expanded")));
  };
  document.addEventListener("fullscreenchange",() =>
    el("expand").setAttribute("aria-pressed",String(Boolean(document.fullscreenElement))));
  copy.onclick = async () => {
    const report = changes.map(c => `${labels[c.kind]}: ${c.path}\n  Ожидалось: ${c.before}\n  Получено: ${c.after}`);
    try {
      await navigator.clipboard.writeText(report.join("\n\n"));
      copy.textContent = "Скопировано";
    } catch { info.textContent = "Firefox не разрешил копирование."; }
  };
  return text => {
    if (!initialized) {
      fields[0].value = text;
      initialized = true;
      editing();
    }
    fields.find(field => !field.value.trim())?.focus();
  };
})();
