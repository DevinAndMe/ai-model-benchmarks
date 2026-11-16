import { notFound, permanentRedirect } from "next/navigation";
import Link from "next/link";
import { cache } from "react";
import { ChevronLeft, ExternalLink, Volume2, VolumeX } from "lucide-react";
import { prisma } from "@/lib/db";
import {
  serializeModel,
  formatPricePerMillion,
  formatPricePerRequest,
  formatDay,
  parsePrice,
  PER_REQUEST_PRICE_FIELDS,
  audioClaim,
  type SerializedModel,
} from "@/lib/models";
import { isAdminMode } from "@/lib/adminMode";
import { loadRecentArenaLineups, RECENT_LINEUPS } from "@/lib/recentArenaLineups";
import { RecentArenaLineups } from "@/components/RecentArenaLineups";
import { Markdown } from "@/components/Markdown";
import { AdminOnly } from "@/components/AdminOnly";
import { CuratorNotesEditor } from "./CuratorNotesEditor";
import { ModelRounds } from "@/components/ModelRounds";
import { modelIdFromParams, modelPath } from "@/lib/urls";
import { OG_SIZE, modelDisplayName, pageMetadata } from "@/lib/seo";
import { getModelFootprint } from "@/lib/modelFootprint";

// Public pages are cached (ISR): rendered on first visit, kept until the next
// deploy, re-rendered at most once a day after that. See lib/publicCache.ts.
export const revalidate = 86400;
export async function generateStaticParams() {
  return [];
}

type Params = { params: Promise<{ id: string[] }> };

// The catalog id is "<vendor>/<model>", so the page lives at /models/<vendor>/<model>.
// Links from before 2026-11-13 encoded the slash (/models/openai%2Fgpt-6-astra);
// that arrives as one segment and redirects to the two-segment form.
async function resolveId(params: Params["params"]) {
  const parts = (await params).id;
  const id = modelIdFromParams(parts);
  return { id, legacy: parts.length === 1 && id.includes("/") };
}

const getModelRow = cache((id: string) => prisma.openRouterModel.findUnique({ where: { id } }));

export async function generateMetadata({ params }: Params) {
  const { id } = await resolveId(params);
  const row = await getModelRow(id);
  if (!row) return { title: "Model not found" };
  const f = await getModelFootprint(id);
  if (f.answers === 0 && !isAdminMode()) return { title: "Model not found" };
  const name = modelDisplayName(row.name, id);
  const vendor = row.name.includes(":") ? row.name.split(":")[0].trim() : id.split("/")[0];
  const benchmarks = f.benchmarks.slice(0, 4).join(", ");
  const videos = f.videoCount ? ` Featured in ${f.videoCount} video${f.videoCount === 1 ? "" : "s"}.` : "";
  return pageMetadata({
    title: `${name} benchmark results: answers, scores, cost`,
    description: f.answers
      ? `${name} (${vendor}) answered ${f.challenges} benchmark challenge${f.challenges === 1 ? "" : "s"}${benchmarks ? ` in ${benchmarks}` : ""}. Every full answer, score, token count and cost.${videos}`
      : `${name} (${vendor}): catalog details and prices. No benchmark answers recorded yet.`,
    path: modelPath(id),
    image: { url: `/og${modelPath(id)}`, ...OG_SIZE, alt: `${name} benchmark results` },
    // Public: never reached (no answers is a 404). Admin: a price table.
    noindex: f.answers === 0,
  });
}

