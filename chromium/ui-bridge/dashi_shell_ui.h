// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_SHELL_UI_H_
#define CHROME_BROWSER_DASHI_DASHI_SHELL_UI_H_

#include <cstdint>
#include <map>
#include <memory>
#include <string>
#include <string_view>
#include <vector>

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/values.h"
#include "components/javascript_dialogs/tab_modal_dialog_view.h"
#include "content/public/browser/global_routing_id.h"
#include "content/public/browser/javascript_dialog_manager.h"
#include "content/public/browser/login_delegate.h"
#include "content/public/browser/weak_document_ptr.h"
#include "mojo/public/cpp/bindings/pending_remote.h"
#include "third_party/blink/public/mojom/choosers/popup_menu.mojom-forward.h"

class LoginHandler;
struct ExclusiveAccessBubbleParams;

namespace content {
class RenderFrameHost;
class WebContents;
struct ContextMenuParams;
}  // namespace content

namespace gfx {
class Rect;
}

namespace net {
class AuthChallengeInfo;
}

namespace dashi {

namespace bridge {
struct Answer;
}

class DashiBridge;

// What Chrome would draw with Views over a page, drawn by the Metal shell
// instead (docs/bridge.md, "Popups and dialogs"): context menus, <select>
// popups, JavaScript dialogs (alert, confirm, prompt, beforeunload), HTTP
// logins and permission prompts. Each is a request the shell answers by id;
// Chrome dismissing one (a navigation, the tab closing) tells the shell.
// Lives with the bridge, on the UI thread.
class ShellUi {
 public:
  // Something the shell was asked to show, waiting for its answer.
  class Request {
   public:
    Request(const Request&) = delete;
    Request& operator=(const Request&) = delete;
    // Leaves the shell's list, telling the shell to put it away if it's
    // still showing.
    virtual ~Request();

    // The person's answer; with none of its fields, they dismissed it.
    virtual void Answer(const bridge::Answer& answer) = 0;

   protected:
    Request();
    // Shows `message` (its "type" set) in the shell with this request's id;
    // without a shell, answers it as dismissed, soon.
    void Show(base::DictValue message);
    // Tells the shell it's gone, if it was showing.
    void Withdraw();
    // The page took it back (its document went or hid): withdrawn, and let
    // go if the shell UI owns it.
    void End();
    // Its id while the shell shows it; 0 otherwise.
    int32_t id() const { return id_; }
    bool showing() const { return id_ != 0; }

   private:
    friend class ShellUi;
    int32_t id_ = 0;
    base::WeakPtrFactory<Request> weak_factory_{this};
  };

  explicit ShellUi(DashiBridge* bridge);
  ShellUi(const ShellUi&) = delete;
  ShellUi& operator=(const ShellUi&) = delete;
  ~ShellUi();

  // The shell's UI, while a shell is connected.
  static ShellUi* Get();
  DashiBridge* bridge() { return bridge_; }

  // Asks the shell to show `what` (history, downloads, find, …), for a
  // Chrome command it does itself (`ShellTakesCommand`).
  void Show(std::string_view what);

  // Tells the shell what has exclusive access to the window, for it to show
  // how to leave it (`ShowExclusiveAccessInShell`).
  void ShowExclusiveAccess(std::string_view kind, std::string_view origin);

  // The shell answered request `answer.id`.
  void OnAnswer(const bridge::Answer& answer);
  // The shell went away: everything it showed is dismissed.
  void DismissAll();
  // A tab the bridge saw for the first time: its permission prompts come
  // to the shell.
  void OnTabAdded(content::WebContents* contents);

  bool ShowContextMenu(content::RenderFrameHost& frame,
                       const content::ContextMenuParams& params);
  void ShowSelect(content::RenderFrameHost* frame,
                  mojo::PendingRemote<blink::mojom::PopupMenuClient> client,
                  const gfx::Rect& bounds,
                  int selected_item,
                  std::vector<blink::mojom::MenuItemPtr> items,
                  bool allow_multiple_selection);

  // Keeps `request` (a menu or a <select>, which nothing else owns) until
  // it's answered.
  void Own(std::unique_ptr<Request> request);

  // Tells the shell `message` (its "type" set), answering nothing.
  void Send(base::DictValue message);

 private:
  int32_t Add(Request* request);
  void Remove(int32_t id, bool tell_shell);
  // The menu for gesture `gesture`, once Chrome knows what can be pasted.
  void OpenContextMenu(content::GlobalRenderFrameHostId frame,
                       content::WeakDocumentPtr document,
                       const content::ContextMenuParams& params,
                       uint64_t gesture,
                       bool paste,
                       bool paste_plain);

  raw_ptr<DashiBridge> bridge_;
  int32_t next_id_ = 1;
  std::map<int32_t, base::WeakPtr<Request>> open_;
  std::map<Request*, std::unique_ptr<Request>> owned_;
  // Counts the menus and lists asked for: one still being built when a
  // newer one is asked isn't shown.
  uint64_t gesture_ = 0;
  base::WeakPtrFactory<ShellUi> weak_factory_{this};
};

// Whether the Metal shell draws Chrome's dialogs: Chrome runs with the
// bridge (--dashi-bridge-socket). The patched Views factories ask this.
bool ShellDrawsDialogs();

// For BrowserView: false under the shell. Chrome's infobars (a warning
// about its flags, missing Google API keys, "Reload to apply", …) are Views
// across the top of the page, not the shell's UI, so none show there; each
// one Chrome adds is logged in chrome.log ("dashi: hid Chrome's infobar").
bool ShowInfoBarsInPage();

// For BrowserCommandController: true when the shell does command `id`
// itself (it draws history, downloads, find, the new tab's command bar,
// settings and clearing browsing data; Chrome's WebUI and Views for them
// stay unused). Chrome then does nothing more.
bool ShellTakesCommand(int id);

// For BrowserView's ExclusiveAccessContext: true when the shell shows how to
// leave fullscreen, pointer lock and keyboard lock, in place of Chrome's
// Views bubble. That bubble is a popup the shell never presents, and its
// presentation watchdog then ended fullscreen 1.5 s after it began.
bool ShowExclusiveAccessInShell(const ExclusiveAccessBubbleParams& params);

// For chrome_web_contents_view_delegate_views.cc: true when the shell shows
// the menu.
bool ShowContextMenuInShell(content::RenderFrameHost& frame,
                            const content::ContextMenuParams& params);

// For JavaScriptTabModalDialogManagerDelegateDesktop::CreateNewDialog.
base::WeakPtr<javascript_dialogs::TabModalDialogView>
ShowJavaScriptDialogInShell(
    content::WebContents* alerting_web_contents,
    const std::u16string& title,
    content::JavaScriptDialogType dialog_type,
    const std::u16string& message_text,
    const std::u16string& default_prompt_text,
    content::JavaScriptDialogManager::DialogClosedCallback dialog_callback,
    base::OnceClosure dialog_force_closed_callback);

// For LoginHandler::Create.
std::unique_ptr<LoginHandler> CreateLoginHandlerForShell(
    const net::AuthChallengeInfo& auth_info,
    content::WebContents* web_contents,
    content::LoginDelegate::LoginAuthRequiredCallback auth_required_callback);

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_SHELL_UI_H_
