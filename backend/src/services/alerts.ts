import { and, isNotNull, sql } from "drizzle-orm";
import { adminEmails, config } from "../config";
import { db, schema } from "db";
import { notifyOnce } from "./notify";
import { sendSystemMail } from "./systemMail";

/** Tell the people who run this Miso: in the app and by email. */
export async function alertAdmins(type: string, title: string, body: string) {
  if (!adminEmails.length) return;
  const { users } = schema;
  const admins = await db.select({ id: users.id }).from(users).where(and(isNotNull(users.emailVerifiedAt), sql`lower(${users.email}) in (${sql.join(adminEmails.map((e) => sql`${e}`), sql`, `)})`));
  for (const a of admins) await notifyOnce(a.id, { type, title, body, link: "/admin" }, 24);
  await Promise.all(adminEmails.map((to) => sendSystemMail({ to, subject: title, text: body, button: { label: "Open the admin page", url: `${config.APP_URL}/admin` } })));
}
