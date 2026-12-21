browser.runtime.onInstalled.addListener(async () => {
  await browser.menus.removeAll();
  browser.menus.create({id:"qalens", title:"Открыть в QALens", contexts:["selection"]});
});

// Keep selections only until the extension window claims them.
const selections = new Map();
browser.menus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== "qalens") return;
  const token = crypto.randomUUID();
  selections.set(token, {text:info.selectionText});
  setTimeout(() => selections.delete(token), 30000);
  try {
    await openTool("src/tools/viewer.html#" + token, 640, tab);
  } catch (error) {
    selections.delete(token);
    throw error;
  }
});
browser.runtime.onMessage.addListener((message, sender) => {
  if (message.type === "errorIndicator" && sender.tab && sender.frameId === 0) {
    return browser.action.setIcon({
      tabId:sender.tab.id,
      path:message.hasErrors ? "/icons/error.svg" : null
    });
  }
  if (message.type !== "selection" ||
      sender.url !== browser.runtime.getURL("src/tools/viewer.html") + "#" + message.token) return;
  const item = selections.get(message.token);
  selections.delete(message.token);
  return Promise.resolve(item);
});
