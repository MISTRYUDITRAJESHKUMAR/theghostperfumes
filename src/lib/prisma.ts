import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export function isEphemeralVercelSqlite(): boolean {
  const tursoUrl = process.env.TURSO_DATABASE_URL;
  const dbUrl = process.env.DATABASE_URL || "";
  if (tursoUrl || dbUrl.startsWith("libsql://") || dbUrl.startsWith("https://")) {
    return false;
  }
  return Boolean(process.env.VERCEL);
}

function createPrismaClient(): PrismaClient {
  const tursoUrl = process.env.TURSO_DATABASE_URL;
  const dbUrl = process.env.DATABASE_URL || "";

  // 1. Turso / LibSQL Cloud Edge SQLite (permanent cross-device DB for Vercel)
  if (tursoUrl || dbUrl.startsWith("libsql://") || dbUrl.startsWith("https://")) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaLibSQL } = require("@prisma/adapter-libsql");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { createClient } = require("@libsql/client/web");
    const client = createClient({
      url: tursoUrl || dbUrl,
      authToken: process.env.TURSO_AUTH_TOKEN,
    });
    const adapter = new PrismaLibSQL(client);
    return new PrismaClient({
      adapter,
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
    });
  }

  // 2. Vercel Serverless without Turso yet: copy bundled read-only dev.db -> writable /tmp/dev.db
  if (process.env.VERCEL && (!dbUrl || dbUrl.startsWith("file:"))) {
    const tmpDb = "/tmp/dev.db";
    if (!fs.existsSync(tmpDb)) {
      const candidates = [
        path.join(process.cwd(), "prisma", "dev.db"),
        path.join(process.cwd(), "dev.db"),
      ];
      const source = candidates.find((p) => fs.existsSync(p));
      if (source) {
        fs.copyFileSync(source, tmpDb);
      }
    }
    return new PrismaClient({
      datasources: { db: { url: `file:${tmpDb}` } },
      log: ["error"],
    });
  }

  // 3. Standard local SQLite
  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
