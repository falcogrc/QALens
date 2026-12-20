(() => {
  const levels = {
    fatal: ["FATAL", "CRITICAL", "CRIT"],
    error: ["ERROR", "ERR"],
    warn: ["WARN", "WARNING"],
    info: ["INFO"],
    debug: ["DEBUG"],
    trace: ["TRACE"],
    success: ["SUCCESS"],
  };
  const colors = new Map();
  for (const [level, words] of Object.entries(levels)) {
    const highlight = new Highlight();
    CSS.highlights.set(`log-highlighter-${level}`, highlight);
    for (const word of words) colors.set(word, highlight);
  }

  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${[...colors.keys()].join("|")})(?![\\p{L}\\p{N}_])`,
    "giu"
  );
  const ranges = new WeakMap();

  function update(text) {
    const previous = ranges.get(text);
    if (previous) {
      for (const [highlight, range] of previous) highlight.delete(range);
      ranges.delete(text);
    }
    const parent = text.parentElement;
    if (!parent || text.getRootNode() !== document || parent.isContentEditable ||
        parent.closest("head, script, style, noscript, textarea, select")) return;

    const matches = [];
    for (const match of text.data.matchAll(pattern)) {
      const highlight = colors.get(match[0].toUpperCase());
      const range = new StaticRange({
        startContainer: text, startOffset: match.index,
        endContainer: text, endOffset: match.index + match[0].length,
      });
      highlight.add(range);
      matches.push([highlight, range]);
    }
    if (matches.length) ranges.set(text, matches);
  }

  // Process large logs in batches so scrolling and other page scripts can run.
  const pending = new Set();
  let scheduled = false;
  function flush() {
    const deadline = performance.now() + 6;
    for (const text of pending) {
      pending.delete(text);
      update(text);
      if (performance.now() >= deadline) break;
    }
    scheduled = pending.size > 0;
    if (scheduled) requestAnimationFrame(flush);
  }

  function queue(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      pending.add(node);
    } else {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) pending.add(walker.currentNode);
    }
    if (!scheduled && pending.size) {
      scheduled = true;
      requestAnimationFrame(flush);
    }
  }

  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === "characterData") queue(record.target);
      for (const node of record.removedNodes) queue(node);
      for (const node of record.addedNodes) queue(node);
    }
  }).observe(document, { subtree: true, childList: true, characterData: true });
  queue(document);
})();
