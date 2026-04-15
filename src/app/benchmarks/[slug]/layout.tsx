import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    select: { title: true },
  });
  if (!benchmark) return { title: "Not Found" };
  return { title: `${benchmark.title} | Johanna Benchmarks` };
}

export default async function BenchmarkLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const benchmark = await prisma.benchmark.findUnique({
    where: { slug },
    select: { id: true },
  });

  if (!benchmark) notFound();

  return <>{children}</>;
}
