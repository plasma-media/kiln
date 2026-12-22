// Independent KILN-06-R1 probes. Append a batch to fixtures-positive.ts to run on the JVM.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { analyzeLogicSources } from "@plasma-media/kiln-core/logic";
import { emitJsModule } from "@plasma-media/kiln-target-web/emit/logic";

const sync = (id, body, expected, prefix = "") => ({
  id: "r1_" + id, source: prefix + "\nexport function run(): string {\n" + body + "\n}\n", expected,
});
const asyncCase = (id, body, expected, prefix = "") => ({
  id: "r1_" + id, source: prefix + "\nexport async function run(): Promise<string> {\n" + body + "\n}\n", expected,
});
export const probes = [
  sync("format", 'return [String(1e21), String(1e-7), String(-0), String(0/0), String(0.1+0.2), String(9007199254740993)].join("|");', "1e+21|1e-7|0|NaN|0.30000000000000004|9007199254740992"),
  sync("shortest", 'return String(5e-324) + "|" + String(1000000000000000100);', "5e-324|1000000000000000100"),
  sync("round", 'return [String(-7 % 3), String(7 % -3), String(Math.round(-1.5)), String(Math.round(2.5)), String(1/Math.round(-0.5)), String(Math.round(0.49999999999999994)), String(Math.round(4503599627370497))].join("|");', "-1|1|-1|3|-Infinity|0|4503599627370497"),
  sync("nan", 'const n = 0/0; return [String(n === n), String(n !== n), String(n < 0), String([n].includes(n)), String([n].indexOf(n))].join("|");', "false|true|false|true|-1"),
  sync("int", `
  const out: string[] = [];
  try { intAdd(int(2147483647),int(1));
  } catch(e) { out.push(errorMessage(e));
  }
  try { intSub(int(-2147483648),int(1));
  } catch(e) { out.push(errorMessage(e));
  }
  try { intMul(int(2147483647),int(2147483647));
  } catch(e) { out.push(errorMessage(e));
  }
  try { intDiv(int(-2147483648),int(-1));
  } catch(e) { out.push(errorMessage(e));
  }
  try { intDiv(int(1),int(0));
  } catch(e) { out.push(errorMessage(e));
  }
  try { int(1.5);
  } catch(e) { out.push(errorMessage(e));
  } out.push(String(intToNumber(intDiv(int(-7),int(3)))));
  return out.join("|");
`, "IntOverflow: 2147483648|IntOverflow: -2147483649|IntOverflow: 4611686014132420600|IntOverflow: -2147483648 / -1|IntDivideByZero|IntOverflow: 1.5|-2", 'import { int, intAdd, intSub, intMul, intDiv, intToNumber, errorMessage } from "@plasma-media/kiln";'),
  sync("spread", 'const a: Row = {x: 1, y: 2}; const b: Row = {...a, y: 5}; return String(b.x) + "|" + String(b.y);', "1|5", 'type Row = {x: number; y: number};'),
  sync("bindings", 'const f: (() => number)[] = []; for(let i=0;i<3;i++){ let n=i; f.push(()=>n+i); n+=10; } return f.map(g=>g()).join("|");', "10|12|14"),
  sync("sort", 'const n: string[]=["b1","a1","b2","a2"]; n.sort((a,b)=>a[0]===b[0] ? 0/0 : a < b ? -0.5 : 0.5); return n.join("|");', "a1|a2|b1|b2"),
  sync("collections", `
  const m=new Map<string,number>();
  const s=new Set<string>();
  m.set("a",1);
  m.set("b",2);
  m.delete("a");
  m.set("a",3);
  s.add("y");
  s.add("x");
  s.delete("y");
  s.add("y");
  const out: string[]=[];
  for(const [k,v] of m){out.push(k+String(v));} for(const x of s){out.push(x);} return out.join("");
`, "b2a3xy"),
  sync("nullish", 'const r: Row | null = get(0,"",false); return String(r?.x ?? 9)+"|"+(r?.s ?? "bad")+"|"+String(r?.b ?? true);', "0||false", 'type Row={x:number;s:string;b:boolean}; function get(x:number,s:string,b:boolean): Row | null { return {x:x,s:s,b:b}; }'),
  asyncCase("microtasks", 'const a: string[]=[]; const p=step(a); a.push("caller"); await p; return a.join("|");', "start|caller|resume", 'async function tick(): Promise<number> { return 1; } async function step(log: string[]): Promise<void> { log.push("start"); await tick(); log.push("resume"); }'),
  asyncCase("late_abort", `
  const a: string[]=[];
  const c=new AbortController();
  const p=work(c.signal,a);
  await delay(10);
  c.abort("now");
  await delay(100);
  if (!c.signal.aborted) await p;
  return a.join("|");
`, "start|late|finally", 'import { delay, withAbort } from "@plasma-media/kiln"; async function work(s: AbortSignal, log: string[]): Promise<string> { return await withAbort<string>(s, async (): Promise<string> => { try { log.push("start"); await delay(60); log.push("late"); return "late"; } catch(e) { log.push("caught"); return "caught"; } finally { log.push("finally"); } }); }'),
  sync("names", 'const val = 1; const when = 2; const object = 3; const fun=4; const is=5; const $x=6; const _x=7; return [val,when,object,fun,is,$x,_x].join("|");', "1|2|3|4|5|6|7"),
  sync("sealed", 'return name({kind:"a", x: 2}) + "|" + name({kind:"b", y:"b"});', "2|b", 'type V = {kind:"a";x:number} | {kind:"b";y:string}; function name(v:V):string { switch(v.kind) { case "a": return String(v.x); case "b": return v.y; } }'),
];

if (process.argv[2] === "--append") {
  const batch = process.argv[3];
  if (batch !== "common" && batch !== "names") {
    throw new Error("Expected --append common or --append names");
  }
  const selected = probes.filter(probe => (probe.id === "r1_names") === (batch === "names"));
  console.log("\nPOSITIVE_FIXTURES.push(..." + JSON.stringify(selected, null, 2) + ");");
} else {
  const directory = mkdtempSync(join(tmpdir(), "kiln-r1-node-"));
  const runtimeImport = fileURLToPath(new URL("../../targets/web/runtime/src/logic.ts", import.meta.url));
  try {
    for (const probe of probes) {
      const analysis = analyzeLogicSources({ [probe.id + ".ts"]: probe.source });
      const diagnostics = [...analysis.tsDiagnostics, ...analysis.diagnostics];
      if (diagnostics.length) throw new Error(JSON.stringify(diagnostics));
      const js = emitJsModule(analysis.ir.modules[0], { runtimeImport });
      const file = join(directory, js.fileName);
      writeFileSync(file, js.code);
      const actual = await (await import(pathToFileURL(file))).run();
      console.log(probe.id, JSON.stringify(actual));
      if (actual !== probe.expected) process.exitCode = 1;
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
