// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/passkeys_mac.h"

#include <optional>

#include "base/scoped_observation.h"
#include "chrome/browser/toasti/passkey_step_mac.h"
#include "chrome/browser/ui/webauthn/authenticator_request_dialog_view_controller.h"
#include "chrome/browser/webauthn/authenticator_request_dialog_model.h"

namespace toasti {
namespace {
Passkeys* instance = nullptr;
}  // namespace

// One request for a passkey, from its first step to its last. The model owns
// it, and ends it.
class Passkeys::Sheet final : public AuthenticatorRequestDialogViewController,
                              public AuthenticatorRequestDialogModel::Observer {
 public:
  Sheet(int id, int tab, AuthenticatorRequestDialogModel* model)
      : id_(id), tab_(tab), model_(model) {
    instance->sheets_[id_] = this;
    observation_.Observe(model);
  }

  ~Sheet() override {
    if (instance && instance->sheets_.erase(id_)) {
      instance->Request(
          base::DictValue().Set("type", "dismiss").Set("id", id_));
    }
  }

  // Can end the request, and this with it.
  void Answer(const base::DictValue& data) {
    if (!step_) {
      return;
    }
    if (!PasskeyStep::IsAnswer(data)) {
      step_->Cancel();
    } else if (data.FindInt("step") == number_) {
      step_->Answer(data);
    }
  }

 private:
  // AuthenticatorRequestDialogModel::Observer:
  void OnStepTransition() override {
    ++number_;
    step_.emplace(model_);
    Send();
  }
  void OnSheetModelChanged() override { Send(); }
  void OnButtonsStateChanged() override { Send(); }

  void Send() {
    if (step_ && instance) {
      instance->Request(step_->Message()
                            .Set("type", "passkey")
                            .Set("id", id_)
                            .Set("tab", tab_)
                            .Set("step", number_));
    }
  }

  const int id_;
  const int tab_;
  const raw_ptr<AuthenticatorRequestDialogModel> model_;
  // An answer to a step that has passed is for nothing.
  int number_ = 0;
  std::optional<PasskeyStep> step_;
  base::ScopedObservation<AuthenticatorRequestDialogModel,
                          AuthenticatorRequestDialogModel::Observer>
      observation_{this};
};

Passkeys::Passkeys() {
  instance = this;
}

Passkeys::~Passkeys() {
  instance = nullptr;
}

std::unique_ptr<AuthenticatorRequestDialogViewController> Passkeys::Open(
    content::WebContents* page,
    AuthenticatorRequestDialogModel* model) {
  if (!instance) {
    return nullptr;
  }
  // An extension's popup isn't a tab: it asks over the one shown.
  const int own = instance->TabOf(page);
  return std::make_unique<Sheet>(instance->NextRequest(),
                                 own ? own : instance->ActiveTab(), model);
}

bool Passkeys::AnswerPasskey(const base::DictValue& data) {
  const auto sheet = sheets_.find(data.FindInt("id").value_or(0));
  if (sheet == sheets_.end()) {
    return false;
  }
  sheet->second->Answer(data);
  return true;
}
}  // namespace toasti
