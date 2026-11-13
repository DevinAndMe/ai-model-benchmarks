// Cookie behind the admin nav's "Show empty" checkbox. Kept in its own module,
// free of server imports, so the client checkbox and the server filter
// (lib/emptyChallenges.ts) can share the name.
export const SHOW_EMPTY_COOKIE = "jb-show-empty";
