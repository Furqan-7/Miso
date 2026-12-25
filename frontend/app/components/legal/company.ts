/*
 * The details the Terms of Service and the Privacy Policy need. Everything in [brackets] is a
 * placeholder: fill it in before going live, then have a lawyer read both pages.
 */
export const COMPANY = {
  /** The legal entity that runs Miso, e.g. "Miso Labs Private Limited". */
  legalName: "[Company legal name]",
  /** Its registered address. */
  address: "[Registered address]",
  /** Where people write about privacy and data requests. */
  privacyEmail: "[privacy email]",
  /** Where people write about anything else, including these terms. */
  contactEmail: "[support email]",
  /** Whose laws govern the terms, e.g. "India" or "the State of Delaware, USA". */
  governingLaw: "[country or state]",
  /** Whose courts hear disputes, e.g. "Bengaluru, India". */
  venue: "[city and country]",
  /** Where the database lives, e.g. "the United States". */
  dataLocation: "[country or region where data is stored]",
  /** Who hosts the app and the database, e.g. "Amazon Web Services". */
  hostingProvider: "[Hosting provider]",
  /** Whose AI reads and writes for people online: "Anthropic", "OpenAI" or "Google". The one AI_PROVIDER names in deploy/.env. */
  aiCompany: "[AI company]",
  /** The youngest age allowed to use Miso. */
  minAge: 16,
  /** Days to delete an account's data from live systems once asked. */
  deletionDays: 30,
  /** Days until backups are overwritten after that. The same as BACKUP_DAYS in deploy/.env. */
  backupDays: 14,
  /** Floor of the liability cap, in US dollars, for people who paid nothing. */
  liabilityFloorUsd: 50,
  /** When either document last changed. */
  updated: "25 December 2026",
};

/** True while a value is still a [placeholder]. */
export const isPlaceholder = (v: string) => v.startsWith("[");
