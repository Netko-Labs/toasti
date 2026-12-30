// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_PASSKEYS_MAC_H_
#define CHROME_BROWSER_TOASTI_PASSKEYS_MAC_H_

#include <map>
#include <memory>

#include "base/memory/raw_ptr.h"
#include "base/values.h"

class AuthenticatorRequestDialogViewController;
struct AuthenticatorRequestDialogModel;

namespace content {
class WebContents;
}

namespace toasti {

// Chrome's passkey and security key dialog, drawn by the shell: the `passkey`
// request (docs/bridge.md, "Passkeys").
class Passkeys {
 public:
  Passkeys();
  virtual ~Passkeys();

  // For chromium/patches/mac/0008-passkeys.patch: null when the shell isn't
  // there to draw it.
  static std::unique_ptr<AuthenticatorRequestDialogViewController> Open(
      content::WebContents* page,
      AuthenticatorRequestDialogModel* model);

 protected:
  // False when the answer is for another kind of request.
  bool AnswerPasskey(const base::DictValue& data);

  virtual int NextRequest() = 0;
  virtual int ActiveTab() = 0;
  virtual int TabOf(content::WebContents* page) = 0;
  virtual void Request(base::DictValue message) = 0;

 private:
  class Sheet;

  std::map<int, raw_ptr<Sheet>> sheets_;
};
}  // namespace toasti
#endif
