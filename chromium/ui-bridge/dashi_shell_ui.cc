// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_shell_ui.h"

#include <algorithm>
#include <optional>
#include <utility>

#include "base/command_line.h"
#include "base/containers/fixed_flat_map.h"
#include "base/containers/fixed_flat_set.h"
#include "base/containers/flat_set.h"
#include "base/files/file_util.h"
#include "base/functional/bind.h"
#include "base/i18n/file_util_icu.h"
#include "base/no_destructor.h"
#include "base/strings/strcat.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/sequenced_task_runner.h"
#include "base/task/single_thread_task_runner.h"
#include "base/task/thread_pool.h"
#include "chrome/app/chrome_command_ids.h"
#include "chrome/browser/dashi/chrome_browser_main_extra_parts_dashi.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_file_chooser.h"
#include "chrome/browser/devtools/devtools_window.h"
#include "chrome/browser/download/download_prefs.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/browser_window/public/browser_window_interface.h"
#include "chrome/browser/ui/exclusive_access/exclusive_access_bubble_type.h"
#include "chrome/browser/ui/login/login_handler.h"
#include "chrome/browser/ui/navigator/browser_navigator.h"
#include "chrome/browser/ui/navigator/browser_navigator_params.h"
#include "components/download/public/common/download_source.h"
#include "components/infobars/content/content_infobar_manager.h"
#include "components/infobars/core/confirm_infobar_delegate.h"
#include "components/infobars/core/infobar.h"
#include "components/infobars/core/infobar_manager.h"
#include "components/download/public/common/download_url_parameters.h"
#include "components/javascript_dialogs/app_modal_dialog_controller.h"
#include "components/javascript_dialogs/app_modal_dialog_manager.h"
#include "components/javascript_dialogs/app_modal_dialog_view.h"
#include "components/permissions/permission_prompt.h"
#include "components/permissions/permission_request.h"
#include "components/permissions/permission_request_manager.h"
#include "components/permissions/permission_uma_constants.h"
#include "components/permissions/request_type.h"
#include "components/permissions/resolvers/permission_prompt_options.h"
#include "components/tabs/public/tab_interface.h"
#include "content/public/browser/browser_context.h"
#include "content/public/browser/context_menu_params.h"
#include "content/public/browser/dashi_picker.h"
#include "content/public/browser/dashi_popup_menu.h"
#include "content/public/browser/download_manager.h"
#include "content/public/browser/global_routing_id.h"
#include "content/public/browser/navigation_controller.h"
#include "content/public/browser/page_navigator.h"
#include "content/public/browser/reload_type.h"
#include "content/public/browser/render_frame_host.h"
#include "content/public/browser/render_process_host.h"
#include "content/public/browser/render_widget_host_view.h"
#include "content/public/browser/save_page_type.h"
#include "content/public/browser/navigation_handle.h"
#include "content/public/browser/web_contents.h"
#include "content/public/browser/web_contents_observer.h"
#include "content/public/browser/weak_document_ptr.h"
#include "content/public/common/referrer.h"
#include "content/public/common/url_constants.h"
#include "mojo/public/cpp/bindings/remote.h"
#include "mojo/public/cpp/bindings/self_owned_receiver.h"
#include "net/base/auth.h"
#include "net/http/http_request_headers.h"
#include "net/traffic_annotation/network_traffic_annotation.h"
#include "third_party/blink/public/common/context_menu_data/edit_flags.h"
#include "third_party/blink/public/common/loader/network_utils.h"
#include "third_party/blink/public/mojom/choosers/dashi_picker.mojom.h"
#include "third_party/blink/public/mojom/choosers/popup_menu.mojom.h"
#include "third_party/blink/public/mojom/context_menu/context_menu.mojom.h"
#include "ui/base/clipboard/scoped_clipboard_writer.h"
#include "ui/base/page_transition_types.h"
#include "ui/base/window_open_disposition.h"
#include "ui/gfx/geometry/rect.h"
#include "ui/shell_dialogs/select_file_dialog.h"
#include "ui/shell_dialogs/select_file_dialog_factory.h"
#include "url/gurl.h"

namespace dashi {

namespace {

ShellUi* g_shell_ui = nullptr;

// The most of a selection a context menu request carries.
constexpr size_t kSelectionMax = 1000;

int32_t TabIdOf(content::WebContents* contents) {
  return contents ? DashiBridge::TabId(contents) : 0;
}

// What a page's popup (a menu, a <select>, a picker) was asked from: it holds
// while that document is its frame's current one, live and shown, and calls
// `gone` once it isn't (a navigation, a lost renderer, the frame deleted,
// the page put in the back/forward cache, the tab hidden or closed). Chrome's
// own popups close then; an answer that comes after does nothing.
class DocumentWatch : public content::WebContentsObserver {
 public:
  DocumentWatch(content::RenderFrameHost& frame, base::OnceClosure gone)
      : content::WebContentsObserver(
            content::WebContents::FromRenderFrameHost(&frame)),
        document_(frame.GetWeakDocumentPtr()),
        gone_(std::move(gone)) {}

  // The frame, while the document still holds.
  content::RenderFrameHost* Frame() const {
    content::RenderFrameHost* frame = document_.AsRenderFrameHostIfValid();
    return frame && frame->IsActive() && frame->IsRenderFrameLive() &&
                   web_contents()
               ? frame
               : nullptr;
  }

 private:
  void Check() {
    if (!Frame()) {
      Gone();
    }
  }
  // Runs `gone` once; it may delete this.
  void Gone() {
    if (gone_) {
      std::move(gone_).Run();
    }
  }

  // content::WebContentsObserver:
  void RenderFrameDeleted(content::RenderFrameHost*) override { Check(); }
  void RenderFrameHostChanged(content::RenderFrameHost*,
                              content::RenderFrameHost*) override {
    Check();
  }
  void RenderFrameHostStateChanged(
      content::RenderFrameHost*,
      content::RenderFrameHost::LifecycleState,
      content::RenderFrameHost::LifecycleState) override {
    Check();
  }
  void DidFinishNavigation(content::NavigationHandle* navigation) override {
    if (navigation->HasCommitted() && !navigation->IsSameDocument()) {
      Check();
    }
  }
  void PrimaryMainFrameRenderProcessGone(base::TerminationStatus) override {
    Check();
  }
  void OnVisibilityChanged(content::Visibility visibility) override {
    if (visibility == content::Visibility::HIDDEN) {
      Gone();
    }
  }
  void WebContentsDestroyed() override { Gone(); }

