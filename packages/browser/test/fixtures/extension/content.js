document.title = `crumbs ${document.title}`;
if (location.pathname === "/tour") chrome.runtime.sendMessage({ tour: location.origin });
if (location.pathname === "/native") chrome.runtime.sendMessage({ native: location.origin });
chrome.runtime.onMessage.addListener((message, _sender, reply) => reply(`heard ${message}`));
