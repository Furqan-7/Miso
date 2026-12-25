/**
 * Mail providers that let another program in with a password made just for it (an "app password"). That's how
 * Miso reads and sends from a mailbox on somebody's own computer. The servers and the steps are the ones in each
 * provider's own help pages in December 2026.
 */
export interface MailHost {
  host: string;
  port: number;
}
export interface MailServers {
  imap: MailHost;
  smtp: MailHost;
}

export const MAIL_PROVIDERS = ["gmail", "icloud", "yahoo", "aol", "fastmail", "zoho"] as const;
export type MailProviderId = (typeof MAIL_PROVIDERS)[number];

interface MailProvider extends MailServers {
  label: string;
  /** The page where people make the password, if it has an address of its own. */
  passwordsUrl?: string;
  /** Where the provider explains it. */
  helpUrl: string;
  steps: string[];
  /** Shown in groups that aren't part of the password. */
  spaces?: boolean;
}

const at = (imap: string, smtp: string, smtpPort = 465): MailServers => ({ imap: { host: imap, port: 993 }, smtp: { host: smtp, port: smtpPort } });

export const MAIL_PROVIDER: Record<MailProviderId, MailProvider> = {
  gmail: {
    label: "Gmail",
    ...at("imap.gmail.com", "smtp.gmail.com"),
    passwordsUrl: "https://myaccount.google.com/apppasswords",
    helpUrl: "https://support.google.com/accounts/answer/185833",
    steps: ["Turn on 2-Step Verification in your Google Account, if it's off.", "Open Google's “App passwords” page and make one called Miso.", "Copy the 16 letters and paste them here."],
    spaces: true,
  },
  icloud: {
    label: "iCloud Mail",
    ...at("imap.mail.me.com", "smtp.mail.me.com", 587),
    passwordsUrl: "https://account.apple.com",
    helpUrl: "https://support.apple.com/en-us/102654",
    steps: ["Sign in to your Apple Account and open “App-Specific Passwords”.", "Make one called Miso.", "Copy it and paste it here, dashes included."],
  },
  yahoo: {
    label: "Yahoo Mail",
    ...at("imap.mail.yahoo.com", "smtp.mail.yahoo.com"),
    helpUrl: "https://help.yahoo.com/kb/SLN15241.html",
    steps: ["Open the security page of your Yahoo account.", "Choose “Create app password” and call it Miso.", "Copy the password and paste it here."],
    spaces: true,
  },
  aol: {
    label: "AOL Mail",
    ...at("imap.aol.com", "smtp.aol.com"),
    helpUrl: "https://help.aol.com/articles/how-do-i-use-other-email-applications-to-send-and-receive-my-aol-mail",
    steps: ["Open the security page of your AOL account.", "Choose “Create app password” and call it Miso.", "Copy the password and paste it here."],
    spaces: true,
  },
  fastmail: {
    label: "Fastmail",
    ...at("imap.fastmail.com", "smtp.fastmail.com"),
    helpUrl: "https://www.fastmail.help/hc/en-us/articles/360058752854-App-passwords",
    steps: ["In Fastmail, open Settings, then Privacy & Security.", "Under “Connected apps & API tokens”, make an app password called Miso that may use mail.", "Copy the password and paste it here."],
    spaces: true,
  },
  zoho: {
    label: "Zoho Mail",
    ...at("imap.zoho.com", "smtp.zoho.com"),
    helpUrl: "https://help.zoho.com/portal/en/kb/accounts/manage-your-zoho-account/articles/securing-your-zoho-account",
    steps: ["In Zoho Mail, open Settings, then Mail Accounts, and turn on IMAP access.", "In your Zoho account, open Security, then App Passwords, and make one called Miso.", "Copy the password and paste it here."],
    spaces: true,
  },
};