  content::WeakDocumentPtr document_;
  base::OnceClosure gone_;
};

bool IsDismissed(const bridge::Answer& answer) {
  return !answer.choice && !answer.indices && !answer.accept &&
         !answer.username && !answer.decision && !answer.value;
}

// ---------------------------------------------------------------------------
// Context menus.

// A page's context menu: the usual items for what was clicked (a link, an
// image, a selection, a field, the page), and Inspect.
class ContextMenu : public ShellUi::Request {
 public:
  ContextMenu(content::RenderFrameHost& frame,
              const content::ContextMenuParams& params)
      : frame_(frame.GetGlobalId()),
        params_(params),
        document_(frame,
                  base::BindOnce(&ContextMenu::End, base::Unretained(this))) {}

  void Open() {
    content::WebContents* contents = Contents();
    base::ListValue items;
    auto add = [&items](std::string_view id, std::string_view label,
                        bool enabled = true) {
      items.Append(base::DictValue()
                       .Set("id", id)
                       .Set("label", label)
                       .Set("enabled", enabled));
    };
    auto separator = [&items] {
      if (!items.empty() &&
          !items.back().GetDict().FindBool("separator").value_or(false)) {
        items.Append(base::DictValue().Set("separator", true));
      }
    };
    const bool link = params_.link_url.is_valid();
    const bool image =
        params_.media_type == blink::mojom::ContextMenuDataMediaType::kImage;
    const bool selection = !params_.selection_text.empty();
    const int edit = params_.edit_flags;
    if (link) {
      add("openLinkInNewTab", "Open Link in New Tab");
      if (params_.link_url.SchemeIsHTTPOrHTTPS()) {
        add("openLinkInGlance", "Open Link in Glance");
        add("openLinkInSplit", "Open Link in Split View");
      }
      separator();
      add("copyLink", "Copy Link Address");
      if (params_.link_url.SchemeIsHTTPOrHTTPS()) {
        add("saveLinkAs", "Save Link As…");
      }
      separator();
    }
    if (image) {
      if (params_.src_url.is_valid() && !params_.src_url.SchemeIs("data")) {
        add("openImageInNewTab", "Open Image in New Tab");
      }
      add("saveImage", "Save Image");
      add("copyImage", "Copy Image");
      if (params_.src_url.is_valid() && !params_.src_url.SchemeIs("data")) {
        add("copyImageAddress", "Copy Image Link");
      }
      separator();
    }
    if (params_.is_editable) {
      add("cut", "Cut", edit & blink::kCanCut);
      add("copy", "Copy", edit & blink::kCanCopy);
      add("paste", "Paste", edit & blink::kCanPaste);
      add("selectAll", "Select All", edit & blink::kCanSelectAll);
      separator();
    } else if (selection) {
      add("copy", "Copy");
      separator();
    }
    if (!link && !image && !selection && !params_.is_editable && contents) {
      add("back", "Back", contents->GetController().CanGoBack());
      add("forward", "Forward", contents->GetController().CanGoForward());
      add("reload", "Reload");
      separator();
      add("savePage", "Save Page As…", CanSavePage());
      add("find", "Find on Page…");
      add("selectAll", "Select All");
      if (CanViewSource()) {
        add("viewSource", "View Source");
      }
      separator();
    }
    add("inspect", "Inspect");
    // What was clicked, for the shell's own items (Open in Space, Copy clean
    // link): the link's address as the page wrote it, the image's (none for
    // a data: image) and the selected text, at most 1000 characters.
    const GURL& link_url = params_.unfiltered_link_url.is_valid()
                               ? params_.unfiltered_link_url
                               : params_.link_url;
    Show(base::DictValue()
             .Set("type", "menu")
             .Set("tab", TabIdOf(contents))
             .Set("x", params_.x)
             .Set("y", params_.y)
             .Set("link", link ? link_url.spec() : std::string())
             .Set("image", image && params_.src_url.is_valid() &&
                                   !params_.src_url.SchemeIs("data")
                               ? params_.src_url.spec()
                               : std::string())
             .Set("selection", base::UTF16ToUTF8(params_.selection_text.substr(
                                   0, kSelectionMax)))
             .Set("items", std::move(items)));
  }

  void Answer(const bridge::Answer& answer) override {
    // Only on the document it was asked from.
    if (answer.choice && document_.Frame()) {
      Run(*answer.choice);
    }
  }

 private:
  content::WebContents* Contents() {
    content::RenderFrameHost* frame = content::RenderFrameHost::FromID(frame_);
    return frame ? content::WebContents::FromRenderFrameHost(frame) : nullptr;
  }

  bool CanSavePage() {
    content::WebContents* contents = Contents();
    return contents && contents->IsSavable();
  }

  // With "Ask where to save each file" on, Chrome's own Save Page As: its
  // file picker is the shell's chooser (dashi_file_chooser.cc), and it
  // suggests one MHTML file (the engine passes --save-page-as-mhtml).
  // Otherwise into the folder Chrome saves pages in (the downloads folder
  // unless the person picked another), as one MHTML file named after the
  // page, without asking. Either shows in the downloads as it saves.
  static void SavePage(content::WebContents* contents) {
    Profile* profile =
        Profile::FromBrowserContext(contents->GetBrowserContext());
    if (DownloadPrefs::FromBrowserContext(profile)->PromptForDownload()) {
      contents->OnSavePage();
      return;
    }
    base::FilePath::StringType name =
        base::UTF16ToUTF8(contents->GetTitle()).substr(0, 120);
    if (name.empty()) {
      name = contents->GetLastCommittedURL().host();
    }
    base::i18n::ReplaceIllegalCharactersInPath(&name, '_');
    if (name.empty()) {
      name = "page";
    }
    const base::FilePath path = DownloadPrefs::FromBrowserContext(profile)
                                    ->SaveFilePath()
                                    .Append(name)
                                    .AddExtension("mhtml");
    base::ThreadPool::PostTaskAndReplyWithResult(
        FROM_HERE, {base::MayBlock()},
        base::BindOnce(
            [](const base::FilePath& path) {
              // A new profile's folder may not be there yet.
              base::CreateDirectory(path.DirName());
              return base::GetUniquePath(path);
            },
            path),
        base::BindOnce(
            [](base::WeakPtr<content::WebContents> contents,
               const base::FilePath& unique) {
              if (contents && !unique.empty()) {
                contents->SavePage(unique, unique.DirName(),
                                   content::SAVE_PAGE_TYPE_AS_MHTML);
              }
            },
            contents->GetWeakPtr()));
  }

