import type { Span } from "../ir/index.ts";
import type { JsBuiltinId } from "./js-catalog.ts";

export const logicIrVersion = 1;

/** Kiln-собственные встроенные вызовы (не из JS-каталога). */
export type KilnBuiltinId =
  | "int" | "intAdd" | "intSub" | "intMul" | "intDiv" | "intMod" | "intNeg" | "intToNumber"
  | "now" | "nonNull" | "monotonicNow" | "delay" | "withAbort" | "withScopeAbort" | "errorMessage"
  | "jsonDecode" | "jsonEncode" | "invoke" | "fetch" | "fetchText" | "fetchJson"
  | "queryOptions" | "infiniteQueryOptions" | "mutationOptions" | "newQueryClient" | "queryMethod"
  | "untrack" | "flush" | "logFrame";

export type LogicDiagnosticCode =
  | "KLOG0001"
  | "KLOG0002"
  | "KLOG0003"
  | "KLOG0004"
  | "KLOG0005"
  | "KLOG0006"
  | "KLOG0007"
  | "KLOG0008"
  | "KLOG0009"
  | "KLOG0010"
  | "KLOG0011"
  | "KLOG0012"
  | "KLOG0013"
  | "KLOG0014"
  | "KLOG0015"
  | "KLOG0016"
  | "KLOG0017"
  | "KLOG0018"
  | "KLOG0019"
  | "KLOG0020"
  | "KLOG0021"
  | "KLOG0022"
  | "KLOG0023"
  | "KLOG0024"
  | "KLOG0025"
  | "KLOG0026"
  | "KLOG0027"
  | "KLOG0028"
  | "KLOG0029"
  | "KFR0006";

export interface LogicDiagnostic {
  code: LogicDiagnosticCode;
  level: "error" | "warning";
  file: string;
  line: number;
  column: number;
  message: string;
  span: Span;
}

export interface CallEffects {
  async: boolean;
  canThrow: boolean;
  cancellable: boolean;
}

export interface TypeParam {
  name: string;
  constraint?: LogicType;
}

export interface RecordField {
  name: string;
  type: LogicType;
  optional: boolean;
}

/** Ключ формы записи или объединения в `CloneShapes`: имя и аргументы типа. */
export const cloneKey = (t: { id: string; typeArgs: LogicType[] }): string => `${t.id}<${JSON.stringify(t.typeArgs)}>`;

/** Всё, что нужно цели для копии по типу: поля записей и варианты объединений. */
export interface CloneShapes {
  records: Record<string, { name: string; fields: { name: string; type: LogicType }[] }>;
  unions: Record<string, { variants: LogicType[] }>;
}

/** Повторное вычисление не видно: нет вызовов и присваиваний, порядок с соседями не важен. */
export function isPureExpr(e: LogicExpr): boolean {
  switch (e.kind) {
    case "numberLiteral": case "stringLiteral": case "booleanLiteral": case "nullLiteral": case "ident": case "arrowFn":
      return true;
    case "member": return isPureExpr(e.object);
    case "call": return e.builtin === "nonNull" && isPureExpr(e.args[0]);
    case "unary": return isPureExpr(e.operand);
    case "binary": return isPureExpr(e.left) && isPureExpr(e.right);
    case "spread": return isPureExpr(e.expr);
    default: return false;
  }
}

export type ObjectPart = { kind: "field"; name: string; value: LogicExpr } | { kind: "spread"; value: LogicExpr }
  /** `[key]: value` in the literal of a dictionary. */
  | { kind: "entry"; key: LogicExpr; value: LogicExpr };

