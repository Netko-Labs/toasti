// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_DIALOGS_MAC_H_
#define CHROME_BROWSER_TOASTI_DIALOGS_MAC_H_

#include <map>
#include "base/functional/callback.h"
#include "base/values.h"
#include "content/public/browser/javascript_dialog_manager.h"

namespace toasti {

class Dialogs : public content::JavaScriptDialogManager {
 public:
  Dialogs();
  ~Dialogs() override;
  void RunJavaScriptDialog(content::WebContents* page,
                           content::RenderFrameHost*,
                           content::JavaScriptDialogType type,
                           const std::u16string& text,
                           const std::u16string& initial,
                           DialogClosedCallback callback,
                           bool* suppressed) override;

  void RunBeforeUnloadDialog(content::WebContents* page,
                             content::RenderFrameHost*,
                             bool reload,
                             DialogClosedCallback callback) override;

  void CancelDialogs(content::WebContents* page, bool) override;

 protected:
  virtual void Notify(content::WebContents* page, base::DictValue message) = 0;

  void Answer(const base::DictValue& data);

  // One count for every kind of request: an answer names only its id.
  int NextId() { return ++next_; }

 private:
  void Ask(content::WebContents* page,
           const char* kind,
           const std::u16string& text,
           const std::u16string& initial,
           DialogClosedCallback callback,
           bool reload = false);

  struct Pending {
    int id;
    DialogClosedCallback done;
  };
  std::map<content::WebContents*, Pending> pending_;
  int next_ = 0;
};
}  // namespace toasti
#endif
