// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).
// conventions: >300 lines — every message's fields, one table; split when next touched

#ifndef CHROME_BROWSER_DASHI_DASHI_BRIDGE_MESSAGES_H_
#define CHROME_BROWSER_DASHI_DASHI_BRIDGE_MESSAGES_H_

#include <cstdint>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

#include "base/containers/span.h"
#include "base/files/file_path.h"
#include "base/values.h"

#include "url/gurl.h"

// The bridge protocol, version 1: what Chrome's browser layer and the Metal
// shell (packages/browser) say about tabs. A SOCK_STREAM socket the shell
// listens on (--dashi-bridge-socket), one JSON object per line. The
// specification is docs/bridge.md; the shell's side is
// packages/browser/src/bridge/.
namespace dashi::bridge {

inline constexpr int kVersion = 1;

// The longest line either side takes: a whole import of bookmarks
// (`bookmarkImport`) is one line.
inline constexpr size_t kMaxLine = 16 << 20;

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
  // Its page's DevTools target id (what CDP's Target domain names it), so
  // an agent's tab opened over DevTools is known exactly.
  std::string target;
  // Whether it plays sound now (WebContents::IsCurrentlyAudible), and
  // whether its sound is muted (IsAudioMuted): the shell's speaker.
  bool audible = false;
  bool muted = false;
  // The page's zoom, in percent (100 when it isn't zoomed): Chrome's own,
  // kept per site as Chrome keeps it.
  int zoom = 100;
  // How the page reached the person: "secure" (HTTPS that checks out),
  // "insecure" (plain HTTP, or HTTPS that doesn't), "dangerous" (a
  // certificate error, or Safe Browsing's warning) or "local" (a file, a
  // data: URL, Chrome's own pages). `site` says more.
  std::string security = "local";
  // "discarded" (Chrome let the page go to save memory; it loads again when
  // shown), "frozen" (it runs no script while hidden), or empty while awake.
  std::string sleep;
};

// What a tab's media session says (content::MediaSession), for the shell's
// now-playing widget: sent on its own, when it changes, not with the tabs.
// A window the shell shows in an embed of its own (docs/bridge.md, "Split
// view and Glance").
struct Window {
  int32_t id = 0;  // its SessionID, as a tab's `window`
  // "main" (the window the page area shows), "pane" (a tab beside it) or
  // "glance" (a tab over it).
  std::string role = "main";
  // The socket its embed connects to (the Ozone platform's), or empty
  // before Chrome has made it.
  std::string socket;
  bool focused = false;  // Chrome's last active window: it has the keys
};

struct Media {
  int32_t tab = 0;
  // "playing", "paused", or "none" when nothing in the tab plays or waits
  // paused (the session is inactive).
  std::string state = "none";
  // The page's Media Session metadata; empty when it set none (a plain
  // <video>): the shell shows the tab's title and site instead.
  std::string title;
  std::string artist;
  std::string album;
  // The artwork as a data: URL (a PNG, at most 128 px), or empty.
  std::string artwork;
  // What the session can do now: "play", "pause", "previousTrack",
  // "nextTrack", "seekBackward", "seekForward", "enterPictureInPicture".
  std::vector<std::string> actions;
  bool video = false;  // a player in it shows video
  bool pip = false;    // it is in picture in picture
};

std::string EncodeHello();
// Any message as a line: `message` has its "type" already.
std::string EncodeMessage(base::DictValue message);
// Find in page's answer for `tab`: how many matches, which is active
// (1-based, 0 for none), and whether the count is final.
std::string EncodeFindResult(int32_t tab,
                             int matches,
                             int active,
                             bool final_update);
// A PNG's bytes as the `data:` URL a tab's `favicon` carries; empty for none.
std::string FaviconDataUrl(base::span<const uint8_t> png);
// Every tab of every window, in each window's order.
std::string EncodeTabs(const std::vector<Tab>& tabs,
                       const std::vector<Window>& windows = {});
// One tab's media session.
std::string EncodeMedia(const Media& media);

// A bookmark or folder as the shell gets it (`bookmarks`).
struct BookmarkNode {
  int64_t id = 0;
  std::string title;
  std::string url;  // empty for a folder
  double added = 0;  // ms since the Unix epoch
  std::vector<BookmarkNode> children;
  bool folder = false;
};
// Every bookmark: the bookmarks bar, other bookmarks and mobile bookmarks,
// each a folder.
base::DictValue BookmarksMessage(const BookmarkNode& bar,
                                 const BookmarkNode& other,
                                 const BookmarkNode& mobile);
std::string EncodeBookmarks(const BookmarkNode& bar,
                            const BookmarkNode& other,
                            const BookmarkNode& mobile);

// A page on the reading list as the shell gets it (`readingList`).
struct ReadingListItem {
  std::string url;
  std::string title;
  bool read = false;
  double added = 0;    // ms since the Unix epoch
  double updated = 0;  // ms since the Unix epoch: last read, renamed, …
};
// The whole reading list, newest first.
base::DictValue ReadingListMessage(std::vector<ReadingListItem> items);

