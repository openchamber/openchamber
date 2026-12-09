import path from "node:path";
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const packages = path.resolve(here, "../../..");

export default defineConfig({
  root: here,
  logLevel: "warn",
  plugins: [react()],
  resolve: {
    alias: [
      { find: "@openchamber/sdk/schemas", replacement: path.join(packages, "sdk/src/schemas.ts") },
      { find: "@openchamber/sdk", replacement: path.join(packages, "sdk/src/index.ts") },
      { find: "@openchamber/ui", replacement: path.join(packages, "ui/src") },
      { find: "@", replacement: path.join(packages, "ui/src") },
    ],
  },
  server: { host: "127.0.0.1", strictPort: false },
});
