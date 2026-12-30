// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_EXTENSION_PROMPT_H_
#define CHROME_BROWSER_DASHI_DASHI_EXTENSION_PROMPT_H_

#include <optional>

#include "base/values.h"

namespace extensions {
class CrxInstallError;
class Extension;
class InstallPromptData;
}  // namespace extensions

namespace dashi {

// What the shell is told about installing an extension (docs/bridge.md,
// "Extensions", "Installing"), the same on Linux and macOS.

// The `extensionInstall` request for `prompt`, without its id and tab. None
// for the kinds Toasti doesn't ask (an administrator's or a parent's
// approval).
std::optional<base::DictValue> ExtensionPromptMessage(
    const extensions::InstallPromptData& prompt);

base::DictValue ExtensionInstalledMessage(
    const extensions::Extension& extension);
base::DictValue ExtensionInstallFailedMessage(
    const extensions::CrxInstallError& error);

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_EXTENSION_PROMPT_H_
