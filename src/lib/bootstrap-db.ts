import fs from "fs";
import path from "path";
import { prisma } from "./prisma";

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS "User" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "passwordHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "PageContent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "pageKey" TEXT NOT NULL,
    "navLabel" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "eyebrow" TEXT NOT NULL,
    "headline" TEXT NOT NULL,
    "subheadline" TEXT NOT NULL,
    "slogan" TEXT NOT NULL,
    "bodyText" TEXT NOT NULL,
    "heroImageUrl" TEXT NOT NULL DEFAULT '',
    "secondaryImageUrl" TEXT NOT NULL DEFAULT '',
    "ctaText" TEXT NOT NULL DEFAULT 'Explore Collection',
    "ctaLink" TEXT NOT NULL DEFAULT '/collection',
    "announcementText" TEXT NOT NULL DEFAULT '',
    "featuredSlugsJson" TEXT NOT NULL DEFAULT '[]',
    "extraJson" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "Perfume" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "house" TEXT NOT NULL DEFAULT 'The Ghost Perfumes',
    "subtitle" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "priceInr" INTEGER NOT NULL,
    "sizesJson" TEXT NOT NULL DEFAULT '[{"ml":50,"priceInr":2499},{"ml":100,"priceInr":3999}]',
    "concentration" TEXT NOT NULL DEFAULT 'Extrait de Parfum',
    "gender" TEXT NOT NULL DEFAULT 'Unisex',
    "family" TEXT NOT NULL DEFAULT 'Oud & Amber',
    "projection" TEXT NOT NULL DEFAULT 'Strong',
    "longevity" TEXT NOT NULL DEFAULT '10+ Hours',
    "imageUrl" TEXT NOT NULL DEFAULT '',
    "imagesJson" TEXT NOT NULL DEFAULT '[]',
    "modelUrl" TEXT NOT NULL DEFAULT '/models/SCENT-OF-DEATH-bottle-3D.glb',
    "bottleShape" TEXT NOT NULL DEFAULT 'tall',
    "liquidHex" TEXT NOT NULL DEFAULT '#BFA15E',
    "capStyle" TEXT NOT NULL DEFAULT 'gold',
    "topNotesJson" TEXT NOT NULL DEFAULT '[]',
    "heartNotesJson" TEXT NOT NULL DEFAULT '[]',
    "baseNotesJson" TEXT NOT NULL DEFAULT '[]',
    "accordsJson" TEXT NOT NULL DEFAULT '[]',
    "inStock" BOOLEAN NOT NULL DEFAULT true,
    "stockCount" INTEGER NOT NULL DEFAULT 25,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS "CartItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "perfumeId" TEXT NOT NULL,
    "sizeMl" INTEGER NOT NULL DEFAULT 100,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitPriceInr" INTEGER NOT NULL,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "CartItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CartItem_perfumeId_fkey" FOREIGN KEY ("perfumeId") REFERENCES "Perfume" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "WishlistItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "perfumeId" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WishlistItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "WishlistItem_perfumeId_fkey" FOREIGN KEY ("perfumeId") REFERENCES "Perfume" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "Order" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderNumber" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "customerEmail" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "shippingAddress" TEXT NOT NULL,
    "whatsappTarget" TEXT NOT NULL DEFAULT '7874848643',
    "subtotalInr" INTEGER NOT NULL,
    "totalInr" INTEGER NOT NULL,
    "noReturnAccepted" BOOLEAN NOT NULL DEFAULT true,
    "paymentStatus" TEXT NOT NULL DEFAULT 'Awaiting Payment',
    "trackingStage" TEXT NOT NULL DEFAULT 'Order Placed (WhatsApp)',
    "estimatedDelivery" TEXT NOT NULL DEFAULT 'To be confirmed after WhatsApp payment',
    "trackingNote" TEXT NOT NULL DEFAULT 'Order bill generated. Complete payment via WhatsApp concierge.',
    "itemsJson" TEXT NOT NULL,
    "timelineJson" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Order_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS "MediaAsset" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "folder" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "dataBase64" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key" ON "User"("email")`,
  `CREATE INDEX IF NOT EXISTS "User_email_idx" ON "User"("email")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PageContent_pageKey_key" ON "PageContent"("pageKey")`,
  `CREATE INDEX IF NOT EXISTS "PageContent_pageKey_idx" ON "PageContent"("pageKey")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Perfume_slug_key" ON "Perfume"("slug")`,
  `CREATE INDEX IF NOT EXISTS "Perfume_slug_idx" ON "Perfume"("slug")`,
  `CREATE INDEX IF NOT EXISTS "Perfume_family_idx" ON "Perfume"("family")`,
  `CREATE INDEX IF NOT EXISTS "Perfume_featured_idx" ON "Perfume"("featured")`,
  `CREATE INDEX IF NOT EXISTS "CartItem_userId_idx" ON "CartItem"("userId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CartItem_userId_perfumeId_sizeMl_key" ON "CartItem"("userId", "perfumeId", "sizeMl")`,
  `CREATE INDEX IF NOT EXISTS "WishlistItem_userId_idx" ON "WishlistItem"("userId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "WishlistItem_userId_perfumeId_key" ON "WishlistItem"("userId", "perfumeId")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "Order_orderNumber_key" ON "Order"("orderNumber")`,
  `CREATE INDEX IF NOT EXISTS "Order_userId_idx" ON "Order"("userId")`,
  `CREATE INDEX IF NOT EXISTS "Order_customerEmail_idx" ON "Order"("customerEmail")`,
  `CREATE INDEX IF NOT EXISTS "Order_orderNumber_idx" ON "Order"("orderNumber")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "MediaAsset_filename_key" ON "MediaAsset"("filename")`,
  `CREATE INDEX IF NOT EXISTS "MediaAsset_folder_idx" ON "MediaAsset"("folder")`,
  `CREATE INDEX IF NOT EXISTS "MediaAsset_filename_idx" ON "MediaAsset"("filename")`,
];

