// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#include "chrome/browser/dashi/dashi_extensions.h"

#include <memory>
#include <string>
#include <utility>

#include "base/files/file_path.h"
#include "base/functional/bind.h"
#include "base/location.h"
#include "base/logging.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "base/values.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/dashi/dashi_link.h"
#include "chrome/browser/extensions/extension_action_runner.h"
#include "chrome/browser/extensions/extension_install_prompt.h"
#include "chrome/browser/extensions/extension_tab_util.h"
#include "chrome/browser/extensions/extension_util.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ui/extensions/extension_enable_flow.h"
#include "chrome/common/pref_names.h"
#include "components/prefs/pref_service.h"
#include "extensions/browser/disable_reason.h"
#include "extensions/browser/extension_action.h"
#include "extensions/browser/extension_action_manager.h"
#include "extensions/browser/extension_prefs.h"
#include "extensions/browser/extension_registrar.h"
#include "extensions/browser/crx_installer.h"
#include "extensions/browser/extension_system.h"
#include "extensions/browser/install_prompt_data.h"
#include "extensions/browser/management_policy.h"
#include "extensions/browser/permissions/scripting_permissions_modifier.h"
#include "extensions/browser/ui_util.h"
#include "extensions/browser/uninstall_reason.h"
#include "extensions/browser/unpacked_installer.h"
#include "extensions/common/extension.h"
#include "extensions/common/extension_set.h"
#include "extensions/common/manifest.h"
#include "extensions/common/manifest_handlers/description_info.h"
#include "extensions/common/manifest_handlers/icons_handler.h"
#include "extensions/common/manifest_handlers/options_page_info.h"
#include "extensions/common/permissions/permission_set.h"

