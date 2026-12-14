// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_extension_install.h"

#include <optional>
#include <string>
#include <string_view>
#include <utility>

#include "base/logging.h"
#include "base/memory/ref_counted_memory.h"
#include "base/strings/string_split.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_shell_ui.h"
#include "chrome/browser/extensions/extension_install_prompt_show_params.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/profile_browser_collection.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "extensions/browser/install/crx_install_error.h"
#include "extensions/browser/install_prompt_data.h"
#include "extensions/browser/install_prompt_permissions.h"
#include "extensions/common/extension.h"
#include "ui/gfx/image/image.h"

namespace dashi {

namespace {

using Result = ExtensionInstallPrompt::DoneCallbackPayload;
using extensions::ExtensionInstallPromptClient;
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

// The tab the request belongs to: the prompt's own (the Web Store's page),
// or the one the person sees.
content::WebContents* TabFor(ExtensionInstallPromptShowParams& params) {
  if (content::WebContents* contents = params.GetParentWebContents()) {
    return contents;
  }
  if (!params.profile()) {
    return nullptr;
  }
  BrowserWindowInterface* browser =
      ProfileBrowserCollection::GetForProfile(params.profile())
          ->GetLastActiveBrowser();
  return browser ? browser->GetTabStripModel()->GetActiveWebContents()
                 : nullptr;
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

// One install prompt, shown in the shell's request dialog until the person
// answers it; its tab closing cancels it. Chrome's done callback runs
// exactly once, whatever happens.
class InstallRequest : public ShellUi::Request,
                       public content::WebContentsObserver {
 public:
  InstallRequest(content::WebContents* contents,
                 ExtensionInstallPrompt::DoneCallback done,
                 std::unique_ptr<InstallPromptData> prompt,
                 std::string_view kind)
      : content::WebContentsObserver(contents),
        done_(std::move(done)),
        prompt_(std::move(prompt)) {
    const extensions::Extension* extension = prompt_->extension();
    prompt_->OnDialogOpened();
    LOG(INFO) << "Toasti bridge: asking to " << kind << " "
              << (extension ? extension->id() : std::string());
    Show(base::DictValue()
             .Set("type", "extensionInstall")
             .Set("tab", contents ? DashiBridge::TabId(contents) : 0)
             .Set("kind", kind)
             .Set("extension", extension ? extension->id() : std::string())
             .Set("name", extension ? extension->name() : std::string())
             .Set("version",
                  extension ? extension->GetVersionForDisplay() : std::string())
             .Set("icon", IconOf(*prompt_))
             .Set("webStore", prompt_->has_webstore_data() ||
                                  (extension && extension->from_webstore()))
             .Set("permissions", PermissionsOf(*prompt_)));
  }

  ~InstallRequest() override {
    // Never answered (Chrome is closing): the install is abandoned.
    Finish(ExtensionInstallPromptClient::Result::ABORTED);
  }

  // ShellUi::Request:
  void Answer(const bridge::Answer& answer) override {
    if (answer.accept.value_or(false)) {
      LOG(INFO) << "Toasti bridge: the person added it";
      prompt_->OnDialogAccepted();
      Finish(ExtensionInstallPromptClient::Result::ACCEPTED);
    } else {
      LOG(INFO) << "Toasti bridge: the person didn't add it";
      prompt_->OnDialogCanceled();
      Finish(ExtensionInstallPromptClient::Result::USER_CANCELED);
    }
  }

  // content::WebContentsObserver:
  void WebContentsDestroyed() override {
    Observe(nullptr);
    Withdraw();
    prompt_->OnDialogCanceled();
    Finish(ExtensionInstallPromptClient::Result::USER_CANCELED);
  }

 private:
  void Finish(ExtensionInstallPromptClient::Result result) {
    if (done_) {
      std::move(done_).Run(Result(result));
    }
  }

  ExtensionInstallPrompt::DoneCallback done_;
  std::unique_ptr<InstallPromptData> prompt_;
};

}  // namespace

void ShowExtensionInstallInShell(
    std::unique_ptr<ExtensionInstallPromptShowParams> show_params,
    ExtensionInstallPrompt::DoneCallback done_callback,
    std::unique_ptr<InstallPromptData> prompt) {
  ShellUi* ui = ShellUi::Get();
  std::optional<std::string_view> kind = PromptKind(prompt->type());
  if (!ui || !kind) {
    // No shell to ask, or nothing Toasti asks: not installed.
    LOG(WARNING) << "Toasti bridge: extension prompt " << prompt->type()
                 << " not shown";
    std::move(done_callback)
        .Run(Result(ExtensionInstallPromptClient::Result::ABORTED));
    return;
  }
  ui->Own(std::make_unique<InstallRequest>(TabFor(*show_params),
                                           std::move(done_callback),
                                           std::move(prompt), *kind));
}

void ExtensionInstalledInShell(const extensions::Extension& extension) {
  if (ShellUi* ui = ShellUi::Get()) {
    ui->Send(base::DictValue()
                 .Set("type", "extensionInstalled")
                 .Set("id", extension.id())
                 .Set("name", extension.name()));
  }
}

void ExtensionInstallFailedInShell(const extensions::CrxInstallError& error) {
  LOG(WARNING) << "Toasti bridge: extension not installed: " << error.message();
  if (ShellUi* ui = ShellUi::Get()) {
    ui->Send(base::DictValue()
                 .Set("type", "extensionInstallFailed")
                 .Set("message", base::UTF16ToUTF8(error.message())));
  }
}

}  // namespace dashi
