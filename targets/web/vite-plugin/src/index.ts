import { spawnSync } from "node:child_process";
import { readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import type { Manifest } from "@plasma-media/kiln-core/parse";
import type { Plugin, ResolvedConfig, ViteDevServer } from "vite";

const virtualEntry = "virtual:kiln/screens";

function contains(root: string, file: string) {
  const path = relative(root, file);
  return path !== ".." && !path.startsWith(".." + sep) && !isAbsolute(path);
}

interface KilnOptions {
  config: string;
  out?: string;
  /** "web" (по умолчанию), "tizen" или "webos": значение `usePlatform()`. */
  platform?: string;
}

export function kiln(options: KilnOptions): Plugin {
  let vite: ResolvedConfig;
  let server: ViteDevServer | undefined;
  let config: string;
  let out: string;
  let entry: string;
  let cliBin: string;
  let repoRoot: string;
  let failure: Error | undefined;
  let inputs = new Set<string>();

  function build() {
    const execution = spawnSync(process.execPath, [
      cliBin, "build", "--config", config, "--target", "dom", "--out", out,
      ...(options.platform === undefined ? [] : ["--platform", options.platform]),
    ], { encoding: "utf8" });
    if (execution.error || execution.status !== 0) {
      watchListed();
      throw new Error(execution.stderr?.trim() || execution.error?.message || `Kiln stopped: ${execution.signal}`);
    }
    if (execution.stderr.trim()) vite.logger.warn(execution.stderr.trim());
    const manifest = JSON.parse(readFileSync(resolve(out, "manifest.json"), "utf8")) as Manifest;
    inputs = new Set(Object.keys(manifest.inputs).map(file => resolve(dirname(config), file)));
    for (const file of Object.keys(manifest.compilerInputs ?? {})) inputs.add(resolve(repoRoot, file));
    server?.watcher.add([...inputs]);
  }

  // Неудачная сборка не пишет manifest, а файл с ошибкой может лежать вне папки проекта:
  // без слежения за ним исправление не пересоберёт (KILN-31).
  function watchListed() {
    const listed = spawnSync(process.execPath, [cliBin, "inputs", "--config", config], { encoding: "utf8" });
    for (const line of listed.stdout?.split("\n") ?? []) {
      if (line) inputs.add(resolve(dirname(config), line.slice(line.indexOf(" ") + 1)));
    }
    server?.watcher.add([...inputs]);
  }

  function showError(error: Error) {
    server?.ws.send({ type: "error", err: { message: error.message, stack: "", plugin: "kiln" } });
  }

  function rebuild(reload = true) {
    try {
      build();
      failure = undefined;
      if (server) {
        server.environments.client.moduleGraph.invalidateAll();
        if (reload) server.ws.send({ type: "full-reload" });
      }
    } catch (error) {
      failure = error as Error;
      vite.logger.error(failure.message);
      showError(failure);
    }
  }

  return {
    name: "kiln",
    enforce: "pre",
    configResolved(resolved) {
      vite = resolved;
      // Solid Query v5 has its own Solid 1 peer. A global Vite dedupe
      // would resolve that peer's solid-js/web import against Solid 2.
      vite.resolve.dedupe = vite.resolve.dedupe.filter(name => name !== "solid-js");
      for (const environment of Object.values(vite.environments)) {
        environment.resolve.dedupe = environment.resolve.dedupe.filter(name => name !== "solid-js");
      }
      config = resolve(vite.root, options.config);
      out = resolve(vite.root, options.out ?? "build/kiln/dom");
      entry = resolve(out, "index.tsx");
      let kilnPkg: string;
      try {
        kilnPkg = createRequire(config).resolve("@plasma-media/kiln/package.json");
      } catch {
        throw new Error(
          `Kiln: пакет @plasma-media/kiln не найден от конфига ${config}. ` +
          `Добавьте @plasma-media/kiln в зависимости приложения.`
        );
      }
      cliBin = resolve(dirname(kilnPkg), "bin", "kiln.mjs");
      repoRoot = resolve(dirname(realpathSync(kilnPkg)), "..");
    },
    buildStart() {
      if (vite.command === "build") build();
      // No client yet: Vite would keep the full-reload for the first one, which then reloads itself while loading.
      else rebuild(false);
    },
    resolveId(id) {
      // Return a physical .tsx id so the Solid transform and Vite maps see it.
      if (id === virtualEntry) return entry;
    },
    load(id) {
      if (!contains(resolve(out, "dom"), id) || !id.endsWith(".tsx")) return;
      const code = readFileSync(id, "utf8");
      if (!code.includes("//# sourceMappingURL=")) return;
      return { code: code.replace(/\/\/# sourceMappingURL=.*\n$/, ""), map: JSON.parse(readFileSync(id + ".map", "utf8")) };
    },
    configureServer(devServer) {
      server = devServer;
      devServer.watcher.add(dirname(config));
      const staging = resolve(dirname(out), `.${basename(out)}.kiln-lock`);
      devServer.watcher.on("all", (event, file) => {
        if (!["add", "change", "unlink"].includes(event)) return;
        const path = resolve(file);
        if (contains(out, path) || contains(staging, path)) return;
        if (path === config || inputs.has(path) || (contains(dirname(config), path) && /\.(?:[cm]?ts|tsx|css|json)$/.test(path))) {
          rebuild();
        }
      });
      devServer.ws.on("connection", () => {
        if (failure) showError(failure);
      });
    },
  };
}