  bool CanViewSource() const {
    return params_.page_url.is_valid() &&
           !params_.page_url.SchemeIs(content::kViewSourceScheme);
  }

  // The referrer Chrome's own menu sends for `url` (its CreateReferrer): the
  // clicked frame's address, never the top page's, as far as the frame's
  // referrer policy lets it go; none for a rel=noreferrer link, which Blink
  // gives the policy kNever.
  content::Referrer ReferrerFor(const GURL& url) const {
    return content::Referrer::SanitizeForRequest(
        url, content::Referrer(params_.frame_url.GetAsReferrer(),
                               params_.referrer_policy));
  }

  // A link opened as Chrome's menu opens one (RenderViewContextMenuBase::
  // GetOpenURLParamsWithExtraHeaders): from the clicked frame, its origin the
  // initiator, with ReferrerFor's referrer.
  content::OpenURLParams FromFrame(const GURL& url,
                                   WindowOpenDisposition disposition) const {
    content::OpenURLParams open = content::OpenURLParams::CreateBrowserInitiated(
        url, disposition, ui::PAGE_TRANSITION_LINK, ReferrerFor(url),
        /*started_from_context_menu=*/true);
    open.initiator_origin = params_.frame_origin;
    if (content::RenderFrameHost* frame =
            content::RenderFrameHost::FromID(frame_)) {
      open.source_render_process_id = frame->GetProcess()->GetDeprecatedID();
      open.source_render_frame_id = frame->GetRoutingID();
      open.initiator_frame_token = frame->GetFrameToken();
      open.initiator_process_id = frame->GetProcess()->GetDeprecatedID();
      open.source_site_instance = frame->GetSiteInstance();
    }
    return open;
  }

  // A link or an image in a new tab of the tab's own window, from the frame.
  void OpenInNewTab(const GURL& url) {
    content::WebContents* contents = Contents();
    tabs::TabInterface* tab =
        contents ? tabs::TabInterface::MaybeGetFromContents(contents) : nullptr;
    if (!tab || !url.is_valid()) {
      return;
    }
    NavigateParams params(tab->GetBrowserWindowInterface(), url,
                          ui::PAGE_TRANSITION_LINK);
    params.FillNavigateParamsFromOpenURLParams(
        FromFrame(url, WindowOpenDisposition::kNewBackgroundTab));
    Navigate(&params);
  }

  // The page's source in a new tab in front, as the shell's own: no referrer.
  void OpenSource(const GURL& url) {
    content::WebContents* contents = Contents();
    tabs::TabInterface* tab =
        contents ? tabs::TabInterface::MaybeGetFromContents(contents) : nullptr;
    if (!tab || !url.is_valid()) {
      return;
    }
    NavigateParams params(tab->GetBrowserWindowInterface(), url,
                          ui::PAGE_TRANSITION_LINK);
    params.disposition = WindowOpenDisposition::kNewForegroundTab;
    Navigate(&params);
  }

  // A download from the clicked frame, with ReferrerFor's referrer, as
  // Chrome's Save link as sends it (ExecSaveLinkAs).
  std::unique_ptr<download::DownloadUrlParameters> DownloadFromFrame(
      const GURL& url,
      const net::NetworkTrafficAnnotationTag& annotation) const {
    content::RenderFrameHost* frame = content::RenderFrameHost::FromID(frame_);
    if (!frame) {
      return nullptr;
    }
    std::unique_ptr<download::DownloadUrlParameters> download =
        frame->CreateDownloadUrlParameters(url, annotation);
    const content::Referrer referrer = ReferrerFor(url);
    download->set_referrer(referrer.url);
    download->set_referrer_policy(
        content::Referrer::ReferrerPolicyForUrlRequest(referrer.policy));
    download->set_referrer_encoding(params_.frame_charset);
    download->set_download_source(download::DownloadSource::CONTEXT_MENU);
    return download;
  }

  // Save Link As: a download that asks where to save it, as Chrome's does
  // (the shell's file chooser when it answers Chrome's, docs/bridge.md).
  void SaveAsking(content::WebContents* contents, const GURL& url) {
    static constexpr net::NetworkTrafficAnnotationTag kSaveLink =
        net::DefineNetworkTrafficAnnotation("toasti_save_link", R"(
          semantics {
            sender: "Toasti's context menu"
            description: "Saves what a link points to, asking where."
            trigger: "The person picks Save link as in a link's context menu."
            data: "The link's URL, and the referrer the frame's policy allows."
            destination: WEBSITE
          }
          policy {
            cookies_allowed: YES
            cookies_store: "user"
            setting: "None: the person asked for it."
            policy_exception_justification: "Not implemented."
          })");
    std::unique_ptr<download::DownloadUrlParameters> download =
        DownloadFromFrame(url, kSaveLink);
    if (!download) {
      return;
    }
    download->set_suggested_name(params_.suggested_filename);
    download->set_prompt(true);
    contents->GetBrowserContext()->GetDownloadManager()->DownloadUrl(
        std::move(download));
  }

  // Into the downloads folder without asking where: Chrome's own Save
  // Image asks with a file chooser, which the shell doesn't draw yet.
  void SaveWithoutAsking(content::WebContents* contents, const GURL& url) {
    static constexpr net::NetworkTrafficAnnotationTag kSaveImage =
        net::DefineNetworkTrafficAnnotation("toasti_save_image", R"(
          semantics {
            sender: "Toasti's context menu"
            description: "Saves an image from the page to the downloads folder."
            trigger: "The person picks Save Image in the page's context menu."
            data: "The image's URL, and the referrer the frame's policy allows."
            destination: WEBSITE
          }
          policy {
            cookies_allowed: YES
            cookies_store: "user"
            setting: "None: the person asked for it."
            policy_exception_justification: "Not implemented."
          })");
    std::unique_ptr<download::DownloadUrlParameters> download =
        DownloadFromFrame(url, kSaveImage);
    if (!download) {
      return;
    }
    // As Chrome asks for an image it saves (ExecSaveAs).
    download->add_request_header(net::HttpRequestHeaders::kAccept,
                                 blink::network_utils::ImageAcceptHeader());
    download->set_prompt(false);
    contents->GetBrowserContext()->GetDownloadManager()->DownloadUrl(
        std::move(download));
  }