export type LogicType =
  | { kind: "number" }
  | { kind: "int" }
  | { kind: "string" }
  | { kind: "boolean" }
  | { kind: "void" }
  | { kind: "never" }
  | { kind: "null" }
  | { kind: "unknown" }
  | { kind: "queryKeyPart" }
  | { kind: "error" }
  | { kind: "abortSignal" }
  | { kind: "abortController" }
  | { kind: "literal"; value: string | number | boolean }
  | { kind: "nullable"; inner: LogicType }
  | { kind: "array"; element: LogicType }
  | { kind: "tuple"; elements: LogicType[] }
  | { kind: "dict"; value: LogicType }
  | { kind: "map"; key: LogicType; value: LogicType }
  | { kind: "set"; element: LogicType }
  | { kind: "settledResult"; value: LogicType }
  | { kind: "jsonResult"; value: LogicType }
  | { kind: "promise"; value: LogicType }
  | { kind: "typeParam"; name: string }
  /** `order`: the written order of the fields of a shape, when it differs from the order of `fields`. */
  | { kind: "record"; id: string; name: string; typeArgs: LogicType[]; fields: RecordField[]; order?: string[] }
  | { kind: "union"; id: string; name: string; typeArgs: LogicType[]; discriminant: string; variants: string[] }
  | { kind: "literalUnion"; base: "string" | "number" | "boolean"; values: (string | number | boolean)[] }
  | {
      kind: "function";
      typeParams: TypeParam[];
      params: { name: string; type: LogicType; optional: boolean }[];
      returnType: LogicType;
      async: boolean;
    };

export interface LogicSymbol {
  id: number;
  name: string;
  kind: "const" | "let" | "param" | "function" | "import" | "catch";
  mutable: boolean;
  type: LogicType;
  scopeId: number;
  span: Span;
}

export interface LogicScope {
  id: number;
  parentId: number | null;
  kind: "module" | "function" | "block" | "loop" | "catch";
  symbols: number[];
  captures: number[];
}

export interface LogicRecordDecl {
  id: string;
  name: string;
  exported: boolean;
  typeParams: TypeParam[];
  fields: RecordField[];
  /** Original declaration order of field names (for Object.keys/values/entries) */
  declFieldOrder?: string[];
  /** A record without a declared type: one class per set of field names, with a type parameter per field. */
  shape?: true;
  unionId?: string;
  discriminantField?: string;
  discriminantValue?: string | number | boolean;
  span: Span;
}

export interface LogicUnionDecl {
  id: string;
  name: string;
  exported: boolean;
  typeParams: TypeParam[];
  discriminant: string;
  variants: {
    tagValue: string | number | boolean;
    recordId: string;
    recordName: string;
  }[];
  span: Span;
}

export interface LogicParam {
  name: string;
  symbolId: number;
  type: LogicType;
  optional: boolean;
  rest?: boolean;
  defaultValue?: LogicExpr;
  span: Span;
}

export interface LogicFunctionDecl {
  name: string;
  symbolId: number;
  exported: boolean;
  typeParams: TypeParam[];
  params: LogicParam[];
  returnType: LogicType;
  effects: CallEffects;
  scopeId: number;
  body: LogicStmt[];
  span: Span;
  /** KILN-32: свой хук — часть установки вызывающего компонента, без своей области перерисовки. */
  composable?: boolean;
  /** Хук ставит таймеры: они принадлежат вызвавшему компоненту. */
  timers?: boolean;
  /** Хук сам или через другие хуки вызывает `onCleanup`: вызвавшему компоненту нужен владелец. */
  cleanup?: boolean;
  /** Хук читает режим ТВ или класс окна. */
  window?: boolean;
}

export interface LogicTopVarDecl {
  name: string;
  symbolId: number;
  exported: boolean;
  mutable: boolean;
  type: LogicType;
  init: LogicExpr;
  span: Span;
}

export interface LogicExportDecl {
  specifier?: string;
  resolvedFile: string | null;
  names: {
    local: string;
    exported: string;
    isTypeOnly: boolean;
    targetKind?: "function" | "var" | "type";
    fnSignature?: {
      typeParams: TypeParam[];
      params: { name: string; type: LogicType; optional: boolean; rest?: boolean }[];
      returnType: LogicType;
      async: boolean;
      composable?: true;
    };
    varType?: LogicType;
    typeParams?: TypeParam[];
    /** A component: a native target draws it where it is declared, the re-export has no code of its own. */
    component?: true;
  }[];
  span: Span;
}
export interface LogicImportDecl {
  specifier: string;
  resolvedFile: string | null;
  kind: "local" | "kiln";
  names: { imported: string; local: string; symbolId: number; isTypeOnly: boolean }[];
  span: Span;
}

