// Story 8.4 (P11): fixed user-facing copy, one place, i18n-ready (English only for now). Never inline these strings.
// The affidavit-case disclaimer joins when its wording is final (Epic 10); there is no approved text yet.
export const COPY = {
  en: {
    notAvailable: "not available",
    notPublished: "not published by this legislature",
    noSourcedAnswer: "No sourced answer found",
    approximate: "approximate",
    beta: "beta",
    mayBeOutdated: "may be outdated",
    licenceNotStated: "licence not stated",
  },
} as const;

export type CopyKey = keyof (typeof COPY)["en"];

/** The current locale's strings. */
export const copy = COPY.en;
