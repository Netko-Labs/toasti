// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#ifndef CHROME_BROWSER_DASHI_TOASTI_PATHS_H_
#define CHROME_BROWSER_DASHI_TOASTI_PATHS_H_

namespace dashi {

// Toasti's own system folders for policies, native messaging hosts and
// external extensions, in place of Chromium's (/etc/chromium/…,
// /usr/share/chromium/extensions), so what another Chromium on the system
// installs there doesn't reach Toasti's Chrome. Dashi's policy for Helium
// force-installs its extension, whose native host would drive Toasti's
// pages beside `toasti mcp`. The folders needn't exist.
inline constexpr char kToastiPolicyFiles[] = "/etc/toasti/policies";
inline constexpr char kToastiNativeMessaging[] =
    "/etc/toasti/native-messaging-hosts";
inline constexpr char kToastiExternalExtensions[] =
    "/usr/share/toasti/extensions";

// Points Chrome's path keys at those folders. Called right after
// chrome::RegisterPathProvider() (chromium/patches/toasti/0007-…), before
// the policy connector, which ChromeMainDelegate makes with the feature
// list, reads them.
void UseToastiSystemFolders();

}  // namespace dashi

#endif  // CHROME_BROWSER_DASHI_TOASTI_PATHS_H_