export type LogicStmt =
  | { kind: "block"; scopeId: number; statements: LogicStmt[]; transparent?: boolean; span: Span; once?: true }
  | {
      kind: "varDecl";
      once?: true;
      name: string;
      symbolId: number;
      mutable: boolean;
      type: LogicType;
      init: LogicExpr;
      span: Span;
      /** KILN-35: `const f = <T>…` или вложенная `function f<T>`: у нативной цели это `fun`, а не значение. */
      generic?: TypeParam[];
      /** KILN-35: написана как вложенная `function`: в JS такое имя поднимается к началу блока. */
      declared?: true;
      /** KILN-33: объявлено выше как `declare`, здесь только присваивание. */
      assign?: true;
    }
  /** KILN-33: имя, которое используют раньше, чем объявляют (добавляет эмиттер нативной цели). */
  | { kind: "declare"; name: string; symbolId: number; type: LogicType; span: Span; once?: true }
  /** `once` — оператор установки компонента или хука выполняется один раз на экземпляр, как в Solid. */
  | { kind: "expr"; expr: LogicExpr; span: Span; once?: true }
  | { kind: "return"; value?: LogicExpr; span: Span }
  | { kind: "if"; condition: LogicExpr; thenBranch: LogicStmt; elseBranch?: LogicStmt; span: Span }
  | {
      kind: "switch";
      discriminant: LogicExpr;
      /** Set when switching on `x.tag` of a discriminated union */
      unionSwitch?: {
        targetExpr: LogicExpr;
        unionId: string;
        unionName: string;
        discriminantField: string;
      };
      cases: {
        test: LogicExpr | null; // null = default
        variantRecordId?: string;
        variantRecordName?: string;
        statements: LogicStmt[];
        span: Span;
      }[];
      exhaustive: boolean;
      /** KILN-35: `name: switch (…)`, целью `break name` является сам switch. */
      label?: string;
      span: Span;
    }
  | { kind: "while"; condition: LogicExpr; body: LogicStmt; scopeId: number; label?: string; span: Span }
  | {
      kind: "for";
      /** Several declarators or expressions are a transparent block. */
      init?: LogicStmt;
      condition?: LogicExpr;
      /** The expressions of `i += 1, j -= 1`, in order. */
      update?: LogicExpr[];
      body: LogicStmt;
      scopeId: number;
      label?: string;
      span: Span;
    }
  | {
      kind: "forOf";
      binding:
        | { kind: "ident"; name: string; symbolId: number; mutable?: boolean; type: LogicType }
        | { kind: "tuple2"; mutable?: boolean; first: { name: string; symbolId: number; type: LogicType }; second: { name: string; symbolId: number; type: LogicType } };
      iterable: LogicExpr;
      iterableKind: "array" | "set" | "map";
      body: LogicStmt;
      scopeId: number;
      label?: string;
      span: Span;
    }
  | {
      kind: "try";
      tryBlock: LogicStmt[];
      catchClause?: {
        paramName?: string;
        paramSymbolId?: number;
        scopeId: number;
        body: LogicStmt[];
        span: Span;
      };
      finallyBlock?: LogicStmt[];
      span: Span;
    }
  | { kind: "throw"; value: LogicExpr; span: Span }
  | { kind: "break"; label?: string; span: Span }
  | { kind: "continue"; label?: string; span: Span };

export type BinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "==="
  | "!=="
  | "<"
  | "<="
  | ">"
  | ">=";

export type UnaryOp = "-" | "+" | "!";

export type LogicalOp = "&&" | "||";

/** `??=` бывает только у записи по ключу словаря. */
export type AssignOp = "=" | "+=" | "-=" | "*=" | "/=" | "%=" | "??=";

/** `once` — значение берётся один раз на экземпляр компонента (см. установку). */
/**
 * A read which TypeScript narrowed to "not null": `smart` if a typed target narrows it as well,
 * `assert` if its code must say so.
 */
export type Present = "smart" | "assert";

