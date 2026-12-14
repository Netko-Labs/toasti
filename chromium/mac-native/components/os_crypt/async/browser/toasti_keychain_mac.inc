// Copyright 2026 Netko Labs. MIT license.
// Included in keychain_key_provider.mm on the Keychain worker thread.
std::string ToastiPassword(crypto::apple::KeychainV2& keychain) {
  using base::apple::CFToNSPtrCast;
  constexpr char kService[] = "Toasti Safe Storage";
  constexpr char kAccount[] = "Toasti";
  auto existing = keychain.FindGenericPassword(kService, kAccount);
  if (existing.has_value()) {
    return std::string(base::as_string_view(*existing));
  }
  if (existing.error() != errSecItemNotFound) {
    return {};
  }

  // Two new profiles can start simultaneously. SecItemAdd is insert-only,
  // while AddGenericPassword could replace the winning key during a race.
  const auto bytes = base::RandBytesAsVector(32);
  NSDictionary* item = @{
    CFToNSPtrCast(kSecClass) : CFToNSPtrCast(kSecClassGenericPassword),
    CFToNSPtrCast(kSecAttrService) : @(kService),
    CFToNSPtrCast(kSecAttrAccount) : @(kAccount),
    CFToNSPtrCast(kSecAttrAccessible) :
        CFToNSPtrCast(kSecAttrAccessibleWhenUnlocked),
    CFToNSPtrCast(kSecValueData) :
        [NSData dataWithBytes:bytes.data() length:bytes.size()],
  };
  OSStatus status = keychain.ItemAdd(base::apple::NSToCFPtrCast(item), nullptr);
  if (status == errSecSuccess) {
    return std::string(base::as_string_view(bytes));
  }
  if (status == errSecDuplicateItem) {
    auto winner = keychain.FindGenericPassword(kService, kAccount);
    if (winner.has_value()) {
      return std::string(base::as_string_view(*winner));
    }
  }
  return {};
}
