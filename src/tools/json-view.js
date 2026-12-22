const jsonView = (() => {
  const pre = document.querySelector("#single pre");
  const bar = document.getElementById("jsonBar");
  const query = document.getElementById("jsonQuery");
  const count = document.getElementById("jsonCount");
  const previous = document.getElementById("jsonPrev");
  const next = document.getElementById("jsonNext");
  const expand = document.getElementById("jsonExpand");
  const copy = document.getElementById("copy");
  const reuse = document.getElementById("reuse");
  const menu = document.getElementById("pathMenu");
  const pathButton = document.createElement("button");
  pathButton.className = "json-path-button";
  pathButton.title = "Подставить JSONPath";
  pathButton.setAttribute("aria-label",pathButton.title);
  const segments = new WeakMap();
  let activeBlock;
  const openedBySearch = new Set();
  let folded = new Set();
  let original, scrollBeforeSearch;
  const hits = new Highlight(), current = new Highlight();
  current.priority = 1;
  CSS.highlights.set("json-hits", hits);
  CSS.highlights.set("json-current", current);
  let matches = [], index = -1, timer;

  function toggle(branch, hide) {
    const button = branch.previousElementSibling.querySelector(".json-toggle");
    branch.hidden = hide;
    branch.parentElement.classList.toggle("collapsed",hide);
    button.setAttribute("aria-expanded", String(!hide));
    button.title = hide ? "Развернуть" : "Свернуть";
    if (hide) folded.add(branch);
    else folded.delete(branch);
    expand.hidden = !folded.size;
  }
  function expandAll() {
    if (!original) openedBySearch.clear();
    for (const branch of folded) toggle(branch, false);
  }
  expand.onclick = expandAll;
  pre.addEventListener("click", event => {
    if (!event.target.matches(".json-toggle")) return;
    const branch = event.target.parentElement.nextElementSibling;
    clearHover();
    openedBySearch.delete(branch);
    toggle(branch, !branch.hidden);
  });

  function span(name,text) {
    const element = document.createElement("span");
    element.className = name;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function show(json) {
    clearHover();
    const tokens = jsonTokens(json);
    const root = span("json-tree");
    const stack = [];
    const large = json.length > 100000;
    // Keep the original primitive tokens and whitespace in textContent.
    // Store just one path segment per row, even in deeply nested documents.
    for (let i=0; i<tokens.length; i++) {
      let token = tokens[i];
      if (token === ",") continue;
      if (token === "}" || token === "]") {
        const {box,indent} = stack.pop();
        const end = span("json-end");
        end.append(span("json-indent",indent),span("json-bracket",token));
        if (tokens[i+1] === ",") end.append(",");
        box.append(end);
        if (stack.length) stack.at(-1).branch.append("\n");
        continue;
      }
      const parent = stack.at(-1);
      const indent = "  ".repeat(Math.min(stack.length,80));
      const line = span("json-line");
      const key = tokens[i+1] === ":" ? token : null;
      if (key !== null) {
        i += 2;
        token = tokens[i];
      }
      if (parent) segments.set(line,key === null ? parent.index++ : JSON.parse(key));
      const container = token === "{" || token === "[";
      const empty = container && (tokens[i+1] === "}" || tokens[i+1] === "]");
      const target = parent ? parent.branch : root;
      if (container && !empty) {
        const box = span("json-node");
        const branch = span("json-branch","\n");
        branch.style.setProperty("--indent",indent.length + "ch");
        const button = document.createElement("button");
        button.className = "json-toggle";
        button.setAttribute("aria-expanded", "true");
        button.title = "Свернуть";
        line.append(button);
        box.append(line,branch);
        target.append(box);
        stack.push({box,branch,indent,index:0});
      } else target.append(line);
      if (indent) line.append(indent);
      if (key !== null) line.append(large ? key : span("key",key),": ");
      if (container) {
        line.append(span("json-bracket",empty ? token + tokens[++i] : token));
        if (!empty) continue;
      } else line.append(large ? token : span(token.startsWith('"') ? "string" : "value",token));
      if (tokens[i+1] === ",") line.append(",");
      if (parent) target.append("\n");
    }
    pre.replaceChildren(root);
    pre.classList.add("json-formatted");
  }

  function clearHover() {
    activeBlock?.classList.remove("json-active");
    activeBlock = null;
    pathButton.remove();
  }
  pre.addEventListener("pointerover", event => {
    if (event.target === pathButton || menu.matches(":popover-open")) return;
    const block = event.target.closest(".json-node");
    if (block !== activeBlock) {
      activeBlock?.classList.remove("json-active");
      activeBlock = block;
      block?.classList.add("json-active");
    }
    // A selected result may be a reordered subset of the source.
    // Only offer paths on the original document.
    if (original) return;
    const line = block?.classList.contains("collapsed") ? block.firstElementChild :
      event.target.closest(".json-line");
    if (line && segments.has(line)) {
      if (line !== pathButton.parentElement) line.append(pathButton);
    } else pathButton.remove();
  });
  pre.addEventListener("pointerleave",clearHover);

  function applyPath(path) {
    menu.hidePopover();
    if (bar.hidden) scrollBeforeSearch = window.scrollY;
    bar.hidden = false;
    query.value = path;
    search();
    query.focus({preventScroll:true});
    query.select();
  }
  pathButton.onclick = () => {
    const parts = [];
    let row = pathButton.parentElement;
    while (segments.has(row)) {
      parts.push(segments.get(row));
      row = row.closest(".json-branch").previousElementSibling;
    }
    parts.reverse();
    function path(all) {
      return "$" + parts.map(part => {
        if (typeof part === "number") return all ? "[*]" : `[${part}]`;
        return /^[\p{L}_][\p{L}\p{N}_]*$/u.test(part) ? "." + part : `[${JSON.stringify(part)}]`;
      }).join("");
    }
    const exact = path(false), all = path(true);
    if (exact === all) return applyPath(exact);
    const rect = pathButton.getBoundingClientRect();
    [exact,all].forEach((value,i) => {
      const button = menu.children[i];
      button.querySelector("code").textContent = value;
      button.onclick = () => applyPath(value);
    });
    menu.showPopover();
    menu.style.left = Math.max(8,Math.min(rect.left,innerWidth-menu.offsetWidth-12)) + "px";
    menu.style.top = (rect.bottom + menu.offsetHeight < innerHeight-8 ?
      rect.bottom : Math.max(8,rect.top-menu.offsetHeight)) + "px";
    menu.firstElementChild.focus({preventScroll:true});
  };

  function clearMatches() {
    clearTimeout(timer);
    hits.clear();
    current.clear();
    matches = [];
    index = -1;
    count.textContent = "";
    count.className = "";
    previous.disabled = next.disabled = true;
  }
  function restoreDocument() {
    previous.hidden = next.hidden = false;
    if (!bar.hidden) copy.disabled = reuse.disabled = false;
    if (!original) return;
    pre.replaceChildren(original.root);
    folded = original.folded;
    original = null;
    expand.hidden = !folded.size;
    copy.textContent = "Копировать";
  }
  function showPath(path) {
    // Keep the original tree intact, including every collapsed branch.
    if (!original) original = {root:pre.firstChild, folded};
    folded = new Set();
    expand.hidden = previous.hidden = next.hidden = true;
    copy.textContent = "Копировать";
    try {
      if (path.length > 2048) throw Error("JSONPath: максимум 2048 символов");
      const result = queryJSONPath(document.getElementById("source").value,path);
      show(result.json);
      count.textContent = "JSONPath · " + result.note;
      copy.disabled = reuse.disabled = false;
    } catch (error) {
      pre.replaceChildren();
      count.className = "error";
      count.textContent = error.message;
      copy.disabled = reuse.disabled = true;
    }
    const offset = pre.getBoundingClientRect().top - bar.offsetHeight;
    if (offset < 0) window.scrollBy(0,offset);
  }
  function restoreBranches() {
    for (const branch of openedBySearch) toggle(branch,true);
    openedBySearch.clear();
  }
  function closeSearch() {
    clearMatches();
    restoreDocument();
    restoreBranches();
    bar.hidden = true;
    query.value = "";
    if (scrollBeforeSearch !== undefined) window.scrollTo(0,scrollBeforeSearch);
    scrollBeforeSearch = undefined;
  }
  function reset() {
    menu.hidePopover();
    clearHover();
    openedBySearch.clear();
    scrollBeforeSearch = original = undefined;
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
      if (folded.has(p)) {
        openedBySearch.add(p);
        toggle(p, false);
      }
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
    const path = query.value.trim();
    if (/^\$(?:$|\.|\[)/.test(path)) return showPath(path);
    restoreDocument();
    if (!query.value) {
      restoreBranches();
      window.scrollTo(0,scrollBeforeSearch);
      return;
    }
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
    if (!query.value) return search();
    if (original || query.value.trimStart().startsWith("$")) copy.disabled = reuse.disabled = true;
    timer = setTimeout(search,100);
  };
  previous.onclick = () => go(-1);
  next.onclick = () => go(1);
  document.addEventListener("keydown", event => {
    if (!pre.classList.contains("json-formatted") || event.isComposing) return;
    if (menu.matches(":popover-open") && event.key === "Escape") return;
    if ((event.ctrlKey || event.metaKey) && event.code === "KeyF" && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (bar.hidden) scrollBeforeSearch = window.scrollY;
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
