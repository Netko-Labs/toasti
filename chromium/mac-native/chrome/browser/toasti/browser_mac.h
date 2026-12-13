// Copyright 2026 Netko Labs. MIT license.
#ifndef CHROME_BROWSER_TOASTI_BROWSER_MAC_H_
#define CHROME_BROWSER_TOASTI_BROWSER_MAC_H_

class Profile;

namespace toasti {
void Start(Profile* profile);
void Stop();
}  // namespace toasti

#endif
