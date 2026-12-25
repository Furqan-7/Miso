import { mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { SEALED, sealBytes, unsealBytes } from "db/secret";

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "uploads");
export const resumePath = (userId: string) => path.join(UPLOAD_DIR, `${userId}.pdf`);

/** Files are encrypted like the texts in the database: this mark, then what sealBytes made of the PDF. */
const MARK = Buffer.from(SEALED);
const isSealed = (file: Buffer) => file.subarray(0, MARK.length).equals(MARK);

async function readFileIn(at: string): Promise<Buffer | null> {
  try {
    return await readFile(at);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export async function readResume(userId: string): Promise<Buffer | null> {
  const file = await readFileIn(resumePath(userId));
  return file && isSealed(file) ? unsealBytes(file.subarray(MARK.length)) : file;
}

export async function saveResume(userId: string, file: Buffer) {
  await mkdir(UPLOAD_DIR, { recursive: true });
  const at = resumePath(userId);
  // First next to it: a computer that switches off halfway keeps the old one
  await writeFile(`${at}.new`, Buffer.concat([MARK, sealBytes(file)]), { mode: 0o600 });
  await rename(`${at}.new`, at);
}

/** The user took their resume back, or closed their account. */
export const deleteResume = (userId: string) => rm(resumePath(userId), { force: true });

/** Files from before resumes were encrypted. */
export async function sealOldResumes(): Promise<number> {
  const names = await readdir(UPLOAD_DIR).catch(() => [] as string[]);
  let done = 0;
  for (const name of names) {
    if (!name.endsWith(".pdf")) continue;
    const file = await readFileIn(path.join(UPLOAD_DIR, name));
    if (!file || isSealed(file)) continue;
    await saveResume(name.slice(0, -".pdf".length), file);
    done++;
  }
  return done;
}
