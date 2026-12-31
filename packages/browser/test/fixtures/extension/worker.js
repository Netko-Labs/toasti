const events = [];
chrome.tabs.onCreated.addListener(() => events.push("created"));
chrome.tabs.onActivated.addListener(() => events.push("activated"));
chrome.tabs.onUpdated.addListener((_id, change) => change.status === "complete" && events.push("complete"));
chrome.tabs.onRemoved.addListener(() => events.push("removed"));

const loaded = (id) =>
  new Promise((resolve) => {
    chrome.tabs.onUpdated.addListener(function listen(tab, change) {
      if (tab !== id || change.status !== "complete") return;
      chrome.tabs.onUpdated.removeListener(listen);
      resolve();
    });
  });

/** Uses tabs and windows as an extension does, and posts what it saw. */
async function tour(origin) {
  const report = {};
  const [first] = await chrome.tabs.query({ active: true, currentWindow: true });
  report.first = { path: new URL(first.url).pathname, title: first.title, index: first.index };
  report.window = (await chrome.windows.getCurrent({ populate: true })).tabs.length;
  const second = await chrome.tabs.create({ url: `${origin}/second`, active: false });
  report.background = second.active === false && second.windowId === first.windowId;
  await loaded(second.id);
  report.answer = await chrome.tabs.sendMessage(second.id, "hello");
  const [{ result }] = await chrome.scripting.executeScript({ target: { tabId: second.id }, func: () => document.body.innerText });
  report.text = result;
  await chrome.tabs.update(second.id, { active: true });
  report.shown = (await chrome.tabs.query({ active: true })).map((tab) => new URL(tab.url).pathname);
  report.matched = (await chrome.tabs.query({ url: `${origin}/second` })).length;
  await chrome.tabs.remove(second.id);
  const popup = await chrome.windows.create({ url: `${origin}/window`, type: "popup" });
  report.opened = popup.tabs.length;
  await chrome.windows.remove(popup.id).catch((error) => (report.kept = error.message));
  report.left = (await chrome.tabs.query({})).map((tab) => new URL(tab.pendingUrl || tab.url).pathname);
  const moved = await chrome.windows.create({ tabId: first.id });
  report.moved = moved.tabs.length === 1 && moved.tabs[0].id === first.id && moved.tabs[0].active;
  await chrome.windows.create({ tabId: first.id, incognito: true, url: `${origin}/private` }).catch((error) => (report.private = error.message));
  report.events = events;
  return report;
}

const post = (origin, report) =>
  report.catch((error) => ({ error: error.message })).then((body) => fetch(`${origin}/report`, { method: "POST", body: JSON.stringify(body) }));

chrome.runtime.onMessage.addListener((message) => {
  if (message.tour) post(message.tour, tour(message.tour));
  if (message.native) post(message.native, chrome.runtime.sendNativeMessage("dev.netko.crumbs", { say: "hello" }));
});

chrome.runtime.onInstalled.addListener(() => chrome.contextMenus.create({ id: "keep", title: "Keep this crumb", contexts: ["link"] }));
chrome.contextMenus.onClicked.addListener((info, tab) => {
  post(new URL(tab.url).origin, Promise.resolve({ item: info.menuItemId, link: info.linkUrl, tab: new URL(tab.url).pathname }));
});
