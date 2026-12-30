// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/extension_prompts_mac.h"

#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/functional/bind.h"
#include "base/logging.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_extension_prompt.h"
#include "chrome/browser/extensions/extension_install_prompt_show_params.h"
#include "content/public/browser/web_contents.h"
#include "extensions/browser/install/crx_install_error.h"
#include "extensions/browser/install_prompt_data.h"
#include "extensions/common/extension.h"
#include "ui/gfx/codec/png_codec.h"
#include "ui/gfx/image/image_skia.h"
#include "ui/gfx/image/image_skia_rep.h"

namespace toasti {
namespace {
using Client = extensions::ExtensionInstallPromptClient;
using extensions::ExtensionUninstallDialog;

ExtensionPrompts* instance = nullptr;

// chrome.management.uninstall, and with it the Web Store's "Remove from
// Chrome".
class RemoveDialog final : public ExtensionUninstallDialog {
 public:
  RemoveDialog(Profile* profile, Delegate* delegate)
      : ExtensionUninstallDialog(profile, gfx::NativeWindow(), delegate) {}
  ~RemoveDialog() override {
    if (id_ && instance) {
      instance->DropExtensionRequest(id_);
    }
  }

 private:
  void Show() override {
    if (!instance) {
      return OnDialogClosed(CLOSE_ACTION_CANCELED);
    }
    const auto png = gfx::PNGCodec::EncodeBGRASkBitmap(
        icon().GetRepresentation(2.0f).GetBitmap(),
        /*discard_transparency=*/false);
    const auto* by = triggering_extension();
    id_ = instance->AskAboutExtension(
        base::DictValue()
            .Set("type", "extensionInstall")
            .Set("kind", "remove")
            .Set("extension", extension()->id())
            .Set("name", extension()->name())
            .Set("version", extension()->GetVersionForDisplay())
            .Set("icon",
                 png ? dashi::bridge::FaviconDataUrl(*png) : std::string())
            .Set("webStore", extension()->from_webstore())
            .Set("by", by ? by->name() : std::string())
            .Set("permissions", base::ListValue()),
        nullptr,
        base::BindOnce(&RemoveDialog::Answered, base::Unretained(this)));
  }

  void Close() override { Answered(false); }

  // May delete this.
  void Answered(bool accepted) {
    if (const int id = std::exchange(id_, 0); id && instance) {
      instance->DropExtensionRequest(id);
    }
    OnDialogClosed(accepted ? CLOSE_ACTION_UNINSTALL : CLOSE_ACTION_CANCELED);
  }

  int id_ = 0;
};
}  // namespace

ExtensionPrompts::ExtensionPrompts() {
  instance = this;
}

ExtensionPrompts::~ExtensionPrompts() {
  instance = nullptr;
}

bool ExtensionPrompts::IsRunning() {
  return instance != nullptr;
}

void ExtensionPrompts::AskToInstall(
    std::unique_ptr<ExtensionInstallPromptShowParams> params,
    ExtensionInstallPrompt::DoneCallback done,
    std::unique_ptr<extensions::InstallPromptData> prompt) {
  auto message = dashi::ExtensionPromptMessage(*prompt);
  if (!instance || !message) {
    LOG(WARNING) << "toasti: extension prompt " << prompt->type()
                 << " not shown";
    std::move(done).Run(Client::DoneCallbackPayload(Client::Result::ABORTED));
    return;
  }
  auto* data = prompt.get();
  data->OnDialogOpened();
  instance->AskAboutExtension(
      std::move(*message), params->GetParentWebContents(),
      base::BindOnce(
          [](std::unique_ptr<extensions::InstallPromptData> prompt,
             ExtensionInstallPrompt::DoneCallback done, bool accepted) {
            accepted ? prompt->OnDialogAccepted() : prompt->OnDialogCanceled();
            std::move(done).Run(Client::DoneCallbackPayload(
                accepted ? Client::Result::ACCEPTED
                         : Client::Result::USER_CANCELED));
          },
          std::move(prompt), std::move(done)));
}

std::unique_ptr<ExtensionUninstallDialog> ExtensionPrompts::AskToRemove(
    Profile* profile,
    ExtensionUninstallDialog::Delegate* delegate) {
  return std::make_unique<RemoveDialog>(profile, delegate);
}

void ExtensionPrompts::Installed(const extensions::Extension& extension) {
  if (instance) {
    instance->Request(dashi::ExtensionInstalledMessage(extension));
  }
}

void ExtensionPrompts::InstallFailed(const extensions::CrxInstallError& error) {
  LOG(WARNING) << "toasti: extension not installed: " << error.message();
  if (instance) {
    instance->Request(dashi::ExtensionInstallFailedMessage(error));
  }
}

int ExtensionPrompts::AskAboutExtension(base::DictValue message,
                                        content::WebContents* page,
                                        Answered done) {
  const int id = NextRequest();
  // An extension's popup or worker isn't a tab: it asks over the one shown.
  const int own = page ? TabOf(page) : 0;
  const int tab = own ? own : ActiveTab();
  asked_.emplace(id, Pending{tab, std::move(done)});
  Request(std::move(message).Set("id", id).Set("tab", tab));
  return id;
}

void ExtensionPrompts::DropExtensionRequest(int id) {
  if (asked_.erase(id)) {
    Request(base::DictValue().Set("type", "dismiss").Set("id", id));
  }
}

bool ExtensionPrompts::AnswerExtensions(const base::DictValue& data) {
  auto pending = asked_.extract(data.FindInt("id").value_or(0));
  if (!pending) {
    return false;
  }
  std::move(pending.mapped().done)
      .Run(data.FindBool("accept").value_or(false));
  return true;
}

void ExtensionPrompts::CancelExtensions(int tab) {
  std::vector<int> ids;
  for (const auto& [id, pending] : asked_) {
    if (!tab || pending.tab == tab) {
      ids.push_back(id);
    }
  }
  for (const int id : ids) {
    // Answering one can drop another.
    if (auto pending = asked_.extract(id)) {
      Request(base::DictValue().Set("type", "dismiss").Set("id", id));
      std::move(pending.mapped().done).Run(false);
    }
  }
}
}  // namespace toasti
