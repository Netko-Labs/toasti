// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_file_chooser.h"

#include <optional>
#include <string>
#include <utility>
#include <vector>

#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/memory/raw_ptr.h"
#include "base/memory/scoped_refptr.h"
#include "base/strings/string_util.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_shell_ui.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface_iterator.h"
#include "chrome/browser/ui/tabs/tab_strip_model.h"
#include "content/public/browser/web_contents.h"
#include "ui/base/base_window.h"
#include "ui/shell_dialogs/select_file_dialog.h"
#include "ui/shell_dialogs/select_file_dialog_factory.h"
#include "ui/shell_dialogs/select_file_policy.h"
#include "ui/shell_dialogs/selected_file_info.h"
#include "url/gurl.h"

namespace dashi {

namespace {

std::string_view KindOf(ui::SelectFileDialog::Type type) {
  switch (type) {
    case ui::SelectFileDialog::SELECT_FOLDER:
    case ui::SelectFileDialog::SELECT_UPLOAD_FOLDER:
    case ui::SelectFileDialog::SELECT_EXISTING_FOLDER:
      return "folder";
    case ui::SelectFileDialog::SELECT_SAVEAS_FILE:
      return "save";
    case ui::SelectFileDialog::SELECT_OPEN_MULTI_FILE:
      return "openMulti";
    case ui::SelectFileDialog::SELECT_OPEN_FILE:
    case ui::SelectFileDialog::SELECT_NONE:
      return "open";
  }
  return "open";
}

// The tab shown in `window`, for the request's `tab`; 0 when the dialog
// belongs to no window of a browser (the shell shows it anyway).
int32_t TabOf(gfx::NativeWindow window) {
  if (!window) {
    return 0;
  }
  for (BrowserWindowInterface* browser : GetAllBrowserWindowInterfaces()) {
    if (!browser->GetWindow() ||
        browser->GetWindow()->GetNativeWindow() != window) {
      continue;
    }
    content::WebContents* contents =
        browser->GetTabStripModel()->GetActiveWebContents();
    return contents ? DashiBridge::TabId(contents) : 0;
  }
  return 0;
}

class ShellFileDialog;

// The shell's sheet for one dialog, while it is open.
class FileRequest : public ShellUi::Request {
 public:
  explicit FileRequest(ShellFileDialog* dialog) : dialog_(dialog) {}

  void Open(base::DictValue message) { Show(std::move(message)); }

  void Answer(const bridge::Answer& answer) override;

 private:
  // The dialog owns this request.
  raw_ptr<ShellFileDialog> dialog_;
};

class ShellFileDialog : public ui::SelectFileDialog {
 public:
  ShellFileDialog(Listener* listener,
                  std::unique_ptr<ui::SelectFilePolicy> policy)
      : SelectFileDialog(listener, std::move(policy)) {}

  // ui::BaseShellDialog:
  bool IsRunning(gfx::NativeWindow owning_window) const override {
    return request_ != nullptr;
  }
  void ListenerDestroyed() override {
    listener_ = nullptr;
    request_.reset();
  }

  // The shell's answer: the paths picked, none when dismissed.
  void Answered(std::vector<base::FilePath> paths) {
    request_.reset();
    if (!listener_) {
      return;
    }
    if (paths.empty()) {
      listener_->FileSelectionCanceled();
      return;
    }
    if (type_ == SELECT_OPEN_MULTI_FILE) {
      std::vector<ui::SelectedFileInfo> files;
      for (const base::FilePath& path : paths) {
        files.emplace_back(path);
      }
      listener_->MultiFilesSelected(files);
      return;
    }
    base::FilePath path = paths.front();
    // A name saved without an extension takes the one Chrome suggested.
    if (type_ == SELECT_SAVEAS_FILE && path.Extension().empty() &&
        !default_extension_.empty()) {
      path = path.AddExtension(default_extension_);
    }
    listener_->FileSelected(ui::SelectedFileInfo(path), IndexFor(path));
  }