const DOMAINS: Partial<Record<string, MailProviderId>> = {
  "gmail.com": "gmail",
  "googlemail.com": "gmail",
  "icloud.com": "icloud",
  "me.com": "icloud",
  "mac.com": "icloud",
  "ymail.com": "yahoo",
  "rocketmail.com": "yahoo",
  "aol.com": "aol",
  "aim.com": "aol",
  "fastmail.com": "fastmail",
  "fastmail.fm": "fastmail",
};
/** Zoho keeps each country's mailboxes on servers of their own: zoho.com, zoho.in, zoho.eu… */
const ZOHO = /(?:^|\.)zoho(?:mail)?\.(com|in|eu|jp|ca|sa|uk|com\.au|com\.cn)$/;

/** Microsoft switched off passwords for other programs, app passwords included. */
const isMicrosoft = (domain: string) => /^(?:outlook|hotmail|live|msn|passport)\.[a-z]{2,3}(?:\.[a-z]{2})?$/.test(domain);
const YAHOO = /^yahoo\.[a-z]{2,3}(?:\.[a-z]{2})?$/;
const PROTON = /^(?:proton\.me|protonmail\.(?:com|ch)|pm\.me)$/;
const TUTA = /^(?:tuta(?:nota|mail)?\.(?:com|de|io)|keemail\.me)$/;
const MICROSOFT_MX = /(?:^|\.)(?:protection\.outlook\.com|mx\.microsoft)$/;

/** Do these addresses belong to a mail provider, and not to a company or a person? */
export const isMailProvider = (domain: string) => Boolean(DOMAINS[domain]) || ZOHO.test(domain) || isMicrosoft(domain) || YAHOO.test(domain) || PROTON.test(domain) || TUTA.test(domain);

export type MailAccess =
  /** An app password works. */
  | ({ kind: "password"; provider: MailProviderId } & MailServers)
  /** Only with a sign-in at Microsoft. */
  | { kind: "microsoft" }
  /** Doesn't let other programs in at all. */
  | { kind: "closed"; label: string }
  /** Whoever runs it has to say what the servers are called. */
  | { kind: "unknown" };

const known = (provider: MailProviderId, servers: MailServers = MAIL_PROVIDER[provider]): MailAccess => ({ kind: "password", provider, imap: servers.imap, smtp: servers.smtp });

/**
 * How to get into this mailbox. The address often says it; for a company's own domain it takes the names of the
 * servers its mail goes to (its MX records).
 */
export function mailAccess(email: string, receivedBy: string[] = []): MailAccess {
  const domain = email.trim().toLowerCase().split("@").at(-1) ?? "";
  const hosts = receivedBy.map((h) => h.toLowerCase());
  const some = (re: RegExp) => hosts.some((h) => re.test(h));

  const own = DOMAINS[domain];
  if (own) return known(own);
  // Yahoo in Japan is another company
  if (YAHOO.test(domain) && domain !== "yahoo.co.jp") return known("yahoo");
  if (isMicrosoft(domain) || some(MICROSOFT_MX)) return { kind: "microsoft" };
  if (PROTON.test(domain) || some(/(?:^|\.)protonmail\.ch$/)) return { kind: "closed", label: "Proton Mail" };
  if (TUTA.test(domain) || some(/(?:^|\.)tutanota\.de$/)) return { kind: "closed", label: "Tuta" };
  const zoho = domain.match(ZOHO)?.[1];
  if (zoho) return known("zoho", at(`imap.zoho.${zoho}`, `smtp.zoho.${zoho}`));
  if (some(/(?:^|\.)(?:google|googlemail)\.com$/)) return known("gmail");
  if (some(/(?:^|\.)messagingengine\.com$/)) return known("fastmail");
  if (some(/\.mail\.icloud\.com$/)) return known("icloud");
  const company = hosts.map((h) => h.match(ZOHO)?.[1]).find(Boolean);
  if (company) return known("zoho", at(`imappro.zoho.${company}`, `smtppro.zoho.${company}`));
  return { kind: "unknown" };
}
