// Admin surfaces (create / edit / run / score / upload / ingest) are gated on
// "admin mode". The deployed public site is read-only and must NEVER expose
// these — see src/lib/adminGuard.ts (server authorization) and the
// publish-deploy allowlist (which physically strips standalone admin routes).
//
// Resolution order:
//   NEXT_PUBLIC_ADMIN_MODE=true  → on  (force-enable, e.g. prod build run locally)
//   NEXT_PUBLIC_ADMIN_MODE=false → off (force-disable)
//   otherwise → on in local dev, off in production builds.
//
// Using a NEXT_PUBLIC_ var keeps a single source of truth that resolves the
// same way in server route handlers and client components (it is inlined into
// the client bundle at build time). It is a feature flag, not a secret.
export function isAdminMode(): boolean {
  const flag = process.env.NEXT_PUBLIC_ADMIN_MODE;
  if (flag === "true") return true;
  if (flag === "false") return false;
  return process.env.NODE_ENV !== "production";
}
