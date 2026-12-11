/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  // Relative asset paths: the same build works at a GitHub Pages project path (/fnt-flash/) and at /.
  base: "./",
  plugins: [preact()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
  },
  preview: {
    port: 4173,
  },
  test: {
    environment: "node",
  },
});
