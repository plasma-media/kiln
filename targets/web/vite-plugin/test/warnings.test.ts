// A warning of the compiler reaches the console of Vite and stops neither a build nor the dev server.
import assert from "node:assert/strict";
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import test, { type TestContext } from "node:test";
import { build, createLogger, createServer, type Logger } from "vite";
import { kiln } from "../src/index.ts";

const screen = 'import { FocusGroup } from "@plasma-media/kiln";\n' +
  'export function Home() { return <div><FocusGroup id="g" targets={["a"]} /><button id="a" /><button id="lost" /></div>; }\n';
const warning = /screens\/Home\.tsx:2:\d+: warning KFOC0005: /;

function project(context: TestContext) {
  const root = mkdtempSync(resolve(tmpdir(), "kiln-vite-warning-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  cpSync(resolve(import.meta.dirname, "../../../../fixtures/basic"), resolve(root, "basic"), { recursive: true });
  writeFileSync(resolve(root, "basic/src/screens/Home.tsx"), screen);
  writeFileSync(resolve(root, "main.js"), "export {};\n");
  writeFileSync(resolve(root, "index.html"), '<script type="module" src="/main.js"></script>\n');
  const warnings: string[] = [];
  const logger: Logger = { ...createLogger("silent"), warn: message => void warnings.push(message) };
  const options = { root, configFile: false as const, customLogger: logger, plugins: [kiln({ config: "basic/kiln.config.json", out: "out" })] };
  return { root, warnings, options };
}

test("a build prints the warning and succeeds", { timeout: 60000 }, async context => {
  const { root, warnings, options } = project(context);
  await build(options);
  assert.ok(warnings.some(message => warning.test(message)), warnings.join("\n"));
  assert.ok(existsSync(resolve(root, "dist/index.html")));
});

test("the dev server prints the warning on every rebuild and keeps running", { timeout: 60000 }, async context => {
  const { root, warnings, options } = project(context);
  const server = await createServer({ ...options, server: { port: 0 } });
  context.after(() => server.close());
  const found = () => warnings.filter(message => warning.test(message)).length;
  const until = async (count: number) => {
    for (let step = 0; step < 300 && found() < count; step++) await new Promise(accept => setTimeout(accept, 100));
    assert.ok(found() >= count, warnings.join("\n"));
  };
  const ready = new Promise<void>(accept => server.watcher.once("ready", () => accept()));
  await server.listen();
  await ready;
  await until(1);
  const first = found();
  await new Promise(accept => setTimeout(accept, 300));
  writeFileSync(resolve(root, "basic/src/screens/Home.tsx"), screen + "// changed\n");
  await until(first + 1);
  assert.ok(server.httpServer?.listening);
});
