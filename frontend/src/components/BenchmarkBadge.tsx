import Link from "next/link";

export function BenchmarkBadge({
  slug,
  title,
  color,
}: {
  slug: string;
  title: string;
  color?: string | null;
}) {
  return (
    <Link
      href={`/benchmarks/${slug}`}
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors hover:brightness-125"
      style={{
        backgroundColor: color ? `${color}20` : "rgb(39 39 42 / 0.5)",
        color: color ?? "rgb(161 161 170)",
        borderWidth: 1,
        borderColor: color ? `${color}40` : "rgb(63 63 70)",
      }}
    >
      {title}
    </Link>
  );
}
