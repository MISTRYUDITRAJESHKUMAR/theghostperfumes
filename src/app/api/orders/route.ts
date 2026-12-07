import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getSessionUser, verifyPayloadCookie } from "@/lib/auth";
import { isEphemeralVercelSqlite, prisma } from "@/lib/prisma";
import { serializeOrder } from "@/lib/serializers";
import { CART_COOKIE_NAME } from "../cart/route";

export async function GET() {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const orders = await prisma.order.findMany({
      where: { userId: session.id },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ orders: orders.map(serializeOrder) });
  } catch (err) {
    console.error("Orders GET error:", err);
    return NextResponse.json({ error: "Could not load orders." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSessionUser();
    if (!session) {
      return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    }

    const body = await req.json();
    const customerName = String(body.customerName || session.name || "").trim();
    const customerPhone = String(body.customerPhone || session.phone || "").trim();
    const shippingAddress = String(body.shippingAddress || session.address || "").trim();
    const whatsappTarget = body.whatsappTarget === "7046626097" ? "7046626097" : "7874848643";
    const noReturnAccepted = Boolean(body.noReturnAccepted);

    if (!customerName || !customerPhone || !shippingAddress) {
      return NextResponse.json(
        { error: "Full name, phone number, and shipping address are required." },
        { status: 400 }
      );
    }

    if (!noReturnAccepted) {
      return NextResponse.json(
        { error: "Please acknowledge the No Returns / Final Sale policy before placing your order." },
        { status: 400 }
      );
    }

    // Hydrate cart from signed backup cookie if running on ephemeral Vercel Lambda
    if (isEphemeralVercelSqlite()) {
      const existingCount = await prisma.cartItem.count({ where: { userId: session.id } });
      if (existingCount === 0) {
        const cookieStore = await cookies();
        const snap = verifyPayloadCookie<{
          email: string;
          items: { perfumeId: string; sizeMl: number; quantity: number; unitPriceInr: number }[];
        }>(cookieStore.get(CART_COOKIE_NAME)?.value);
        if (snap && snap.email.toLowerCase() === session.email.toLowerCase()) {
          for (const it of snap.items) {
            const pExists = await prisma.perfume.findUnique({ where: { id: it.perfumeId } });
            if (!pExists) continue;
            await prisma.cartItem.upsert({
              where: {
                userId_perfumeId_sizeMl: {
                  userId: session.id,
                  perfumeId: it.perfumeId,
                  sizeMl: it.sizeMl,
                },
              },
              update: { quantity: it.quantity, unitPriceInr: it.unitPriceInr },
              create: {
                userId: session.id,
                perfumeId: it.perfumeId,
                sizeMl: it.sizeMl,
                quantity: it.quantity,
                unitPriceInr: it.unitPriceInr,
              },
            });
          }
        }
      }
    }

    const cartItems = await prisma.cartItem.findMany({
      where: { userId: session.id },
      include: { perfume: true },
    });

    if (cartItems.length === 0) {
      return NextResponse.json({ error: "Your bag is empty." }, { status: 400 });
    }

    const items = cartItems.map((ci) => ({
      perfumeId: ci.perfumeId,
      slug: ci.perfume.slug,
      name: ci.perfume.name,
      sizeMl: ci.sizeMl,
      quantity: ci.quantity,
      unitPriceInr: ci.unitPriceInr,
      lineTotalInr: ci.unitPriceInr * ci.quantity,
    }));

    const subtotalInr = items.reduce((sum, i) => sum + i.lineTotalInr, 0);
    const totalInr = subtotalInr;
    const rand = Math.floor(1000 + Math.random() * 9000);
    const orderNumber = `TGP-${new Date().getFullYear()}-${rand}`;

    const initialTimeline = [
      {
        stage: "Order Placed (WhatsApp)",
        timestamp: new Date().toISOString(),
        note: `Bill ${orderNumber} generated. Directed to WhatsApp Concierge (+91 ${whatsappTarget}). Final Sale (No Returns) acknowledged.`,
      },
    ];

    await prisma.user.update({
      where: { id: session.id },
      data: {
        name: customerName,
        phone: customerPhone,
        address: shippingAddress,
      },
    });

    const order = await prisma.order.create({
      data: {
        orderNumber,
        userId: session.id,
        customerEmail: session.email,
        customerName,
        customerPhone,
        shippingAddress,
        whatsappTarget,
        subtotalInr,
        totalInr,
        noReturnAccepted: true,
        paymentStatus: "Awaiting Payment",
        trackingStage: "Order Placed (WhatsApp)",
        estimatedDelivery: "Confirmed upon WhatsApp payment verification",
        trackingNote: `Bill generated. Complete payment with WhatsApp Concierge (+91 ${whatsappTarget}).`,
        itemsJson: JSON.stringify(items),
        timelineJson: JSON.stringify(initialTimeline),
      },
    });

    await prisma.cartItem.deleteMany({ where: { userId: session.id } });

    const res = NextResponse.json({ order: serializeOrder(order) }, { status: 201 });
    res.cookies.set(CART_COOKIE_NAME, "", {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 0,
    });
    return res;
  } catch (err) {
    console.error("Order POST error:", err);
    return NextResponse.json({ error: "Could not create order." }, { status: 500 });
  }
}
