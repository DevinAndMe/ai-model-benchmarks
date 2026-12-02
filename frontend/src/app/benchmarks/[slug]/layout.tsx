import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { SITE_NAME } from "@/lib/seo";

// Cached (ISR): see docs/DEPLOY_DETAILS.md, "Caching". `next dev` ignores this and renders
// every request, so the admin instance always reads dev.db fresh.
export const revalidate = 86400;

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
  if (!benchmark) return { title: "Benchmark not found" };
  // Title only. Each page under here sets its own canonical and description
  // (lib/seo.ts); a canonical set here would be inherited by all of them.
  // A plain string title here would drop the root template for every page below.
  return { title: { default: benchmark.title, template: `%s | ${SITE_NAME}` } };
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
