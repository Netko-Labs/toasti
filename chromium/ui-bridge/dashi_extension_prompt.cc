// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#include "chrome/browser/dashi/dashi_extension_prompt.h"

#include <string>
#include <string_view>
#include <utility>

#include "base/memory/ref_counted_memory.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "extensions/browser/install/crx_install_error.h"
#include "extensions/browser/install_prompt_data.h"
#include "extensions/browser/install_prompt_permissions.h"
#include "extensions/common/extension.h"
#include "ui/gfx/image/image.h"

namespace dashi {

namespace {

using extensions::InstallPromptData;

// What the person is asked, by Chrome's prompt type; none for the kinds
// Toasti doesn't ask (an administrator's or a parent's approval).
std::optional<std::string_view> PromptKind(InstallPromptData::PromptType type) {
  switch (type) {
    case InstallPromptData::INSTALL_PROMPT:
      return "install";
    case InstallPromptData::RE_ENABLE_PROMPT:
      return "reEnable";
    case InstallPromptData::PERMISSIONS_PROMPT:
      return "permissions";
    case InstallPromptData::EXTERNAL_INSTALL_PROMPT:
      return "external";
    case InstallPromptData::REMOTE_INSTALL_PROMPT:
      return "remote";
    case InstallPromptData::REPAIR_PROMPT:
      return "repair";
    default:
      return std::nullopt;
  }
}

// Chrome's permission lines, each with its details ("• Read your history"
// and so on, one per line in Chrome's prompt, its bullets taken off).
base::ListValue PermissionsOf(const InstallPromptData& prompt) {
  const extensions::InstallPromptPermissions permissions =
      prompt.GetPermissions();
  base::ListValue out;
  for (size_t i = 0; i < permissions.permissions.size(); ++i) {
    base::ListValue details;
    if (i < permissions.details.size()) {
      for (std::u16string_view line :
           base::SplitStringPiece(permissions.details[i], u"\n",
                                  base::TRIM_WHITESPACE,
                                  base::SPLIT_WANT_NONEMPTY)) {
        if (base::StartsWith(line, u"• ")) {
          line.remove_prefix(2);
        }
        details.Append(base::UTF16ToUTF8(line));
      }
    }
    out.Append(base::DictValue()
                   .Set("text", base::UTF16ToUTF8(permissions.permissions[i]))
                   .Set("details", std::move(details)));
  }
  return out;
}

std::string IconOf(const InstallPromptData& prompt) {
  if (prompt.icon().IsEmpty()) {
    return std::string();
  }
  scoped_refptr<base::RefCountedMemory> png = prompt.icon().As1xPNGBytes();
  return png ? bridge::FaviconDataUrl(*png) : std::string();
}

}  // namespace

std::optional<base::DictValue> ExtensionPromptMessage(
    const InstallPromptData& prompt) {
  const std::optional<std::string_view> kind = PromptKind(prompt.type());
  if (!kind) {
    return std::nullopt;
  }
  const extensions::Extension* extension = prompt.extension();
  return base::DictValue()
      .Set("type", "extensionInstall")
      .Set("kind", *kind)
      .Set("extension", extension ? extension->id() : std::string())
      .Set("name", extension ? extension->name() : std::string())
      .Set("version",
           extension ? extension->GetVersionForDisplay() : std::string())
      .Set("icon", IconOf(prompt))
      .Set("webStore", prompt.has_webstore_data() ||
                           (extension && extension->from_webstore()))
      .Set("permissions", PermissionsOf(prompt));
}

base::DictValue ExtensionInstalledMessage(
    const extensions::Extension& extension) {
  return base::DictValue()
      .Set("type", "extensionInstalled")
      .Set("id", extension.id())
      .Set("name", extension.name());
}

base::DictValue ExtensionInstallFailedMessage(
    const extensions::CrxInstallError& error) {
  return base::DictValue()
      .Set("type", "extensionInstallFailed")
      .Set("message", base::UTF16ToUTF8(error.message()));
}

}  // namespace dashi
