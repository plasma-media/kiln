import { defineConfig, searchForWorkspaceRoot } from "vite";
import solid from "@solidjs/vite-plugin";
import { kiln } from "@plasma-media/kiln-vite-plugin";

export default defineConfig({
  plugins: [kiln({ config: process.env.KILN_CONFIG ?? "../basic/kiln.config.json" }), solid()],
  build: { cssMinify: false, sourcemap: true },
  server: { fs: { allow: [searchForWorkspaceRoot(import.meta.dirname)] } },
});
