// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef UI_OZONE_PLATFORM_DASHI_HOST_DASHI_CLIPBOARD_H_
#define UI_OZONE_PLATFORM_DASHI_HOST_DASHI_CLIPBOARD_H_

#include <array>
#include <string>
#include <vector>

#include "base/functional/callback.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "ui/ozone/platform/dashi/common/embed_protocol.h"
#include "ui/ozone/public/platform_clipboard.h"

namespace ui {

class EmbedLink;

// The desktop's clipboard and primary selection, through the Metal host
// (mirin's docs/metal.md, "Embedded surfaces"): a copy is offered whole, in a
// memfd, and the host publishes it with the person's last press; a paste is
// read from the owner into a pipe. Until a host says it keeps them (an older
// host never does), or when it refuses an offer, copies stay inside Chrome,
// as Ozone's stub keeps them. Lives on the browser's UI thread; windows tell
// it about their links.
class DashiClipboard : public PlatformClipboard {
 public:
  DashiClipboard();
  DashiClipboard(const DashiClipboard&) = delete;
  DashiClipboard& operator=(const DashiClipboard&) = delete;
  ~DashiClipboard() override;

  // From the windows.
  void OnHostClipboard(EmbedLink* link, const embed::Clipboard& clipboard);
  void OnSelectionChanged(EmbedLink* link,
                          const embed::SelectionChanged& changed);
  // The window's host went away, or the window did.
  void OnLinkGone(EmbedLink* link);
  // The window took the keyboard: copies go through its host from now on.
  void OnLinkFocused(EmbedLink* link);

  // PlatformClipboard:
  void OfferClipboardData(ClipboardBuffer buffer,
                          const DataMap& data_map) override;
  void RequestClipboardData(ClipboardBuffer buffer,
                            const std::string& mime_type,
                            RequestDataClosure callback) override;
  void GetAvailableMimeTypes(ClipboardBuffer buffer,
                             GetMimeTypesClosure callback) override;
  void IsSelectionOwner(ClipboardBuffer buffer,
                        IsSelectionOwnerClosure callback) override;
  void SetClipboardDataChangedCallback(
      ClipboardDataChangedCallback callback) override;
  bool IsSelectionBufferAvailable() const override;

 private:
  struct Link {
    raw_ptr<EmbedLink> link;
    embed::Clipboard clipboard;
  };
  struct Buffer {
    // Chrome's own copy is the selection (offered, or kept when refused).
    bool owned = false;
    // The link its offer went through: only its answers count, since every
    // window of the host hears about the same selection.
    raw_ptr<EmbedLink> offered_through = nullptr;
  };

  // The link to use for `selection`: the focused window's when its host keeps
  // it, else the first that does; null when none does.
  EmbedLink* LinkFor(embed::Selection selection) const;
  // Whether `link` is the one whose word counts for `selection` now.
  bool Speaks(EmbedLink* link, embed::Selection selection) const;
  Buffer& BufferFor(embed::Selection selection);
  // Sends a read or a types request with a pipe's writing end, and reads at
  // most `most` bytes from the other end off this thread; `reply` gets
  // nothing when the request couldn't be sent.
  void Ask(EmbedLink* link,
           const std::vector<uint8_t>& packet,
           size_t most,
           base::OnceCallback<void(std::vector<uint8_t>)> reply);
  void Changed(embed::Selection selection);

  std::vector<Link> links_;
  raw_ptr<EmbedLink> focused_ = nullptr;
  std::array<Buffer, 2> buffers_;
  ClipboardDataChangedCallback changed_;
  base::WeakPtrFactory<DashiClipboard> weak_factory_{this};
};

}  // namespace ui

#endif  // UI_OZONE_PLATFORM_DASHI_HOST_DASHI_CLIPBOARD_H_