  static void CopyText(const GURL& url) {
    ui::ScopedClipboardWriter(ui::ClipboardBuffer::kCopyPaste)
        .WriteText(base::UTF8ToUTF16(url.spec()));
  }

  void Run(const std::string& choice) {
    content::WebContents* contents = Contents();
    content::RenderFrameHost* frame = content::RenderFrameHost::FromID(frame_);
    if (!contents || !frame) {
      return;
    }
    if (choice == "openLinkInNewTab") {
      OpenInNewTab(params_.link_url);
    } else if (choice == "openLinkInGlance" || choice == "openLinkInSplit") {
      ShellUi* ui = ShellUi::Get();
      if (ui && params_.link_url.SchemeIsHTTPOrHTTPS()) {
        Panes& panes = ui->bridge()->panes();
        const content::OpenURLParams link = FromFrame(
            params_.link_url, WindowOpenDisposition::kNewForegroundTab);
        if (choice == "openLinkInGlance") {
          panes.Glance(link);
        } else {
          panes.PaneLink(link);
        }
      }
    } else if (choice == "saveLinkAs") {
      if (params_.link_url.SchemeIsHTTPOrHTTPS()) {
        SaveAsking(contents, params_.link_url);
      }
    } else if (choice == "copyLink") {
      CopyText(params_.unfiltered_link_url.is_valid()
                   ? params_.unfiltered_link_url
                   : params_.link_url);
    } else if (choice == "openImageInNewTab") {
      OpenInNewTab(params_.src_url);
    } else if (choice == "saveImage") {
      if (params_.src_url.SchemeIsHTTPOrHTTPS()) {
        SaveWithoutAsking(contents, params_.src_url);
      } else {
        // data: and blob: images only the renderer has; Chrome asks where.
        frame->SaveImageAt(params_.x, params_.y);
      }
    } else if (choice == "copyImage") {
      frame->CopyImageAt(params_.x, params_.y);
    } else if (choice == "copyImageAddress") {
      CopyText(params_.src_url);
    } else if (choice == "cut") {
      contents->Cut();
    } else if (choice == "copy") {
      contents->Copy();
    } else if (choice == "paste") {
      contents->Paste();
    } else if (choice == "selectAll") {
      contents->SelectAll();
    } else if (choice == "back") {
      if (contents->GetController().CanGoBack()) {
        contents->GetController().GoBack();
      }
    } else if (choice == "forward") {
      if (contents->GetController().CanGoForward()) {
        contents->GetController().GoForward();
      }
    } else if (choice == "reload") {
      contents->GetController().Reload(content::ReloadType::NORMAL, true);
    } else if (choice == "savePage") {
      if (contents->IsSavable()) {
        SavePage(contents);
      }
    } else if (choice == "find") {
      if (ShellUi* ui = ShellUi::Get()) {
        ui->Show("find");
      }
    } else if (choice == "viewSource") {
      if (CanViewSource()) {
        OpenSource(GURL(base::StrCat(
            {content::kViewSourceScheme, ":", params_.page_url.spec()})));
      }
    } else if (choice == "inspect") {
      DevToolsWindow::InspectElement(frame, params_.x, params_.y);
    }
  }

  content::GlobalRenderFrameHostId frame_;
  content::ContextMenuParams params_;
  DocumentWatch document_;
};

// ---------------------------------------------------------------------------
// <select> popups.

class SelectPopup : public ShellUi::Request {
 public:
  SelectPopup(content::RenderFrameHost& frame,
              mojo::PendingRemote<blink::mojom::PopupMenuClient> client)
      : client_(std::move(client)),
        document_(frame,
                  base::BindOnce(&SelectPopup::End, base::Unretained(this))) {}

  ~SelectPopup() override {
    if (client_.is_bound()) {
      client_->DidCancel();
    }
  }

  void Open(content::WebContents* contents,
            const gfx::Rect& bounds,
            int selected_item,
            const std::vector<blink::mojom::MenuItemPtr>& items,
            bool multiple) {
    // The page took the popup back (it closed the <select>, or went away).
    client_.set_disconnect_handler(
        base::BindOnce(&SelectPopup::Withdraw, base::Unretained(this)));
    base::ListValue list;
    for (const blink::mojom::MenuItemPtr& item : items) {
      std::string_view kind = "option";
      if (item->type == blink::mojom::MenuItem::Type::kGroup) {
        kind = "group";
      } else if (item->type == blink::mojom::MenuItem::Type::kSeparator) {
        kind = "separator";
      }
      list.Append(base::DictValue()
                      .Set("label", item->label.value_or(std::string()))
                      .Set("kind", kind)
                      .Set("enabled", item->enabled)
                      .Set("checked", item->checked));
    }
    Show(base::DictValue()
             .Set("type", "select")
             .Set("tab", TabIdOf(contents))
             .Set("x", bounds.x())
             .Set("y", bounds.y())
             .Set("width", bounds.width())
             .Set("height", bounds.height())
             .Set("selected", selected_item)
             .Set("multiple", multiple)
             .Set("items", std::move(list)));
  }

  void Answer(const bridge::Answer& answer) override {
    if (!client_.is_bound()) {
      return;
    }
    if (answer.indices && document_.Frame()) {
      client_->DidAcceptIndices(*answer.indices);
    } else {
      client_->DidCancel();
    }
    client_.reset();
  }

