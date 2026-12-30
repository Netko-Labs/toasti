// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/dialogs_mac.h"
#include "base/strings/utf_string_conversions.h"

namespace toasti {
Dialogs::Dialogs() = default;
Dialogs::~Dialogs() = default;

void Dialogs::RunJavaScriptDialog(content::WebContents* page,
                                  content::RenderFrameHost*,
                                  content::JavaScriptDialogType type,
                                  const std::u16string& text,
                                  const std::u16string& initial,
                                  DialogClosedCallback callback,
                                  bool* suppressed) {
  *suppressed = false;
  const char* kind = type == content::JAVASCRIPT_DIALOG_TYPE_PROMPT ? "prompt"
                     : type == content::JAVASCRIPT_DIALOG_TYPE_CONFIRM
                         ? "confirm"
                         : "alert";
  Ask(page, kind, text, initial, std::move(callback));
}

void Dialogs::RunBeforeUnloadDialog(content::WebContents* page,
                                    content::RenderFrameHost*,
                                    bool reload,
                                    DialogClosedCallback callback) {
  Ask(page, "beforeunload", u"", u"", std::move(callback), reload);
}

void Dialogs::CancelDialogs(content::WebContents* page, bool) {
  auto it = pending_.find(page);
  if (it == pending_.end())
    return;
  int id = it->second.id;
  auto done = std::move(it->second.done);
  pending_.erase(it);
  Notify(page, base::DictValue().Set("type", "dismiss").Set("id", id));
  std::move(done).Run(false, {});
}

void Dialogs::Answer(const base::DictValue& data) {
  for (auto it = pending_.begin(); it != pending_.end(); ++it) {
    if (data.FindInt("id") != it->second.id)
      continue;
    auto done = std::move(it->second.done);
    pending_.erase(it);
    auto* text = data.FindString("text");
    std::move(done).Run(data.FindBool("accept").value_or(false),
                        text ? base::UTF8ToUTF16(*text) : std::u16string());
    return;
  }
}

void Dialogs::Ask(content::WebContents* page,
                  const char* kind,
                  const std::u16string& text,
                  const std::u16string& initial,
                  DialogClosedCallback callback,
                  bool reload) {
  if (pending_.contains(page)) {
    std::move(callback).Run(false, {});
    return;
  }
  int id = NextId();
  pending_.emplace(page, Pending{id, std::move(callback)});
  auto message = base::DictValue()
                     .Set("type", "dialog")
                     .Set("kind", kind)
                     .Set("id", id)
                     .Set("message", base::UTF16ToUTF8(text.substr(0, 16384)))
                     .Set("default", base::UTF16ToUTF8(initial.substr(0, 4096)))
                     .Set("reload", reload);
  Notify(page, std::move(message));
}
}  // namespace toasti
