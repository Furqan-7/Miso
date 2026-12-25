import { Router } from "express";
import { z } from "zod";
import { me } from "../lib/auth";
import { applyKit, markApplied, writeCoverLetter } from "../services/applyKit";
import { draftIntro, forgetIntro, importConnections, networkSummary, removeConnections, saveConnections, updateIntro } from "../services/intros";
import { deleteProof, draftProof, proofFile, updateProof } from "../services/proof";
import { tailorFor, tailoredFor, tailoredPdf, undoLines } from "../services/tailor";
import { badRequest } from "../lib/errors";
import { csvUpload } from "../lib/upload";

/** Applying: the tailored resume, the letter, the form's answers and who to write to. Mounted under /jobs. */
export const kitRouter = Router();

kitRouter.get("/:id/kit", async (req, res) => {
  res.json(await applyKit(me(req), req.params.id));
});

kitRouter.get("/:id/resume", async (req, res) => {
  res.json({ resume: await tailoredFor(me(req), req.params.id) });
});

kitRouter.post("/:id/resume", async (req, res) => {
  res.status(201).json(await tailorFor(me(req), req.params.id));
});

kitRouter.patch("/:id/resume", async (req, res) => {
  const { undo } = z.object({ undo: z.array(z.string().max(20)).min(1).max(100) }).parse(req.body);
  res.json({ resume: await undoLines(me(req), req.params.id, undo) });
});

kitRouter.get("/:id/resume.pdf", async (req, res) => {
  const user = me(req);
  const file = await tailoredPdf(user, req.params.id);
  res.set({ "content-type": "application/pdf", "content-disposition": 'attachment; filename="resume.pdf"', "cache-control": "no-store" }).send(file);
});

kitRouter.post("/:id/cover-letter", async (req, res) => {
  res.status(201).json({ coverLetter: await writeCoverLetter(me(req), req.params.id) });
});

/** "I sent the application form." `applied: false` takes it back. */
kitRouter.post("/:id/applied", async (req, res) => {
  const { applied } = z.object({ applied: z.boolean().default(true) }).parse(req.body ?? {});
  res.json({ application: await markApplied(me(req), req.params.id, applied) });
});

/** People the user knows, and asking them for introductions. */
export const networkRouter = Router();

networkRouter.get("/", async (req, res) => {
  res.json(await networkSummary(me(req).id));
});

networkRouter.post("/import", csvUpload, async (req, res) => {
  const { source } = z.object({ source: z.enum(["linkedin", "alumni"]).default("linkedin") }).parse(req.body ?? {});
  if (!req.file) throw badRequest("Choose a CSV file");
  res.status(201).json(await importConnections(me(req).id, source, req.file.buffer.toString("utf8")));
});

networkRouter.post("/people", async (req, res) => {
  const body = z.object({ name: z.string().max(200), company: z.string().trim().min(1).max(200), position: z.string().max(200).optional(), linkedinUrl: z.string().max(500).optional() }).parse(req.body);
  if (!(await saveConnections(me(req).id, "manual", [body]))) throw badRequest("Enter the person's name");
  res.status(201).json({ ok: true });
});

networkRouter.delete("/", async (req, res) => {
  const { source } = z.object({ source: z.enum(["linkedin", "alumni", "manual"]).optional() }).parse(req.query);
  res.json({ removed: await removeConnections(me(req).id, source) });
});

networkRouter.post("/intros", async (req, res) => {
  const body = z.object({ companyId: z.uuid(), connectionId: z.uuid().optional(), name: z.string().max(200).optional(), jobId: z.uuid().optional(), contactId: z.uuid().optional() }).parse(req.body);
  res.status(201).json({ intro: await draftIntro(me(req), body) });
});

networkRouter.patch("/intros/:id", async (req, res) => {
  const body = z.object({ status: z.enum(["draft", "asked", "agreed", "declined"]).optional(), text: z.string().trim().min(1).max(5000).optional() }).parse(req.body);
  res.json({ intro: await updateIntro(me(req).id, req.params.id, body) });
});

networkRouter.delete("/intros/:id", async (req, res) => {
  await forgetIntro(me(req).id, req.params.id);
  res.json({ ok: true });
});

/** Pages made for one company. */
export const proofRouter = Router();

proofRouter.post("/", async (req, res) => {
  const { companyId, ...body } = z
    .object({ companyId: z.uuid(), kind: z.enum(["idea", "fix", "demo"]).default("idea"), jobId: z.uuid().optional(), notes: z.string().max(4000).optional(), demoUrl: z.string().max(500).optional() })
    .parse(req.body);
  res.status(201).json(await draftProof(me(req), companyId, body));
});

proofRouter.patch("/:id", async (req, res) => {
  const body = z
    .object({
      headline: z.string().trim().min(1).max(120).optional(),
      noticed: z.string().trim().max(1000).optional(),
      idea: z.string().trim().max(4000).optional(),
      steps: z.array(z.string().trim().min(1).max(300)).max(8).optional(),
      demoUrl: z.string().max(500).optional(),
      showProject: z.boolean().optional(),
      published: z.boolean().optional(),
    })
    .parse(req.body);
  res.json(await updateProof(me(req).id, req.params.id, body));
});

proofRouter.get("/:id/page.pdf", async (req, res) => {
  const { name, file } = await proofFile(me(req).id, req.params.id);
  res.removeHeader("content-security-policy"); // it stops some browsers from showing a PDF
  res.set({ "content-type": "application/pdf", "content-disposition": `inline; filename="${name}"`, "cache-control": "no-store" }).send(file);
});

proofRouter.delete("/:id", async (req, res) => {
  res.json(await deleteProof(me(req).id, req.params.id));
});
