/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "mock" (default: the prototype's in-browser fake server) or "http" (the real API). */
  readonly VITE_DATA_MODE?: "mock" | "http";
  /** Comma-separated feature flags turned on against the real API, for example "assets.enabled". */
  readonly VITE_FLAGS_ON?: string;
  /** Comma-separated feature flags turned off in every mode. */
  readonly VITE_FLAGS_OFF?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
