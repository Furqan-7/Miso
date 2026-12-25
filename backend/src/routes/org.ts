import { singleLine, type Plan } from "shared";
import { and, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { me, requireOrgAdmin, type SessionUser } from "../lib/auth";
import { config } from "../config";
import { db, schema } from "db";
import { randomToken } from "../lib/crypto";
import { badRequest, conflict, notFound } from "../lib/errors";
import { takeSeat } from "../services/accounts";
import { alertAdmins } from "../services/alerts";
import { backToTrial } from "../services/usage";

/** Colleges and placement cells: seats on the college plan, and how the students are doing. */
export const orgRouter = Router();

/** The college plan is a step up from the trial, never a step down from what somebody already has. */
const collegePlan = sql<Plan>`case when ${schema.users.plan} = 'trial' then 'college' else ${schema.users.plan} end`;

/**
 * Ask for an organization. It unlocks the college plan for everyone in it, so whoever runs Miso looks at it
 * first; on a local copy there's nobody to ask.
 */
orgRouter.post("/", async (req, res) => {
  const user = me(req);
  if (user.orgId) throw badRequest("You already belong to an organization");
  const body = z.object({ name: z.string().trim().min(2).max(120), seats: z.number().int().min(1).max(5000).default(100) }).parse(req.body);
  const approved = config.NODE_ENV !== "production";
  const org = await db.transaction(async (tx) => {
    const [org] = await tx
      .insert(schema.organizations)
      .values({ name: singleLine(body.name, 120), seats: body.seats, inviteCode: randomToken(9), requestedByUserId: user.id, approvedAt: approved ? new Date() : null })
      .returning();
    const [joined] = await tx.update(schema.users).set({ orgId: org.id, orgRole: "admin", ...(approved ? { plan: collegePlan } : {}) }).where(and(eq(schema.users.id, user.id), sql`${schema.users.orgId} is null`)).returning({ id: schema.users.id });
    if (!joined) throw badRequest("You already belong to an organization");
    await tx.update(schema.profiles).set({ college: org.name }).where(eq(schema.profiles.userId, user.id));
    return org;
  });
  if (!approved) void alertAdmins("org_request", `${org.name} asks for ${org.seats} seats`, `Requested by ${user.name} (${user.email}). Nobody gets the college plan until you approve it.`).catch(() => undefined);
  res.status(201).json({ org, pending: !approved });
});

orgRouter.post("/join", async (req, res) => {
  const user = me(req);
  const { inviteCode } = z.object({ inviteCode: z.string().max(100) }).parse(req.body);
  const org = await db.transaction(async (tx) => {
    const org = await takeSeat(tx, inviteCode);
    if (user.orgId === org.id) throw badRequest(`You're already in ${org.name}`);
    if (user.orgId) throw conflict("You belong to another organization. Leave it first.");
    await tx.update(schema.users).set({ orgId: org.id, orgRole: "member", ...(org.approvedAt ? { plan: collegePlan } : {}) }).where(eq(schema.users.id, user.id));
    await tx.update(schema.profiles).set({ college: org.name }).where(eq(schema.profiles.userId, user.id));
    return org;
  });
  res.json({ org: { id: org.id, name: org.name }, pending: !org.approvedAt });
});

/** Out of the organization, and off the plan it paid for. */
const leaveOrg = (u: SessionUser) =>
  db.transaction(async (tx) => {
    await tx.update(schema.users).set({ orgId: null, orgRole: null }).where(eq(schema.users.id, u.id));
    if (u.plan === "college") await backToTrial(u.id, tx);
  });

orgRouter.post("/leave", async (req, res) => {
  const user = me(req);
  if (!user.orgId) return res.json({ ok: true });
  const others = await db.select({ role: schema.users.orgRole }).from(schema.users).where(and(eq(schema.users.orgId, user.orgId), ne(schema.users.id, user.id)));
  if (user.orgRole === "admin" && others.length && !others.some((o) => o.role === "admin")) throw conflict("You're the only admin. Make somebody else an admin first.");
  await leaveOrg(user);
  if (!others.length) await db.delete(schema.organizations).where(eq(schema.organizations.id, user.orgId));
  res.json({ ok: true });
});

/** Placement-cell dashboard: every student's pipeline at a glance. */
orgRouter.get("/students", requireOrgAdmin, async (req, res) => {
  const orgId = me(req).orgId!;
  const { users, applications, messages, replies } = schema;
  const since = new Date(Date.now() - 30 * 86400000);
  const students = await db.select({ id: users.id, name: users.name, email: users.email, createdAt: users.createdAt, onboardedAt: users.onboardedAt, orgRole: users.orgRole }).from(users).where(eq(users.orgId, orgId)).orderBy(users.name);
  const ids = students.map((s) => s.id);
  const n = sql<number>`count(*)::int`;
  const [stages, sent, replied] = await Promise.all([
    db.select({ userId: applications.userId, stage: applications.stage, n }).from(applications).where(inArray(applications.userId, ids)).groupBy(applications.userId, applications.stage),
    db.select({ userId: messages.userId, n }).from(messages).where(and(inArray(messages.userId, ids), eq(messages.status, "sent"), ne(messages.kind, "reply"), gte(messages.sentAt, since))).groupBy(messages.userId),
    db.select({ userId: replies.userId, n }).from(replies).where(and(inArray(replies.userId, ids), ne(replies.category, "out_of_office"), gte(replies.receivedAt, since))).groupBy(replies.userId),
  ]);
  const out = students.map((s) => ({
    ...s,
    pipeline: Object.fromEntries(stages.filter((x) => x.userId === s.id).map((x) => [x.stage, x.n])) as Partial<Record<string, number>>,
    sent30d: sent.find((x) => x.userId === s.id)?.n ?? 0,
    replies30d: replied.find((x) => x.userId === s.id)?.n ?? 0,
  }));
  const [org] = await db.select().from(schema.organizations).where(eq(schema.organizations.id, orgId));
  res.json({ org, students: out, totals: { students: out.length, offers: out.reduce((a, s) => a + (s.pipeline.offer ?? 0), 0), interviews: out.reduce((a, s) => a + (s.pipeline.interview ?? 0), 0) } });
});

orgRouter.post("/students/:id/remove", requireOrgAdmin, async (req, res) => {
  const admin = me(req);
  const [s] = await db.select().from(schema.users).where(and(eq(schema.users.id, String(req.params.id)), eq(schema.users.orgId, admin.orgId!)));
  if (!s) throw notFound("Student not found");
  if (s.id === admin.id) throw badRequest("You can't remove yourself");
  await leaveOrg(s);
  res.json({ ok: true });
});

/** Share running the organization, or hand it over. Nobody changes their own role, so an admin always remains. */
orgRouter.post("/students/:id/role", requireOrgAdmin, async (req, res) => {
  const { users, organizations } = schema;
  const { role } = z.object({ role: z.enum(["admin", "member"]) }).parse(req.body);
  const { id, orgId } = me(req);
  if (req.params.id === id) throw badRequest("Another admin has to change your role");
  await db.transaction(async (tx) => {
    // One change at a time, and only by somebody who is still an admin
    await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, orgId!)).for("update");
    const [still] = await tx.select({ id: users.id }).from(users).where(and(eq(users.id, id), eq(users.orgId, orgId!), eq(users.orgRole, "admin")));
    const changed = still ? await tx.update(users).set({ orgRole: role }).where(and(eq(users.id, String(req.params.id)), eq(users.orgId, orgId!))).returning({ id: users.id }) : [];
    if (!changed.length) throw notFound("Student not found");
  });
  res.json({ ok: true });
});

orgRouter.post("/rotate-invite", requireOrgAdmin, async (req, res) => {
  const [org] = await db.update(schema.organizations).set({ inviteCode: randomToken(9) }).where(eq(schema.organizations.id, me(req).orgId!)).returning();
  res.json({ org });
});
