/// <reference types="vitest/config" />
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as {
  version: string;
};

/** Short commit the site is built from, with `-dirty` for uncommitted changes. `GIT_COMMIT` overrides it (for builds
 *  without `.git`, such as the Docker image); `unknown` when neither is available. */
function gitCommit(): string {
  if (process.env.GIT_COMMIT) return process.env.GIT_COMMIT.slice(0, 7);
  const git = (args: string) =>
    execSync(`git ${args}`, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  try {
    return git("rev-parse --short HEAD") + (git("status --porcelain") ? "-dirty" : "");
  } catch {
    return "unknown";
  }
}

export default defineConfig({
  // Relative asset paths: the same build works at a GitHub Pages project path (/fnt-flash/) and at /.
  base: "./",
  plugins: [preact()],
  define: {
    __APP_VERSION__: JSON.stringify(version),
    __GIT_COMMIT__: JSON.stringify(gitCommit()),
  },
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