namespace dashi {

namespace {

using extensions::Extension;
using extensions::PermissionsManager;

// Where the extension may run, as chrome://extensions says it: "none" (it
// asks for no sites), "onClick", "onSpecificSites" (with `sites`) or
// "onAllSites"; and whether the person may change it.
void AddSiteAccess(Profile* profile,
                   const Extension& extension,
                   base::DictValue& out) {
  PermissionsManager* permissions = PermissionsManager::Get(profile);
  base::ListValue sites;
  std::string access = "none";
  const bool can_change = permissions->CanAffectExtension(extension);
  if (permissions->HasRequestedHostPermissions(extension)) {
    access = "onAllSites";
    if (can_change && permissions->HasWithheldHostPermissions(extension)) {
      std::unique_ptr<extensions::PermissionSet> granted =
          extensions::ExtensionPrefs::Get(profile)
              ->GetRuntimeGrantedPermissions(extension.id());
      if (!granted || granted->effective_hosts().is_empty()) {
        access = "onClick";
      } else if (!granted->ShouldWarnAllHosts(false)) {
        access = "onSpecificSites";
        for (const URLPattern& pattern : granted->effective_hosts()) {
          sites.Append(pattern.GetAsString());
        }
      }
    }
  }
  out.Set("siteAccess", access);
  out.Set("sites", std::move(sites));
  out.Set("siteAccessChangeable", can_change && access != "none");
}

base::DictValue Describe(Profile* profile,
                         const Extension& extension,
                         bool enabled) {
  extensions::ManagementPolicy* policy =
      extensions::ExtensionSystem::Get(profile)->management_policy();
  base::DictValue out;
  out.Set("id", extension.id());
  out.Set("name", extension.name());
  out.Set("description",
          extensions::DescriptionInfo::GetDescription(extension));
  out.Set("version", extension.GetVersionForDisplay());
  out.Set("enabled", enabled);
  // Chrome updates extensions by itself; an update that asks for more turns
  // the extension off until the person agrees (turning it on asks).
  out.Set("newPermissions",
          !enabled && extensions::ExtensionPrefs::Get(profile)->HasDisableReason(
                          extension.id(),
                          extensions::disable_reason::
                              DISABLE_PERMISSIONS_INCREASE));
  out.Set("fromWebStore", extension.from_webstore());
  // The icon's file in the extension's folder, for the shell's <Image>;
  // empty when it has none (the shell draws its own).
  const std::string& icon = extensions::IconsInfo::GetIcons(&extension).Get(
      48, ExtensionIconSet::Match::kBigger);
  out.Set("icon",
          icon.empty() ? std::string()
                       : extension.path().AppendASCII(icon).AsUTF8Unsafe());
  const bool unpacked =
      extensions::Manifest::IsUnpackedLocation(extension.location());
  out.Set("unpacked", unpacked);
  out.Set("path", unpacked ? extension.path().AsUTF8Unsafe() : std::string());
  out.Set("canDisable", policy->UserMayModifySettings(&extension, nullptr) &&
                            !policy->MustRemainEnabled(&extension, nullptr));
  out.Set("canRemove", policy->UserMayModifySettings(&extension, nullptr) &&
                           !policy->MustRemainInstalled(&extension, nullptr));
  if (extensions::ExtensionAction* action =
          extensions::ExtensionActionManager::Get(profile)->GetExtensionAction(
              extension)) {
    out.Set("action",
            base::DictValue().Set(
                "title", action->GetTitle(extensions::ExtensionAction::
                                              kDefaultTabId)));
  }
  // Its page is there only while it is on.
  if (enabled && extensions::OptionsPageInfo::HasOptionsPage(&extension)) {
    out.Set("optionsPage",
            extensions::OptionsPageInfo::GetOptionsPage(&extension).spec());
  }
  AddSiteAccess(profile, extension, out);
  return out;
}

}  // namespace

Extensions::Extensions(ShellLink* shell, Profile* profile)
    : shell_(shell), profile_(profile) {
  registry_.Observe(extensions::ExtensionRegistry::Get(profile));
  permissions_.Observe(PermissionsManager::Get(profile));
  prefs_.Init(profile->GetPrefs());
  prefs_.Add(prefs::kExtensionsUIDeveloperMode,
             base::BindRepeating(&Extensions::Schedule,
                                 weak_factory_.GetWeakPtr()));
  Schedule();
}

Extensions::~Extensions() = default;

void Extensions::OnExtensionLoaded(content::BrowserContext* context,
                                   const Extension* extension) {
  Schedule();
}

void Extensions::OnExtensionUnloaded(
    content::BrowserContext* context,
    const Extension* extension,
    extensions::UnloadedExtensionReason reason) {
  Schedule();
}

void Extensions::OnExtensionWillBeInstalled(
    content::BrowserContext* context,
    const Extension* extension,
    bool is_update,
    const std::string& old_name) {
  if (!is_update || !shell_->connected()) {
    return;
  }
  // An update, Chrome's own (every few hours, from where the extension came
  // from) or a reinstall: the shell can say so.
  const Extension* old =
      extensions::ExtensionRegistry::Get(profile_)->GetInstalledExtension(
          extension->id());
  LOG(INFO) << "Toasti bridge: extension " << extension->id() << " updated to "
            << extension->GetVersionForDisplay();
  shell_->WriteMessage(
      base::DictValue()
          .Set("type", "extensionUpdated")
          .Set("id", extension->id())
          .Set("name", extension->name())
          .Set("from", old ? old->GetVersionForDisplay() : std::string())
          .Set("to", extension->GetVersionForDisplay()));
}

void Extensions::OnExtensionInstalled(content::BrowserContext* context,
                                      const Extension* extension,
                                      bool is_update) {
  Schedule();
}

void Extensions::OnExtensionUninstalled(content::BrowserContext* context,
                                        const Extension* extension,
                                        extensions::UninstallReason reason) {
  Schedule();
}

void Extensions::OnShutdown(extensions::ExtensionRegistry* registry) {
  registry_.Reset();
  permissions_.Reset();
}

void Extensions::OnExtensionPermissionsUpdated(
    const Extension& extension,
    const extensions::PermissionSet& permissions,
    PermissionsManager::UpdateReason reason) {
  Schedule();
}

void Extensions::Schedule() {
  if (scheduled_) {
    return;
  }
  scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE,
      base::BindOnce(&Extensions::Send, weak_factory_.GetWeakPtr()));
}

