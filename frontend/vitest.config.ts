import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}", "theme/**/*.test.ts"],
  },
  // .test.tsx files render components with react-dom/server (no jsdom), Story 2.4.
  esbuild: { jsx: "automatic" },
  resolve: {
    // Order matters: the specific shared prefixes before the catch-all "@".
    alias: [
      { find: /^@shared\//, replacement: path.resolve(__dirname, "../shared/src") + "/" },
      { find: /^@\/types\//, replacement: path.resolve(__dirname, "../shared/src/types") + "/" },
      { find: /^@\/data\//, replacement: path.resolve(__dirname, "../shared/src/data") + "/" },
      { find: /^@\//, replacement: path.resolve(__dirname, "./src") + "/" },
    ],
  },
});
