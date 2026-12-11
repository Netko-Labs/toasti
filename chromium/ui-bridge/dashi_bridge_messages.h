// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_BRIDGE_MESSAGES_H_
#define CHROME_BROWSER_DASHI_DASHI_BRIDGE_MESSAGES_H_

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/containers/span.h"

#include "url/gurl.h"

// The bridge protocol, version 1: what Chrome's browser layer and the Metal
// shell (packages/browser) say about tabs. A SOCK_STREAM socket the shell
// listens on (--dashi-bridge-socket), one JSON object per line. The
// specification is docs/bridge.md; the shell's side is
// packages/browser/src/bridge/.
namespace dashi::bridge {

inline constexpr int kVersion = 1;

// The longest line either side takes.
inline constexpr size_t kMaxLine = 1 << 20;

// A tab as the shell shows it.
struct Tab {
  int32_t id = 0;      // the tab's SessionID
  int32_t window = 0;  // its browser window's SessionID
  std::string title;
  std::string url;
  bool loading = false;
  bool can_go_back = false;
  bool can_go_forward = false;
  bool active = false;  // the window's active tab
  // The page's favicon as a data: URL (a PNG at the page's device scale),
  // or empty when it has none: the shell draws its globe.
  std::string favicon;
  // How far the page has loaded, 0 to 1; meaningful while `loading`.
  double progress = 1.0;
  // Why the page's renderer is gone ("crashed", "oom", "killed"), or empty
  // while it runs. The shell shows its own "page crashed" over the page.
  std::string crashed;
};

std::string EncodeHello();
// Find in page's answer for `tab`: how many matches, which is active
// (1-based, 0 for none), and whether the count is final.
std::string EncodeFindResult(int32_t tab,
                             int matches,
                             int active,
                             bool final_update);
// A PNG's bytes as the `data:` URL a tab's `favicon` carries; empty for none.
std::string FaviconDataUrl(base::span<const uint8_t> png);
// Every tab of every window, in each window's order.
std::string EncodeTabs(const std::vector<Tab>& tabs);

enum class CommandKind {
  kGo,  // `url` in `tab`, or in a new tab when there is none
  kBack,
  kForward,
  kReload,
  kStop,
  kClose,
  kActivate,
  kColorScheme,  // `dark`: the color scheme pages are told they prefer
  kQuit,         // quit as the person would, keeping the session to restore
  kFind,         // find `text` in `tab`, `forward` or back from the active match
  kStopFind,     // stop finding in `tab`; `activate` clicks the active match
};

struct Command {
  CommandKind kind = CommandKind::kGo;
  std::optional<int32_t> tab;
  GURL url;          // kGo only
  bool dark = false;  // kColorScheme only
  std::u16string text;         // kFind only
  bool forward = true;         // kFind only
  bool case_sensitive = false;  // kFind only
  bool activate = false;       // kStopFind only
};

// One line from the shell; nullopt for a malformed or unknown one, or a URL
// the shell may not open (javascript:). An older Chrome takes a newer
// command as unknown, and drops it.
std::optional<Command> ParseCommand(std::string_view line);

}  // namespace dashi::bridge

#endif  // CHROME_BROWSER_DASHI_DASHI_BRIDGE_MESSAGES_H_
