// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#include "chrome/browser/dashi/dashi_extension_install.h"

#include <optional>
#include <utility>

#include "base/logging.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_extension_prompt.h"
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
#include "extensions/common/extension.h"

namespace dashi {

namespace {

using Result = ExtensionInstallPrompt::DoneCallbackPayload;
using extensions::ExtensionInstallPromptClient;
using extensions::InstallPromptData;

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

// One install prompt, shown in the shell's request dialog until the person
// answers it; its tab closing cancels it. Chrome's done callback runs
// exactly once, whatever happens.
class InstallRequest : public ShellUi::Request,
                       public content::WebContentsObserver {
 public:
  InstallRequest(content::WebContents* contents,
                 ExtensionInstallPrompt::DoneCallback done,
                 std::unique_ptr<InstallPromptData> prompt,
                 base::DictValue message)
      : content::WebContentsObserver(contents),
        done_(std::move(done)),
        prompt_(std::move(prompt)) {
    prompt_->OnDialogOpened();
    LOG(INFO) << "Toasti bridge: asking to " << *message.FindString("kind")
              << " " << *message.FindString("extension");
    message.Set("tab", contents ? DashiBridge::TabId(contents) : 0);
    Show(std::move(message));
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
  std::optional<base::DictValue> message = ExtensionPromptMessage(*prompt);
  if (!ui || !message) {
    // No shell to ask, or nothing Toasti asks: not installed.
    LOG(WARNING) << "Toasti bridge: extension prompt " << prompt->type()
                 << " not shown";
    std::move(done_callback)
        .Run(Result(ExtensionInstallPromptClient::Result::ABORTED));
    return;
  }
  ui->Own(std::make_unique<InstallRequest>(TabFor(*show_params),
                                           std::move(done_callback),
                                           std::move(prompt),
                                           std::move(*message)));
}

void ExtensionInstalledInShell(const extensions::Extension& extension) {
  if (ShellUi* ui = ShellUi::Get()) {
    ui->Send(ExtensionInstalledMessage(extension));
  }
}

void ExtensionInstallFailedInShell(const extensions::CrxInstallError& error) {
  LOG(WARNING) << "Toasti bridge: extension not installed: " << error.message();
  if (ShellUi* ui = ShellUi::Get()) {
    ui->Send(ExtensionInstallFailedMessage(error));
  }
}

}  // namespace dashi