export type LogicExpr = { once?: true } & (
  | { kind: "numberLiteral"; value: number; type: LogicType; span: Span }
  | { kind: "stringLiteral"; value: string; type: LogicType; span: Span }
  | { kind: "booleanLiteral"; value: boolean; type: LogicType; span: Span }
  | { kind: "nullLiteral"; type: LogicType; span: Span }
  | { kind: "ident"; name: string; symbolId?: number; narrowedRecordId?: string; type: LogicType; span: Span;
      /** Ссылка на `function` верхнего уровня: в значении цели нужна ссылка на функцию. */
      topFunction?: boolean;
      present?: Present }
  | { kind: "binary"; op: BinaryOp; left: LogicExpr; right: LogicExpr; isIntOp: boolean; isStringConcat: boolean; type: LogicType; span: Span }
  | { kind: "unary"; op: UnaryOp; operand: LogicExpr; isIntOp: boolean; type: LogicType; span: Span }
  | { kind: "logical"; op: LogicalOp; left: LogicExpr; right: LogicExpr; type: LogicType; span: Span }
  | { kind: "nullish"; left: LogicExpr; right: LogicExpr; type: LogicType; span: Span }
  | { kind: "conditional"; condition: LogicExpr; whenTrue: LogicExpr; whenFalse: LogicExpr; type: LogicType; span: Span }
  | { kind: "assign"; op: AssignOp; target: LogicExpr; value: LogicExpr; isIntOp: boolean; type: LogicType; span: Span }
  | { kind: "update"; op: "++" | "--"; prefix: boolean; operand: LogicExpr; isIntOp: boolean; type: LogicType; span: Span }
  | {
      kind: "call";
      callee: LogicExpr;
      typeArgs: LogicType[];
      args: LogicExpr[];
      /** KILN-19a: идентификатор встроенной функции — JS-каталог (`JsBuiltinId`) или Kiln-вызов. */
      builtin?: JsBuiltinId | KilnBuiltinId;
      /** Только у `structuredClone`. */
      cloneShapes?: CloneShapes;
      method?: string;
      effects: CallEffects;
      present?: Present;
      type: LogicType;
      span: Span;
      /**
       * Async-вызов: сколько параметров вызываемого не переданы, или у него есть rest. Нужно цели,
       * которая передаёт сигнал отмены следующим аргументом: он не должен занять параметр автора.
       */
      omitted?: number | "rest";
      /** KILN-35: параметр типа называют только пропущенные аргументы — нативная цель пишет `<…>` сама. */
      explicitTypes?: true;
      /** `f?.()`: nothing is called, and no argument computed, when the function is absent. */
      optionalCall?: boolean;
    }
  | {
      kind: "methodCall";
      object: LogicExpr;
      optional: boolean;
      /** `a.f?.()` on a function field: the field may be absent. */
      optionalCall?: boolean;
      method: string;
      /** KILN-19a: ключ каталога для встроенных приёмников; у record/dict-получателей отсутствует. */
      builtin?: JsBuiltinId;
      receiverKind: "array" | "map" | "set" | "string" | "number" | "abortController" | "abortSignal" | "record" | "dict";
      args: LogicExpr[];
      effects: CallEffects;
      type: LogicType;
      span: Span;
    }
  | {
      kind: "member";
      object: LogicExpr;
      property: string;
      optional: boolean;
      receiverKind: "array" | "map" | "set" | "string" | "record" | "union" | "abortController" | "abortSignal" | "error" | "dict";
      /** Объединение, суженное по пути `a.b` до одного варианта: цели нужно приведение типа. */
      narrowedRecordName?: string;
      present?: Present;
      type: LogicType;
      span: Span;
    }
  | {
      kind: "index";
      object: LogicExpr;
      index: LogicExpr;
      optional: boolean;
      /** Отсутствие элемента проверяется: читать без исключения. `condition` — само значение стоит условием. */
      safe?: "value" | "condition";
      present?: Present;
      type: LogicType;
      span: Span;
    }
  | {
      kind: "objectLiteral";
      recordId: string;
      recordName: string;
      typeArgs: LogicType[];
      /** Spread-ы и поля в порядке записи: вычисляются слева направо, поздний источник побеждает. */
      parts: ObjectPart[];
      type: LogicType;
      span: Span;
    }
  | { kind: "arrayLiteral"; elements: { value: LogicExpr; spread: boolean }[]; type: LogicType; span: Span }
  | { kind: "tupleLiteral"; elements: LogicExpr[]; type: LogicType; span: Span }
  | { kind: "spread"; expr: LogicExpr; type: LogicType; span: Span }
  | {
      kind: "template";
      quasis: string[];
      expressions: LogicExpr[];
      type: LogicType;
      span: Span;
    }
  | {
      kind: "arrowFn";
      params: LogicParam[];
      returnType: LogicType;
      effects: CallEffects;
      scopeId: number;
      body: { kind: "expr"; expr: LogicExpr } | { kind: "block"; statements: LogicStmt[] };
      type: LogicType;
      span: Span;
    }
  | { kind: "await"; expr: LogicExpr; type: LogicType; span: Span }
  | { kind: "newMap"; entries?: LogicExpr; keyType: LogicType; valueType: LogicType; type: LogicType; span: Span }
  | { kind: "newSet"; values?: LogicExpr; elementType: LogicType; type: LogicType; span: Span }
  | { kind: "newAbortController"; type: LogicType; span: Span }
  | { kind: "newError"; message: LogicExpr; type: LogicType; span: Span });

