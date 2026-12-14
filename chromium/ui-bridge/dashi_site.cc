// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/dashi_site.h"

#include <array>
#include <optional>
#include <string_view>
#include <utility>
#include <vector>

#include "base/barrier_closure.h"
#include "base/functional/bind.h"
#include "base/functional/callback_helpers.h"
#include "base/values.h"
#include "chrome/browser/browsing_data/chrome_browsing_data_model_delegate.h"
#include "chrome/browser/content_settings/host_content_settings_map_factory.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/permissions/permission_decision_auto_blocker_factory.h"
#include "chrome/browser/profiles/profile.h"
#include "chrome/browser/ssl/chrome_security_state_util.h"
#include "components/browsing_data/content/browsing_data_model.h"
#include "components/content_settings/core/browser/content_settings_info.h"
#include "components/content_settings/core/browser/content_settings_registry.h"
#include "components/content_settings/core/browser/host_content_settings_map.h"
#include "components/content_settings/core/common/content_settings.h"
#include "components/content_settings/core/common/content_settings_pattern.h"
#include "components/content_settings/core/common/content_settings_types.h"
#include "components/permissions/permission_decision_auto_blocker.h"
#include "components/security_state/core/security_state.h"
#include "content/public/browser/web_contents.h"
#include "net/base/registry_controlled_domains/registry_controlled_domain.h"
#include "net/cert/cert_status_flags.h"
#include "net/cert/x509_certificate.h"
#include "net/ssl/ssl_cipher_suite_names.h"
#include "net/ssl/ssl_connection_status_flags.h"
#include "url/gurl.h"