 protected:
  // ui::SelectFileDialog:
  void SelectFileImpl(Type type,
                      const std::u16string& title,
                      const base::FilePath& default_path,
                      const FileTypeInfo* file_types,
                      int file_type_index,
                      const base::FilePath::StringType& default_extension,
                      gfx::NativeWindow owning_window,
                      const GURL* caller) override {
    type_ = type;
    default_extension_ = default_extension;
    file_type_index_ = file_type_index;
    base::ListValue accept;
    bool all_files = true;
    if (file_types) {
      for (size_t i = 0; i < file_types->extensions.size(); ++i) {
        base::ListValue extensions;
        for (const base::FilePath::StringType& extension :
             file_types->extensions[i]) {
          extensions.Append(extension);
        }
        base::DictValue filter;
        filter.Set("extensions", std::move(extensions));
        if (i < file_types->extension_description_overrides.size()) {
          filter.Set("description",
                     file_types->extension_description_overrides[i]);
        }
        accept.Append(std::move(filter));
      }
      all_files = accept.empty() || file_types->include_all_files;
    }
    has_multiple_ = accept.size() > 1;
    filters_ = file_types ? file_types->extensions
                          : std::vector<std::vector<base::FilePath::StringType>>();
    request_ = std::make_unique<FileRequest>(this);
    request_->Open(base::DictValue()
                       .Set("type", "file")
                       .Set("tab", TabOf(owning_window))
                       .Set("kind", KindOf(type))
                       .Set("title", title)
                       .Set("path", default_path.value())
                       .Set("accept", std::move(accept))
                       .Set("allFiles", all_files));
  }
  bool HasMultipleFileTypeChoicesImpl() override { return has_multiple_; }

 private:
  ~ShellFileDialog() override = default;

  Type type_ = SELECT_NONE;
  base::FilePath::StringType default_extension_;
  int file_type_index_ = 0;
  bool has_multiple_ = false;
  std::vector<std::vector<base::FilePath::StringType>> filters_;
  std::unique_ptr<FileRequest> request_;

  // The file type a save picked: the shell's chooser has no list of types,
  // so the extension typed says which (Save Page As: `.html` saves the page
  // alone, `.mhtml` as one file). Chrome's indexes count from 1; the one it
  // offered stays when it takes the extension too, or none takes it.
  int IndexFor(const base::FilePath& path) const {
    if (type_ != SELECT_SAVEAS_FILE || !has_multiple_ ||
        path.Extension().empty()) {
      return file_type_index_;
    }
    const base::FilePath::StringType extension =
        base::ToLowerASCII(path.Extension().substr(1));
    auto takes = [&](size_t i) {
      for (const base::FilePath::StringType& each : filters_[i]) {
        if (base::ToLowerASCII(each) == extension) {
          return true;
        }
      }
      return false;
    };
    if (file_type_index_ >= 1 &&
        static_cast<size_t>(file_type_index_) <= filters_.size() &&
        takes(file_type_index_ - 1)) {
      return file_type_index_;
    }
    for (size_t i = 0; i < filters_.size(); ++i) {
      if (takes(i)) {
        return static_cast<int>(i) + 1;
      }
    }
    return file_type_index_;
  }
};

void FileRequest::Answer(const bridge::Answer& answer) {
  std::vector<base::FilePath> paths;
  if (answer.paths) {
    for (const std::string& path : *answer.paths) {
      paths.emplace_back(path);
    }
  }
  // Not from inside this request, which the dialog lets go of, and with the
  // dialog kept until the listener has heard.
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(&ShellFileDialog::Answered,
                                base::WrapRefCounted(dialog_.get()),
                                std::move(paths)));
}

class ShellFileDialogFactory : public ui::SelectFileDialogFactory {
 public:
  ui::SelectFileDialog* Create(
      ui::SelectFileDialog::Listener* listener,
      std::unique_ptr<ui::SelectFilePolicy> policy) override {
    return new ShellFileDialog(listener, std::move(policy));
  }
};

}  // namespace

std::unique_ptr<ui::SelectFileDialogFactory> MakeShellFileDialogFactory() {
  return std::make_unique<ShellFileDialogFactory>();
}

}  // namespace dashi
