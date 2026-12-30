// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_EXTENSION_PROMPTS_MAC_H_
#define CHROME_BROWSER_TOASTI_EXTENSION_PROMPTS_MAC_H_

#include <map>
#include <memory>

#include "base/functional/callback.h"
#include "base/values.h"
#include "chrome/browser/extensions/extension_install_prompt.h"
#include "chrome/browser/extensions/extension_uninstall_dialog.h"

namespace content {
class WebContents;
}
namespace extensions {
class CrxInstallError;
class Extension;
class InstallPromptData;
}  // namespace extensions

namespace toasti {

// What Chromium asks in a dialog of its own about an extension, asked by the
// shell: the `extensionInstall` request (docs/bridge.md, "Installing"). The
// static functions are for chromium/patches/mac/0007-extensions.patch.
class ExtensionPrompts {
 public:
  using Answered = base::OnceCallback<void(bool accepted)>;

  ExtensionPrompts();
  virtual ~ExtensionPrompts();

  // Whether the shell is there to ask.
  static bool IsRunning();
  static void AskToInstall(
      std::unique_ptr<ExtensionInstallPromptShowParams> params,
      ExtensionInstallPrompt::DoneCallback done,
      std::unique_ptr<extensions::InstallPromptData> prompt);
  static std::unique_ptr<extensions::ExtensionUninstallDialog> AskToRemove(
      Profile* profile,
      extensions::ExtensionUninstallDialog::Delegate* delegate);
  static void Installed(const extensions::Extension& extension);
  static void InstallFailed(const extensions::CrxInstallError& error);

  // `page` closing answers no, as does the tab shown when it's null.
  int AskAboutExtension(base::DictValue message,
                        content::WebContents* page,
                        Answered done);
  // Chromium no longer wants an answer.
  void DropExtensionRequest(int id);

 protected:
  // False when the answer is for another kind of request.
  bool AnswerExtensions(const base::DictValue& data);
  // Answer no to what `tab` asked, or to everything for 0.
  void CancelExtensions(int tab);

  virtual int NextRequest() = 0;
  virtual int ActiveTab() = 0;
  virtual int TabOf(content::WebContents* page) = 0;
  virtual void Request(base::DictValue message) = 0;

 private:
  struct Pending {
    int tab;
    Answered done;
  };
  std::map<int, Pending> asked_;
};
}  // namespace toasti
#endif
