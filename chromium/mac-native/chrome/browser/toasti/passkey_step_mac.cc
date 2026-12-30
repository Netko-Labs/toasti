// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/passkey_step_mac.h"

#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/containers/span.h"
#include "base/strings/utf_string_conversions.h"
#include "chrome/browser/ui/views/webauthn/authenticator_request_sheet_view.h"
#include "chrome/browser/ui/views/webauthn/sheet_view_factory.h"
#include "chrome/browser/ui/webauthn/authenticator_request_sheet_model.h"
#include "chrome/browser/ui/webauthn/sheet_models.h"
#include "chrome/browser/webauthn/authenticator_request_dialog_model.h"
#include "chrome/grit/generated_resources.h"
#include "components/qr_code_generator/qr_code_generator.h"
#include "device/fido/discoverable_credential_metadata.h"
#include "ui/base/l10n/l10n_util.h"

namespace toasti {
namespace {
using Model = AuthenticatorRequestDialogModel;
using Step = Model::Step;
using AcceptButton = AuthenticatorRequestSheetModel::AcceptButtonState;

bool IsCreating(const Model& model) {
  return model.request_type == device::FidoRequestType::kMakeCredential;
}

base::DictValue Account(std::u16string_view name, std::u16string_view detail) {
  return base::DictValue().Set("name", name).Set("detail", detail);
}

// As AccountHoverListModel names it.
base::DictValue AccountOf(const device::DiscoverableCredentialMetadata& cred) {
  const auto name = base::UTF8ToUTF16(cred.user.name.value_or(""));
  return Account(name.empty()
                     ? l10n_util::GetStringUTF16(IDS_WEBAUTHN_UNKNOWN_ACCOUNT)
                     : name,
                 Model::GetMechanismDescription(cred));
}

base::DictValue Part(int title, std::u16string_view text) {
  return base::DictValue()
      .Set("title", l10n_util::GetStringUTF16(title))
      .Set("text", text);
}
}  // namespace

PasskeyStep::PasskeyStep(Model* model)
    : model_(model), view_(CreateSheetViewForCurrentStepOf(model)) {}

PasskeyStep::~PasskeyStep() = default;

AuthenticatorRequestSheetModel* PasskeyStep::sheet() const {
  return view_->model();
}

base::DictValue PasskeyStep::Message() const {
  base::ListValue notes;
  for (const auto& note : sheet()->GetAdditionalDescriptions()) {
    if (!note.empty()) {
      notes.Append(note);
    }
  }
  auto message = base::DictValue()
                     .Set("title", sheet()->GetStepTitle())
                     .Set("text", sheet()->GetStepDescription())
                     .Set("error", sheet()->GetError())
                     .Set("hint", sheet()->GetHint())
                     .Set("busy", sheet()->IsActivityIndicatorVisible());
  if (const auto accept = sheet()->GetAcceptButtonState();
      accept != AcceptButton::kNotVisible) {
    message.Set("accept", base::DictValue()
                              .Set("label", sheet()->GetAcceptButtonLabel())
                              .Set("enabled", accept == AcceptButton::kEnabled));
  }
  if (sheet()->IsCancelButtonVisible()) {
    message.Set("cancel", sheet()->GetCancelButtonLabel());
  }
  if (sheet()->IsOtherMechanismButtonVisible()) {
    message.Set("other", sheet()->GetOtherMechanismButtonLabel());
  }
  switch (model_->step()) {
    case Step::kMechanismSelection:
      AddMechanisms(message);
      break;
    case Step::kSelectAccount:
    case Step::kPreSelectAccount:
      AddAccounts(message);
      break;
    case Step::kSelectPriorityMechanism: {
      const auto& mechanism =
          model_->mechanisms.at(*model_->priority_mechanism_index);
      message.Set("account", Account(mechanism.name, mechanism.description));
      break;
    }
    case Step::kChromeProfileCreatePasskey:
      message.Set(
          "account",
          Account(base::UTF8ToUTF16(model_->user_entity.name.value_or("")),
                  base::UTF8ToUTF16(
                      model_->user_entity.display_name.value_or(""))));
      notes.Append(
          static_cast<AuthenticatorChromeProfileCreatePasskeySheetModel*>(
              sheet())
              ->passkey_storage_description());
      break;
    case Step::kCableV2QRCode:
      AddCode(message);
      break;
    case Step::kClientPinEntry:
    case Step::kClientPinSetup:
    case Step::kClientPinChange:
      message.Set("pin",
                  base::DictValue()
                      .Set("min", static_cast<int>(model_->min_pin_length))
                      .Set("isNew", model_->step() != Step::kClientPinEntry));
      break;
    default:
      break;
  }
  message.Set("notes", std::move(notes));
  return message;
}

void PasskeyStep::AddMechanisms(base::DictValue& message) const {
  std::vector<int> shown;
  if (model_->ui_presentation == UIPresentation::kModalImmediate) {
    // Chrome marks one and has a button to go on; here a press is both.
    message.Remove("accept");
  } else if (!IsCreating(*model_)) {
    auto* picker =
        static_cast<AuthenticatorMultiSourcePickerSheetModel*>(sheet());
    shown = picker->primary_passkey_indices();
    const auto& others = picker->secondary_passkey_indices();
    shown.insert(shown.end(), others.begin(), others.end());
  }
  if (shown.empty()) {
    for (size_t i = 0; i < model_->mechanisms.size(); ++i) {
      shown.push_back(static_cast<int>(i));
    }
  }
  base::ListValue choices;
  for (const int index : shown) {
    const auto& mechanism = model_->mechanisms.at(index);
    choices.Append(Account(mechanism.name, mechanism.description)
                       .Set("index", index));
  }
  message.Set("choices", std::move(choices));
}

void PasskeyStep::AddAccounts(base::DictValue& message) const {
  if (model_->creds.size() == 1) {
    message.Set("account", AccountOf(model_->creds.front()));
    return;
  }
  base::ListValue choices;
  for (size_t i = 0; i < model_->creds.size(); ++i) {
    choices.Append(
        AccountOf(model_->creds[i]).Set("index", static_cast<int>(i)));
  }
  message.Set("choices", std::move(choices));
}

// As AuthenticatorHybridAndSecurityKeySheetView says it.
void PasskeyStep::AddCode(base::DictValue& message) const {
  const auto site =
      AuthenticatorSheetModelBase::GetRelyingPartyIdStringLabel(model_);
  const bool is_creating = IsCreating(*model_);
  message.Set(
      "phone",
      Part(IDS_WEBAUTHN_USE_YOUR_PHONE_OR_TABLET,
           l10n_util::GetStringFUTF16(
               is_creating
                   ? IDS_WEBAUTHN_USE_YOUR_PHONE_OR_TABLET_CREATE_DESCRIPTION
                   : IDS_WEBAUTHN_USE_YOUR_PHONE_OR_TABLET_SIGN_IN_DESCRIPTION,
               site)));
  // A code is a secret between this Mac and the phone: the shell draws it from
  // its squares, with no image to write down.
  const auto code = qr_code_generator::GenerateCode(
      base::as_byte_span(*model_->cable_qr_string));
  if (code.has_value()) {
    std::string cells;
    for (const uint8_t cell : code->data) {
      cells.push_back(cell & 1 ? '1' : '0');
    }
    message.Set(
        "code",
        base::DictValue().Set("size", code->qr_size).Set("cells", cells));
  }
  if (!model_->show_security_key_on_qr_sheet) {
    return;
  }
  auto text = l10n_util::GetStringFUTF16(
      is_creating ? IDS_WEBAUTHN_USE_YOUR_SECURITY_KEY_CREATE_DESCRIPTION
                  : IDS_WEBAUTHN_USE_YOUR_SECURITY_KEY_SIGN_IN_DESCRIPTION,
      site);
  if (const auto warning =
          static_cast<AuthenticatorHybridAndSecurityKeySheetModel*>(sheet())
              ->GetAttestationWarning()) {
    text += u" " + *warning;
  }
  message.Set("key", Part(IDS_WEBAUTHN_USE_YOUR_SECURITY_KEY, text));
}

bool PasskeyStep::IsAnswer(const base::DictValue& data) {
  return data.FindBool("accept").value_or(false) ||
         data.FindBool("other").value_or(false) || data.FindInt("pick") ||
         data.FindString("pin");
}

void PasskeyStep::Answer(const base::DictValue& data) {
  if (model_->ui_disabled_) {
    return;
  }
  if (const auto pick = data.FindInt("pick")) {
    return Pick(*pick);
  }
  if (data.FindBool("other").value_or(false)) {
    return sheet()->OnBack();
  }
  const auto* pin = data.FindString("pin");
  const auto step = model_->step();
  if (step == Step::kClientPinEntry || step == Step::kClientPinSetup ||
      step == Step::kClientPinChange) {
    if (!pin) {
      return;
    }
    auto* entry = static_cast<AuthenticatorClientPinEntrySheetModel*>(sheet());
    entry->SetPinCode(base::UTF8ToUTF16(*pin));
    if (step != Step::kClientPinEntry) {
      // The shell had it typed twice.
      entry->SetPinConfirmation(base::UTF8ToUTF16(*pin));
    }
  }
  sheet()->OnAccept();
}

void PasskeyStep::Pick(int index) {
  const auto step = model_->step();
  const bool is_account =
      step == Step::kSelectAccount || step == Step::kPreSelectAccount;
  const size_t count =
      is_account ? model_->creds.size() : model_->mechanisms.size();
  if (index < 0 || static_cast<size_t>(index) >= count) {
    return;
  }
  if (is_account) {
    static_cast<AuthenticatorSelectAccountSheetModel*>(sheet())
        ->SetCurrentSelection(index);
    return sheet()->OnAccept();
  }
  if (step != Step::kMechanismSelection) {
    return;
  }
  if (model_->ui_presentation == UIPresentation::kModalImmediate) {
    static_cast<CombinedSelectorSheetModel*>(sheet())->SetSelectionIndex(index);
    return sheet()->OnAccept();
  }
  // The list it is from can go while it runs.
  const auto start = model_->mechanisms[index].callback;
  start.Run();
}

void PasskeyStep::Cancel() {
  sheet()->OnCancel();
}
}  // namespace toasti
