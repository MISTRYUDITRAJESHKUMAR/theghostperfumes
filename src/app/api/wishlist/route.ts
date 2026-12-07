import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { serializePerfume } from "@/lib/serializers";

export async function GET() {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ items: [], perfumeIds: [] });
    }
    const rows = await prisma.wishlistItem.findMany({
      where: { userId: session.id },
      include: { perfume: true },
      orderBy: { createdAt: "desc" },
    });
    return NextResponse.json({
      items: rows.map((r) => serializePerfume(r.perfume)),
      perfumeIds: rows.map((r) => r.perfumeId),
    });
  } catch (err) {
    console.error("Wishlist GET error:", err);
    return NextResponse.json({ items: [], perfumeIds: [] });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: "Please sign in to save fragrances." }, { status: 401 });
    }
    const body = await req.json();
    const perfumeId = String(body.perfumeId || "");
    if (!perfumeId) {
      return NextResponse.json({ error: "Perfume ID required" }, { status: 400 });
    }

    const existing = await prisma.wishlistItem.findUnique({
      where: { userId_perfumeId: { userId: session.id, perfumeId } },
    });
    if (existing) {
      await prisma.wishlistItem.delete({ where: { id: existing.id } });
    } else {
      await prisma.wishlistItem.create({
        data: { userId: session.id, perfumeId },
      });
    }
    return await GET();
  } catch (err) {
    console.error("Wishlist POST error:", err);
    return NextResponse.json({ error: "Could not update wishlist." }, { status: 500 });
  }
}
