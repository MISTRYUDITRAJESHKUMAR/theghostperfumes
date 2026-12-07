import { NextRequest, NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { getSessionUser } from "@/lib/auth";
import { isEphemeralVercelSqlite, prisma } from "@/lib/prisma";

const ALLOWED_EXT = new Set([".glb", ".gltf", ".png", ".jpg", ".jpeg", ".webp", ".svg"]);

const MIME_MAP: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
};

async function safeReadDir(dir: string): Promise<string[]> {
  try {
    return await fs.readdir(dir);
  } catch {
    return [];
  }
}

export async function GET() {
  const session = await getSessionUser();
  if (!session || !session.isAdmin) {
    return NextResponse.json({ error: "Forbidden: Owner email required." }, { status: 403 });
  }

  try {
    const [
      pubModels,
      tmpModels,
      pubImages,
      pubUploads,
      tmpUploads,
      dbAssets,
    ] = await Promise.all([
      safeReadDir(path.join(process.cwd(), "public", "models")),
      process.env.VERCEL ? safeReadDir("/tmp/models") : Promise.resolve([]),
      safeReadDir(path.join(process.cwd(), "public", "images")),
      safeReadDir(path.join(process.cwd(), "public", "uploads")),
      process.env.VERCEL ? safeReadDir("/tmp/uploads") : Promise.resolve([]),
      prisma.mediaAsset.findMany({
        select: { folder: true, filename: true },
        orderBy: { createdAt: "desc" },
      }),
    ]);

    const isModelFile = (f: string) => {
      const ext = path.extname(f).toLowerCase();
      return ext === ".glb" || ext === ".gltf";
    };
    const isImgFile = (f: string) =>
      [".png", ".jpg", ".jpeg", ".webp", ".svg"].includes(path.extname(f).toLowerCase());

    const modelNames = Array.from(
      new Set([
        ...dbAssets.filter((a) => a.folder === "models").map((a) => a.filename),
        ...tmpModels.filter(isModelFile),
        ...pubModels.filter(isModelFile),
      ])
    );

    const uploadImgNames = Array.from(
      new Set([
        ...dbAssets.filter((a) => a.folder === "uploads").map((a) => a.filename),
        ...tmpUploads.filter(isImgFile),
        ...pubUploads.filter(isImgFile),
      ])
    );

    const models = modelNames.map((f) => ({
      name: f,
      url: `/api/media/models/${encodeURIComponent(f)}`,
    }));

    const images = [
      ...uploadImgNames.map((f) => ({
        name: f,
        url: `/api/media/uploads/${encodeURIComponent(f)}`,
      })),
      ...pubImages.filter(isImgFile).map((f) => ({
        name: f,
        url: `/images/${f}`,
      })),
    ];

    return NextResponse.json({ models, images });
  } catch (err) {
    console.error("Upload GET error:", err);
    return NextResponse.json({ models: [], images: [] });
  }
}

export async function POST(req: NextRequest) {
  const session = await getSessionUser();
  if (!session || !session.isAdmin) {
    return NextResponse.json({ error: "Forbidden: Owner email required." }, { status: 403 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded." }, { status: 400 });
    }

    const ext = path.extname(file.name).toLowerCase();
    const mimeType = MIME_MAP[ext];
    if (!ALLOWED_EXT.has(ext) || !mimeType) {
      return NextResponse.json(
        { error: "Unsupported file type. Allowed: .glb, .gltf, .png, .jpg, .webp, .svg" },
        { status: 400 }
      );
    }

    const baseName = path
      .basename(file.name, ext)
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/g, "-")
      .replace(/^-|-$/g, "");
    const finalName = `${baseName || "asset"}-${Date.now()}${ext}`;

    const isModel = ext === ".glb" || ext === ".gltf";
    const subDir = isModel ? "models" : "uploads";
    const buffer = Buffer.from(await file.arrayBuffer());
    const dataBase64 = buffer.toString("base64");

    // 1. Write to local disk (public/ locally, or /tmp/ on Vercel — never read-only /var/task/public!)
    const targetDir = process.env.VERCEL
      ? path.join("/tmp", subDir)
      : path.join(process.cwd(), "public", subDir);
    try {
      await fs.mkdir(targetDir, { recursive: true });
      await fs.writeFile(path.join(targetDir, finalName), buffer);
    } catch (fsErr) {
      console.warn("Disk write fallback skipped:", fsErr);
    }

    // 2. Persist in Database (Turso permanently, or /tmp/dev.db on ephemeral Vercel)
    try {
      await prisma.mediaAsset.upsert({
        where: { filename: finalName },
        update: { folder: subDir, mimeType, dataBase64 },
        create: { folder: subDir, filename: finalName, mimeType, dataBase64 },
      });
    } catch (dbErr) {
      console.warn("MediaAsset DB save skipped:", dbErr);
    }

    // 3. On ephemeral Vercel without Turso yet, return inline Data URI for images (<= 1.5MB)
    //    so previews & published pages render reliably across separate Lambda containers
    const shouldInlineDataUri =
      isEphemeralVercelSqlite() && !isModel && buffer.length <= 1_500_000;

    return NextResponse.json({
      url: shouldInlineDataUri
        ? `data:${mimeType};base64,${dataBase64}`
        : `/api/media/${subDir}/${finalName}`,
      fileName: finalName,
      kind: isModel ? "model" : "image",
    });
  } catch (err) {
    console.error("Upload error:", err);
    return NextResponse.json({ error: "Upload failed. Please try a smaller file." }, { status: 500 });
  }
}