 private:
  mojo::Remote<blink::mojom::PopupMenuClient> client_;
  DocumentWatch document_;
};

// ---------------------------------------------------------------------------
// JavaScript dialogs.

std::string_view DialogKind(content::JavaScriptDialogType type) {
  switch (type) {
    case content::JAVASCRIPT_DIALOG_TYPE_ALERT:
      return "alert";
    case content::JAVASCRIPT_DIALOG_TYPE_CONFIRM:
      return "confirm";
    case content::JAVASCRIPT_DIALOG_TYPE_PROMPT:
      return "prompt";
  }
  return "alert";
}

base::DictValue DialogMessage(content::WebContents* contents,
                              std::string_view kind,
                              const std::u16string& title,
                              const std::u16string& message,
                              const std::u16string& default_text) {
  return base::DictValue()
      .Set("type", "dialog")
      .Set("tab", TabIdOf(contents))
      .Set("kind", kind)
      .Set("title", base::UTF16ToUTF8(title))
      .Set("message", base::UTF16ToUTF8(message))
      .Set("default", base::UTF16ToUTF8(default_text));
}

// alert, confirm and prompt: a sheet over the page.
class TabDialog : public javascript_dialogs::TabModalDialogView,
                  public ShellUi::Request {
 public:
  TabDialog(content::JavaScriptDialogManager::DialogClosedCallback callback,
            base::OnceClosure force_closed)
      : callback_(std::move(callback)), force_closed_(std::move(force_closed)) {}

  void Open(content::WebContents* contents,
            content::JavaScriptDialogType type,
            const std::u16string& title,
            const std::u16string& message,
            const std::u16string& default_text) {
    Show(DialogMessage(contents, DialogKind(type), title, message,
                       default_text));
  }

  base::WeakPtr<TabDialog> GetWeakPtr() {
    return dialog_weak_factory_.GetWeakPtr();
  }

  // javascript_dialogs::TabModalDialogView:
  void CloseDialogWithoutCallback() override {
    callback_.Reset();
    force_closed_.Reset();
    Finish();
  }
  std::u16string GetUserInput() override { return input_; }

  // ShellUi::Request:
  void Answer(const bridge::Answer& answer) override {
    input_ = answer.text;
    if (answer.accept) {
      if (callback_) {
        std::move(callback_).Run(*answer.accept, answer.text);
      }
    } else if (force_closed_) {
      // Dismissed without an answer, as a Views dialog closed by its window.
      std::move(force_closed_).Run();
    }
    Finish();
  }

 private:
  void Finish() {
    if (finishing_) {
      return;
    }
    finishing_ = true;
    dialog_weak_factory_.InvalidateWeakPtrs();
    base::SequencedTaskRunner::GetCurrentDefault()->DeleteSoon(FROM_HERE,
                                                               this);
  }

  content::JavaScriptDialogManager::DialogClosedCallback callback_;
  base::OnceClosure force_closed_;
  std::u16string input_;
  bool finishing_ = false;
  base::WeakPtrFactory<TabDialog> dialog_weak_factory_{this};
};

// beforeunload (and any other app-modal dialog): the same sheet. It owns its
// controller, as the Views dialog does.
class AppDialog : public javascript_dialogs::AppModalDialogView,
                  public ShellUi::Request {
 public:
  explicit AppDialog(
      std::unique_ptr<javascript_dialogs::AppModalDialogController> controller)
      : controller_(std::move(controller)) {}

  static javascript_dialogs::AppModalDialogView* Create(
      std::unique_ptr<javascript_dialogs::AppModalDialogController>
          controller) {
    return new AppDialog(std::move(controller));
  }

  // javascript_dialogs::AppModalDialogView:
  void ShowAppModalDialog() override {
    showing_ = true;
    const bool unload = controller_->is_before_unload_dialog();
    std::string_view kind =
        unload ? "beforeunload"
               : DialogKind(controller_->javascript_dialog_type());
    Show(DialogMessage(controller_->web_contents(), kind, controller_->title(),
                       controller_->message_text(),
                       controller_->default_prompt_text())
             .Set("reload", controller_->is_reload()));
  }
  void ActivateAppModalDialog() override {}
  void CloseAppModalDialog() override { Finish(/*accept=*/false, {}); }
  void AcceptAppModalDialog() override { Finish(/*accept=*/true, {}); }
  void CancelAppModalDialog() override { Finish(/*accept=*/false, {}); }
  bool IsShowing() const override { return showing_; }

  // ShellUi::Request:
  void Answer(const bridge::Answer& answer) override {
    Finish(answer.accept.value_or(false), answer.text);
  }

 private:
  void Finish(bool accept, const std::u16string& text) {
    if (done_) {
      return;
    }
    done_ = true;
    showing_ = false;
    Withdraw();
    if (accept) {
      controller_->OnAccept(text, /*suppress_js_messages=*/false);
    } else {
      controller_->OnCancel(/*suppress_js_messages=*/false);
    }
    base::SequencedTaskRunner::GetCurrentDefault()->DeleteSoon(FROM_HERE,
                                                               this);
  }

  std::unique_ptr<javascript_dialogs::AppModalDialogController> controller_;
  bool showing_ = false;
  bool done_ = false;
};

// ---------------------------------------------------------------------------
// HTTP logins.

class ShellLogin : public LoginHandler, public ShellUi::Request {
 public:
  ShellLogin(const net::AuthChallengeInfo& auth_info,
             content::WebContents* web_contents,
             content::LoginDelegate::LoginAuthRequiredCallback callback)
      : LoginHandler(auth_info, web_contents, std::move(callback)) {}

  // ShellUi::Request:
  void Answer(const bridge::Answer& answer) override {
    if (answer.username) {
      SetAuth(*answer.username, answer.password);
    } else {
      CancelAuth(/*notify_others=*/true);
    }
  }

 protected:
  // LoginHandler:
  bool BuildViewImpl(const std::u16string& authority,
                     const std::u16string& explanation,
                     LoginModelData* login_model_data) override {
    Show(base::DictValue()
             .Set("type", "auth")
             .Set("tab", TabIdOf(web_contents()))
             .Set("authority", base::UTF16ToUTF8(authority))
             .Set("explanation", base::UTF16ToUTF8(explanation))
             .Set("proxy", auth_info().is_proxy));
    return true;
  }
  void CloseDialog() override { Withdraw(); }
};

// ---------------------------------------------------------------------------
// Permission prompts: critical-only consent. The shell asks for the camera,
// the microphone, the location and reading the clipboard; a notification
// request is held quietly (it tells the site nothing, and stays "ask"
// until the person answers it). Anything else is dismissed unasked.

std::optional<std::string_view> PermissionKind(permissions::RequestType type) {
  switch (type) {
    case permissions::RequestType::kCameraStream:
      return "camera";
    case permissions::RequestType::kMicStream:
      return "microphone";
    case permissions::RequestType::kGeolocation:
      return "location";
    case permissions::RequestType::kNotifications:
      return "notifications";
    case permissions::RequestType::kClipboard:
      return "clipboard";
    default:
      return std::nullopt;
  }
}

class PermissionPrompt : public permissions::PermissionPrompt,
                         public ShellUi::Request {
 public:
  PermissionPrompt(content::WebContents* contents,
                   permissions::PermissionPrompt::Delegate* delegate)
      : delegate_(delegate->GetWeakPtr()) {
    base::ListValue kinds;
    bool quiet = true;
    for (const auto& request : delegate->Requests()) {
      std::optional<std::string_view> kind =
          PermissionKind(request->request_type());
      if (!kind) {
        // Not something Toasti asks about.
        kinds.clear();
        break;
      }
      quiet = quiet && *kind == "notifications";
      kinds.Append(*kind);
    }
    if (kinds.empty()) {
      // Answered after the manager has its prompt.
      base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
          FROM_HERE,
          base::BindOnce(&PermissionPrompt::Decide,
                         prompt_weak_factory_.GetWeakPtr(),
                         "dismiss"));
      return;
    }
    Show(base::DictValue()
             .Set("type", "permission")
             .Set("tab", TabIdOf(contents))
             .Set("origin", delegate->GetRequestingOrigin().spec())
             .Set("kinds", std::move(kinds))
             .Set("quiet", quiet));
  }

