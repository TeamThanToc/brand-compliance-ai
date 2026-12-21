// Owner: Leader (Ownership.md). Asks before leaving a page with unsaved changes (bug report item 15):
// in-app navigation shows a confirmation dialog; closing or reloading the tab gets the browser's own prompt.
import { useEffect, useRef } from "react";
import { useBlocker } from "react-router";
import { CONFIRM } from "../lib/copy";
import { shouldBlockLeave } from "../lib/leave-guard";
import { ConfirmDialog } from "./feedback";

export function useLeaveGuard(dirty: boolean) {
  const allowed = useRef(false);
  const blocker = useBlocker(({ currentLocation, nextLocation }) => shouldBlockLeave(dirty, allowed.current, currentLocation, nextLocation));

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const dialog = (
    <ConfirmDialog
      open={blocker.state === "blocked"}
      title="Leave without saving?"
      body={CONFIRM.leaveUnsaved}
      confirmLabel="Leave without saving"
      variant="destructive"
      onConfirm={() => blocker.proceed?.()}
      onCancel={() => blocker.reset?.()}
    />
  );
  /** Call before a navigation the page starts itself, such as after Submit or Discard. */
  const allowLeave = () => {
    allowed.current = true;
  };
  return { dialog, allowLeave };
}
