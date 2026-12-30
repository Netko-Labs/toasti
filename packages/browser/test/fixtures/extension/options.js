document.getElementById("remove").onclick = () => chrome.management.uninstallSelf({ showConfirmDialog: true });
document.querySelector("button").style = "position:fixed;inset:0;width:100%";
