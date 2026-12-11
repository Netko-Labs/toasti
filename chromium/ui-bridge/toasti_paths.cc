// Copyright 2026 Netko Labs. MIT License (dashi-browser's LICENSE).

#include "chrome/browser/dashi/toasti_paths.h"

#include "base/files/file_path.h"
#include "base/logging.h"
#include "base/path_service.h"
#include "chrome/common/chrome_paths.h"
#include "extensions/buildflags/buildflags.h"

namespace dashi {

void UseToastiSystemFolders() {
  const struct {
    int key;
    const char* path;
  } folders[] = {
    {chrome::DIR_POLICY_FILES, kToastiPolicyFiles},
#if BUILDFLAG(ENABLE_EXTENSIONS_CORE)
    {chrome::DIR_NATIVE_MESSAGING, kToastiNativeMessaging},
#endif
    {chrome::DIR_STANDALONE_EXTERNAL_EXTENSIONS, kToastiExternalExtensions},
  };
  for (const auto& folder : folders) {
    // Not created: none means no policy, no host and no extension.
    if (!base::PathService::OverrideAndCreateIfNeeded(
            folder.key, base::FilePath(folder.path), /*is_absolute=*/true,
            /*create=*/false)) {
      LOG(ERROR) << "dashi: couldn't use " << folder.path;
    }
  }
}

}  // namespace dashi
