import { Router } from "express";
import { z } from "zod";
import { clearSessionCookie, me } from "../lib/auth";
import { badRequest } from "../lib/errors";
import { limit } from "../lib/rateLimit";
import { confirmPassword, deleteAccount, exportAccount } from "../services/accounts";

/** The user's own data: take it along, or have it removed. */
export const accountRouter = Router();

accountRouter.get("/export", async (req, res) => {
  const user = me(req);
  await limit("export", user.id, 20, 3_600_000);
  res.set({ "content-disposition": 'attachment; filename="miso-export.json"', "cache-control": "no-store" }).json(await exportAccount(user));
});

accountRouter.post("/delete", async (req, res) => {
  const user = me(req);
  const { email, password } = z.object({ email: z.string().max(200), password: z.string().max(200).optional() }).parse(req.body);
  if (email.trim().toLowerCase() !== user.email.toLowerCase()) throw badRequest("Type the email address of this account to confirm");
  await limit("password", user.id, 10, 15 * 60_000);
  await confirmPassword(user, password);
  await deleteAccount(user);
  clearSessionCookie(res);
  res.json({ ok: true });
});
