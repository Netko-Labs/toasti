// Copyright 2026 Netko Labs. MIT License (Toasti's LICENSE).

#include "chrome/browser/dashi/dashi_languages.h"

#include <optional>
#include <string>
#include <vector>

#include "base/functional/bind.h"
#include "base/i18n/language_tag.h"
#include "base/i18n/tag_converters.h"
#include "base/location.h"
#include "base/logging.h"
#include "base/strings/utf_string_conversions.h"
#include "base/task/single_thread_task_runner.h"
#include "base/values.h"
#include "chrome/browser/browser_process.h"
#include "chrome/browser/dashi/dashi_bridge.h"
#include "chrome/browser/dashi/dashi_bridge_messages.h"
#include "chrome/browser/profiles/profile.h"
#include "components/language/core/browser/language_prefs.h"
#include "components/language/core/browser/pref_names.h"
#include "components/prefs/pref_service.h"
#include "components/prefs/scoped_user_pref_update.h"
#include "components/spellcheck/browser/pref_names.h"
#include "components/spellcheck/common/spellcheck_common.h"
#include "ui/base/l10n/l10n_util.h"

namespace dashi {

namespace {

base::ListValue ToList(const std::vector<std::string>& strings) {
  base::ListValue list;
  for (const std::string& string : strings) {
    list.Append(string);
  }
  return list;
}

// Every language Chrome can ask pages for, in the person's own language and
// in its own ("Spanish", "español"), and whether it has a dictionary.
base::ListValue Available() {
  const std::string& app_locale = g_browser_process->GetApplicationLocale();
  std::vector<std::string> codes;
  l10n_util::GetAcceptLanguages(&codes);
  base::ListValue list;
  for (const std::string& code : codes) {
    list.Append(
        base::DictValue()
            .Set("code", code)
            .Set("name", base::UTF16ToUTF8(l10n_util::GetDisplayNameForLocale(
                             code, app_locale, /*is_for_ui=*/true)))
            .Set("native", base::UTF16ToUTF8(l10n_util::GetDisplayNameForLocale(
                               code, code, /*is_for_ui=*/true)))
            .Set("spellCheck",
                 !spellcheck::GetCorrespondingSpellCheckLanguage(code).empty()));
  }
  return list;
}

}  // namespace

Languages::Languages(DashiBridge* bridge, Profile* profile)
    : bridge_(bridge), profile_(profile) {
  prefs_.Init(profile->GetPrefs());
  for (const char* pref :
       {language::prefs::kAcceptLanguages, language::prefs::kSelectedLanguages,
        language::prefs::kForcedLanguages, spellcheck::prefs::kSpellCheckEnable,
        spellcheck::prefs::kSpellCheckDictionaries,
        spellcheck::prefs::kSpellCheckForcedDictionaries}) {
    prefs_.Add(pref, base::BindRepeating(&Languages::Schedule,
                                         weak_factory_.GetWeakPtr()));
  }
  Schedule();
}

Languages::~Languages() = default;

void Languages::Schedule() {
  if (scheduled_) {
    return;
  }
  scheduled_ = true;
  base::SingleThreadTaskRunner::GetCurrentDefault()->PostTask(
      FROM_HERE, base::BindOnce(&Languages::Send, weak_factory_.GetWeakPtr()));
}

void Languages::Send() {
  scheduled_ = false;
  if (!bridge_->connected()) {
    return;
  }
  PrefService* prefs = profile_->GetPrefs();
  language::LanguagePrefs languages(prefs);
  std::vector<std::string> accept;
  std::vector<std::string> forced;
  for (const base::i18n::LanguageTag& tag : languages.GetAcceptLanguagesList()) {
    accept.emplace_back(tag.tag_string());
    if (languages.IsForcedLanguage(tag)) {
      forced.emplace_back(tag.tag_string());
    }
  }
  std::vector<std::string> dictionaries;
  for (const base::Value& value :
       prefs->GetList(spellcheck::prefs::kSpellCheckDictionaries)) {
    if (value.is_string()) {
      dictionaries.push_back(value.GetString());
    }
  }
  base::DictValue message =
      base::DictValue()
          .Set("type", "languages")
          .Set("languages", ToList(accept))
          .Set("forced", ToList(forced))
          .Set("spellCheck",
               prefs->GetBoolean(spellcheck::prefs::kSpellCheckEnable))
          .Set("spellCheckManaged", prefs->IsManagedPreference(
                                        spellcheck::prefs::kSpellCheckEnable))
          .Set("spellCheckLanguages", ToList(dictionaries));
  // The whole list once: it doesn't change while Chrome runs.
  if (!sent_available_) {
    message.Set("available", Available());
    sent_available_ = true;
  }
  bridge_->WriteMessage(std::move(message));
}

void Languages::Handle(const bridge::Command& command) {
  PrefService* prefs = profile_->GetPrefs();
  if (command.kind == bridge::CommandKind::kLanguages) {
    // Only languages Chrome can ask for; a policy's own stay first anyway.
    std::vector<base::i18n::LanguageTag> selected;
    for (const std::string& code : command.languages) {
      std::optional<base::i18n::LanguageTag> tag =
          base::i18n::LanguageTagConverter::GetInstance().FromString(code);
      if (tag && l10n_util::IsPossibleAcceptLanguage(code)) {
        selected.push_back(*tag);
      }
    }
    if (selected.empty()) {
      Schedule();  // the shell shows what stays
      return;
    }
    language::LanguagePrefs(prefs).SetUserSelectedLanguagesList(selected);
    // As chrome://settings/languages: a dictionary for a language no
    // longer asked for goes with it.
    ScopedListPrefUpdate dictionaries(prefs,
                                      spellcheck::prefs::kSpellCheckDictionaries);
    dictionaries->EraseIf([&](const base::Value& value) {
      return !value.is_string() ||
             std::ranges::none_of(
                 selected, [&](const base::i18n::LanguageTag& tag) {
                   return spellcheck::GetCorrespondingSpellCheckLanguage(
                              std::string(tag.tag_string())) ==
                          value.GetString();
                 });
    });
    return;
  }
  if (command.kind != bridge::CommandKind::kSpellCheck) {
    return;
  }
  if (!prefs->IsManagedPreference(spellcheck::prefs::kSpellCheckEnable)) {
    prefs->SetBoolean(spellcheck::prefs::kSpellCheckEnable, command.enabled);
  }
  if (command.has_languages) {
    // Each one's dictionary, once; Chrome downloads a missing one.
    base::ListValue dictionaries;
    for (const std::string& code : command.languages) {
      std::string dictionary =
          spellcheck::GetCorrespondingSpellCheckLanguage(code);
      if (!dictionary.empty() &&
          !std::ranges::contains(dictionaries, base::Value(dictionary))) {
        dictionaries.Append(std::move(dictionary));
      }
    }
    prefs->SetList(spellcheck::prefs::kSpellCheckDictionaries,
                   std::move(dictionaries));
  }
  Schedule();
}

}  // namespace dashi
