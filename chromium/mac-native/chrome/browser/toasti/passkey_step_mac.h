// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_PASSKEY_STEP_MAC_H_
#define CHROME_BROWSER_TOASTI_PASSKEY_STEP_MAC_H_

#include <memory>

#include "base/memory/raw_ptr.h"
#include "base/values.h"

class AuthenticatorRequestSheetModel;
class AuthenticatorRequestSheetView;
struct AuthenticatorRequestDialogModel;

namespace toasti {

// One step of Chrome's passkey dialog. Chrome's own sheet for it is made and
// never shown: its model has the words, and knows what each button does.
class PasskeyStep {
 public:
  explicit PasskeyStep(AuthenticatorRequestDialogModel* model);
  ~PasskeyStep();

  base::DictValue Message() const;

  // Whether the person went on: anything else is a no.
  static bool IsAnswer(const base::DictValue& data);
  // Both move the request to another step, which can delete this.
  void Answer(const base::DictValue& data);
  void Cancel();

 private:
  AuthenticatorRequestSheetModel* sheet() const;
  // What the step shows beside the words every step has.
  void AddMechanisms(base::DictValue& message) const;
  void AddAccounts(base::DictValue& message) const;
  void AddCode(base::DictValue& message) const;
  void Pick(int index);

  const raw_ptr<AuthenticatorRequestDialogModel> model_;
  const std::unique_ptr<AuthenticatorRequestSheetView> view_;
};
}  // namespace toasti
#endif
