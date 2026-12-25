import { eq } from "drizzle-orm";
import { config } from "../config";
import { db, schema } from "db";
import type { SessionUser } from "../lib/auth";
import { badRequest } from "../lib/errors";
import { issueToken, takeToken } from "./accounts";

const { users, profiles } = schema;
const first = async (): Promise<SessionUser | undefined> => (await db.select().from(users).orderBy(users.createdAt).limit(1))[0];

/**
 * The one person on a laptop. There's nothing to sign up for: they're there as soon as Miso opens, and the
 * first screens ask for their name and address. Two opening at once are still one person, and somebody who had
 * an account in this database before keeps everything, without the limits of its plan.
 */
export async function owner(): Promise<SessionUser> {
  const known = await first();
  if (known?.plan === "local") return known;
  if (known) return (await db.update(users).set({ plan: "local" }).where(eq(users.id, known.id)).returning())[0];
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  await db.transaction(async (tx) => {
    const [made] = await tx.insert(users).values({ email: "", name: "", passwordHash: "", plan: "local", emailVerifiedAt: new Date() }).onConflictDoNothing({ target: users.email }).returning({ id: users.id });
    if (made) await tx.insert(profiles).values({ userId: made.id, timezone });
  });
  return (await first())!;
}

/**
 * A link that opens Miso in this computer's browser. It works once and for a short time, so another person or
 * program on the same computer can't walk in. The code comes after the #, where it never gets into a log.
 */
export const openingLink = async (minutes = 2) => `${config.APP_URL}/open#${await issueToken((await owner()).id, "open", "", minutes)}`;

export async function openWith(code: string): Promise<SessionUser> {
  const user = await takeToken("open", code);
  if (!user) throw badRequest("This link was used already or is too old. Open Miso from its icon again.");
  return user;
}
