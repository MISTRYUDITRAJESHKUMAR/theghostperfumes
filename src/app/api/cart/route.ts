import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUser, signPayloadCookie, verifyPayloadCookie } from "@/lib/auth";
import { isEphemeralVercelSqlite, prisma } from "@/lib/prisma";
import { serializePerfume } from "@/lib/serializers";

export const CART_COOKIE_NAME = "tgp_cart";

interface CartCookieSnapshot {
  email: string;
  items: { perfumeId: string; sizeMl: number; quantity: number; unitPriceInr: number }[];
}

async function hydrateCartIfEphemeral(userId: string, email: string) {
  if (!isEphemeralVercelSqlite()) return;
  const count = await prisma.cartItem.count({ where: { userId } });
  if (count > 0) return;

  const cookieStore = await cookies();
  const raw = cookieStore.get(CART_COOKIE_NAME)?.value;
  const snap = verifyPayloadCookie<CartCookieSnapshot>(raw);
  if (!snap || snap.email.toLowerCase() !== email.toLowerCase() || !Array.isArray(snap.items)) {
    return;
  }

  for (const item of snap.items) {
    const exists = await prisma.perfume.findUnique({ where: { id: item.perfumeId } });
    if (!exists) continue;
    await prisma.cartItem.upsert({
      where: {
        userId_perfumeId_sizeMl: {
          userId,
          perfumeId: item.perfumeId,
          sizeMl: item.sizeMl,
        },
      },
      update: { quantity: item.quantity, unitPriceInr: item.unitPriceInr },
      create: {
        userId,
        perfumeId: item.perfumeId,
        sizeMl: item.sizeMl,
        quantity: item.quantity,
        unitPriceInr: item.unitPriceInr,
      },
    });
  }
}

async function buildCartResponse(userId: string, email: string, req?: NextRequest) {
  await hydrateCartIfEphemeral(userId, email);

  const items = await prisma.cartItem.findMany({
    where: { userId },
    include: { perfume: true },
    orderBy: { updatedAt: "desc" },
  });

  const serialized = items.map((item) => ({
    id: item.id,
    perfumeId: item.perfumeId,
    sizeMl: item.sizeMl,
    quantity: item.quantity,
    unitPriceInr: item.unitPriceInr,
    lineTotalInr: item.unitPriceInr * item.quantity,
    perfume: serializePerfume(item.perfume),
  }));

  const subtotalInr = serialized.reduce((sum, i) => sum + i.lineTotalInr, 0);
  const count = serialized.reduce((sum, i) => sum + i.quantity, 0);

  const res = NextResponse.json({ items: serialized, subtotalInr, count });
  if (isEphemeralVercelSqlite() && req) {
    const isHttps =
      req.headers.get("x-forwarded-proto") === "https" || req.nextUrl.protocol === "https:";
    const cookiePayload: CartCookieSnapshot = {
      email: email.toLowerCase(),
      items: serialized.map((i) => ({
        perfumeId: i.perfumeId,
        sizeMl: i.sizeMl,
        quantity: i.quantity,
        unitPriceInr: i.unitPriceInr,
      })),
    };
    res.cookies.set(CART_COOKIE_NAME, signPayloadCookie(cookiePayload), {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 60 * 60 * 24 * 14,
    });
  }
  return res;
}

export async function GET() {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    return await buildCartResponse(session.id, session.email);
  } catch (err) {
    console.error("Cart GET error:", err);
    return NextResponse.json({ error: "Could not load shopping bag." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json(
        { error: "Please sign in or register to add perfumes to your bag." },
        { status: 401 }
      );
    }

    await hydrateCartIfEphemeral(session.id, session.email);

    const body = await req.json();
    const perfumeId = String(body.perfumeId || "");
    const requestedSize = Number(body.sizeMl || 0);
    const quantity = Math.max(1, Math.min(20, Number(body.quantity || 1)));

    const perfume = await prisma.perfume.findUnique({ where: { id: perfumeId } });
    if (!perfume || !perfume.inStock || perfume.stockCount <= 0) {
      return NextResponse.json({ error: "Perfume unavailable or out of stock." }, { status: 404 });
    }

    const dto = serializePerfume(perfume);
    const chosenSize =
      dto.sizes.find((s) => s.ml === requestedSize) ||
      dto.sizes[dto.sizes.length - 1] || { ml: 100, priceInr: dto.priceInr };

    const existing = await prisma.cartItem.findUnique({
      where: {
        userId_perfumeId_sizeMl: {
          userId: session.id,
          perfumeId: perfume.id,
          sizeMl: chosenSize.ml,
        },
      },
    });

    if (existing) {
      await prisma.cartItem.update({
        where: { id: existing.id },
        data: {
          quantity: Math.min(20, existing.quantity + quantity),
          unitPriceInr: chosenSize.priceInr,
        },
      });
    } else {
      await prisma.cartItem.create({
        data: {
          userId: session.id,
          perfumeId: perfume.id,
          sizeMl: chosenSize.ml,
          quantity,
          unitPriceInr: chosenSize.priceInr,
        },
      });
    }

    return await buildCartResponse(session.id, session.email, req);
  } catch (err) {
    console.error("Cart POST error:", err);
    return NextResponse.json({ error: "Could not add item to bag." }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    await hydrateCartIfEphemeral(session.id, session.email);

    const body = await req.json();
    const itemId = String(body.itemId || "");
    const quantity = Number(body.quantity || 0);

    const item = await prisma.cartItem.findUnique({ where: { id: itemId } });
    if (!item || item.userId !== session.id) {
      return NextResponse.json({ error: "Cart item not found" }, { status: 404 });
    }

    if (quantity <= 0) {
      await prisma.cartItem.delete({ where: { id: itemId } });
    } else {
      await prisma.cartItem.update({
        where: { id: itemId },
        data: { quantity: Math.min(20, quantity) },
      });
    }
    return await buildCartResponse(session.id, session.email, req);
  } catch (err) {
    console.error("Cart PATCH error:", err);
    return NextResponse.json({ error: "Could not update quantity." }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }
    const itemId = req.nextUrl.searchParams.get("itemId");
    if (itemId) {
      await prisma.cartItem.deleteMany({
        where: { id: itemId, userId: session.id },
      });
    } else {
      await prisma.cartItem.deleteMany({ where: { userId: session.id } });
    }
    return await buildCartResponse(session.id, session.email, req);
  } catch (err) {
    console.error("Cart DELETE error:", err);
    return NextResponse.json({ error: "Could not remove item." }, { status: 500 });
  }
}
