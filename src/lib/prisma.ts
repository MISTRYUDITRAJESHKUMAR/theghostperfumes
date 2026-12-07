import fs from "fs";
import path from "path";
import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function cleanEnvValue(value?: string): string {
  const trimmed = (value || "").trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export function getTursoConfig(): { url: string; authToken?: string } | null {
  const tursoUrl = cleanEnvValue(process.env.TURSO_DATABASE_URL);
  const dbUrl = cleanEnvValue(process.env.DATABASE_URL);
  const rawUrl = tursoUrl || (dbUrl.startsWith("libsql://") || dbUrl.startsWith("https://") ? dbUrl : "");
  if (!rawUrl) return null;
  const authToken = cleanEnvValue(process.env.TURSO_AUTH_TOKEN) || undefined;
  return { url: rawUrl, authToken };
}

export function isEphemeralVercelSqlite(): boolean {
  if (getTursoConfig()) {
    return false;
  }
  return Boolean(process.env.VERCEL);
}

function createPrismaClient(): PrismaClient {
  const turso = getTursoConfig();
  const dbUrl = cleanEnvValue(process.env.DATABASE_URL);

  // 1. Turso / LibSQL Cloud Edge SQLite (permanent cross-device DB for Vercel)
  if (turso) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PrismaLibSQL } = require("@prisma/adapter-libsql/web");
    const adapter = new PrismaLibSQL(turso);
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
