// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_EXTENSION_INSTALL_H_
#define CHROME_BROWSER_DASHI_DASHI_EXTENSION_INSTALL_H_

#include <memory>

#include "chrome/browser/extensions/extension_install_prompt.h"

class ExtensionInstallPromptShowParams;

namespace extensions {
class CrxInstallError;
class Extension;
class InstallPromptData;
}  // namespace extensions

namespace dashi {

// Installing an extension (docs/bridge.md, "Extensions", "Installing"): the
// consent Chrome asks for in a Views dialog (from the Chrome Web Store, a
// .crx, an extension asking for more, turning one back on after an update
// asked for more) is a request the shell answers in its request dialog.
// For ExtensionInstallPrompt::GetDefaultShowDialogCallback under the shell
// (chromium/patches/toasti/0018-…).
void ShowExtensionInstallInShell(
    std::unique_ptr<ExtensionInstallPromptShowParams> show_params,
    ExtensionInstallPrompt::DoneCallback done_callback,
    std::unique_ptr<extensions::InstallPromptData> prompt);

// For ExtensionInstallUIDesktop under the shell: what Chrome would say in
// its "Added" bubble or an error infobar, told to the shell instead.
void ExtensionInstalledInShell(const extensions::Extension& extension);
void ExtensionInstallFailedInShell(const extensions::CrxInstallError& error);

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_EXTENSION_INSTALL_H_
