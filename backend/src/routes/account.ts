import { Router } from "express";
import { z } from "zod";
import { me, SESSION_COOKIE, verifyPassword } from "../lib/auth";
import { badRequest } from "../lib/errors";
import { deleteAccount, exportUserData } from "../services/account";

export const accountRouter = Router();

/** Download everything we store about you (GDPR art. 15/20, DPDP s.11). */
accountRouter.get("/export", async (req, res) => {
  const user = me(req);
  const data = await exportUserData(user.id);
  const date = new Date().toISOString().slice(0, 10);
  res.set({ "content-type": "application/json; charset=utf-8", "content-disposition": `attachment; filename="jobpilot-export-${date}.json"`, "cache-control": "no-store" });
  res.send(JSON.stringify(data, null, 2));
});

/**
 * Permanently delete the account. Password accounts confirm with their password; Google-only
 * accounts type DELETE. Stops sending, revokes mailbox access and cancels a paid plan first.
 */
accountRouter.delete("/", async (req, res) => {
  const user = me(req);
  const body = z.object({ password: z.string().optional(), confirm: z.string().optional() }).parse(req.body ?? {});
  if (user.passwordHash) {
    if (!body.password || !(await verifyPassword(body.password, user.passwordHash))) throw badRequest("Your password is wrong");
  } else if (body.confirm !== "DELETE") {
    throw badRequest('Type DELETE to confirm');
  }
  try {
    await deleteAccount(user);
  } catch (e) {
    throw badRequest(e instanceof Error ? e.message : String(e));
  }
  res.clearCookie(SESSION_COOKIE, { path: "/" });
  res.json({ ok: true });
});
