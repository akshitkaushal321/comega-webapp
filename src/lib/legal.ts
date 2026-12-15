/**
 * Legal / terms-acceptance configuration.
 * Edit the version, URLs, and screen copy here — the acceptance screen reads
 * everything from this module.
 */

export const TERMS_VERSION = 1;

/**
 * Accounts created before this instant are existing users: they skip the
 * first-run Terms/Onboarding gates and go straight to the tutor.
 */
export const TERMS_ROLLOUT_AT = "2026-12-15T00:00:00+05:30";

/** Real public legal pages, opened in the default browser from the app. */
export const LEGAL_URLS = {
  terms: "https://www.comega.online/terms",
  privacy: "https://www.comega.online/privacy",
} as const;

export const TERMS_SCREEN_COPY = {
  heading: "Before you begin",
  lede: "Please review and agree to continue.",
  selectAll: "Select all",
  clearAll: "Clear all",
  agree: "Agree and continue",
  decline: "Decline",
  read: "Read",
  saving: "Saving…",
  saveError: "Could not save your acceptance to your account. Please try again.",
  rows: {
    terms: {
      title: "Terms of Service",
      description: "How you can use Comega. AI answers can make mistakes, so check important facts.",
    },
    privacy: {
      title: "Privacy Policy",
      description: "What we store to personalize your tutor. We never sell your data, and you can delete it any time.",
    },
    updates: {
      title: "Study tips and updates",
      description: "Occasional emails about new features. Unsubscribe any time.",
    },
  },
} as const;
