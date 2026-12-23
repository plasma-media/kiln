import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test from "node:test";
import { createServer } from "vite";
import { kiln } from "../src/index.ts";

test("dev rebuilds, reports errors, recovers, renames and removes screens", { timeout: 30000 }, async () => {
  const root = mkdtempSync(resolve(tmpdir(), "kiln-vite-"));
  cpSync(resolve(import.meta.dirname, "../../../../fixtures/basic"), resolve(root, "basic"), { recursive: true });
  const source = resolve(root, "basic/src/screens/Home.tsx");
  const moved = resolve(root, "basic/src/screens/Renamed.tsx");
  const manifest = resolve(root, "out/manifest.json");
  const server = await createServer({ root, configFile: false, logLevel: "silent", plugins: [kiln({ config: "basic/kiln.config.json", out: "out" })], server: { port: 0 } });
  let listener: ((payload: any) => void) | undefined;
  const send = server.ws.send.bind(server.ws);
  server.ws.send = ((...args: any[]) => { listener?.(args[0]); return (send as any)(...args); }) as typeof server.ws.send;
  function waitFor(type: string, predicate: (payload: any) => boolean = () => true) {
    return new Promise<any>((accept, reject) => {
      const timer = setTimeout(() => { listener = undefined; reject(new Error(`Timed out waiting for ${type}`)); }, 10000);
      listener = payload => {
        if (payload?.type === type && predicate(payload)) {
          clearTimeout(timer);
          listener = undefined;
          accept(payload);
        }
      };
    });
  }
  try {
    const ready = new Promise<void>(accept => server.watcher.once("ready", () => accept()));
    await server.listen();
    await ready;
    const original = readFileSync(source, "utf8");
    const previous = readFileSync(manifest, "utf8");
    const previousIr = readFileSync(resolve(root, "out/ir.json"), "utf8");
    let event = waitFor("error");
    writeFileSync(source, 'export function Home() { const invalid: string = 123; return <Box />; }\n');
    const error = await event;
    assert.match(error.err.message, /screens\/Home\.tsx:\d+:\d+: error KFR0001/);
    assert.equal(readFileSync(manifest, "utf8"), previous);
    assert.equal(readFileSync(resolve(root, "out/ir.json"), "utf8"), previousIr);
    assert.ok(server.httpServer?.listening);
    event = waitFor("full-reload");
    writeFileSync(source, original);
    await event;
    assert.ok(server.httpServer?.listening);
    event = waitFor("full-reload", () => readFileSync(manifest, "utf8").includes("screens/Renamed.tsx"));
    renameSync(source, moved);
    await event;
    assert.ok(!readFileSync(manifest, "utf8").includes("screens/Home.tsx"));
    event = waitFor("full-reload", () => !readFileSync(manifest, "utf8").includes("screens/Renamed.tsx"));
    unlinkSync(moved);
    await event;
    assert.ok(server.httpServer?.listening);
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
});

// KILN-31: правка файла вне папки проекта пересобирает, в том числе после неудачной первой сборки.
test("dev watches modules imported from an external folder", { timeout: 30000 }, async () => {
  const root = mkdtempSync(resolve(tmpdir(), "kiln-vite-external-"));
  cpSync(resolve(import.meta.dirname, "../../../../fixtures/external"), root, { recursive: true });
  mkdirSync(resolve(root, "node_modules/@plasma-media"), { recursive: true });
  // Node's rmSync removes a symbolic link itself and never follows it.
  symlinkSync(resolve(import.meta.dirname, "../../../../fixtures/basic/node_modules/@plasma-media/kiln"),
    resolve(root, "node_modules/@plasma-media/kiln"));
  const source = resolve(root, "lib/suffix.ts");
  const original = readFileSync(source, "utf8");
  writeFileSync(source, "export function suffix(): string { return 1; }\n");
  const server = await createServer({ root: resolve(root, "app"), configFile: false, logLevel: "silent",
    plugins: [kiln({ config: "kiln.config.json", out: "../out" })], server: { port: 0 } });
  let listener: ((payload: any) => void) | undefined;
  const send = server.ws.send.bind(server.ws);
  server.ws.send = ((...args: any[]) => { listener?.(args[0]); return (send as any)(...args); }) as typeof server.ws.send;
  const waitFor = (type: string) => new Promise<any>((accept, reject) => {
    const timer = setTimeout(() => { listener = undefined; reject(new Error(`Timed out waiting for ${type}`)); }, 10000);
    listener = payload => {
      if (payload?.type !== type) return;
      clearTimeout(timer);
      listener = undefined;
      accept(payload);
    };
  });
  const output = () => readFileSync(resolve(root, "out/dom/logic/kilnext/up2/lib/suffix.mjs"), "utf8");
  try {
    const ready = new Promise<void>(accept => server.watcher.once("ready", () => accept()));
    await server.listen();
    await ready;
    // Слежение за добавленными файлами начинается не сразу.
    await new Promise(accept => setTimeout(accept, 300));
    let event = waitFor("full-reload");
    writeFileSync(source, original);
    await event;
    assert.match(output(), /"SUFFIX"/);
    event = waitFor("full-reload");
    writeFileSync(source, original.replace('"SUFFIX"', '"CHANGED"'));
    await event;
    assert.match(output(), /"CHANGED"/);
  } finally {
    await server.close();
    rmSync(root, { recursive: true, force: true });
  }
});
