// Owner: Leader (Ownership.md). Where to go after Sign in (FR-AUTH-01): the `next` page the person was
// sent from, but only a path inside this app, so a crafted link cannot send them to another site.
export function safeNextPath(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (next === "/sign-in" || next.startsWith("/sign-in?") || next.startsWith("/sign-in/")) return "/";
  return next;
}
