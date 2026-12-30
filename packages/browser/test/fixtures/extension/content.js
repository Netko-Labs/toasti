document.title = `crumbs ${document.title}`;
if (location.pathname === "/tour") chrome.runtime.sendMessage({ tour: location.origin });
chrome.runtime.onMessage.addListener((message, _sender, reply) => reply(`heard ${message}`));
