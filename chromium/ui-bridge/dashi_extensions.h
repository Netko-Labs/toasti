// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_EXTENSIONS_H_
#define CHROME_BROWSER_DASHI_DASHI_EXTENSIONS_H_

#include <memory>
#include <optional>
#include <string>

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"
#include "base/scoped_observation.h"
#include "chrome/browser/ui/extensions/extension_enable_flow_delegate.h"
#include "components/prefs/pref_change_registrar.h"
#include "extensions/browser/extension_registry.h"
#include "extensions/browser/extension_registry_observer.h"
#include "extensions/browser/permissions_manager.h"
#include "url/gurl.h"

class ExtensionEnableFlow;
class Profile;

namespace content {
class WebContents;
}

namespace dashi {

class DashiBridge;

namespace bridge {
struct Command;
}

// The profile's extensions for the shell's Extensions page (docs/bridge.md,
// "Extensions"): each one's name, description, icon, whether it is on and
// where it may run, sent whole on connecting and after any change; and the
// shell's enable, disable, remove, reload, site access, developer mode and
// "Load unpacked" done as chrome://extensions does them, with no Views or
// WebUI of Chrome's; installing a .crx, and turning on one an update
// disabled for asking more, through the shell's request dialog
// (dashi_extension_install.cc). Lives with the bridge, on the UI thread.
class Extensions : public extensions::ExtensionRegistryObserver,
                   public extensions::PermissionsManager::Observer,
                   public ExtensionEnableFlowDelegate {
 public:
  Extensions(DashiBridge* bridge, Profile* profile);
  Extensions(const Extensions&) = delete;
  Extensions& operator=(const Extensions&) = delete;
  ~Extensions() override;

  // Every kExtension… command. For kExtensionAction, `contents` is the tab
  // clicked on, and the answer the popup to show (in a Glance), if any.
  std::optional<GURL> Handle(const bridge::Command& command,
                             content::WebContents* contents);

  // extensions::ExtensionRegistryObserver:
  void OnExtensionLoaded(content::BrowserContext* context,
                         const extensions::Extension* extension) override;
  void OnExtensionUnloaded(content::BrowserContext* context,
                           const extensions::Extension* extension,
                           extensions::UnloadedExtensionReason reason) override;
  void OnExtensionWillBeInstalled(content::BrowserContext* context,
                                  const extensions::Extension* extension,
                                  bool is_update,
                                  const std::string& old_name) override;
  void OnExtensionInstalled(content::BrowserContext* context,
                            const extensions::Extension* extension,
                            bool is_update) override;
  void OnExtensionUninstalled(content::BrowserContext* context,
                              const extensions::Extension* extension,
                              extensions::UninstallReason reason) override;
  void OnShutdown(extensions::ExtensionRegistry* registry) override;

  // extensions::PermissionsManager::Observer:
  void OnExtensionPermissionsUpdated(
      const extensions::Extension& extension,
      const extensions::PermissionSet& permissions,
      extensions::PermissionsManager::UpdateReason reason) override;

  // ExtensionEnableFlowDelegate:
  void ExtensionEnableFlowFinished() override;
  void ExtensionEnableFlowAborted(bool user_initiated) override;

 private:
  // Coalesces changes into one `extensions` message per task.
  void Schedule();
  void Send();
  void SetSiteAccess(const bridge::Command& command,
                     const extensions::Extension& extension);
  void LoadUnpacked(const base::FilePath& folder);
  void InstallFile(const base::FilePath& crx);
  void Enable(const extensions::Extension& extension);

  raw_ptr<DashiBridge> bridge_;
  raw_ptr<Profile> profile_;
  bool scheduled_ = false;
  // Turning on an extension whose update asked for more: it asks first.
  std::unique_ptr<ExtensionEnableFlow> enable_flow_;
  PrefChangeRegistrar prefs_;
  base::ScopedObservation<extensions::ExtensionRegistry,
                          extensions::ExtensionRegistryObserver>
      registry_{this};
  base::ScopedObservation<extensions::PermissionsManager,
                          extensions::PermissionsManager::Observer>
      permissions_{this};
  base::WeakPtrFactory<Extensions> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_EXTENSIONS_H_