export interface LogicModule {
  file: string;
  imports: LogicImportDecl[];
  exports: LogicExportDecl[];
  records: LogicRecordDecl[];
  unions: LogicUnionDecl[];
  /** Объединения других файлов и их варианты: не печатаются, нужны для доступа к полям варианта. */
  foreign?: { records: LogicRecordDecl[]; unions: LogicUnionDecl[]; types: { id: string; name: string; file: string }[] };
  vars: LogicTopVarDecl[];
  functions: LogicFunctionDecl[];
  scopes: LogicScope[];
  symbols: LogicSymbol[];
  /** Символы, которые используют раньше объявления, и функции, которые JS поднимает в начало блока. */
  forward?: number[];
  hoisted?: number[];
  /** Line start offsets (UTF-16) of original source for source map generation */
  lineStarts: number[];
  /** Правки исходника компонент-лесс `.tsx`, который веб копирует как есть. */
  sourceEdits?: { start: number; end: number; text: string }[];
  /** Модуль с хуками или значениями уровня модуля: веб печатает его из исходника в `dom/ui`. */
  reactive?: boolean;
}

export interface LogicProjectIr {
  version: typeof logicIrVersion;
  modules: LogicModule[];
}

/** `t` with the parameters of a generic record replaced by the arguments of this use. */
export function substituteType(t: LogicType, bound: Map<string, LogicType | undefined>): LogicType {
  const of = (type: LogicType) => substituteType(type, bound);
  if (t.kind === "typeParam") return bound.get(t.name) ?? t;
  if (t.kind === "nullable") return { ...t, inner: of(t.inner) };
  if (t.kind === "array" || t.kind === "set") return { ...t, element: of(t.element) };
  if (t.kind === "tuple") return { ...t, elements: t.elements.map(of) };
  if (t.kind === "dict") return { ...t, value: of(t.value) };
  if (t.kind === "map") return { ...t, key: of(t.key), value: of(t.value) };
  if (t.kind === "record" || t.kind === "union") return { ...t, typeArgs: t.typeArgs.map(of) };
  return t;
}

/** The fields of a record type: those of its declaration, with the arguments of this use. */
export function recordFields(t: Extract<LogicType, { kind: "record" }>, decl: LogicRecordDecl | undefined): RecordField[] {
  // The class of a shape is generic over every field: what a use holds is in the use itself.
  if (!decl || decl.shape) return t.fields;
  if (!decl.typeParams.length) return decl.fields;
  const bound = new Map(decl.typeParams.map((param, i) => [param.name, t.typeArgs[i]]));
  return decl.fields.map(f => ({ ...f, type: substituteType(f.type, bound) }));
}

/**
 * The name of the class of a shape. It depends on the set of field names only, so it is the same in
 * every module and every build; the hash tells `{ a_b }` from `{ a, b }` and long names apart.
 */
export function shapeName(names: readonly string[]): string {
  const sorted = [...names].sort();
  let hash = 0x811c9dc5;
  for (const char of JSON.stringify(sorted)) hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  const readable = sorted.join("_").replace(/[^A-Za-z0-9_]/g, "").slice(0, 40);
  return `Shape_${readable}_${hash.toString(16).padStart(8, "0")}`;
}

/** The order of the fields of a value of this type, as `JSON` and `Object.keys` of JavaScript give it. */
export function fieldOrder(t: Extract<LogicType, { kind: "record" }>, decl: LogicRecordDecl | undefined): string[] {
  return t.order ?? (decl && !decl.shape ? decl.declFieldOrder : undefined) ?? t.fields.map(f => f.name);
}
