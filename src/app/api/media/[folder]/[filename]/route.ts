import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { ensureDbReady } from "@/lib/bootstrap-db";
import { prisma } from "@/lib/prisma";

const ALLOWED_FOLDERS = new Set(["uploads", "models", "images"]);

const MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
};

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ folder: string; filename: string }> }
) {
  const { folder, filename } = await context.params;
  if (!ALLOWED_FOLDERS.has(folder)) {
    return NextResponse.json({ error: "Invalid folder" }, { status: 400 });
  }

  const safeName = path.basename(decodeURIComponent(filename));
  const ext = path.extname(safeName).toLowerCase();
  const contentType = MIME_MAP[ext];
  if (!contentType) {
    return NextResponse.json({ error: "Unsupported media type" }, { status: 400 });
  }

  // 1. Check bundled public/ and Vercel writable /tmp/
  const candidates = [
    path.join(process.cwd(), "public", folder, safeName),
    ...(process.env.VERCEL ? [path.join("/tmp", folder, safeName)] : []),
  ];

  for (const filePath of candidates) {
    try {
      const data = await fs.readFile(filePath);
      return new NextResponse(data, {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Cache-Control": "public, max-age=3600",
        },
      });
    } catch {
      // try next source
    }
  }

  // 2. Fallback to MediaAsset stored in Prisma (Turso / DB)
  try {
    await ensureDbReady();
    const asset = await prisma.mediaAsset.findUnique({
      where: { filename: safeName },
    });
    if (asset && asset.dataBase64) {
      const buf = Buffer.from(asset.dataBase64, "base64");
      return new NextResponse(buf, {
        status: 200,
        headers: {
          "Content-Type": asset.mimeType || contentType,
          "Cache-Control": "public, max-age=3600",
        },
      });
    }
  } catch {
    // ignore DB fallback error
  }

  return NextResponse.json({ error: "File not found" }, { status: 404 });
}
