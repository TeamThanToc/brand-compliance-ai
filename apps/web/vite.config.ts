// Owner: Leader (Ownership.md).
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { samplesPlugin } from "./vite-samples";

export default defineConfig({
  plugins: [react(), tailwindcss(), samplesPlugin()],
  server: { port: 5173, strictPort: true },
  // Maps would be served publicly with the static assets.
  build: { sourcemap: false, chunkSizeWarningLimit: 900 },
});