void Extensions::Send() {
  scheduled_ = false;
  if (!shell_->connected() || !registry_.IsObserving()) {
    return;
  }
  extensions::ExtensionRegistry* registry =
      extensions::ExtensionRegistry::Get(profile_);
  base::ListValue list;
  // As chrome://extensions lists them: not Chrome's own components.
  for (const auto& [set, enabled] :
       {std::pair{&registry->enabled_extensions(), true},
        std::pair{&registry->disabled_extensions(), false},
        std::pair{&registry->terminated_extensions(), false}}) {
    for (const scoped_refptr<const Extension>& extension : *set) {
      if (extensions::ui_util::ShouldDisplayInExtensionSettings(*extension)) {
        list.Append(Describe(profile_, *extension, enabled));
      }
    }
  }
  shell_->WriteMessage(
      base::DictValue()
          .Set("type", "extensions")
          .Set("developerMode", profile_->GetPrefs()->GetBoolean(
                                    prefs::kExtensionsUIDeveloperMode))
          .Set("extensions", std::move(list)));
}

std::optional<GURL> Extensions::Handle(const bridge::Command& command,
                                       content::WebContents* contents) {
  if (command.kind == bridge::CommandKind::kExtensionDeveloperMode) {
    extensions::util::SetDeveloperModeForProfile(profile_, command.enabled);
    return std::nullopt;
  }
  if (command.kind == bridge::CommandKind::kExtensionLoadUnpacked) {
    LoadUnpacked(command.folder);
    return std::nullopt;
  }
  if (command.kind == bridge::CommandKind::kExtensionInstallFile) {
    InstallFile(command.folder);
    return std::nullopt;
  }
  const Extension* extension =
      extensions::ExtensionRegistry::Get(profile_)->GetInstalledExtension(
          command.extension);
  if (!extension) {
    return std::nullopt;
  }
  extensions::ManagementPolicy* policy =
      extensions::ExtensionSystem::Get(profile_)->management_policy();
  extensions::ExtensionRegistrar* registrar =
      extensions::ExtensionRegistrar::Get(profile_);
  switch (command.kind) {
    case bridge::CommandKind::kExtensionEnable:
      if (!policy->UserMayModifySettings(extension, nullptr)) {
        return std::nullopt;
      }
      if (command.enabled) {
        Enable(*extension);
      } else if (!policy->MustRemainEnabled(extension, nullptr)) {
        registrar->DisableExtension(
            extension->id(), {extensions::disable_reason::DISABLE_USER_ACTION});
      }
      return std::nullopt;
    case bridge::CommandKind::kExtensionRemove: {
      // The shell asked the person first; no Views dialog here.
      std::u16string error;
      if (!registrar->UninstallExtension(
              extension->id(),
              extensions::UNINSTALL_REASON_USER_INITIATED, &error)) {
        LOG(WARNING) << "Toasti bridge: extension not removed: " << error;
      }
      return std::nullopt;
    }
    case bridge::CommandKind::kExtensionReload:
      registrar->ReloadExtensionWithQuietFailure(extension->id());
      return std::nullopt;
    case bridge::CommandKind::kExtensionSiteAccess:
      SetSiteAccess(command, *extension);
      return std::nullopt;
    case bridge::CommandKind::kExtensionAction: {
      // As a click on its toolbar button: the action runs with the tab's
      // permissions granted; a popup comes back for the shell to show.
      extensions::ExtensionActionRunner* runner =
          contents ? extensions::ExtensionActionRunner::GetForWebContents(
                         contents)
                   : nullptr;
      if (!runner) {
        return std::nullopt;
      }
      if (runner->RunAction(extension, /*grant_tab_permissions=*/true) !=
          extensions::ExtensionAction::ShowAction::kShowPopup) {
        return std::nullopt;
      }
      extensions::ExtensionAction* action =
          extensions::ExtensionActionManager::Get(profile_)
              ->GetExtensionAction(*extension);
      if (!action) {
        return std::nullopt;
      }
      return action->GetPopupUrl(
          extensions::ExtensionTabUtil::GetTabId(contents));
    }
    default:
      return std::nullopt;
  }
}

