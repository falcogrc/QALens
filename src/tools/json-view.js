const jsonView = (() => {
  const pre = document.querySelector("#single pre");
  const bar = document.getElementById("jsonBar");
  const query = document.getElementById("jsonQuery");
  const count = document.getElementById("jsonCount");
  const previous = document.getElementById("jsonPrev");
  const next = document.getElementById("jsonNext");
  const expand = document.getElementById("jsonExpand");
  const folded = new Set();
  const hits = new Highlight(), current = new Highlight();
  current.priority = 1;
  CSS.highlights.set("json-hits", hits);
  CSS.highlights.set("json-current", current);
  let matches = [], index = -1, timer;

  function toggle(branch, hide) {
    const button = branch.previousElementSibling;
    branch.hidden = hide;
    button.setAttribute("aria-expanded", String(!hide));
    button.title = hide ? "Развернуть" : "Свернуть";
    if (hide) folded.add(branch);
    else folded.delete(branch);
    expand.hidden = !folded.size;
  }
  function expandAll() {
    for (const branch of folded) toggle(branch, false);
  }
  expand.onclick = expandAll;
  pre.addEventListener("click", event => {
    if (!event.target.matches(".json-toggle")) return;
    const branch = event.target.nextElementSibling;
    toggle(branch, !branch.hidden);
  });

  function show(json) {
    const root = document.createDocumentFragment();
    let parent = root, buffer = "";
    const large = json.length > 100000;
    function flush() {
      if (buffer) parent.append(buffer);
      buffer = "";
    }
    // Keep every original token in textContent, including hidden branches.
    // The arrows and ellipses are CSS only, so copy and reuse stay lossless.
    formatJSON(json, (text, type) => {
      if (type) {
        if (large) { buffer += text; return; }
        flush();
        const span = document.createElement("span");
        span.className = type;
        span.textContent = text;
        parent.append(span);
      } else if (text.startsWith("{\n") || text.startsWith("[\n")) {
        flush();
        const button = document.createElement("button");
        button.className = "json-toggle";
        button.setAttribute("aria-expanded", "true");
        button.title = "Свернуть";
        const branch = document.createElement("span");
        branch.className = "json-branch";
        const ellipsis = document.createElement("span");
        ellipsis.className = "json-ellipsis";
        parent.append(button, text[0], branch, ellipsis);
        parent = branch;
        buffer = text.slice(1);
      } else if (text.startsWith("\n")) {
        buffer += text.slice(0,-1);
        flush();
        parent = parent.parentNode;
        buffer = text.slice(-1);
      } else buffer += text;
    });
    flush();
    pre.append(root);
    pre.classList.add("json-formatted");
  }

  function clearMatches() {
    clearTimeout(timer);
    hits.clear();
    current.clear();
    matches = [];
    index = -1;
    count.textContent = "";
    previous.disabled = next.disabled = true;
  }
  function closeSearch() {
    clearMatches();
    bar.hidden = true;
    query.value = "";
  }
  function reset() {
    closeSearch();
    pre.classList.remove("json-formatted");
    folded.clear();
    expand.hidden = true;
  }
  function go(step) {
    if (!matches.length) return;
    index = (index + step + matches.length) % matches.length;
    const match = matches[index];
    for (let p = match.startContainer.parentElement; p !== pre; p = p.parentElement) {
      if (folded.has(p)) toggle(p, false);
    }
    current.clear();
    current.add(match);
    count.textContent = `${index+1} / ${matches.length}`;
    const range = document.createRange();
    range.setStart(match.startContainer,match.startOffset);
    range.setEnd(match.endContainer,match.endOffset);
    const rect = range.getBoundingClientRect();
    const top = bar.getBoundingClientRect().bottom;
    if (rect.top < top || rect.bottom > innerHeight)
      window.scrollBy(0,rect.top - (innerHeight + bar.offsetHeight) / 2);
  }
  function addMatch(text,start,end) {
    const range = new StaticRange({
      startContainer:text, startOffset:start, endContainer:text, endOffset:end
    });
    matches.push(range);
    hits.add(range);
  }
  function searchToken(text,token,offset,pattern) {
    // Escapes represent one UTF-16 code unit. Map decoded matches back to
    // the displayed source so even a surrogate pair keeps both escapes.
    if (token.startsWith('"') && token.includes("\\")) {
      const decoded = JSON.parse(token);
      let positions;
      for (const hit of decoded.matchAll(pattern)) {
        if (!positions) {
          positions = [];
          for (let i=1; i<token.length-1;) {
            positions.push(offset+i);
            i += token[i] !== "\\" ? 1 : token[i+1] === "u" ? 6 : 2;
          }
          positions.push(offset+token.length-1);
        }
        addMatch(text,positions[hit.index],positions[hit.index+hit[0].length]);
      }
      if (positions) return;
    }
    for (const hit of token.matchAll(pattern))
      addMatch(text,offset+hit.index,offset+hit.index+hit[0].length);
  }
  function search() {
    clearMatches();
    if (!query.value) return;
    const pattern = new RegExp(query.value.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"), "giu");
    const walker = document.createTreeWalker(pre,NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode;
      // Large documents combine several tokens in one text node.
      for (const token of text.data.matchAll(/"(?:\\.|[^"\\])*"|[^\s{}\[\],:"]+/g))
        searchToken(text,token[0],token.index,pattern);
    }
    if (!matches.length) count.textContent = "0 / 0";
    else {
      previous.disabled = next.disabled = false;
      go(1);
    }
  }
  query.oninput = () => {
    clearMatches();
    timer = setTimeout(search,100);
  };
  previous.onclick = () => go(-1);
  next.onclick = () => go(1);
  document.addEventListener("keydown", event => {
    if (!pre.classList.contains("json-formatted") || event.isComposing) return;
    if ((event.ctrlKey || event.metaKey) && event.code === "KeyF" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      bar.hidden = false;
      query.focus();
      query.select();
    } else if (event.target === query && event.key === "Enter") {
      event.preventDefault();
      if (index < 0) search();
      else go(event.shiftKey ? -1 : 1);
    } else if (!bar.hidden && event.key === "Escape") {
      event.preventDefault();
      if (bar.contains(document.activeElement)) pre.focus({preventScroll:true});
      closeSearch();
    }
  });
  return {show,reset,expandAll};
})();
