import React from "react";
import { notFound } from "next/navigation";
import { ensureDbReady } from "@/lib/bootstrap-db";
import { prisma } from "@/lib/prisma";
import { serializePerfume } from "@/lib/serializers";
import { PerfumeDetailClient } from "@/components/PerfumeDetailClient";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function PerfumeDetailPage(context: {
  params: Promise<{ slug: string }>;
}) {
  await ensureDbReady();
  const { slug } = await context.params;
  const row = await prisma.perfume.findUnique({ where: { slug } });
  if (!row) notFound();

  return <PerfumeDetailClient perfume={serializePerfume(row)} />;
}
