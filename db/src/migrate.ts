import path from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import type pg from "pg";
import { pool as defaultPool } from "./index";

const here = path.dirname(fileURLToPath(import.meta.url));
const LOCK = 727_001;

export async function migrationsFolder() {
  // db/src (tsx), backend/dist (bundled; migrations/ is copied next to the bundle), or the repo root layout.
  const candidates = [path.resolve(here, "../migrations"), path.resolve(here, "migrations"), path.resolve(here, "../../db/migrations")];
  const fs = await import("node:fs");
  const folder = candidates.find((c) => fs.existsSync(path.join(c, "meta")));
  if (!folder) throw new Error(`migrations folder not found (looked in ${candidates.join(", ")})`);
  return folder;
}

/** The API and the worker both call this on start: one of them migrates while the other waits its turn. */
export async function runMigrations(pool: pg.Pool = defaultPool, folder?: string) {
  const migrations = folder ?? (await migrationsFolder());
  const client = await pool.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK]);
    await migrate(drizzle(client), { migrationsFolder: migrations });
  } finally {
    await client.query("select pg_advisory_unlock($1)", [LOCK]).catch(() => undefined);
    client.release();
  }
}

// Only as `pnpm db:migrate`, not when it's packed into another program
if (/migrate\.ts$/.test(process.argv[1] ?? "") && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  runMigrations()
    .then(() => {
      console.log("migrations applied");
      return defaultPool.end();
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}
