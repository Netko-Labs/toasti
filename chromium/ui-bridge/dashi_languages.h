// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_LANGUAGES_H_
#define CHROME_BROWSER_DASHI_DASHI_LANGUAGES_H_

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "components/prefs/pref_change_registrar.h"

class Profile;

namespace dashi {

class DashiBridge;

namespace bridge {
struct Command;
}

// The languages pages are asked for, in order (the Accept-Language header,
// Chrome's language settings), and spell check: on or off, and in which
// languages; with every language Chrome can ask for, its names and whether
// it can be spell checked (docs/bridge.md, "Languages"). Sent on connecting
// and after any change; changed as chrome://settings/languages does. Lives
// with the bridge, on the UI thread.
class Languages {
 public:
  Languages(DashiBridge* bridge, Profile* profile);
  Languages(const Languages&) = delete;
  Languages& operator=(const Languages&) = delete;
  ~Languages();

  // kLanguages or kSpellCheck.
  void Handle(const bridge::Command& command);

 private:
  // Coalesces pref changes into one `languages` message per task.
  void Schedule();
  void Send();

  raw_ptr<DashiBridge> bridge_;
  raw_ptr<Profile> profile_;
  bool scheduled_ = false;
  bool sent_available_ = false;
  PrefChangeRegistrar prefs_;
  base::WeakPtrFactory<Languages> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_LANGUAGES_H_
