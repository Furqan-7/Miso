import type { Metadata } from "next";
import Link from "next/link";
import { PLAN_LIMITS } from "shared";
import { COMPANY } from "@/app/components/legal/company";
import { Email, LegalDoc, type LegalSection } from "@/app/components/legal/LegalDoc";
import { HOME, TEXT_LINK } from "@/app/components/public/styles";
import { GITHUB, LICENSE } from "@/app/lib/project";

export const metadata: Metadata = {
  title: "Terms of Service",
  description: "The agreement for using Miso, on your laptop or online: sending from your own mailbox, acceptable use, plans, and the legal parts.",
};

const C = COMPANY;
const { trial, pro } = PLAN_LIMITS;

const SUMMARY = [
  `There are two ways to use Miso: free on your own laptop with your own AI key, or online for US$${pro.priceMonthlyUsd} a month with everything included.`,
  "You’re the sender. Emails go out from your mailbox, in your name, and you’re responsible for them.",
  "Use Miso to contact people about jobs, honestly and politely. No spam, nothing misleading.",
  "AI drafts can be wrong. Read them before you approve them.",
  "We can’t promise interviews or offers. Miso does stop writing to anyone who replies, bounces or opts out.",
];

const SECTIONS: LegalSection[] = [
  {
    id: "two-ways",
    title: "Two ways to use Miso",
    body: (
      <>
        <p>
          <strong>On your laptop.</strong> Miso is free software. Its <a href={GITHUB} target="_blank" rel="noreferrer">source code</a> is public, under the{" "}
          <a href={LICENSE} target="_blank" rel="noreferrer">
            GNU Affero General Public License, version 3
          </a>
          . You install it, add your own key for Claude, Gemini or OpenAI, and pay that company for what you use. There’s no account with us, and we receive no
          data from you. That licence decides what you may do with the software, and nothing in these terms takes away a right it gives you. We provide the
          software without any warranty, as the licence says.
        </p>
        <p>
          <strong>Online.</strong> We run Miso for you on our servers, with the AI included. You need an account, and after the trial you pay for it. This is a service, and
          these terms are the agreement about it.
        </p>
        <p>
          The parts called “You’re the sender”, “Information about other people”, “AI features” and “Other services” describe how Miso works on both. On your laptop nobody else
          is involved, so you alone are responsible for what you send and for the information about other people that you keep there.
        </p>
      </>
    ),
  },
  {
    id: "eligibility",
    title: "Who can use Miso online",
    body: (
      <p>
        You must be at least {C.minAge} and able to enter a binding contract. If you accept these terms for a college or another organisation, you confirm you’re
        allowed to.
      </p>
    ),
  },
  {
    id: "account",
    title: "Your account",
    body: (
      <p>
        Give us accurate information and keep it up to date. Keep your password to yourself; you’re responsible for what happens in your account. An account is for one
        person. If you think someone else has used yours, tell us at <Email address={C.contactEmail} />.
      </p>
    ),
  },
  {
    id: "service",
    title: "What Miso does",
    body: (
      <p>
        Miso finds job openings, scores them against your profile, finds people to write to and their work email addresses, drafts emails and follow-ups, sends them
        from the mailbox you connect, sorts the replies and tracks each application. It can also fit your resume to a job, fill in application forms for you to check and
        submit, and make pages you share with a company. Some features depend on your plan, and a few work differently on a laptop. We keep improving Miso, so features change; if
        we remove something important from a paid plan, we’ll tell you first.
      </p>
    ),
  },
  {
    id: "sender",
    title: "You’re the sender",
    body: (
      <>
        <p>
          When you connect a mailbox, you let Miso send email from it for you: the emails you approve and, in campaigns you set to autopilot, the emails Miso
          drafts for them. Every email goes out in your name and you’re responsible for it, including that:
        </p>
        <ul>
          <li>it’s accurate, and doesn’t impersonate anyone or mislead about who you are or what you’ve done;</li>
          <li>you’re allowed to send it under the laws that apply to you and to the person you write to, such as anti-spam and data protection laws;</li>
          <li>it follows your email provider’s terms.</li>
        </ul>
        <p>
          Miso caps how many emails you send a day, spaces them out, warms up new mailboxes, checks each email before it goes out, adds an unsubscribe option to first
          emails and follow-ups, and stops them for anyone who replies, bounces or opts out. It pauses a mailbox when too many emails bounce or people complain. Online, we may
          pause sending if we see signs of abuse.
        </p>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>Miso online is for your own job search. Don’t use it to:</p>
        <ul>
          <li>send bulk, unsolicited or marketing email, or email that has nothing to do with finding a job;</li>
          <li>write to anyone who has asked you, or Miso, to stop;</li>
          <li>harass, threaten or discriminate against anyone, or send unlawful content;</li>
          <li>use information about people for anything other than contacting them about a job, or sell or share it;</li>
          <li>break or overload our servers, get around their limits, or reach other people’s data;</li>
          <li>sell or share access to your account;</li>
          <li>break the law or someone else’s rights.</li>
        </ul>
        <p>
          Looking at the code, changing it and running your own copy is fine: that’s what the licence is for. If you find a security problem, please{" "}
          <a href={`${GITHUB}/security/policy`} target="_blank" rel="noreferrer">
            tell us in private
          </a>
          .
        </p>
      </>
    ),
  },
  {
    id: "contacts",
    title: "Information about other people",
    body: (
      <p>
        Miso shows you names, roles, work email addresses and public information about people at companies. It comes from public sources and data providers, and it may
        be out of date or wrong. Use it only to contact that person about a job, respect their wishes, and delete it if they ask. The{" "}
        <Link href="/privacy">Privacy Policy</Link> explains how we handle it.
      </p>
    ),
  },
  {
    id: "ai",
    title: "AI features",
    body: (
      <p>
        Miso uses AI to score jobs, write drafts, fit your resume to a job and sort replies. AI can be wrong, incomplete or out of date. Read every draft before you
        approve it, check every form before you submit it, and don’t rely on AI output alone for important decisions. You’re responsible for what you send. On your laptop the
        AI runs under your own agreement with the company whose key you use, at its prices.
      </p>
    ),
  },
  {
    id: "content",
    title: "Your content",
    body: (
      <p>
        Your resume, profile, drafts and emails stay yours. You give us permission to host, copy, process and send them, and to share them with our service providers,
        only as needed to run Miso for you. That permission ends when you delete the content or your account, except for copies the law makes us keep or that sit in
        backups until they’re overwritten. If you send us feedback, we may use it without owing you anything.
      </p>
    ),
  },
  {
    id: "plans",
    title: "Plans and payment",
    body: (
      <>
        <p>
          This part is about Miso online. On your laptop, Miso costs nothing, and you pay the AI company you chose for what you use.
        </p>
        <p>
          You start with a trial: {trial.aiEmails} emails written by the AI, without a card. It doesn’t turn into a paid plan by itself. Pro costs US${pro.priceMonthlyUsd} a
          month plus any taxes, and includes up to {pro.aiEmails} emails written by the AI each month; the{" "}
          <Link href={`${HOME}#pricing`}>pricing page</Link> says what else is in it. Stripe takes the payment on its own page, so we never see your card.
        </p>
        <p>
          Pro renews every month until you cancel, which you can do at any time in <Link href="/settings?tab=plan">Settings</Link>. You then keep it until the end of the month you paid for. We don’t refund
          part months unless the law requires it. If a payment fails, we write to you, and you keep Pro for seven days so that you can fix it. After that your account
          goes back to the trial, with everything you made still in it. We may change prices with at least 30 days’ notice, and a new price applies from your next renewal.
        </p>
        <p>College plans are paid for by the college under a separate agreement.</p>
      </>
    ),
  },
  {
    id: "colleges",
    title: "Colleges",
    body: (
      <p>
        If you join with a college invite code, your plan comes from your college, and its Miso admins can see a summary of your activity, as the{" "}
        <Link href="/privacy#sharing">Privacy Policy</Link> describes. If the college removes you, your account goes back to the trial.
      </p>
    ),
  },
  {
    id: "third-party",
    title: "Other services",
    body: (
      <p>
        Miso works with services we don’t control, such as Gmail, Outlook, the pages you open the extension on, and job boards. Their own terms cover your use of them.
        We aren’t responsible for them, and we can’t promise they’ll keep working with Miso.
      </p>
    ),
  },
  {
    id: "termination",
    title: "Ending your account",
    body: (
      <p>
        You can stop using Miso at any time and delete your account in <Link href="/settings">Settings</Link>, which also ends a paid plan. We may suspend or close your account if you break these terms, if your use puts other
        people, your mailbox or Miso at risk, or if the law requires it. We’ll tell you why unless the law or someone’s safety prevents it. When an account is closed,
        we delete its information as the Privacy Policy describes. The parts of these terms that by their nature should last, such as your responsibility for emails
        you sent, the disclaimers and the limits on liability, still apply afterwards.
      </p>
    ),
  },
  {
    id: "disclaimers",
    title: "Disclaimers",
    body: (
      <p>
        Miso is provided “as is” and “as available”. We work to make it reliable, but we don’t promise it will be uninterrupted or error-free, that the information in
        it is accurate, or that any email will be delivered, opened or answered. Miso doesn’t guarantee interviews, job offers or any other result. As far as the law
        allows, we disclaim all implied warranties, including merchantability, fitness for a particular purpose and non-infringement.
      </p>
    ),
  },
  {
    id: "liability",
    title: "Limits on liability",
    body: (
      <p>
        As far as the law allows, Miso isn’t liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, data or
        opportunities. Our total liability for any claim about Miso is limited to the greater of what you paid us in the 12 months before the claim and US$
        {C.liabilityFloorUsd}. Some places don’t allow these limits, so they may not apply to you. Nothing here limits liability that the law doesn’t allow us to
        limit.
      </p>
    ),
  },
  {
    id: "indemnity",
    title: "Indemnity",
    body: (
      <p>
        If someone makes a claim against Miso because of emails you sent, content you gave us, or your breach of these terms or the law, you’ll cover the reasonable
        costs and damages that result, as far as the law allows.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to these terms",
    body: (
      <p>
        We may update these terms. If a change is significant, we’ll tell you by email or in the app at least 30 days before it takes effect. If you keep using Miso
        after that, the new terms apply; if you don’t agree, stop using Miso and delete your account.
      </p>
    ),
  },
  {
    id: "law",
    title: "Law and disputes",
    body: (
      <p>
        These terms are governed by the laws of {C.governingLaw}, without regard to conflict-of-law rules. Disputes go to the courts of {C.venue}, unless the law where
        you live lets you bring them in your local courts. Before going to court, write to us at <Email address={C.contactEmail} />; most problems are solved that
        way.
      </p>
    ),
  },
  {
    id: "general",
    title: "General",
    body: (
      <p>
        These terms and the Privacy Policy are the whole agreement between you and us about Miso online. If part of them can’t be enforced, the rest still applies.
        If we don’t enforce a term straight away, we can still enforce it later. You can’t transfer these terms without our consent; we may transfer them as part of a
        merger or sale of our business.
      </p>
    ),
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        {C.legalName}, {C.address}. Questions about these terms: <Email address={C.contactEmail} />.
      </p>
    ),
  },
];

export default function TermsPage() {
  return (
    <LegalDoc
      eyebrow="Terms of Service"
      title="Terms of Service."
      sub="On your laptop, and online."
      intro={
        <>
          Miso is open source, and also a paid online service. These terms are an agreement between you and {C.legalName} (“Miso”, “we”, “us”) about the online service: the
          website, the app and the Chrome extension. They also say what’s different on your own laptop. Read them with our <Link href="/privacy" className={TEXT_LINK}>
            Privacy Policy
          </Link>. By
          creating an account, you agree to them.
        </>
      }
      summary={SUMMARY}
      sections={SECTIONS}
    />
  );
}