let bootstrapPromise: Promise<void> | null = null;

function isTursoConfigured(): boolean {
  const tursoUrl = process.env.TURSO_DATABASE_URL;
  const dbUrl = process.env.DATABASE_URL || "";
  return Boolean(tursoUrl || dbUrl.startsWith("libsql://") || dbUrl.startsWith("https://"));
}

export async function ensureDbReady(): Promise<void> {
  if (!isTursoConfigured()) return;
  if (bootstrapPromise) return bootstrapPromise;

  bootstrapPromise = (async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { createClient } = require("@libsql/client/web");
      const client = createClient({
        url: process.env.TURSO_DATABASE_URL || process.env.DATABASE_URL,
        authToken: process.env.TURSO_AUTH_TOKEN,
      });

      for (const stmt of SCHEMA_STATEMENTS) {
        await client.execute(stmt);
      }

      const pageCount = await prisma.pageContent.count();
      if (pageCount === 0) {
        const seedPath = path.join(process.cwd(), "prisma", "cloud-seed.json");
        if (fs.existsSync(seedPath)) {
          const seed = JSON.parse(fs.readFileSync(seedPath, "utf8")) as {
            users?: Array<{
              id: string;
              email: string;
              name: string;
              phone: string;
              address: string;
              passwordHash: string;
            }>;
            pages?: Array<{
              id: string;
              pageKey: string;
              navLabel: string;
              title: string;
              eyebrow: string;
              headline: string;
              subheadline: string;
              slogan: string;
              bodyText: string;
              heroImageUrl: string;
              secondaryImageUrl: string;
              ctaText: string;
              ctaLink: string;
              announcementText: string;
              featuredSlugsJson: string;
              extraJson: string;
            }>;
            perfumes?: Array<{
              id: string;
              slug: string;
              name: string;
              house: string;
              subtitle: string;
              description: string;
              priceInr: number;
              sizesJson: string;
              concentration: string;
              gender: string;
              family: string;
              projection: string;
              longevity: string;
              imageUrl: string;
              imagesJson: string;
              modelUrl: string;
              bottleShape: string;
              liquidHex: string;
              capStyle: string;
              topNotesJson: string;
              heartNotesJson: string;
              baseNotesJson: string;
              accordsJson: string;
              inStock: boolean;
              stockCount: number;
              featured: boolean;
            }>;
          };

          for (const u of seed.users || []) {
            await prisma.user.upsert({
              where: { email: u.email },
              update: {},
              create: {
                id: u.id,
                email: u.email,
                name: u.name,
                phone: u.phone,
                address: u.address,
                passwordHash: u.passwordHash,
              },
            });
          }

          for (const pg of seed.pages || []) {
            await prisma.pageContent.upsert({
              where: { pageKey: pg.pageKey },
              update: {},
              create: {
                id: pg.id,
                pageKey: pg.pageKey,
                navLabel: pg.navLabel,
                title: pg.title,
                eyebrow: pg.eyebrow,
                headline: pg.headline,
                subheadline: pg.subheadline,
                slogan: pg.slogan,
                bodyText: pg.bodyText,
                heroImageUrl: pg.heroImageUrl,
                secondaryImageUrl: pg.secondaryImageUrl,
                ctaText: pg.ctaText,
                ctaLink: pg.ctaLink,
                announcementText: pg.announcementText,
                featuredSlugsJson: pg.featuredSlugsJson,
                extraJson: pg.extraJson,
              },
            });
          }

          for (const pf of seed.perfumes || []) {
            await prisma.perfume.upsert({
              where: { slug: pf.slug },
              update: {},
              create: {
                id: pf.id,
                slug: pf.slug,
                name: pf.name,
                house: pf.house,
                subtitle: pf.subtitle,
                description: pf.description,
                priceInr: pf.priceInr,
                sizesJson: pf.sizesJson,
                concentration: pf.concentration,
                gender: pf.gender,
                family: pf.family,
                projection: pf.projection,
                longevity: pf.longevity,
                imageUrl: pf.imageUrl,
                imagesJson: pf.imagesJson,
                modelUrl: pf.modelUrl,
                bottleShape: pf.bottleShape,
                liquidHex: pf.liquidHex,
                capStyle: pf.capStyle,
                topNotesJson: pf.topNotesJson,
                heartNotesJson: pf.heartNotesJson,
                baseNotesJson: pf.baseNotesJson,
                accordsJson: pf.accordsJson,
                inStock: pf.inStock,
                stockCount: pf.stockCount,
                featured: pf.featured,
              },
            });
          }
        }
      }
    } catch (err) {
      bootstrapPromise = null;
      console.error("Turso bootstrap error:", err);
    }
  })();

  return bootstrapPromise;
}
