import { AI_PROVIDERS } from "shared";
import { Router } from "express";
import { z } from "zod";
import { modelsFor } from "../lib/ai";
import { laptopOnly } from "../lib/edition";
import { badRequest } from "../lib/errors";
import { aiOverview, checkKey, forgetKey, modelChoices, useAi } from "../services/aiKeys";
import { aiSettings, changeAiSettings, savedKey } from "../services/aiSettings";

/** Which AI writes, with whose key and for how much. Only on a laptop: online the platform brings the AI. */
export const aiRouter = Router();
aiRouter.use(laptopOnly);

const Provider = z.enum(AI_PROVIDERS);
/** A key pasted with a line break or the quotes around it still is the key. */
const Key = z.string().trim().transform((k) => k.replace(/^["']|["']$/g, "").trim()).pipe(z.string().regex(/^[\x21-\x7e]{16,400}$/, "That doesn't look like a key. Copy it again, all of it."));

aiRouter.get("/", async (_req, res) => {
  res.json(await aiOverview());
});

/** The models to choose from: those the saved key may use, or the ones we know. */
aiRouter.get("/models/:provider", async (req, res) => {
  const provider = Provider.parse(req.params.provider);
  const key = savedKey(await aiSettings(), provider);
  const theirs = key ? await modelsFor(provider, key).catch(() => undefined) : undefined;
  res.json({ models: modelChoices(provider, theirs) });
});

/** Tries a key without keeping it. */
aiRouter.post("/check", async (req, res) => {
  const { provider, key, model } = z.object({ provider: Provider, key: Key, model: z.string().max(200).optional() }).parse(req.body);
  res.json(await checkKey(provider, key, model));
});

aiRouter.put("/", async (req, res) => {
  const { understood, ...choice } = z.object({ provider: Provider, key: Key.optional(), model: z.string().max(200).optional(), understood: z.boolean().default(false) }).parse(req.body);
  if (choice.provider === "gemini" && choice.key && !understood) throw badRequest("Read the note about free Gemini keys and tick the box first.");
  const checked = await useAi(choice);
  res.json({ ...checked, overview: await aiOverview() });
});

aiRouter.put("/limit", async (req, res) => {
  const { dailyLimitUsd } = z.object({ dailyLimitUsd: z.number().min(0.1, "Ten cents is the least").max(1000) }).parse(req.body);
  await changeAiSettings({ dailyLimitUsd });
  res.json(await aiOverview());
});

aiRouter.delete("/keys/:provider", async (req, res) => {
  await forgetKey(Provider.parse(req.params.provider));
  res.json(await aiOverview());
});
