// Admin UI is gated on dev-mode. Production builds hide create/edit/upload
// surfaces entirely — the deployed public site is read-only.
export function isAdminMode(): boolean {
  return process.env.NODE_ENV === "development";
}