  // ShellUi::Request:
  void Answer(const bridge::Answer& answer) override {
    // A quiet request the person put away stays pending: it tells the site
    // nothing.
    if (IsDismissed(answer)) {
      return;
    }
    Decide(*answer.decision);
  }

  // permissions::PermissionPrompt:
  bool UpdateAnchor() override { return true; }
  TabSwitchingBehavior GetTabSwitchingBehavior() override {
    return kKeepPromptAlive;
  }
  permissions::PermissionPromptDisposition GetPromptDisposition()
      const override {
    return permissions::PermissionPromptDisposition::ANCHORED_BUBBLE;
  }
  bool IsAskPrompt() const override { return true; }
  std::optional<gfx::Rect> GetViewBoundsInScreen() const override {
    return std::nullopt;
  }
  std::vector<permissions::ElementAnchoredBubbleVariant> GetPromptVariants()
      const override {
    return {};
  }
  std::optional<permissions::feature_params::PermissionElementPromptPosition>
  GetPromptPosition() const override {
    return std::nullopt;
  }

 private:
  void Decide(const std::string& decision) {
    // The manager destroys this prompt as it decides.
    base::WeakPtr<permissions::PermissionPrompt::Delegate> delegate = delegate_;
    if (!delegate) {
      return;
    }
    const PromptOptions options = std::monostate();
    if (decision == "allow") {
      delegate->Accept(options);
    } else if (decision == "allowOnce") {
      delegate->AcceptThisTime(options);
    } else if (decision == "block") {
      delegate->Deny(options);
    } else {
      delegate->Dismiss(options);
    }
  }

  base::WeakPtr<permissions::PermissionPrompt::Delegate> delegate_;
  base::WeakPtrFactory<PermissionPrompt> prompt_weak_factory_{this};
};

std::unique_ptr<permissions::PermissionPrompt> CreatePermissionPrompt(
    content::WebContents* contents,
    permissions::PermissionPrompt::Delegate* delegate) {
  return std::make_unique<PermissionPrompt>(contents, delegate);
}

// ---------------------------------------------------------------------------
// Date, time and colour pickers: Blink asks with the DashiShellPickers
// feature (third_party/blink/.../dashi_picker.h), one per field opened.

class ShellPicker : public blink::mojom::DashiPicker, public ShellUi::Request {
 public:
  explicit ShellPicker(content::RenderFrameHost& frame)
      : frame_(frame.GetGlobalId()) {}

  ~ShellPicker() override { Reply(false, std::string()); }

  // blink::mojom::DashiPicker:
  void Open(blink::mojom::DashiPickerParamsPtr request,
            OpenCallback callback) override {
    static constexpr auto kKinds = base::MakeFixedFlatSet<std::string_view>(
        {"date", "time", "datetime-local", "month", "week", "color"});
    // A newer request replaces one still open.
    Reply(false, std::string());
    Withdraw();
    document_.reset();
    callback_ = std::move(callback);
    content::RenderFrameHost* frame = content::RenderFrameHost::FromID(frame_);
    content::WebContents* contents =
        frame ? content::WebContents::FromRenderFrameHost(frame) : nullptr;
    if (!contents || !kKinds.contains(request->kind)) {
      Reply(false, std::string());
      return;
    }
    // Put away when the page goes or hides, as Chrome's own pickers are.
    document_.emplace(*frame, base::BindOnce(&ShellPicker::Close,
                                             base::Unretained(this)));
    // The field in the page's coordinates, as the shell places popups.
    gfx::Rect field = request->anchor;
    if (content::RenderWidgetHostView* view =
            contents->GetRenderWidgetHostView()) {
      field.Offset(-view->GetViewBounds().OffsetFromOrigin());
    }
    Show(base::DictValue()
             .Set("type", "picker")
             .Set("tab", TabIdOf(contents))
             .Set("kind", request->kind)
             .Set("value", request->value)
             .Set("min", request->min)
             .Set("max", request->max)
             .Set("step", request->step)
             .Set("x", field.x())
             .Set("y", field.y())
             .Set("width", field.width())
             .Set("height", field.height()));
  }

  void Close() override {
    Reply(false, std::string());
    Withdraw();
  }

  // ShellUi::Request:
  void Answer(const bridge::Answer& answer) override {
    if (answer.value && document_ && document_->Frame()) {
      Reply(true, *answer.value);
    } else {
      Reply(false, std::string());
    }
  }

 private:
  void Reply(bool chosen, const std::string& value) {
    if (callback_) {
      std::move(callback_).Run(chosen, value);
    }
  }

