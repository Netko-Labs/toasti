// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "ui/ozone/platform/dashi/host/dashi_clipboard.h"

#include <fcntl.h>
#include <poll.h>
#include <sys/mman.h>
#include <unistd.h>

#include <algorithm>
#include <utility>

#include "base/files/file_util.h"
#include "base/files/scoped_file.h"
#include "base/functional/bind.h"
#include "base/logging.h"
#include "base/memory/ref_counted_memory.h"
#include "base/posix/eintr_wrapper.h"
#include "base/strings/string_split.h"
#include "base/task/thread_pool.h"
#include "base/time/time.h"
#include "ui/base/clipboard/clipboard_buffer.h"
#include "ui/ozone/platform/dashi/host/embed_link.h"

namespace ui {

namespace {

// The type a password manager marks a secret with; the offer's `secret` says
// it instead, and the host adds it.
constexpr char kPasswordHint[] = "x-kde-passwordManagerHint";

// The most a paste takes (the host offers no more), and its list of types.
constexpr size_t kMostData = 64 * 1024 * 1024;
constexpr size_t kMostTypes = 64 * 1024;
// How long a pipe may stay quiet before the paste gives up: an owner that
// never answers mustn't hold the paste for ever.
constexpr base::TimeDelta kQuiet = base::Seconds(5);

embed::Selection SelectionOf(ClipboardBuffer buffer) {
  return buffer == ClipboardBuffer::kSelection ? embed::Selection::kPrimary
                                               : embed::Selection::kClipboard;
}

ClipboardBuffer BufferOf(embed::Selection selection) {
  return selection == embed::Selection::kPrimary ? ClipboardBuffer::kSelection
                                                 : ClipboardBuffer::kCopyPaste;
}

bool Keeps(const embed::Clipboard& clipboard, embed::Selection selection) {
  return selection == embed::Selection::kPrimary ? clipboard.primary
                                                 : clipboard.clipboard;
}

// Everything the pipe gives until the host (or the owner it passed it to)
// closes it; nothing when it gives more than `most`, or stays quiet too long.
std::vector<uint8_t> ReadPipe(base::ScopedFD fd, size_t most) {
  std::vector<uint8_t> out;
  std::array<uint8_t, 64 * 1024> chunk;
  while (true) {
    pollfd waiting = {.fd = fd.get(), .events = POLLIN};
    const int ready = HANDLE_EINTR(
        poll(&waiting, 1, static_cast<int>(kQuiet.InMilliseconds())));
    if (ready <= 0) {
      return {};
    }
    const ssize_t got = HANDLE_EINTR(read(fd.get(), chunk.data(), chunk.size()));
    if (got < 0) {
      return {};
    }
    if (got == 0) {
      return out;
    }
    if (out.size() + static_cast<size_t>(got) > most) {
      return {};
    }
    out.insert(out.end(), chunk.begin(), chunk.begin() + got);
  }
}

// An offer's file: a memfd holding `data`, from its start.
base::ScopedFD OfferFile(const std::vector<uint8_t>& data) {
  base::ScopedFD fd(memfd_create("toasti-clipboard", MFD_CLOEXEC));
  if (!fd.is_valid() || !base::WriteFileDescriptor(fd.get(), data)) {
    return {};
  }
  return fd;
}

}  // namespace

DashiClipboard::DashiClipboard() = default;
DashiClipboard::~DashiClipboard() = default;

void DashiClipboard::OnHostClipboard(EmbedLink* link,
                                     const embed::Clipboard& clipboard) {
  auto it = std::ranges::find(links_, link, &Link::link);
  if (it == links_.end()) {
    links_.push_back({link, clipboard});
  } else {
    it->clipboard = clipboard;
  }
  // The desktop's selections may hold something else than Chrome saw.
  for (auto selection : {embed::Selection::kClipboard,
                         embed::Selection::kPrimary}) {
    if (Keeps(clipboard, selection) && !BufferFor(selection).owned) {
      Changed(selection);
    }
  }
}

void DashiClipboard::OnSelectionChanged(
    EmbedLink* link,
    const embed::SelectionChanged& changed) {
  if (!Speaks(link, changed.selection)) {
    return;
  }
  Buffer& buffer = BufferFor(changed.selection);
  switch (changed.state) {
    case embed::SelectionState::kOurs:
      buffer.owned = true;
      break;
    case embed::SelectionState::kRefused:
      // Nothing to publish it with (no press yet, or no window focused): the
      // copy stays Chrome's own.
      VLOG(1) << "dashi: the host kept a copy from the desktop";
      buffer.offered_through = nullptr;
      break;
    case embed::SelectionState::kAnothers:
      buffer.owned = false;
      buffer.offered_through = nullptr;
      Changed(changed.selection);
      break;
  }
}

void DashiClipboard::OnLinkGone(EmbedLink* link) {
  std::erase_if(links_, [&](const Link& each) { return each.link == link; });
  if (focused_ == link) {
    focused_ = nullptr;
  }
  for (Buffer& buffer : buffers_) {
    if (buffer.offered_through == link) {
      buffer.offered_through = nullptr;
    }
  }
}

void DashiClipboard::OnLinkFocused(EmbedLink* link) {
  focused_ = link;
}

void DashiClipboard::OfferClipboardData(ClipboardBuffer buffer,
                                        const DataMap& data_map) {
  const embed::Selection selection = SelectionOf(buffer);
  Buffer& kept = BufferFor(selection);
  kept.owned = true;
  kept.offered_through = nullptr;
  EmbedLink* link = LinkFor(selection);
  // A cleared clipboard stays Chrome's: taking the desktop's for nothing
  // would only lose another program's copy.
  if (!link || data_map.empty()) {
    return;
  }
  bool secret = false;
  std::vector<std::pair<std::string, base::span<const uint8_t>>> entries;
  for (const auto& [mime, data] : data_map) {
    if (mime == kPasswordHint) {
      secret = true;
    } else if (data) {
      entries.emplace_back(mime, data->as_vector());
    }
  }
  std::ranges::sort(entries, {}, &decltype(entries)::value_type::first);
  base::ScopedFD file = OfferFile(embed::EncodeClipboardData(entries));
  if (!file.is_valid()) {
    PLOG(WARNING) << "dashi: a copy couldn't be offered";
    return;
  }
  if (link->Send(embed::EncodeClipboardOffer(selection, secret), file.get())) {
    kept.offered_through = link;
  }
}

void DashiClipboard::RequestClipboardData(ClipboardBuffer buffer,
                                          const std::string& mime_type,
                                          RequestDataClosure callback) {
  const embed::Selection selection = SelectionOf(buffer);
  EmbedLink* link = LinkFor(selection);
  auto reply = base::BindOnce(
      [](RequestDataClosure callback, std::vector<uint8_t> data) {
        std::move(callback).Run(
            data.empty()
                ? nullptr
                : base::MakeRefCounted<base::RefCountedBytes>(std::move(data)));
      },
      std::move(callback));
  if (!link || mime_type.size() > embed::kMimeBytes) {
    std::move(reply).Run({});
    return;
  }
  Ask(link, embed::EncodeClipboardRead(selection, mime_type), kMostData,
      std::move(reply));
}

void DashiClipboard::GetAvailableMimeTypes(ClipboardBuffer buffer,
                                           GetMimeTypesClosure callback) {
  const embed::Selection selection = SelectionOf(buffer);
  EmbedLink* link = LinkFor(selection);
  auto reply = base::BindOnce(
      [](GetMimeTypesClosure callback, std::vector<uint8_t> data) {
        std::move(callback).Run(base::SplitString(
            std::string(data.begin(), data.end()), "\n",
            base::TRIM_WHITESPACE, base::SPLIT_WANT_NONEMPTY));
      },
      std::move(callback));
  if (!link) {
    std::move(reply).Run({});
    return;
  }
  Ask(link, embed::EncodeClipboardTypes(selection), kMostTypes,
      std::move(reply));
}

void DashiClipboard::IsSelectionOwner(ClipboardBuffer buffer,
                                      IsSelectionOwnerClosure callback) {
  std::move(callback).Run(BufferFor(SelectionOf(buffer)).owned);
}

void DashiClipboard::SetClipboardDataChangedCallback(
    ClipboardDataChangedCallback callback) {
  changed_ = std::move(callback);
}

bool DashiClipboard::IsSelectionBufferAvailable() const {
  return std::ranges::any_of(
      links_, [](const Link& each) { return each.clipboard.primary; });
}

EmbedLink* DashiClipboard::LinkFor(embed::Selection selection) const {
  for (const Link& each : links_) {
    if (each.link == focused_ && Keeps(each.clipboard, selection)) {
      return each.link;
    }
  }
  for (const Link& each : links_) {
    if (Keeps(each.clipboard, selection)) {
      return each.link;
    }
  }
  return nullptr;
}

bool DashiClipboard::Speaks(EmbedLink* link,
                            embed::Selection selection) const {
  const Buffer& buffer = buffers_[static_cast<size_t>(selection)];
  return buffer.offered_through ? link == buffer.offered_through
                                : link == LinkFor(selection);
}

DashiClipboard::Buffer& DashiClipboard::BufferFor(embed::Selection selection) {
  return buffers_[static_cast<size_t>(selection)];
}

void DashiClipboard::Ask(
    EmbedLink* link,
    const std::vector<uint8_t>& packet,
    size_t most,
    base::OnceCallback<void(std::vector<uint8_t>)> reply) {
  int ends[2];
  if (pipe2(ends, O_CLOEXEC) != 0) {
    std::move(reply).Run({});
    return;
  }
  base::ScopedFD read_end(ends[0]);
  base::ScopedFD write_end(ends[1]);
  if (!link->Send(packet, write_end.get())) {
    std::move(reply).Run({});
    return;
  }
  // Only the host's copy may stay open, so the read ends when it's done.
  write_end.reset();
  base::ThreadPool::PostTaskAndReplyWithResult(
      FROM_HERE,
      {base::MayBlock(), base::TaskPriority::USER_BLOCKING,
       base::TaskShutdownBehavior::CONTINUE_ON_SHUTDOWN},
      base::BindOnce(&ReadPipe, std::move(read_end), most), std::move(reply));
}

void DashiClipboard::Changed(embed::Selection selection) {
  if (selection == embed::Selection::kPrimary &&
      !IsSelectionBufferAvailable()) {
    return;
  }
  if (changed_) {
    changed_.Run(BufferOf(selection));
  }
}

}  // namespace ui
