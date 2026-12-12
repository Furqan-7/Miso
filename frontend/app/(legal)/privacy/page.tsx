import type { Metadata } from "next";
import Link from "next/link";
import { COMPANY } from "@/app/components/legal/company";
import { Email, LegalDoc, type LegalSection } from "@/app/components/legal/LegalDoc";

export const metadata: Metadata = {
  title: "Privacy Policy",
  description: "What Miso collects to find jobs and send email from your own inbox, why, who else handles it, and your choices.",
};

const C = COMPANY;

const SUMMARY = [
  "Emails go out from your own Gmail or Outlook: the ones you approve, and in campaigns you put on autopilot, the ones Miso drafts for them.",
  "In your inbox we look only for replies and bounces to emails sent through Miso. We store those and nothing else.",
  "We don't sell your data, show you ads, or use anyone's email to train AI models.",
  "Disconnect a mailbox whenever you like, and ask us to delete your account at any time.",
];

const SECTIONS: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <>
        <p>
          Miso is run by {C.legalName}, {C.address} (“Miso”, “we”, “us”). We decide how the information in this policy is used, so for data protection law we are its
          controller.
        </p>
        <p>
          This policy covers you as a Miso user, and the people Miso helps you contact. For questions or requests, write to <Email address={C.privacyEmail} />.
        </p>
      </>
    ),
  },
  {
    id: "you-give-us",
    title: "What you give us",
    body: (
      <ul>
        <li>
          <strong>Your account:</strong> your name, email address and password. We keep the password only as a one-way hash, never the password itself.
        </li>
        <li>
          <strong>Your profile:</strong> your resume (the PDF and what we read from it: skills, projects, experience and education), your headline, college and links
          such as GitHub, a portfolio or LinkedIn, the roles and places you want, how many emails to send a day, and a writing sample if you add one, so drafts sound
          like you.
        </li>
        <li>
          <strong>Notification settings:</strong> your phone number if you turn on WhatsApp alerts, and your browser’s push subscription if you allow notifications.
        </li>
        <li>
          <strong>A college invite code,</strong> if your college gave you one.
        </li>
        <li>
          <strong>What you write to us,</strong> when you contact support.
        </li>
      </ul>
    ),
  },
  {
    id: "mailbox",
    title: "Your mailbox",
    body: (
      <>
        <p>
          You connect Gmail or Outlook by signing in with Google or Microsoft and choosing to give Miso access. We ask only for what sending and reply tracking need:
        </p>
        <ul>
          <li>
            <strong>Gmail:</strong> permission to send email (<code>gmail.send</code>) and to read email (<code>gmail.readonly</code>), and your email address.
          </li>
          <li>
            <strong>Outlook and Microsoft 365:</strong> <code>Mail.Send</code>, <code>Mail.Read</code> and <code>User.Read</code> (your name and address), with offline
            access so Miso keeps working while you’re away.
          </li>
        </ul>
        <p>We use that access to:</p>
        <ul>
          <li>
            <strong>Send</strong> the emails and follow-ups you approved, or that an autopilot campaign sends within your limits, from your address and in the same
            thread.
          </li>
          <li>
            <strong>Spot replies.</strong> When a new message lands in your inbox, we check whether it answers, or bounced back from, an email sent through Miso. If it
            does, we store it (sender, subject, text and time), with the category we sort it into and a suggested answer. If it doesn’t, we ignore it and keep
            nothing.
          </li>
          <li>
            <strong>Test delivery,</strong> when you run an inbox placement test: we look for the test email by its subject to see whether it reached your inbox or
            spam.
          </li>
        </ul>
        <p>
          We don’t look through your existing mail, your contacts or your calendar. We store the tokens Google and Microsoft give us encrypted, and delete them when you
          disconnect the mailbox.
        </p>
      </>
    ),
  },
  {
    id: "google",
    title: "Google user data",
    body: (
      <>
        <p>
          Miso’s use and transfer to any other app of information received from Google APIs will adhere to the{" "}
          <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noreferrer">
            Google API Services User Data Policy
          </a>
          , including the Limited Use requirements. In particular:
        </p>
        <ul>
          <li>We use Gmail data only for the features described above, which you can see and control in Miso.</li>
          <li>
            We transfer it to others only to provide those features (for example, to our AI provider to sort a reply and draft an answer), when the law requires it,
            or as part of a merger or sale of our business, after telling you.
          </li>
          <li>We don’t use it for advertising, we don’t sell it, and we don’t use it to train or improve AI or machine learning models, ours or anyone else’s.</li>
          <li>Nobody at Miso reads it unless you ask us to (for example, for support), it’s needed for security or to investigate abuse, or the law requires it.</li>
        </ul>
        <p>We handle email we receive from Microsoft the same way.</p>
      </>
    ),
  },
  {
    id: "extension",
    title: "The Chrome extension",
    body: (
      <p>
        When you open the Miso extension on a page, it reads that page’s address, title and visible text in your browser. Nothing leaves your browser until you click to
        save it; then we send the page to Miso to find the job, company or person on it. The extension doesn’t run on pages you don’t open it on. It keeps your sign-in
        token, your name and the address of your Miso account in the browser’s extension storage.
      </p>
    ),
  },
  {
    id: "people",
    title: "People you contact",
    body: (
      <>
        <p>To help you write to the right person, Miso finds and keeps information about people at the companies you’re interested in, such as founders, hiring managers and recruiters:</p>
        <ul>
          <li>their name, job title, company and work email address, and public links such as a website or a GitHub or X profile;</li>
          <li>public information that helps you write a relevant first line, such as public GitHub repositories and activity and recent public posts on X;</li>
          <li>
            whether their email address is likely to work. We check by looking up the domain’s mail servers and, where possible, asking the server whether the address
            exists, without sending an email.
          </li>
        </ul>
        <p>
          This comes from public sources (company websites, job posts, GitHub, X) and from providers that find people and work email addresses (Apollo and Hunter). We
          use it only to help a Miso user contact that person about a job.
        </p>
        <p>
          Emails sent through Miso contain a small image that tells the sender when the email was opened, and an unsubscribe option that email apps show as a button.
          If you get an email sent through Miso and want no more from that sender, use it: Miso stops every further email from that sender to you. To have your
          information removed from Miso, write to <Email address={C.privacyEmail} />.
        </p>
      </>
    ),
  },
  {
    id: "use",
    title: "How we use information",
    body: (
      <>
        <ul>
          <li>
            To run Miso: find and score jobs, find people and check their addresses, write drafts, send and follow up, sort replies and suggest answers, remind you,
            and show your pipeline and stats.
          </li>
          <li>To protect your mailbox: daily limits, warm-up, spacing between sends, bounce handling, do-not-contact lists and health checks.</li>
          <li>To notify you in the app and, if you turn them on, by browser push or WhatsApp, including the weekly recap.</li>
          <li>To keep Miso secure, prevent abuse and fix problems.</li>
          <li>To answer you when you contact us, and to meet our legal obligations.</li>
        </ul>
        <p>We don’t sell personal information, use it for advertising, or share it for cross-context behavioural advertising.</p>
      </>
    ),
  },
  {
    id: "ai",
    title: "AI",
    body: (
      <p>
        Miso uses AI models from Anthropic (Claude) to read your resume, score how well a job fits, write drafts in your voice, sort replies and suggest answers. For
        each task we send only what it needs: your profile and the job post for a draft, for example, or a reply’s text to sort it. Anthropic processes this for us and
        doesn’t train its models on it. We don’t use your data, or anyone’s email, to train AI models. AI makes mistakes, so read every draft before you approve it.
      </p>
    ),
  },
  {
    id: "sharing",
    title: "Who else handles it",
    body: (
      <>
        <p>Service providers that help us run Miso, each only for its part of the job:</p>
        <ul>
          <li>
            <strong>{C.hostingProvider}:</strong> hosts the app and the database.
          </li>
          <li>
            <strong>Anthropic:</strong> AI processing, as above.
          </li>
          <li>
            <strong>Google and Microsoft:</strong> deliver the emails you send and tell us when new mail arrives, through your connected account.
          </li>
          <li>
            <strong>Apollo and Hunter:</strong> find people at a company and their work email; we send them the company’s name or web address.
          </li>
          <li>
            <strong>GitHub and X:</strong> public profile and activity lookups; we send them usernames or organisation names.
          </li>
          <li>
            <strong>Twilio:</strong> sends WhatsApp alerts if you turn them on; it receives your phone number and the alert.
          </li>
          <li>
            <strong>Your browser’s push service</strong> (from Google, Mozilla or Apple, for example): delivers notifications if you allow them.
          </li>
        </ul>
        <p>And, beyond them:</p>
        <ul>
          <li>
            <strong>Your college,</strong> if you joined with its invite code. Its Miso admins see your name and email, when you signed up and finished setup, how many
            applications you have at each stage, and how many emails you sent and replies you got in the last 30 days. They don’t see your emails or replies.
          </li>
          <li>
            <strong>Authorities,</strong> when the law requires it, or to protect Miso, our users or the public from harm or fraud.
          </li>
          <li>
            <strong>A buyer,</strong> if Miso is merged or sold. They must keep the promises in this policy, and we’ll tell you before it happens.
          </li>
        </ul>
      </>
    ),
  },
  {
    id: "public-profile",
    title: "Your public profile",
    body: (
      <p>
        If you turn on your public profile, you get a link to a page with your name, headline, skills, projects, links and resume, and Miso can add that link to your
        emails. Anyone with the link can see the page. Turn it off in <Link href="/settings">Settings</Link> whenever you like, and the link stops working.
      </p>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <p>
        Miso uses one cookie, to keep you signed in. Scripts on the page can’t read it, and it lasts 30 days or until you sign out. We don’t use advertising cookies or
        third-party analytics.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <p>
        We keep your information while your account is open, so your pipeline and history stay complete. When you disconnect a mailbox, we delete its tokens straight
        away. When you ask us to delete your account, we delete your information within {C.deletionDays} days, except what the law makes us keep, and backups are
        overwritten within {C.backupDays} days after that. Information about the people you contacted is deleted with your account, or sooner if they ask.
      </p>
    ),
  },
  {
    id: "rights",
    title: "Your choices and rights",
    body: (
      <>
        <ul>
          <li>
            <strong>See and correct</strong> your profile, resume, links, mailboxes and notifications in <Link href="/settings">Settings</Link>.
          </li>
          <li>
            <strong>Disconnect a mailbox</strong> in Settings. You can also remove Miso’s access in your Google or Microsoft account’s security settings.
          </li>
          <li>
            <strong>Turn off</strong> your public profile, push notifications and WhatsApp alerts in Settings.
          </li>
          <li>
            <strong>Get a copy of your data, or delete your account:</strong> write to <Email address={C.privacyEmail} /> from the address on your account. We reply
            within 30 days.
          </li>
        </ul>
        <p>
          Depending on where you live (the EU, the UK, California or India, for example), you may also have the right to object to or restrict how we use your
          information, to move it to another service, and to complain to your data protection authority. Using these rights won’t change how we treat you.
        </p>
      </>
    ),
  },
  {
    id: "legal-bases",
    title: "Legal bases (EU and UK)",
    body: (
      <ul>
        <li>
          <strong>Contract:</strong> to provide the service you signed up for.
        </li>
        <li>
          <strong>Consent:</strong> for mailbox access, push notifications and WhatsApp alerts. Withdraw it at any time by disconnecting or turning them off.
        </li>
        <li>
          <strong>Legitimate interests:</strong> to help you find and contact people about jobs, and to keep Miso secure and improve it. For the people you contact, we
          weigh their interests too: we use only work contact details and public professional information, and we stop when they ask.
        </li>
        <li>
          <strong>Legal obligation:</strong> when the law requires us to keep or share information.
        </li>
      </ul>
    ),
  },
  {
    id: "security",
    title: "Security",
    body: (
      <p>
        Traffic between your browser, Miso and the services we connect to is encrypted with HTTPS. Mailbox tokens are encrypted at rest, passwords are hashed, and only
        the people who need to can reach production data. No system is perfectly secure; if something happens that affects your information, we’ll tell you and the
        authorities as the law requires.
      </p>
    ),
  },
  {
    id: "transfers",
    title: "Where it’s stored",
    body: (
      <p>
        We store information in {C.dataLocation}. Our providers may process it in other countries, including the United States. Where the law requires it, we use
        safeguards such as the European Commission’s Standard Contractual Clauses.
      </p>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        Miso isn’t for anyone under {C.minAge}. We don’t knowingly collect information from children. If you think a child has signed up, write to us and we’ll delete
        the account.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes",
    body: <p>When we change this policy, we update the date at the top. If a change is significant, we’ll tell you by email or in the app before it takes effect.</p>,
  },
  {
    id: "contact",
    title: "Contact",
    body: (
      <p>
        {C.legalName}, {C.address}. Privacy questions and requests: <Email address={C.privacyEmail} />. Anything else: <Email address={C.contactEmail} />.
      </p>
    ),
  },
];

export default function PrivacyPage() {
  return (
    <LegalDoc
      eyebrow="Privacy Policy"
      title="Privacy Policy."
      sub="What Miso collects, and why."
      intro="Miso finds jobs, finds the right person to write to, and sends personal emails from your own Gmail or Outlook. This policy explains what we collect to do that, what we do with it, who else handles it, and the choices you have."
      summary={SUMMARY}
      sections={SECTIONS}
    />
  );
}
