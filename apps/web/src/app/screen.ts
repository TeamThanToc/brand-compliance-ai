// Owner: Leader (Ownership.md). How a module declares its screens. Each src/modules/<m>/screens.tsx
// default-exports a ScreenDef[]; `pnpm gen` collects them into src/screens.gen.ts (ADR-057).
import type { SessionUser } from "@bcai/contracts";
import type { LucideIcon } from "lucide-react";
import type { ComponentType } from "react";

export interface NavEntry {
  label: string;
  icon: LucideIcon;
  /** Position in the primary navigation (UX-UI.md §6.3.2). */
  order: number;
  /** Shown when this returns true for the signed-in person. */
  show: (s: SessionUser) => boolean;
  /** Optional count shown beside the label (for example the review queue). */
  countKey?: "reviewQueue" | "releases" | "escalations";
}

export interface ScreenDef {
  /** SCR-xx from UX-UI.md §6.4. */
  id: string;
  /** React Router path, for example /campaigns/:campaignId. */
  path: string;
  title: string;
  Component: ComponentType;
  /** Reachable without signing in (SCR-01 … 03). */
  public?: boolean;
  /** Feature flag that must be on (process doc, execution step 1). */
  flag?: string;
  nav?: NavEntry;
}

export const defineScreens = (screens: ScreenDef[]) => screens;
