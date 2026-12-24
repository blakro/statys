import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Clerk importe « next/server », que Node seul ne sait pas résoudre.
  test: { server: { deps: { inline: ["@clerk/nextjs"] } } },
});
