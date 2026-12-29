// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_FILES_MAC_H_
#define CHROME_BROWSER_TOASTI_FILES_MAC_H_

#include <map>
#include <vector>
#include "base/files/file_path.h"
#include "base/functional/callback.h"
#include "base/memory/scoped_refptr.h"
#include "base/memory/weak_ptr.h"
#include "base/values.h"
#include "third_party/blink/public/mojom/choosers/file_chooser.mojom-forward.h"

namespace content {
class FileSelectListener;
class RenderFrameHost;
class WebContents;
}  // namespace content

namespace toasti {

// Every file dialog Chromium opens is a `file` request the shell answers
// with the paths picked (docs/bridge.md, "Files").
class Files {
 public:
  // The paths picked. None when cancelled.
  using Picked = base::OnceCallback<void(std::vector<base::FilePath>)>;

  Files();
  virtual ~Files();

  int Ask(base::DictValue message, Picked done);
  // The page no longer wants an answer.
  void Drop(int id);

 protected:
  void Choose(content::RenderFrameHost* frame,
              scoped_refptr<content::FileSelectListener> listener,
              const blink::mojom::FileChooserParams& params);
  // False when the answer is for another kind of request.
  bool AnswerFiles(const base::DictValue& data);
  // Cancel what `tab` asked for, or everything for 0.
  void CancelFiles(int tab);

  virtual int NextRequest() = 0;
  virtual int ActiveTab() = 0;
  virtual void Request(base::DictValue message) = 0;

 private:
  struct Pending {
    int tab;
    bool multiple;
    Picked done;
  };
  std::map<int, Pending> asked_;
  base::WeakPtrFactory<Files> weak_{this};
};
}  // namespace toasti
#endif
