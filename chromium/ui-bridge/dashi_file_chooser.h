// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_FILE_CHOOSER_H_
#define CHROME_BROWSER_DASHI_DASHI_FILE_CHOOSER_H_

#include <memory>

namespace ui {
class SelectFileDialogFactory;
}

namespace dashi {

// The shell's file chooser as Chrome's (docs/bridge.md, "Files"): every
// file dialog Chrome opens (a page's <input type=file>, Save As, "ask where
// to save", an extension's) is a `file` request the shell answers with the
// paths picked. `ShellUi` sets it while a shell is connected.
std::unique_ptr<ui::SelectFileDialogFactory> MakeShellFileDialogFactory();

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_FILE_CHOOSER_H_