  content::GlobalRenderFrameHostId frame_;
  OpenCallback callback_;
  std::optional<DocumentWatch> document_;
};

void BindPickerForShell(
    content::RenderFrameHost* frame,
    mojo::PendingReceiver<blink::mojom::DashiPicker> receiver) {
  // Lives as long as Blink's end: the field's picker.
  mojo::MakeSelfOwnedReceiver(
      std::make_unique<ShellPicker>(*frame), std::move(receiver));
}

void ShowSelectInShell(
    content::RenderFrameHost* frame,
    mojo::PendingRemote<blink::mojom::PopupMenuClient> client,
    const gfx::Rect& bounds,
    int selected_item,
    std::vector<blink::mojom::MenuItemPtr> items,
    bool allow_multiple_selection) {
  if (ShellUi* ui = ShellUi::Get()) {
    ui->ShowSelect(frame, std::move(client), bounds, selected_item,
                   std::move(items), allow_multiple_selection);
    return;
  }
  mojo::Remote<blink::mojom::PopupMenuClient>(std::move(client))->DidCancel();
}

// Chrome's infobars don't show under the shell (`ShowInfoBarsInPage`); this
// says in chrome.log which ones Chrome added, so the ones worth showing can
// come to the shell. Lives as long as the browser process.
class HiddenInfoBarLog : public infobars::InfoBarManager::Observer {
 public:
  static HiddenInfoBarLog& Get() {
    static base::NoDestructor<HiddenInfoBarLog> log;
    return *log;
  }

  // Logs `manager`'s infobars from now on, and those it has already (Chrome
  // adds its startup ones before the shell says hello).
  void Watch(infobars::InfoBarManager* manager) {
    if (!manager || !watched_.insert(manager).second) {
      return;
    }
    manager->AddObserver(this);
    for (infobars::InfoBar* infobar : manager->infobars()) {
      OnInfoBarAdded(infobar);
    }
  }

  // infobars::InfoBarManager::Observer:
  void OnInfoBarAdded(infobars::InfoBar* infobar) override {
    const infobars::InfoBarDelegate* delegate = infobar->delegate();
    const ConfirmInfoBarDelegate* confirm =
        delegate->AsConfirmInfoBarDelegate();
    LOG(WARNING) << "dashi: hid Chrome's infobar " << delegate->GetIdentifier()
                 << (confirm && confirm->GetButtons() !=
                                    ConfirmInfoBarDelegate::BUTTON_NONE
                         ? " (with buttons)"
                         : "")
                 << ": "
                 << (confirm ? base::UTF16ToUTF8(confirm->GetMessageText())
                             : std::string());
  }
  void OnManagerWillBeDestroyed(infobars::InfoBarManager* manager) override {
    manager->RemoveObserver(this);
    watched_.erase(manager);
  }

 private:
  friend class base::NoDestructor<HiddenInfoBarLog>;
  HiddenInfoBarLog() = default;

  base::flat_set<raw_ptr<infobars::InfoBarManager>> watched_;
};

}  // namespace

// ---------------------------------------------------------------------------

ShellUi::Request::Request() = default;

ShellUi::Request::~Request() {
  Withdraw();
}

void ShellUi::Request::Show(base::DictValue message) {
  ShellUi* ui = ShellUi::Get();
  if (!ui) {
    // No shell to ask: dismissed.
    base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
        FROM_HERE, base::BindOnce(
                       [](base::WeakPtr<Request> request) {
                         if (request) {
                           request->Answer(bridge::Answer());
                         }
                       },
                       weak_factory_.GetWeakPtr()));
    return;
  }
  id_ = ui->Add(this);
  ui->Send(std::move(message).Set("id", id_));
}

void ShellUi::Request::End() {
  Withdraw();
  // Let go after this call (the watch that ends it is its own).
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(
                     [](base::WeakPtr<Request> request) {
                       if (request && g_shell_ui) {
                         g_shell_ui->owned_.erase(request.get());
                       }
                     },
                     weak_factory_.GetWeakPtr()));
}

void ShellUi::Request::Withdraw() {
  if (id_ == 0) {
    return;
  }
  const int32_t id = id_;
  id_ = 0;
  if (ShellUi* ui = ShellUi::Get()) {
    ui->Remove(id, /*tell_shell=*/true);
  }
}

ShellUi::ShellUi(DashiBridge* bridge) : bridge_(bridge) {
  g_shell_ui = this;
  content::SetDashiPopupMenuHandler(base::BindRepeating(&ShowSelectInShell));
  content::SetDashiPickerBinder(base::BindRepeating(&BindPickerForShell));
  javascript_dialogs::AppModalDialogManager::GetInstance()
      ->SetNativeDialogFactory(base::BindRepeating(&AppDialog::Create));
  // Chrome's file dialogs ask the shell (dashi_file_chooser.cc).
  ui::SelectFileDialog::SetFactory(MakeShellFileDialogFactory());
}

ShellUi::~ShellUi() {
  DismissAll();
  content::SetDashiPopupMenuHandler(content::DashiPopupMenuHandler());
  content::SetDashiPickerBinder(content::DashiPickerBinder());
  // Back to the desktop's file dialogs.
  ui::SelectFileDialog::SetFactory(nullptr);
  g_shell_ui = nullptr;
}

// static
ShellUi* ShellUi::Get() {
  // Without a shell to answer, Chrome's requests are dismissed.
  return g_shell_ui && g_shell_ui->bridge_->connected() ? g_shell_ui
                                                        : nullptr;
}

int32_t ShellUi::Add(Request* request) {
  const int32_t id = next_id_++;
  open_[id] = request->weak_factory_.GetWeakPtr();
  return id;
}

void ShellUi::Remove(int32_t id, bool tell_shell) {
  if (open_.erase(id) && tell_shell) {
    Send(base::DictValue().Set("type", "dismiss").Set("id", id));
  }
}

void ShellUi::Show(std::string_view what) {
  Send(base::DictValue().Set("type", "show").Set("what", what));
}

void ShellUi::ShowExclusiveAccess(std::string_view kind,
                                  std::string_view origin) {
  Send(base::DictValue()
           .Set("type", "exclusiveAccess")
           .Set("kind", kind)
           .Set("origin", origin));
}

void ShellUi::Send(base::DictValue message) {
  bridge_->WriteMessage(std::move(message));
}

void ShellUi::Own(std::unique_ptr<Request> request) {
  Request* key = request.get();
  owned_[key] = std::move(request);
}

void ShellUi::OnAnswer(const bridge::Answer& answer) {
  auto it = open_.find(answer.id);
  if (it == open_.end()) {
    return;  // already gone
  }
  base::WeakPtr<Request> request = it->second;
  open_.erase(it);
  if (!request) {
    return;
  }
  request->id_ = 0;  // answered: nothing to withdraw
  Request* raw = request.get();
  raw->Answer(answer);
  // A menu or a <select> is done once answered.
  owned_.erase(raw);
}