namespace dashi {

namespace {

// What a site may do, by the shell's name for it: Chrome's content settings
// that its own Page Info lists on Linux, in its order.
constexpr auto kKinds = std::to_array<std::pair<std::string_view,
                                                ContentSettingsType>>({
    {"location", ContentSettingsType::GEOLOCATION},
    {"camera", ContentSettingsType::MEDIASTREAM_CAMERA},
    {"cameraPanTiltZoom", ContentSettingsType::CAMERA_PAN_TILT_ZOOM},
    {"microphone", ContentSettingsType::MEDIASTREAM_MIC},
    {"sensors", ContentSettingsType::SENSORS},
    {"notifications", ContentSettingsType::NOTIFICATIONS},
    {"javascript", ContentSettingsType::JAVASCRIPT},
    {"images", ContentSettingsType::IMAGES},
    {"popups", ContentSettingsType::POPUPS},
    {"windowManagement", ContentSettingsType::WINDOW_MANAGEMENT},
    {"ads", ContentSettingsType::ADS},
    {"backgroundSync", ContentSettingsType::BACKGROUND_SYNC},
    {"sound", ContentSettingsType::SOUND},
    {"automaticDownloads", ContentSettingsType::AUTOMATIC_DOWNLOADS},
    {"midi", ContentSettingsType::MIDI_SYSEX},
    {"clipboard", ContentSettingsType::CLIPBOARD_READ_WRITE},
    {"usb", ContentSettingsType::USB_GUARD},
    {"hid", ContentSettingsType::HID_GUARD},
    {"serial", ContentSettingsType::SERIAL_GUARD},
    {"fileEditing", ContentSettingsType::FILE_SYSTEM_WRITE_GUARD},
    {"localFonts", ContentSettingsType::LOCAL_FONTS},
    {"bluetooth", ContentSettingsType::BLUETOOTH_GUARD},
    {"bluetoothScanning", ContentSettingsType::BLUETOOTH_SCANNING},
    {"handTracking", ContentSettingsType::HAND_TRACKING},
    {"vr", ContentSettingsType::VR},
    {"ar", ContentSettingsType::AR},
    {"idleDetection", ContentSettingsType::IDLE_DETECTION},
    {"federatedIdentity", ContentSettingsType::FEDERATED_IDENTITY_API},
    {"autoPictureInPicture", ContentSettingsType::AUTO_PICTURE_IN_PICTURE},
    {"capturedSurfaceControl", ContentSettingsType::CAPTURED_SURFACE_CONTROL},
    {"automaticFullscreen", ContentSettingsType::AUTOMATIC_FULLSCREEN},
    {"keyboardLock", ContentSettingsType::KEYBOARD_LOCK},
    {"pointerLock", ContentSettingsType::POINTER_LOCK},
    {"webAppInstallation", ContentSettingsType::WEB_APP_INSTALLATION},
    {"localNetwork", ContentSettingsType::LOCAL_NETWORK},
    {"loopbackNetwork", ContentSettingsType::LOOPBACK_NETWORK},
});

std::optional<ContentSettingsType> KindType(std::string_view kind) {
  for (const auto& [name, type] : kKinds) {
    if (name == kind) {
      return type;
    }
  }
  return std::nullopt;
}

std::string_view SettingName(ContentSetting setting) {
  switch (setting) {
    case CONTENT_SETTING_ALLOW:
    case CONTENT_SETTING_SESSION_ONLY:
      return "allow";
    case CONTENT_SETTING_BLOCK:
      return "block";
    default:
      return "ask";
  }
}

// The site a host belongs to (example.co.uk for www.example.co.uk), as
// Chrome groups site data; the host itself when it has none (localhost, an
// IP address).
std::string SiteOf(std::string_view host) {
  std::string site = net::registry_controlled_domains::GetDomainAndRegistry(
      host, net::registry_controlled_domains::INCLUDE_PRIVATE_REGISTRIES);
  return site.empty() ? std::string(host) : site;
}

base::DictValue Connection(content::WebContents* contents) {
  base::DictValue connection;
  connection.Set("level", SiteControls::SecurityOf(contents));
  std::unique_ptr<security_state::VisibleSecurityState> state =
      chrome_security_state::GetVisibleSecurityState(contents);
  base::ListValue reasons;
  if (state->url.SchemeIs(url::kHttpScheme)) {
    reasons.Append("http");
  }
  if (net::IsCertStatusError(state->cert_status)) {
    reasons.Append("certificateError");
  }
  if (state->displayed_mixed_content || state->ran_mixed_content ||
      state->contained_mixed_form) {
    reasons.Append("mixedContent");
  }
  if (state->displayed_content_with_cert_errors ||
      state->ran_content_with_cert_errors) {
    reasons.Append("contentWithCertificateErrors");
  }
  if (state->malicious_content_status !=
      security_state::MALICIOUS_CONTENT_STATUS_NONE) {
    reasons.Append("safeBrowsing");
  }
  connection.Set("reasons", std::move(reasons));
  if (state->connection_status) {
    const char* protocol = nullptr;
    net::SSLVersionToString(
        &protocol, net::SSLConnectionStatusToVersion(state->connection_status));
    connection.Set("protocol", protocol ? protocol : "");
  }
  if (const net::X509Certificate* certificate = state->certificate.get()) {
    connection.Set(
        "certificate",
        base::DictValue()
            .Set("subject", certificate->subject().GetDisplayName())
            .Set("issuer", certificate->issuer().GetDisplayName())
            .Set("validFrom",
                 certificate->valid_start().InMillisecondsFSinceUnixEpoch())
            .Set("validTo",
                 certificate->valid_expiry().InMillisecondsFSinceUnixEpoch()));
  }
  return connection;
}

base::ListValue Permissions(HostContentSettingsMap* map, const GURL& url) {
  base::ListValue list;
  const content_settings::ContentSettingsRegistry* registry =
      content_settings::ContentSettingsRegistry::GetInstance();
  for (const auto& [name, type] : kKinds) {
    const content_settings::ContentSettingsInfo* info = registry->Get(type);
    if (!info) {
      continue;  // not in this build, or its feature is off
    }
    content_settings::SettingInfo setting_info;
    const ContentSetting setting =
        map->GetContentSetting(url, url, type, &setting_info);
    base::ListValue options;
    for (ContentSetting option :
         {CONTENT_SETTING_ASK, CONTENT_SETTING_ALLOW, CONTENT_SETTING_BLOCK}) {
      if (info->IsSettingValid(option)) {
        options.Append(SettingName(option));
      }
    }
    const bool managed =
        setting_info.source == content_settings::SettingSource::kPolicy ||
        setting_info.source == content_settings::SettingSource::kExtension ||
        setting_info.source == content_settings::SettingSource::kSupervised;
    // A rule for this site rather than every site's default.
    const bool site =
        setting_info.primary_pattern != ContentSettingsPattern::Wildcard() ||
        setting_info.secondary_pattern != ContentSettingsPattern::Wildcard();
    list.Append(base::DictValue()
                    .Set("kind", name)
                    .Set("setting", SettingName(setting))
                    .Set("site", site)
                    .Set("managed", managed)
                    .Set("options", std::move(options)));
  }
  return list;
}

// The site's cookies and the rest of its data, as Chrome's site settings
// count them.
base::DictValue SiteData(const BrowsingDataModel& model,
                         const std::string& site) {
  uint64_t cookies = 0;
  uint64_t bytes = 0;
  int entries = 0;
  for (const BrowsingDataModel::BrowsingDataEntryView& entry : model) {
    if (SiteOf(BrowsingDataModel::GetHost(*entry.data_owner)) != site) {
      continue;
    }
    ++entries;
    cookies += entry.data_details->cookie_count;
    bytes += entry.data_details->storage_size;
  }
  return base::DictValue()
      .Set("cookies", static_cast<double>(cookies))
      .Set("bytes", static_cast<double>(bytes))
      .Set("entries", entries);
}

}  // namespace

SiteControls::SiteControls(DashiBridge* bridge) : bridge_(bridge) {}

SiteControls::~SiteControls() = default;

// static
std::string SiteControls::SecurityOf(content::WebContents* contents) {
  if (!contents->GetVisibleURL().SchemeIsHTTPOrHTTPS()) {
    return "local";
  }
  switch (chrome_security_state::GetSecurityLevel(contents)) {
    case security_state::SECURE:
      return "secure";
    case security_state::DANGEROUS:
      return "dangerous";
    default:
      return "insecure";
  }
}

void SiteControls::Handle(const bridge::Command& command,
                          content::WebContents* contents) {
  switch (command.kind) {
    case bridge::CommandKind::kSite:
      Send(contents);
      return;
    case bridge::CommandKind::kClearSite:
      Clear(contents);
      return;
    case bridge::CommandKind::kSitePermission: {
      std::optional<ContentSettingsType> type = KindType(command.permission);
      const GURL url = contents->GetLastCommittedURL();
      Profile* profile =
          Profile::FromBrowserContext(contents->GetBrowserContext());
      HostContentSettingsMap* map =
          HostContentSettingsMapFactory::GetForProfile(profile);
      const content_settings::ContentSettingsInfo* info =
          type ? content_settings::ContentSettingsRegistry::GetInstance()->Get(
                     *type)
               : nullptr;
      if (!info || !url.SchemeIsHTTPOrHTTPS()) {
        return;
      }
      std::optional<PermissionSetting> setting;  // none: the default
      if (command.setting != "default") {
        const ContentSetting value = command.setting == "allow"
                                         ? CONTENT_SETTING_ALLOW
                                     : command.setting == "block"
                                         ? CONTENT_SETTING_BLOCK
                                         : CONTENT_SETTING_ASK;
        if (!info->IsSettingValid(value)) {
          return;
        }
        setting = PermissionSetting(value);
      }
      // As Page Info: a person's own answer ends the site's embargo.
      if (command.setting != "block") {
        PermissionDecisionAutoBlockerFactory::GetForProfile(profile)
            ->RemoveEmbargoAndResetCounts(url, *type);
      }
      map->SetNarrowestContentSetting(url, url, *type, setting);
      Send(contents);
      return;
    }
    default:
      return;
  }
}

void SiteControls::Send(content::WebContents* contents) {
  // What can be said at once, then again with the site's data once counted.
  const GURL url = contents->GetLastCommittedURL();
  Profile* profile = Profile::FromBrowserContext(contents->GetBrowserContext());
  base::DictValue message =
      base::DictValue()
          .Set("type", "site")
          .Set("tab", DashiBridge::TabId(contents))
          .Set("url", url.spec())
          .Set("origin", url.SchemeIsHTTPOrHTTPS()
                             ? url::Origin::Create(url).Serialize()
                             : std::string())
          .Set("site", url.SchemeIsHTTPOrHTTPS() ? SiteOf(url.host())
                                                 : std::string())
          .Set("connection", Connection(contents))
          .Set("permissions",
               url.SchemeIsHTTPOrHTTPS()
                   ? Permissions(
                         HostContentSettingsMapFactory::GetForProfile(profile),
                         url)
                   : base::ListValue());
  bridge_->WriteMessage(std::move(message));
  if (!url.SchemeIsHTTPOrHTTPS()) {
    return;
  }
  BrowsingDataModel::BuildFromDisk(
      profile, ChromeBrowsingDataModelDelegate::CreateForProfile(profile),
      base::BindOnce(&SiteControls::SendWithData, weak_factory_.GetWeakPtr(),
                     contents->GetWeakPtr()));
}

void SiteControls::SendWithData(base::WeakPtr<content::WebContents> contents,
                                std::unique_ptr<BrowsingDataModel> model) {
  if (!contents || !model || !bridge_->connected()) {
    return;
  }
  const GURL url = contents->GetLastCommittedURL();
  if (!url.SchemeIsHTTPOrHTTPS()) {
    return;
  }
  bridge_->WriteMessage(base::DictValue()
                            .Set("type", "siteData")
                            .Set("tab", DashiBridge::TabId(contents.get()))
                            .Set("site", SiteOf(url.host()))
                            .Set("data", SiteData(*model, SiteOf(url.host()))));
}

void SiteControls::Clear(content::WebContents* contents) {
  const GURL url = contents->GetLastCommittedURL();
  if (!url.SchemeIsHTTPOrHTTPS()) {
    return;
  }
  Profile* profile = Profile::FromBrowserContext(contents->GetBrowserContext());
  const std::string site = SiteOf(url.host());
  BrowsingDataModel::BuildFromDisk(
      profile, ChromeBrowsingDataModelDelegate::CreateForProfile(profile),
      base::BindOnce(
          [](base::WeakPtr<SiteControls> self,
             base::WeakPtr<content::WebContents> contents, std::string site,
             std::unique_ptr<BrowsingDataModel> model) {
            if (!model) {
              return;
            }
            // Removing invalidates the model's iterators: the owners first.
            std::vector<BrowsingDataModel::DataOwner> owners;
            for (const BrowsingDataModel::BrowsingDataEntryView& entry :
                 *model) {
              if (SiteOf(BrowsingDataModel::GetHost(*entry.data_owner)) ==
                  site) {
                owners.push_back(*entry.data_owner);
              }
            }
            BrowsingDataModel* raw = model.get();
            // The model stays until every removal is done; then the shell
            // hears the site again.
            base::RepeatingClosure done = base::BarrierClosure(
                owners.size(),
                base::BindOnce(
                    [](base::WeakPtr<SiteControls> self,
                       base::WeakPtr<content::WebContents> contents,
                       std::unique_ptr<BrowsingDataModel>) {
                      if (self && contents) {
                        self->Send(contents.get());
                      }
                    },
                    self, contents, std::move(model)));
            for (const BrowsingDataModel::DataOwner& owner : owners) {
              raw->RemoveBrowsingData(owner, done);
            }
          },
          weak_factory_.GetWeakPtr(), contents->GetWeakPtr(), site));
}

}  // namespace dashi