export default async function ModelDetailPage({ params }: Params) {
  const { id: decodedId, legacy } = await resolveId(params);
  if (legacy) permanentRedirect(modelPath(decodedId));

  const row = await getModelRow(decodedId);
  if (!row) notFound();
  // The public site has a page only for models it has answers from; the rest
  // of the OpenRouter catalog is a price table OpenRouter already publishes.
  if (!isAdminMode() && (await getModelFootprint(decodedId)).answers === 0) notFound();

  const m = serializeModel(row);

  // Same section as the home and benchmark pages, narrowed to the rounds this
  // model was a column in. Admin-gated at the call site for the same reason as
  // there: every row links into the arena, which 404s on the public deploy.
  const lineups = isAdminMode()
    ? await loadRecentArenaLineups(RECENT_LINEUPS, { model: m.id })
    : [];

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
        <AdminOnly>
          {m.canonicalSlug && m.canonicalSlug !== m.id && (
            <div className="mt-0.5 font-mono text-xs text-zinc-600">
              canonical: {m.canonicalSlug}
            </div>
          )}
        </AdminOnly>
      </div>

      {/* Audio-in-video capability, for models that take video at all. The one
          fact that decides whether a model's commentary on a clip's soundtrack
          is reporting or invention — see audioClaim() in lib/models.ts. */}
      {m.inputModalities.includes("video") && <AudioCapabilityCard model={m} />}

      {/* What we have actually put in front of it, most recently run first.
          Its own badge leads each row, so the column that is this page is
          obvious among the models it was up against. */}
      <RecentArenaLineups lineups={lineups} highlightModel={m.id} />

      {/* Public: the videos about this model and every round it answered in. */}
      <ModelRounds modelId={m.id} />

      {/* Ours before OpenRouter's: their blurb is truncated mid-sentence for
          most of the catalog, so this is usually the substantive part. */}
      {(m.curatorSummary || m.curatorNote) && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">Our notes</h2>
          <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-4">
            {m.curatorSummary && (
              <p className="text-base font-medium leading-relaxed text-zinc-100">
                {m.curatorSummary}
              </p>
            )}
            {m.curatorNote && (
              <div className="mt-2 text-sm text-zinc-300">
                <Markdown>{m.curatorNote}</Markdown>
              </div>
            )}
          </div>
        </section>
      )}

      <AdminOnly>
        <CuratorNotesEditor
          modelId={m.id}
          initialSummary={m.curatorSummary}
          initialNote={m.curatorNote}
        />
      </AdminOnly>

      {/* Description */}
      {m.description && (
        <section className="mb-8">
          <h2 className="text-lg font-semibold mb-2">
            Description
            <span className="ml-2 text-xs font-normal text-zinc-500">from OpenRouter</span>
          </h2>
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
        <Stat label="Added to OpenRouter" value={formatDay(m.openrouterCreatedAt)} />
        <Stat label="Catalog data as of" value={formatDay(m.fetchedAt)} />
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

// Verdict + the evidence behind it. The receipts matter: on stream the useful
// move is not "trust me", it's "here is the clip, here is what it said".
function AudioCapabilityCard({ model }: { model: SerializedModel }) {
  const claim = audioClaim(model);
  const tone =
    claim.state === "hears"
      ? "border-emerald-500/30 bg-emerald-500/5"
      : claim.state === "deaf"
        ? "border-red-500/30 bg-red-500/5"
        : "border-zinc-700 bg-zinc-900/40";
  const Icon = claim.state === "hears" ? Volume2 : VolumeX;
  const iconTone =
    claim.state === "hears"
      ? "text-emerald-400"
      : claim.state === "deaf"
        ? "text-red-400"
        : "text-zinc-500";

  let said: string | null = null;
  if (model.audioProbeDetail) {
    try {
      const d = JSON.parse(model.audioProbeDetail) as {
        embedded?: { said?: string };
      };
      said = d.embedded?.said?.trim() || null;
    } catch {
      said = null;
    }
  }

  return (
    <section className="mb-8">
      <h2 className="text-lg font-semibold mb-2">Audio inside a video clip</h2>
      <div className={`rounded-lg border p-4 ${tone}`}>
        <div className="flex items-center gap-2">
          <Icon className={`h-5 w-5 shrink-0 ${iconTone}`} />
          <span className="text-base font-semibold text-zinc-100">{claim.label}</span>
          {model.audioProbedAt && (
            <span className="text-xs text-zinc-500">
              probed {model.audioProbedAt.slice(0, 10)}
            </span>
          )}
        </div>
        <p className="mt-2 text-sm leading-relaxed text-zinc-400">{claim.detail}</p>
        {said && (
          <div className="mt-3">
            <div className="text-[10px] uppercase tracking-wide text-zinc-500">
              What it answered
            </div>
            <pre className="mt-1 whitespace-pre-wrap rounded-md border border-zinc-800 bg-zinc-950/60 p-2 font-mono text-xs text-zinc-300">
              {said}
            </pre>
          </div>
        )}
      </div>
    </section>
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

// OpenRouter's pricing object: scalar per-token prices, a couple of per-request
// prices (PER_REQUEST_PRICE_FIELDS), and `overrides`, a list of tiers that
// replace some prices above a prompt length. Each kind gets its own unit.
type PriceTier = Record<string, unknown> & { min_prompt_tokens?: number };

function priceCell(field: string, v: unknown): { raw: string; shown: string } {
  if (PER_REQUEST_PRICE_FIELDS.has(field)) {
    return { raw: String(v), shown: `${formatPricePerRequest(v) ?? "free"} per ${field === "web_search" ? "search" : "request"}` };
  }
  if (field === "discount") return { raw: String(v), shown: `${Math.round((parsePrice(v) ?? 0) * 100)}% off` };
  const n = parsePrice(v);
  return { raw: String(v), shown: n === 0 ? "free" : `${formatPricePerMillion(v) ?? "—"} per million tokens` };
}

function PricingTable({ pricing }: { pricing: Record<string, unknown> }) {
  const scalar = Object.entries(pricing).filter(
    ([, v]) => (typeof v === "string" && v !== "") || typeof v === "number"
  );
  const tiers = Array.isArray(pricing.overrides) ? (pricing.overrides as PriceTier[]) : [];
  if (scalar.length === 0) {
    return <div className="text-sm text-zinc-500 italic">No pricing data.</div>;
  }
  return (
    <div className="rounded-lg border border-zinc-800 bg-zinc-900/40 overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-800 text-left text-zinc-500 text-xs uppercase">
            <th className="px-4 py-2 font-medium">Field</th>
            <th className="px-4 py-2 font-medium">Price</th>
            <th className="px-4 py-2 font-medium">As listed (USD)</th>
          </tr>
        </thead>
        <tbody>
          {scalar.map(([k, v]) => {
            const { raw, shown } = priceCell(k, v);
            return (
              <tr key={k} className="border-b border-zinc-800/50 last:border-b-0">
                <td className="px-4 py-2 font-mono text-zinc-300">{k}</td>
                <td className="px-4 py-2 text-zinc-300">{shown}</td>
                <td className="px-4 py-2 text-zinc-500 font-mono text-xs">{raw}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {tiers.length > 0 && (
        <div className="border-t border-zinc-800 px-4 py-3 text-sm text-zinc-400">
          <div className="mb-1 text-xs uppercase text-zinc-500">Long-prompt pricing</div>
          <ul className="space-y-1">
            {tiers.map((t, i) => {
              const prices = Object.entries(t).filter(([k]) => k !== "min_prompt_tokens");
              return (
                <li key={i}>
                  {typeof t.min_prompt_tokens === "number"
                    ? `Prompts over ${t.min_prompt_tokens.toLocaleString("en-US")} tokens: `
                    : "Tier: "}
                  {prices.map(([k, v]) => `${k} ${priceCell(k, v).shown}`).join(", ")}
                </li>
              );
            })}
          </ul>
        </div>
      )}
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