void Extensions::SetSiteAccess(const bridge::Command& command,
                               const Extension& extension) {
  PermissionsManager* permissions = PermissionsManager::Get(profile_);
  if (!permissions->CanAffectExtension(extension)) {
    return;
  }
  extensions::ScriptingPermissionsModifier modifier(profile_, &extension);
  // As chrome://extensions' "Site access" does.
  if (command.access == "onClick") {
    modifier.SetWithholdHostPermissions(true);
    modifier.RemoveAllGrantedHostPermissions();
  } else if (command.access == "onSpecificSites") {
    modifier.SetWithholdHostPermissions(true);
    if (permissions->HasBroadGrantedHostPermissions(extension)) {
      modifier.RemoveBroadGrantedHostPermissions();
    }
  } else if (command.access == "onAllSites") {
    modifier.SetWithholdHostPermissions(false);
  } else if (command.enabled) {
    modifier.SetWithholdHostPermissions(true);
    modifier.GrantHostPermission(command.url);
  } else if (permissions->HasWithheldHostPermissions(extension) &&
             permissions->HasGrantedHostPermission(extension, command.url)) {
    modifier.RemoveGrantedHostPermission(command.url);
  }
  Schedule();
}

void Extensions::Enable(const Extension& extension) {
  if (!extensions::ExtensionPrefs::Get(profile_)->HasDisableReason(
          extension.id(),
          extensions::disable_reason::DISABLE_PERMISSIONS_INCREASE)) {
    extensions::ExtensionRegistrar::Get(profile_)->EnableExtension(
        extension.id());
    return;
  }
  // As chrome://extensions does: the person agrees to what it asks now (in
  // the shell's request dialog) before it runs again. One question at a
  // time: another is asked once this one is answered.
  if (enable_flow_) {
    return;
  }
  enable_flow_ =
      std::make_unique<ExtensionEnableFlow>(profile_, extension.id(), this);
  enable_flow_->Start();
}

void Extensions::ExtensionEnableFlowFinished() {
  // The flow may call this from inside Start(): it goes once it returns.
  base::SingleThreadTaskRunner::GetCurrentDefault()->DeleteSoon(
      FROM_HERE, std::move(enable_flow_));
  Schedule();
}

void Extensions::ExtensionEnableFlowAborted(bool user_initiated) {
  base::SingleThreadTaskRunner::GetCurrentDefault()->DeleteSoon(
      FROM_HERE, std::move(enable_flow_));
  Schedule();
}

void Extensions::InstallFile(const base::FilePath& crx) {
  // chrome://extensions takes a dropped .crx only in developer mode.
  if (!profile_->GetPrefs()->GetBoolean(prefs::kExtensionsUIDeveloperMode)) {
    LOG(WARNING) << "Toasti bridge: installing a .crx needs developer mode";
    return;
  }
  // As a .crx dropped on chrome://extensions: Chrome reads it, then asks
  // the person (ExtensionInstallPrompt, in the shell's request dialog).
  auto prompt = std::make_unique<ExtensionInstallPrompt>(
      profile_, gfx::NativeWindow(),
      std::make_unique<extensions::InstallPromptData>(
          extensions::InstallPromptData::UNSET_PROMPT_TYPE));
  scoped_refptr<extensions::CrxInstaller> installer =
      extensions::CrxInstaller::Create(profile_, std::move(prompt));
  installer->set_error_on_unsupported_requirements(true);
  installer->set_off_store_install_allow_reason(
      extensions::CrxInstaller::OffStoreInstallAllowedFromSettingsPage);
  installer->set_install_immediately(true);
  installer->InstallCrx(crx);
}

void Extensions::LoadUnpacked(const base::FilePath& folder) {
  // chrome://extensions offers it only in developer mode.
  if (!profile_->GetPrefs()->GetBoolean(prefs::kExtensionsUIDeveloperMode)) {
    LOG(WARNING) << "Toasti bridge: Load unpacked needs developer mode";
    return;
  }
  scoped_refptr<extensions::UnpackedInstaller> installer =
      extensions::UnpackedInstaller::Create(profile_);
  // No Views error dialog: the shell says what went wrong.
  installer->set_be_noisy_on_failure(false);
  installer->set_completion_callback(base::BindOnce(
      [](base::WeakPtr<Extensions> self, const Extension* extension,
         const base::FilePath& path, const std::u16string& error) {
        if (!self || !self->shell_->connected()) {
          return;
        }
        self->shell_->WriteMessage(
            base::DictValue()
                .Set("type", "extensionLoaded")
                .Set("path", path.AsUTF8Unsafe())
                .Set("id", extension ? extension->id() : std::string())
                .Set("error", base::UTF16ToUTF8(error)));
      },
      weak_factory_.GetWeakPtr()));
  installer->Load(folder);
}

}  // namespace dashi
