import { notFound } from "next/navigation";
import Link from "next/link";
import { ChevronLeft, ExternalLink } from "lucide-react";
import { prisma } from "@/lib/db";
import { serializeModel, formatPricePerMillion } from "@/lib/models";
import { Markdown } from "@/components/Markdown";

export const dynamic = "force-dynamic";

export default async function ModelDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const decodedId = decodeURIComponent(id);

  const row = await prisma.openRouterModel.findUnique({ where: { id: decodedId } });
  if (!row) notFound();

  const m = serializeModel(row);

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8">
      <Link
        href="/models"
        className="inline-flex items-center gap-1 text-sm text-zinc-400 hover:text-zinc-200 mb-4"
      >
        <ChevronLeft className="h-4 w-4" />
        All models
      </Link>

      {/* Header */}
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-2">
          {m.group && (
            <span className="rounded bg-zinc-800 px-2 py-0.5 text-xs font-mono uppercase text-zinc-300">
              {m.group}
            </span>
          )}
          {m.isManual && (
            <span className="rounded bg-amber-500/10 border border-amber-500/30 px-2 py-0.5 text-xs uppercase text-amber-400">
              manual
            </span>
          )}
          {m.isModerated && (
            <span className="rounded bg-blue-500/10 border border-blue-500/30 px-2 py-0.5 text-xs uppercase text-blue-300">
              moderated
            </span>
          )}
        </div>
        <h1 className="text-3xl font-bold">{m.name}</h1>
        <div className="mt-1 font-mono text-sm text-zinc-500">{m.id}</div>
        {m.canonicalSlug && m.canonicalSlug !== m.id && (
          <div className="mt-0.5 font-mono text-xs text-zinc-600">
            canonical: {m.canonicalSlug}
          </div>
        )}
      </div>

      {/* Description */}
      {m.description && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Description</h2>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-300">
            <Markdown>{m.description}</Markdown>
          </div>
        </section>
      )}

      {/* Notes (manual entries) */}
      {m.notes && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Notes</h2>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4 text-sm text-zinc-300 whitespace-pre-wrap">
            {m.notes}
          </div>
        </section>
      )}

      {/* Stat grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-8">
        <Stat label="Context length" value={m.contextLength ? `${m.contextLength.toLocaleString()} tok` : "—"} />
        <Stat
          label="Max completion"
          value={m.maxCompletionTokens ? `${m.maxCompletionTokens.toLocaleString()} tok` : "—"}
        />
        <Stat label="Knowledge cutoff" value={m.knowledgeCutoff ?? "—"} />
        <Stat label="Expires" value={m.expirationDate ?? "—"} />
        <Stat label="Added to OpenRouter" value={new Date(m.openrouterCreatedAt).toLocaleDateString()} />
        <Stat label="Cache last refreshed" value={new Date(m.fetchedAt).toLocaleDateString()} />
        <Stat label="Primary modality" value={m.primaryModality ?? "—"} />
        <Stat label="Source" value={m.isManual ? "Manual entry" : "OpenRouter"} />
      </div>

      {/* Modalities */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-8">
        <ModalityBlock title="Input modalities" items={m.inputModalities} />
        <ModalityBlock title="Output modalities" items={m.outputModalities} />
      </section>

      {/* Pricing */}
      <section className="mb-8">
        <h2 className="text-lg font-semibold mb-2">Pricing</h2>
        <PricingTable pricing={m.pricing} />
      </section>

      {/* Supported parameters */}
      <section className="mb-8">
        <h2 className="text-lg font-semibold mb-2">
          Supported parameters
          <span className="ml-2 text-sm font-normal text-zinc-500">
            ({m.supportedParameters.length})
          </span>
        </h2>
        {m.supportedParameters.length === 0 ? (
          <div className="text-sm text-zinc-500 italic">None reported.</div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {m.supportedParameters.map((p) => (
              <span
                key={p}
                className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-xs font-mono text-zinc-300"
              >
                {p}
              </span>
            ))}
          </div>
        )}
      </section>

      {/* Default parameters */}
      {m.defaultParameters && Object.keys(m.defaultParameters).length > 0 && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Default parameters</h2>
          <pre className="rounded-lg border border-zinc-800 bg-zinc-900/60 p-4 text-xs text-zinc-300 overflow-x-auto">
            {JSON.stringify(m.defaultParameters, null, 2)}
          </pre>
        </section>
      )}

      {/* External links */}
      <section className="mb-8 flex flex-wrap gap-3 text-sm">
        {!m.isManual && (
          <ExtLink href={`https://openrouter.ai/${m.id}`} label="OpenRouter page" />
        )}
        {m.huggingFaceId && (
          <ExtLink href={`https://huggingface.co/${m.huggingFaceId}`} label="Hugging Face" />
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className="text-sm font-medium mt-0.5 text-zinc-100">{value}</div>
    </div>
  );
}

function ModalityBlock({ title, items }: { title: string; items: string[] }) {
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 p-4">
      <div className="text-xs uppercase text-zinc-500 mb-2">{title}</div>
      {items.length === 0 ? (
        <div className="text-sm text-zinc-500 italic">None</div>
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {items.map((m) => (
            <span
              key={m}
              className="rounded-md bg-zinc-800 px-2 py-0.5 text-xs text-zinc-200"
            >
              {m}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function PricingTable({ pricing }: { pricing: Record<string, unknown> }) {
  const entries = Object.entries(pricing).filter(
    ([, v]) => v !== null && v !== undefined && v !== ""
  );
  if (entries.length === 0) {
    return <div className="text-sm text-zinc-500 italic">No pricing data.</div>;
  }
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 overflow-hidden">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-800 text-left text-zinc-500 text-xs uppercase">
            <th className="px-4 py-2 font-medium">Field</th>
            <th className="px-4 py-2 font-medium">Per token (USD)</th>
            <th className="px-4 py-2 font-medium">Per million</th>
          </tr>
        </thead>
        <tbody>
          {entries.map(([k, v]) => {
            const perMil = formatPricePerMillion(v);
            return (
              <tr key={k} className="border-b border-zinc-800/50 last:border-b-0">
                <td className="px-4 py-2 font-mono text-zinc-300">{k}</td>
                <td className="px-4 py-2 text-zinc-400 font-mono text-xs">{String(v)}</td>
                <td className="px-4 py-2 text-zinc-300">{perMil ?? "—"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ExtLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
    >
      {label}
      <ExternalLink className="h-3.5 w-3.5" />
    </a>
  );
}
