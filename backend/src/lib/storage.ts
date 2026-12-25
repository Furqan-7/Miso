import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR ?? "uploads");
export const resumePath = (userId: string) => path.join(UPLOAD_DIR, `${userId}.pdf`);

export async function readResume(userId: string): Promise<Buffer | null> {
  try {
    return await readFile(resumePath(userId));
  } catch {
    return null;
  }
}

export async function saveResume(userId: string, file: Buffer) {
  await mkdir(UPLOAD_DIR, { recursive: true });
  await writeFile(resumePath(userId), file, { mode: 0o600 });
}

/** The user took their resume back, or closed their account. */
export const deleteResume = (userId: string) => rm(resumePath(userId), { force: true });