enum class CommandKind {
  kGo,  // `url` in `tab`, or in a new tab (`background`: not shown)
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
  kAnswer,       // the person's answer to a menu, popup, dialog or prompt `id`
  kDownload,     // `action` on download `download`
  kHistory,      // find `text` in history: request `request`, `max`, `before`
  kHistoryDelete,  // forget `urls`
  kHistoryClear,   // forget the visits from `from` to `to`
  kClearData,      // clear `clear` (history, cookies, cache) from `since` on
  kDownloadFolder,  // save downloads in `folder` from now on
  kExitFullscreen,  // leave fullscreen and locks in `tab`'s window, as Esc does
  kMute,            // mute `tab`'s sound (`muted`), or unmute it
  kMedia,  // `media_action` on `tab`'s media session: play, pause,
           // previousTrack or nextTrack
  kZoom,   // zoom `tab` `zoom` ("in", "out", "reset", or "set" to `percent`)
  kSleep,  // discard `tab` to save memory (not the tab shown)
  kDuplicate,      // open a copy of `tab` beside it, with its history
  kSite,           // send `tab`'s site: its connection, permissions and data
  kSitePermission,  // set `permission` for `tab`'s site to `setting`
  kClearSite,       // clear the cookies and site data of `tab`'s site
  kPane,            // show `tab` in a pane window beside the main one
  kUnpane,          // take `tab` back into the main window (`activate`)
  kGlance,          // open `url` in a glance window, `tab` its opener
  kBookmarkAdd,     // add a bookmark (`url`) or a folder in `parent`
  kBookmarkEdit,    // rename `bookmark` (`title`) or change its `url`
  kBookmarkMove,    // move `bookmark` into `parent` at `index`
  kBookmarkRemove,  // remove `bookmark` (a folder with everything in it)
  kBookmarkImport,  // add `items` (a tree) in `parent`, in a folder `title`
  kHistoryImport,   // add `history` (pages and their visits), from `source`
  kExtensionEnable,  // enable `extension` (`enabled`), or disable it
  kExtensionRemove,  // uninstall `extension`
  kExtensionReload,  // load `extension` again from its files
  // `extension`'s site access: `access` (onClick, onSpecificSites or
  // onAllSites), or `url`'s site granted (`enabled`) or taken back.
  kExtensionSiteAccess,
  kExtensionDeveloperMode,  // developer mode on (`enabled`) or off
  kExtensionLoadUnpacked,   // load the unpacked extension in `folder`
  kExtensionAction,         // click `extension`'s button on `tab`
  kExtensionInstallFile,    // install the .crx at `folder` (asks first)
  kDownloadAsk,  // ask where to save each download (`enabled`), or don't
  kSites,        // send every site with permissions or data of its own
  kForgetSite,   // delete `site`'s data and its own permissions
  kLanguages,    // ask pages for `languages`, in that order
  kSpellCheck,   // spell check on (`enabled`), in `languages` if `has_languages`
  kPrinters,       // send the printers there are
  kPrinterOptions,  // send what `print.printer` can do
  kPrintPreview,   // lay `tab` out as `print` says; send its pages as images
  kPrint,          // print `tab`'s last preview as `print` says
  kDevTools,       // open DevTools for `tab`, docked in its window
  kReadingListAdd,     // add `url` (`title`) to the reading list, unread
  kReadingListRemove,  // take `url` off the reading list
  kReadingListRead,    // mark `url` read (`enabled`) or unread
};

// How a page is laid out and printed, for kPrinterOptions, kPrintPreview and
// kPrint (docs/bridge.md, "Printing"). Sizes in microns.
struct PrintOptions {
  std::string printer;  // a printer's name, or "pdf" to save a PDF at `path`
  base::FilePath path;  // kPrint to "pdf": absolute, ending in .pdf
  int paper_width = 0;  // kPrintPreview: the paper, portrait
  int paper_height = 0;
  std::string paper_vendor;  // kPrint: the printer's name for the paper
  bool landscape = false;
  // kPrintPreview: "default" (Chrome's, 1 cm), "none", or "custom".
  std::string margins = "default";
  int margin_top = 0;
  int margin_right = 0;
  int margin_bottom = 0;
  int margin_left = 0;
  int scale = 100;  // percent, 10 to 200
  bool backgrounds = false;
  bool header_footer = false;
  std::string pages;  // "1-3, 5"; empty for all
  bool color = true;
  int preview_width = 300;  // a preview page's width in pixels, 50 to 1200
  int copies = 1;           // kPrint: 1 to 999
  bool collate = true;
  std::string duplex = "simplex";  // simplex, long or short (edge)
  int dpi = 0;                     // 0: the printer's default
};

// The most pages one `historyImport` adds.
inline constexpr size_t kMaxHistoryImport = 200000;

// A page another browser had visited, from `historyImport`.
struct HistoryItem {
  GURL url;
  std::u16string title;
  int visits = 1;
  int typed = 0;
  double last = 0;  // ms since the Unix epoch
};

