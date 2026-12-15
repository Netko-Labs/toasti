// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_DASHI_SITE_H_
#define CHROME_BROWSER_DASHI_DASHI_SITE_H_

#include <memory>
#include <string>

#include "base/memory/raw_ptr.h"
#include "base/memory/weak_ptr.h"

class BrowsingDataModel;
class Profile;

namespace content {
class WebContents;
}

namespace dashi {

namespace bridge {
struct Command;
}

class DashiBridge;

// The page's site, for the shell's site controls (docs/bridge.md, "Site
// controls"): how the page reached the person (its connection and
// certificate), what the site may do (Chrome's content settings for it:
// location, camera, sound, …, as Ask, Allow or Block) and the cookies and
// site data it keeps (how many, and their size), which the shell can clear;
// and for Settings, every site with data or permissions of its own.
// Lives with the bridge, on the UI thread.
class SiteControls {
 public:
  explicit SiteControls(DashiBridge* bridge);
  SiteControls(const SiteControls&) = delete;
  SiteControls& operator=(const SiteControls&) = delete;
  ~SiteControls();

  // `site`, `sitePermission` or `clearSite` for `contents`.
  void Handle(const bridge::Command& command, content::WebContents* contents);

  // `sites` (every site with data or permissions of its own, for Settings),
  // `forgetSite` (its data and its own permissions gone) or `sitePermission`
  // by a site's pattern (Settings › Sites), in `profile`.
  void HandleSites(const bridge::Command& command, Profile* profile);

  // How the page reached the person, for the tab's `security`: "secure",
  // "insecure", "dangerous" or "local".
  static std::string SecurityOf(content::WebContents* contents);

 private:
  // Sends `site` for `contents`, once its site data is counted.
  void Send(content::WebContents* contents);
  void SendWithData(base::WeakPtr<content::WebContents> contents,
                    std::unique_ptr<BrowsingDataModel> model);
  void Clear(content::WebContents* contents);
  void SendSites(Profile* profile);
  void SendSitesWithData(base::WeakPtr<Profile> profile,
                         std::unique_ptr<BrowsingDataModel> model);
  void ForgetSite(Profile* profile, const std::string& site);
  void SetSitePermission(Profile* profile, const bridge::Command& command);

  raw_ptr<DashiBridge> bridge_;
  base::WeakPtrFactory<SiteControls> weak_factory_{this};
};

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_DASHI_SITE_H_
