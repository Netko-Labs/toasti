document.getElementById("ask").onclick = async () => {
  const granted = await chrome.permissions.request({ permissions: ["bookmarks"] });
  // The page it is over hears it: the popup has no other way to say so to a test.
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  await fetch(`${new URL(tab.url).origin}/report`, { method: "POST", body: JSON.stringify({ granted }) });
};
document.getElementById("options").onclick = () => chrome.runtime.openOptionsPage();
document.getElementById("link").onclick = async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  window.open(`${new URL(tab.url).origin}/linked`);
};
document.getElementById("close").onclick = () => window.close();