// The deepest an imported tree of bookmarks goes, and the most nodes one
// import adds.
inline constexpr int kMaxBookmarkDepth = 32;
inline constexpr size_t kMaxBookmarkImport = 100000;

// A bookmark or a folder to add, from `bookmarkImport`.
struct BookmarkItem {
  std::u16string title;
  GURL url;  // empty for a folder
  std::vector<BookmarkItem> children;
  double added = 0;  // ms since the Unix epoch; 0 for now
};

// The person's answer to something Chrome asked the shell to show (a
// context menu, a <select> popup, a JavaScript dialog, a login, a
// permission). With none of its fields, it was dismissed.
struct Answer {
  int32_t id = 0;
  std::optional<std::string> choice;        // a menu item's id
  std::optional<std::vector<int>> indices;  // a <select>'s chosen options
  std::optional<bool> accept;               // a dialog's OK or Cancel
  std::u16string text;                      // a prompt's text
  std::optional<std::u16string> username;   // a login's
  std::u16string password;
  std::optional<std::string> decision;  // allow, allowOnce, block, dismiss
  // A picker's value, as the field takes it (2026-12-14, 13:45, #2566ad).
  std::optional<std::string> value;
  // A file chooser's picks: absolute paths, one unless it opens several.
  std::optional<std::vector<std::string>> paths;
};

struct Command {
  CommandKind kind = CommandKind::kGo;
  std::optional<int32_t> tab;
  GURL url;          // kGo and kGlance
  bool background = false;  // kGo without `tab`: open it behind the shown one
  bool asleep = false;  // kGo with `background`: added unloaded, loaded once shown
  bool dark = false;  // kColorScheme only
  std::u16string text;         // kFind only
  bool forward = true;         // kFind only
  bool case_sensitive = false;  // kFind only
  bool activate = false;       // kStopFind and kUnpane
  bool muted = false;          // kMute only
  std::string media_action;    // kMedia only
  Answer answer;               // kAnswer only
  // kDownload: the download's GUID, and open, show, cancel, pause, resume,
  // retry, keep, discard or remove.
  std::string download;
  std::string action;
  int32_t request = 0;  // kHistory: echoed in its answer
  int max = 100;        // kHistory: at most this many, 1 to 500
  // Times in ms since the Unix epoch; 0 leaves that end open.
  double before = 0;  // kHistory: only visits before it (the next page)
  double from = 0;    // kHistoryClear
  double to = 0;      // kHistoryClear
  std::vector<GURL> urls;  // kHistoryDelete
  // kClearData: any of "history", "cookies" and "cache", and from when:
  // "hour", "day", "week" or "all".
  std::vector<std::string> clear;
  std::string since;
  // kDownloadFolder, kExtensionLoadUnpacked, kExtensionInstallFile: an
  // absolute path (a .crx file for kExtensionInstallFile).
  base::FilePath folder;
  std::string zoom;       // kZoom: in, out, reset or set
  int percent = 100;      // kZoom "set": 25 to 500
  std::string permission;  // kSitePermission: a kind (location, camera, …)
  std::string setting;     // kSitePermission: ask, allow, block or default
  // kSitePermission without a tab: the site's rule, by the pattern `sites`
  // gives it (https://example.com:443, [*.]example.com).
  std::string pattern;
  // Bookmarks: the node and its new parent (BookmarkNode ids), where in it
  // (none: at the end), its title and whether one was given (kBookmarkEdit
  // changes only what it names; `url` is the bookmark's), and the request
  // `bookmarkAdded` answers (0: none), as `historyImported` does for
  // kHistoryImport.
  int64_t bookmark = 0;
  int64_t parent = 0;
  std::optional<size_t> index;
  std::u16string title;
  bool has_title = false;
  bool has_url = false;
  std::vector<BookmarkItem> items;  // kBookmarkImport
  // kHistoryImport: the pages, and the browser they came from (firefox,
  // zen, chromium, arc, …).
  std::vector<HistoryItem> history;
  std::string source;
  // Extensions: its id (32 letters a to p), and for kExtensionEnable,
  // kExtensionDeveloperMode and a site of kExtensionSiteAccess, on or off.
  std::string extension;
  bool enabled = false;
  std::string access;  // kExtensionSiteAccess
  // kForgetSite: a site as `sites` names it (example.com, localhost).
  std::string site;
  // kLanguages, kSpellCheck: language codes (en-US, es), each once.
  std::vector<std::string> languages;
  bool has_languages = false;
  PrintOptions print;  // the print commands
};

// The most languages `languages` or `spellCheck` take.
inline constexpr size_t kMaxLanguages = 64;

// One line from the shell; nullopt for a malformed or unknown one, or a URL
// the shell may not open (javascript:). An older Chrome takes a newer
// command as unknown, and drops it.
std::optional<Command> ParseCommand(std::string_view line);
// The same, from a message already read.
std::optional<Command> ParseCommand(const base::DictValue& root);

}  // namespace dashi::bridge

#endif  // CHROME_BROWSER_DASHI_DASHI_BRIDGE_MESSAGES_H_
