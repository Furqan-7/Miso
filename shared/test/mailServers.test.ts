import { describe, expect, it } from "vitest";
import { isMailProvider, MAIL_PROVIDER, MAIL_PROVIDERS, mailAccess } from "../src/mailServers";

const way = (email: string, mx: string[] = []) => {
  const a = mailAccess(email, mx);
  return a.kind === "password" ? `${a.provider} ${a.imap.host}:${a.imap.port} ${a.smtp.host}:${a.smtp.port}` : a.kind;
};

describe("mailAccess", () => {
  it.each([
    ["asha@gmail.com", "gmail imap.gmail.com:993 smtp.gmail.com:465"],
    [" Asha@GoogleMail.com ", "gmail imap.gmail.com:993 smtp.gmail.com:465"],
    ["asha@icloud.com", "icloud imap.mail.me.com:993 smtp.mail.me.com:587"],
    ["asha@yahoo.co.in", "yahoo imap.mail.yahoo.com:993 smtp.mail.yahoo.com:465"],
    ["asha@yahoo.co.jp", "unknown"],
    ["asha@aol.com", "aol imap.aol.com:993 smtp.aol.com:465"],
    ["asha@fastmail.com", "fastmail imap.fastmail.com:993 smtp.fastmail.com:465"],
    ["asha@zoho.com", "zoho imap.zoho.com:993 smtp.zoho.com:465"],
    ["asha@zohomail.in", "zoho imap.zoho.in:993 smtp.zoho.in:465"],
    ["asha@outlook.com", "microsoft"],
    ["asha@hotmail.co.uk", "microsoft"],
    ["asha@live.in", "microsoft"],
    ["asha@proton.me", "closed"],
    ["asha@tutanota.com", "closed"],
    ["asha@example.com", "unknown"],
    ["not an address", "unknown"],
  ])("%s", (email, expected) => expect(way(email)).toBe(expected));

  it("a company's address goes by the servers that take its mail", () => {
    expect(way("a@acme.dev", ["aspmx.l.google.com", "alt1.aspmx.l.google.com"])).toContain("imap.gmail.com");
    expect(way("a@acme.dev", ["SMTP.GOOGLE.COM"])).toContain("imap.gmail.com");
    expect(way("a@acme.dev", ["in1-smtp.messagingengine.com"])).toContain("fastmail");
    expect(way("a@acme.dev", ["mx01.mail.icloud.com"])).toContain("icloud");
    expect(way("a@acme.dev", ["mx.zoho.eu", "mx2.zoho.eu"])).toBe("zoho imappro.zoho.eu:993 smtppro.zoho.eu:465");
    expect(way("a@acme.dev", ["acme-dev.mail.protection.outlook.com"])).toBe("microsoft");
    expect(way("a@acme.dev", ["mail.protonmail.ch"])).toBe("closed");
    expect(way("a@acme.dev", ["mail.acme.dev"])).toBe("unknown");
    // A name that only looks like theirs
    expect(way("a@acme.dev", ["google.com.evil.example", "notgoogle.com"])).toBe("unknown");
  });

  it("everybody we know has steps, and only encrypted servers", () => {
    for (const p of MAIL_PROVIDERS) {
      const { steps, helpUrl, imap, smtp } = MAIL_PROVIDER[p];
      expect(steps.length).toBeGreaterThan(1);
      expect(helpUrl).toMatch(/^https:/);
      expect([imap.port, [465, 587].includes(smtp.port)]).toEqual([993, true]);
    }
  });

  it("knows mail providers from companies", () => {
    expect(["gmail.com", "yahoo.fr", "hotmail.com", "zoho.in", "proton.me", "me.com"].every(isMailProvider)).toBe(true);
    expect(["acme.dev", "google.com", "microsoft.com", "yahoo-inc.com"].some(isMailProvider)).toBe(false);
  });
});
