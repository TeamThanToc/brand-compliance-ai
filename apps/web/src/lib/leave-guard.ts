// Owner: Leader (Ownership.md). When leaving a page with unsaved changes needs a confirmation (bug report item 15).
// A change of query string or hash stays on the same page and is not a leave; a navigation the page starts
// itself (after Submit or Discard) is allowed explicitly.
export function shouldBlockLeave(dirty: boolean, allowed: boolean, from: { pathname: string }, to: { pathname: string }): boolean {
  return dirty && !allowed && from.pathname !== to.pathname;
}
