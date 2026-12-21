async function openTool(path, height, tab) {
  const url = browser.runtime.getURL(path);
  const {openInTab} = await browser.storage.local.get({openInTab:false});
  if (openInTab) {
    const source = tab ?? (await browser.tabs.query({active:true, currentWindow:true}))[0];
    return browser.tabs.create({
      url, windowId:source?.windowId, openerTabId:source?.id, active:true
    });
  }
  return browser.windows.create({url, type:"popup", width:760, height});
}
