(() => {
  const host = location.hostname || "file:";
  const highlights = new Map();
  let ranges = new WeakMap();
  const pending = new Set();
  const errors = new Set();
  let hasErrors = false;
  function updateIcon() {
    // Match the popup's top-frame statistics and send only state changes.
    if (window !== window.top || hasErrors === (errors.size > 0)) return;
    hasErrors = errors.size > 0;
    browser.runtime.sendMessage({type:"errorIndicator", hasErrors}).catch(() => {});
  }
  window.addEventListener("pageshow", event => {
    if (event.persisted) {
      hasErrors = undefined;
      updateIcon();
    }
  });
  const counts = {};
  const customCSS = new CSSStyleSheet();
  let rules, enabled, scheduled = false, current;
  let anchor, badge, badgeText, badgeTimer, restoreTimer, markerTimer;

  function highlightFor(color) {
    if (!highlights.has(color)) {
      const highlight = new Highlight();
      highlight.priority = color.startsWith("custom") ? 2 : color.startsWith("id") ? 1 : 0;
      CSS.highlights.set("log-highlighter-" + color, highlight);
      highlights.set(color, highlight);
    }
    return highlights.get(color);
  }

  function update(text) {
    const previous = ranges.get(text);
    if (previous) {
      for (const {highlight, range, level} of previous) {
        highlight.delete(range);
        errors.delete(range);
        if (level) counts[level]--;
        if (current === range) {
          highlights.get("current")?.delete(range);
          current = null;
        }
      }
      ranges.delete(text);
    }
    const parent = text.parentElement;
    if (!parent || text.getRootNode() !== document || parent.isContentEditable ||
        parent.closest("head, script, style, noscript, textarea, select")) return;
    const data = text.data;
    const matches = [];
    const seen = new Set();
    for (const rule of rules) {
      for (const match of data.matchAll(rule.re)) {
        const value = match[rule.capture];
        if (!value) continue;
        const start = match.index + match[0].length - value.length;
        if (rule.group === "ids" || rule.group === "status") {
          if (seen.has(start)) continue;
          seen.add(start);
        }
        const color = typeof rule.color === "function" ? rule.color(value) : rule.color;
        const highlight = highlightFor(color);
        const range = new StaticRange({
          startContainer: text, startOffset: start,
          endContainer: text, endOffset: start + value.length
        });
        highlight.add(range);
        const level = rule.group === "levels" ? color : null;
        if (level) counts[level]++;
        if (level === "error" || level === "fatal" || rule.group === "exceptions" ||
            (color === "error" && ["tests", "status"].includes(rule.group))) errors.add(range);
        matches.push({highlight, range, level});
      }
    }
    if (matches.length) ranges.set(text, matches);
  }

  function flush() {
    const deadline = performance.now() + 6;
    for (const text of pending) {
      pending.delete(text);
      update(text);
      if (performance.now() >= deadline) break;
    }
    scheduled = pending.size > 0;
    if (scheduled) requestAnimationFrame(flush);
    else {
      updateIcon();
      if (!current && anchor) restoreCurrent();
    }
  }
  function queue(node) {
    if (node.nodeType === Node.TEXT_NODE) pending.add(node);
    else {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) pending.add(walker.currentNode);
    }
    if (!scheduled && pending.size) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "characterData") queue(record.target);
      for (const node of record.removedNodes) queue(node);
      for (const node of record.addedNodes) queue(node);
    }
  });

  function hideMarker() {
    clearTimeout(markerTimer);
    markerTimer = null;
    highlights.get("current")?.clear();
  }

  function clearCurrent() {
    current = anchor = null;
    hideMarker();
    clearTimeout(badgeTimer);
    clearTimeout(restoreTimer);
    badge?.remove();
  }

  function showPosition(index, total) {
    if (!badge) {
      badge = document.createElement("span");
      badge.setAttribute("role", "status");
      badge.style.cssText = `all:initial; position:fixed; top:16px; right:16px;
        z-index:2147483647; pointer-events:none; user-select:none;
        font:600 14px/1.5 system-ui; padding:6px 12px; border-radius:8px;
        background:#ffdf32; color:#101010; box-shadow:0 2px 10px #0004`;
      badgeText = document.createTextNode("");
      badge.attachShadow({mode:"closed"}).append(badgeText);
    }
    badgeText.data = `Ошибка ${index} / ${total}`;
    if (!badge.isConnected) document.documentElement.append(badge);
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(() => badge.remove(), 1800);
  }

  // Virtualized tables may replace a row and all its text nodes on scroll.
  function identity(range) {
    const text = range.startContainer;
    const row = text.parentElement.closest("[aria-rowindex], [data-row-index], [data-row-id], tr, [role=row]");
    const key = row?.getAttribute("data-row-id") || row?.getAttribute("aria-rowindex") ||
      row?.getAttribute("data-row-index") || row?.id || row?.textContent.slice(0, 120);
    const context = text.data.slice(Math.max(0, range.startOffset - 40), range.endOffset + 40);
    return JSON.stringify([key, range.startOffset, context]);
  }

  function mark(range) {
    clearTimeout(restoreTimer);
    restoreTimer = null;
    current = range;
    // A redraw can restore the navigation position after the marker has faded.
    if (!markerTimer) return;
    const marker = highlightFor("current");
    marker.priority = 3;
    marker.clear();
    marker.add(range);
  }

  function restoreCurrent() {
    let replacement;
    for (const range of errors) {
      if (!range.startContainer.isConnected || identity(range) !== anchor) continue;
      if (replacement) return clearCurrent();
      replacement = range;
    }
    if (replacement) mark(replacement);
    else if (!restoreTimer) restoreTimer = setTimeout(clearCurrent, 1000);
  }

  function navigate(step) {
    const sorted = [...errors].filter(r => r.startContainer.isConnected &&
      !pending.has(r.startContainer) && r.endOffset <= r.startContainer.length).sort((a, b) => {
      if (a.startContainer === b.startContainer) return a.startOffset - b.startOffset;
      return a.startContainer.compareDocumentPosition(b.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    const n = sorted.length;
    let i = sorted.indexOf(current);
    if (i < 0 && step < 0) i = 0;
    for (let k = 0; k < n; k++) {
      i = (i + step + n) % n;
      const target = sorted[i];
      const range = document.createRange();
      range.setStart(target.startContainer, target.startOffset);
      range.setEnd(target.endContainer, target.endOffset);
      if (!range.getClientRects().length || getComputedStyle(target.startContainer.parentElement).visibility !== "visible") continue;
      anchor = identity(target);
      clearTimeout(markerTimer);
      markerTimer = setTimeout(hideMarker, 5000);
      mark(target);
      for (let el = target.startContainer.parentElement; el; el = el.parentElement) {
        const root = el === document.scrollingElement;
        if (!root && getComputedStyle(el).overflowY === "visible") continue;
        const rect = range.getBoundingClientRect();
        const box = root ? {top: 0, left: 0} : el.getBoundingClientRect();
        el.scrollTop += rect.top - box.top - el.clientHeight / 2;
        if (rect.left < box.left || rect.right > box.left + el.clientWidth)
          el.scrollLeft += rect.left - box.left - el.clientWidth / 2;
      }
      showPosition(i + 1, n);
      return i + 1;
    }
    return 0;
  }

  window.addEventListener("keydown", event => {
    if (!enabled || event.ctrlKey || event.metaKey || event.shiftKey ||
        event.isComposing || event.defaultPrevented) return;
    const target = event.composedPath()[0];
    if (target.isContentEditable || target.closest?.("input, textarea, select, [role=textbox], [role=combobox]")) return;
    if (!event.altKey || !errors.size || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    if (navigate(event.key === "ArrowDown" ? 1 : -1)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, {capture:true});
  browser.runtime.onMessage.addListener(message => {
    if (message.type !== "stats") return;
    const index = message.step && enabled ? navigate(message.step) : 0;
    return Promise.resolve({host, enabled, counts, index, total: errors.size});
  });

  async function configure() {
    const settings = await browser.storage.local.get(QALens.defaults);
    observer.disconnect();
    pending.clear();
    ranges = new WeakMap();
    errors.clear();
    clearCurrent();
    for (const highlight of highlights.values()) highlight.clear();
    for (const key of ["fatal","error","warn","info","debug","trace","success"]) counts[key] = 0;
    const listed = list => list.some(domain => host === domain || host.endsWith("." + domain));
    enabled = settings.enabled && (!settings.allow.length || listed(settings.allow)) && !listed(settings.deny);
    if (!enabled) return updateIcon();
    rules = QALens.compile(settings);
    if (settings.custom.length) {
      customCSS.replaceSync(settings.custom.map(({color}, i) =>
        `::highlight(log-highlighter-custom${i}) { color: ${color}; }`).join("\n"));
      if (!document.adoptedStyleSheets.includes(customCSS)) document.adoptedStyleSheets.push(customCSS);
    }
    observer.observe(document, {subtree:true, childList:true, characterData:true});
    queue(document);
    if (!scheduled) updateIcon();
  }
  browser.storage.local.onChanged.addListener(changes => {
    if (Object.keys(changes).some(key => key in QALens.defaults)) configure();
  });
  configure();
})();
