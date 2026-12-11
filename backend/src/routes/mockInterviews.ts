import { and, desc, eq } from "drizzle-orm";
import { Router } from "express";
import { z } from "zod";
import { db, schema } from "db";
import { me } from "../lib/auth";
import { notFound } from "../lib/errors";
import { answerQuestion, finishMockInterview, startMockInterview } from "../services/mockInterview";

export const mockInterviewsRouter = Router();

mockInterviewsRouter.get("/", async (req, res) => {
  const rows = await db.select().from(schema.mockInterviews).where(eq(schema.mockInterviews.userId, me(req).id)).orderBy(desc(schema.mockInterviews.createdAt)).limit(50);
  res.json({ items: rows.map(({ answers, ...r }) => ({ ...r, answered: answers.length })) });
});

/** Start a session: for an application (uses its prep pack) or general practice. */
mockInterviewsRouter.post("/", async (req, res) => {
  const body = z
    .object({ applicationId: z.string().uuid().optional(), focus: z.enum(["mixed", "technical", "behavioral"]).default("mixed"), count: z.number().int().min(1).max(12).default(6) })
    .parse(req.body ?? {});
  res.status(201).json({ interview: await startMockInterview(me(req), body) });
});

mockInterviewsRouter.get("/:id", async (req, res) => {
  const [row] = await db.select().from(schema.mockInterviews).where(and(eq(schema.mockInterviews.id, req.params.id), eq(schema.mockInterviews.userId, me(req).id)));
  if (!row) throw notFound("Mock interview not found");
  res.json({ interview: row });
});

/** Answer one question (typed, or transcribed by the browser) and get feedback on it. */
mockInterviewsRouter.post("/:id/answers", async (req, res) => {
  const body = z.object({ index: z.number().int().min(0), answer: z.string().trim().min(1).max(8000) }).parse(req.body);
  res.json(await answerQuestion(me(req), req.params.id, body.index, body.answer));
});

mockInterviewsRouter.post("/:id/finish", async (req, res) => {
  res.json({ interview: await finishMockInterview(me(req).id, req.params.id) });
});

mockInterviewsRouter.delete("/:id", async (req, res) => {
  await db.delete(schema.mockInterviews).where(and(eq(schema.mockInterviews.id, req.params.id), eq(schema.mockInterviews.userId, me(req).id)));
  res.json({ ok: true });
});
