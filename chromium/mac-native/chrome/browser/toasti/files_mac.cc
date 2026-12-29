// Copyright 2026 Netko Labs. MIT license.
#include "chrome/browser/toasti/files_mac.h"

#include <utility>
#include "base/functional/bind.h"
#include "chrome/browser/file_select_helper.h"
#include "content/public/browser/file_select_listener.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/web_contents.h"
#include "third_party/blink/public/mojom/choosers/file_chooser.mojom.h"
#include "ui/shell_dialogs/select_file_dialog.h"
#include "ui/shell_dialogs/select_file_dialog_factory.h"
#include "ui/shell_dialogs/select_file_policy.h"
#include "ui/shell_dialogs/selected_file_info.h"

namespace toasti {
namespace {
using Dialog = ui::SelectFileDialog;

const char* KindOf(Dialog::Type type) {
  switch (type) {
    case Dialog::SELECT_FOLDER:
    case Dialog::SELECT_UPLOAD_FOLDER:
    case Dialog::SELECT_EXISTING_FOLDER:
      return "folder";
    case Dialog::SELECT_SAVEAS_FILE:
      return "save";
    case Dialog::SELECT_OPEN_MULTI_FILE:
      return "openMulti";
    case Dialog::SELECT_OPEN_FILE:
    case Dialog::SELECT_NONE:
      return "open";
  }
}

class ShellFileDialog final : public Dialog {
 public:
  ShellFileDialog(base::WeakPtr<Files> files,
                  Listener* listener,
                  std::unique_ptr<ui::SelectFilePolicy> policy)
      : Dialog(listener, std::move(policy)), files_(std::move(files)) {}

  bool IsRunning(gfx::NativeWindow) const override { return id_ != 0; }

  void ListenerDestroyed() override {
    listener_ = nullptr;
    if (int id = std::exchange(id_, 0); id && files_)
      files_->Drop(id);
  }

 protected:
  void SelectFileImpl(Type type,
                      const std::u16string& title,
                      const base::FilePath& path,
                      const FileTypeInfo* types,
                      int index,
                      const base::FilePath::StringType& extension,
                      gfx::NativeWindow,
                      const GURL*) override {
    if (!files_) {
      listener_->FileSelectionCanceled();
      return;
    }
    base::ListValue accept;
    for (size_t i = 0; types && i < types->extensions.size(); ++i) {
      base::ListValue extensions;
      for (const auto& each : types->extensions[i])
        extensions.Append(each);
      auto filter = base::DictValue().Set("extensions", std::move(extensions));
      if (i < types->extension_description_overrides.size())
        filter.Set("description", types->extension_description_overrides[i]);
      accept.Append(std::move(filter));
    }
    several_types_ = accept.size() > 1;
    const bool all = accept.empty() || types->include_all_files;
    id_ = files_->Ask(
        base::DictValue()
            .Set("kind", KindOf(type))
            .Set("title", title)
            .Set("path", path.AsUTF8Unsafe())
            .Set("accept", std::move(accept))
            .Set("allFiles", all),
        base::BindOnce(&ShellFileDialog::Picked, base::WrapRefCounted(this),
                       type, index, extension));
  }

  bool HasMultipleFileTypeChoicesImpl() override { return several_types_; }

 private:
  ~ShellFileDialog() override = default;

  void Picked(Type type,
              int index,
              const base::FilePath::StringType& extension,
              std::vector<base::FilePath> paths) {
    id_ = 0;
    if (!listener_)
      return;
    if (paths.empty())
      return listener_->FileSelectionCanceled();
    if (type == SELECT_OPEN_MULTI_FILE) {
      return listener_->MultiFilesSelected(
          std::vector<ui::SelectedFileInfo>(paths.begin(), paths.end()));
    }
    auto path = paths.front();
    if (type == SELECT_SAVEAS_FILE && path.Extension().empty() &&
        !extension.empty())
      path = path.AddExtension(extension);
    listener_->FileSelected(ui::SelectedFileInfo(path), index);
  }

  base::WeakPtr<Files> files_;
  int id_ = 0;
  bool several_types_ = false;
};

class Factory final : public ui::SelectFileDialogFactory {
 public:
  explicit Factory(base::WeakPtr<Files> files) : files_(std::move(files)) {}
  Dialog* Create(Dialog::Listener* listener,
                 std::unique_ptr<ui::SelectFilePolicy> policy) override {
    return new ShellFileDialog(files_, listener, std::move(policy));
  }

 private:
  base::WeakPtr<Files> files_;
};

void UploadFolder(base::WeakPtr<content::WebContents> page,
                  scoped_refptr<content::FileSelectListener> listener,
                  std::vector<base::FilePath> paths) {
  if (paths.empty() || !page)
    return listener->FileSelectionCanceled();
  FileSelectHelper::EnumerateDirectory(page.get(), std::move(listener),
                                       paths.front());
}
}  // namespace

Files::Files() {
  Dialog::SetFactory(std::make_unique<Factory>(weak_.GetWeakPtr()));
}

Files::~Files() {
  Dialog::SetFactory(nullptr);
}

void Files::Choose(content::RenderFrameHost* frame,
                   scoped_refptr<content::FileSelectListener> listener,
                   const blink::mojom::FileChooserParams& params) {
  if (params.mode != blink::mojom::FileChooserParams::Mode::kUploadFolder) {
    return FileSelectHelper::RunFileChooser(frame, std::move(listener), params);
  }
  // FileSelectHelper confirms a folder in a dialog that needs a Chrome
  // window. The shell confirms it instead.
  auto* page = content::WebContents::FromRenderFrameHost(frame);
  if (page->GetVisibility() != content::Visibility::VISIBLE)
    return listener->FileSelectionCanceled();
  Ask(base::DictValue().Set("kind", "folder"),
      base::BindOnce(&UploadFolder, page->GetWeakPtr(), std::move(listener)));
}

int Files::Ask(base::DictValue message, Picked done) {
  const int id = NextRequest();
  const int tab = ActiveTab();
  const bool multiple = *message.FindString("kind") == "openMulti";
  asked_.emplace(id, Pending{tab, multiple, std::move(done)});
  message.Set("type", "file");
  message.Set("id", id);
  message.Set("tab", tab);
  Request(std::move(message));
  return id;
}

void Files::Drop(int id) {
  if (auto pending = asked_.extract(id))
    Request(base::DictValue().Set("type", "dismiss").Set("id", id));
}

bool Files::AnswerFiles(const base::DictValue& data) {
  auto pending = asked_.extract(data.FindInt("id").value_or(0));
  if (!pending)
    return false;
  std::vector<base::FilePath> paths;
  if (const auto* list = data.FindList("paths")) {
    for (const auto& value : *list) {
      const auto* text = value.GetIfString();
      base::FilePath path(text ? *text : std::string());
      if (!path.IsAbsolute() || path.ReferencesParent()) {
        paths.clear();
        break;
      }
      paths.push_back(std::move(path));
      if (!pending.mapped().multiple)
        break;
    }
  }
  std::move(pending.mapped().done).Run(std::move(paths));
  return true;
}

void Files::CancelFiles(int tab) {
  std::vector<int> ids;
  for (const auto& [id, pending] : asked_) {
    if (!tab || pending.tab == tab)
      ids.push_back(id);
  }
  for (int id : ids) {
    auto pending = asked_.extract(id);
    if (!pending)
      continue;
    Request(base::DictValue().Set("type", "dismiss").Set("id", id));
    std::move(pending.mapped().done).Run({});
  }
}
}  // namespace toasti