void ShellUi::DismissAll() {
  std::vector<int32_t> ids;
  for (const auto& [id, request] : open_) {
    ids.push_back(id);
  }
  for (int32_t id : ids) {
    bridge::Answer dismissed;
    dismissed.id = id;
    OnAnswer(dismissed);
  }
}

void ShellUi::OnTabAdded(content::WebContents* contents) {
  if (auto* manager =
          permissions::PermissionRequestManager::FromWebContents(contents)) {
    // Every prompt of this tab is the shell's.
    manager->set_view_factory_for_testing(
        base::BindRepeating(&CreatePermissionPrompt));
  }
  HiddenInfoBarLog::Get().Watch(
      infobars::ContentInfoBarManager::FromWebContents(contents));
}

bool ShellUi::ShowContextMenu(content::RenderFrameHost& frame,
                              const content::ContextMenuParams& params) {
  // A newer gesture replaces the menu or list still open.
  owned_.clear();
  auto menu = std::make_unique<ContextMenu>(frame, params);
  ContextMenu* raw = menu.get();
  Own(std::move(menu));
  raw->Open();
  return true;
}

void ShellUi::ShowSelect(
    content::RenderFrameHost* frame,
    mojo::PendingRemote<blink::mojom::PopupMenuClient> client,
    const gfx::Rect& bounds,
    int selected_item,
    std::vector<blink::mojom::MenuItemPtr> items,
    bool allow_multiple_selection) {
  owned_.clear();
  auto popup = std::make_unique<SelectPopup>(*frame, std::move(client));
  SelectPopup* raw = popup.get();
  Own(std::move(popup));
  raw->Open(content::WebContents::FromRenderFrameHost(frame), bounds,
            selected_item, items, allow_multiple_selection);
}

bool ShellDrawsDialogs() {
  static const bool draws =
      base::CommandLine::ForCurrentProcess()->HasSwitch(kDashiBridgeSocket);
  return draws;
}

bool ShowInfoBarsInPage() {
  return !ShellDrawsDialogs();
}

bool ShellTakesCommand(int id) {
  ShellUi* ui = ShellUi::Get();
  if (!ui) {
    return false;
  }
  static constexpr auto kShown = base::MakeFixedFlatMap<int, std::string_view>({
      {IDC_SHOW_HISTORY, "history"},
      {IDC_SHOW_DOWNLOADS, "downloads"},
      {IDC_FIND, "find"},
      {IDC_FIND_NEXT, "findNext"},
      {IDC_FIND_PREVIOUS, "findPrevious"},
      {IDC_FOCUS_LOCATION, "address"},
      {IDC_FOCUS_SEARCH, "address"},
      {IDC_NEW_TAB, "newTab"},
      {IDC_OPTIONS, "settings"},
      {IDC_CLEAR_BROWSING_DATA, "clearBrowsingData"},
  });
  auto shown = kShown.find(id);
  if (shown == kShown.end()) {
    return false;
  }
  ui->Show(shown->second);
  return true;
}

bool ShowExclusiveAccessInShell(const ExclusiveAccessBubbleParams& params) {
  if (!ShellDrawsDialogs()) {
    return false;
  }
  // A download's notice alone keeps what the shell shows.
  if (params.has_download &&
      params.type == EXCLUSIVE_ACCESS_BUBBLE_TYPE_NONE) {
    return true;
  }
  static constexpr auto kKinds =
      base::MakeFixedFlatMap<ExclusiveAccessBubbleType, std::string_view>({
          {EXCLUSIVE_ACCESS_BUBBLE_TYPE_NONE, "none"},
          {EXCLUSIVE_ACCESS_BUBBLE_TYPE_FULLSCREEN_EXIT_INSTRUCTION,
           "fullscreen"},
          {EXCLUSIVE_ACCESS_BUBBLE_TYPE_FULLSCREEN_POINTERLOCK_EXIT_INSTRUCTION,
           "fullscreenPointerLock"},
          {EXCLUSIVE_ACCESS_BUBBLE_TYPE_POINTERLOCK_EXIT_INSTRUCTION,
           "pointerLock"},
          {EXCLUSIVE_ACCESS_BUBBLE_TYPE_KEYBOARD_LOCK_EXIT_INSTRUCTION,
           "keyboardLock"},
          {EXCLUSIVE_ACCESS_BUBBLE_TYPE_BROWSER_FULLSCREEN_EXIT_INSTRUCTION,
           "browserFullscreen"},
          {EXCLUSIVE_ACCESS_BUBBLE_TYPE_EXTENSION_FULLSCREEN_EXIT_INSTRUCTION,
           "browserFullscreen"},
      });
  auto kind = kKinds.find(params.type);
  if (ShellUi* ui = ShellUi::Get(); ui && kind != kKinds.end()) {
    ui->ShowExclusiveAccess(
        kind->second, params.origin.opaque() ? "" : params.origin.Serialize());
  }
  return true;
}

bool ShowContextMenuInShell(content::RenderFrameHost& frame,
                            const content::ContextMenuParams& params) {
  ShellUi* ui = ShellUi::Get();
  return ui && ui->ShowContextMenu(frame, params);
}

base::WeakPtr<javascript_dialogs::TabModalDialogView>
ShowJavaScriptDialogInShell(
    content::WebContents* alerting_web_contents,
    const std::u16string& title,
    content::JavaScriptDialogType dialog_type,
    const std::u16string& message_text,
    const std::u16string& default_prompt_text,
    content::JavaScriptDialogManager::DialogClosedCallback dialog_callback,
    base::OnceClosure dialog_force_closed_callback) {
  // It deletes itself once answered or closed.
  auto* dialog = new TabDialog(std::move(dialog_callback),
                               std::move(dialog_force_closed_callback));
  base::WeakPtr<TabDialog> weak = dialog->GetWeakPtr();
  dialog->Open(alerting_web_contents, dialog_type, title, message_text,
               default_prompt_text);
  return weak;
}

std::unique_ptr<LoginHandler> CreateLoginHandlerForShell(
    const net::AuthChallengeInfo& auth_info,
    content::WebContents* web_contents,
    content::LoginDelegate::LoginAuthRequiredCallback auth_required_callback) {
  return std::make_unique<ShellLogin>(auth_info, web_contents,
                                      std::move(auth_required_callback));
}

}  // namespace dashi
