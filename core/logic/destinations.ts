/**
 * KILN-34: which declared type an object literal becomes. TypeScript compares shapes, so a literal
 * built without a contextual type (`ids.map(id => ({ id }))`) may flow into `Row[]` later; a native
 * target has one class per type and needs `Row` where the object is created. A literal keeps its
 * symbol through `map`, variables, inferred returns and generics, so each place where a value
 * meets a declared type tells which literal becomes that type. No object is copied.
 */
import { SymbolFlags, TypeFlags, type Checker, type Program, type Symbol as TsSymbol, type Type as TsType, type TypeReference } from "tsrs/sync";
import * as ast from "tsrs/ast";

export interface Mismatch {
  /** The expression which meets the other type. */
  node: ast.Node;
  from: string;
  to: string;
}

export interface Destinations {
  /** The declared type which values of this literal type (or union of literal types) become. */
  of(type: TsType): TsType | undefined;
  of(literal: ast.ObjectLiteralExpression): TsType | undefined;
  mismatches: Mismatch[];
}

/**
 * `setMovie(value)` of Solid expects `T | ((prev: T) => T)`: a value given there becomes `T`, which
 * the updater returns, with its alias and its `null`. Anything else stays as it is.
 */
export function valueExpected(checker: Checker, expected: TsType, value: ast.Node): TsType {
  if (!expected.isUnionType() || ast.isArrowFunction(value) || ast.isFunctionExpression(value)) return expected;
  const members = expected.getTypes();
  const updaters = members.filter(member => checker.getSignaturesOfType(member, 0).length > 0);
  if (updaters.length !== 1) return expected;
  const result = checker.getReturnTypeOfSignature(checker.getSignaturesOfType(updaters[0], 0)[0]);
  const values = new Set((result.isUnionType() ? result.getTypes() : [result]).map(type => type.id));
  return members.every(member => member === updaters[0] || values.has(member.id)) ? result : expected;
}

/**
 * `address: { street: string }` inside an exported declaration: other modules see this type, and
 * all of them must name one class. The name is the place of declaration, `Profile_address`.
 */
export function inlineName(type: TsType): string | undefined {
  const literal = type.getSymbol()?.declarations[0]?.resolve();
  if (!literal || !ast.isTypeLiteralNode(literal) || isLibrary(literal.getSourceFile().fileName)) return;
  const path: string[] = [];
  for (let node: ast.Node = literal; node.parent; node = node.parent) {
    const parent = node.parent;
    if (ast.isPropertySignatureDeclaration(parent) && ast.isIdentifier(parent.name)) path.unshift(parent.name.text);
    else if ((ast.isInterfaceDeclaration(parent) || ast.isTypeAliasDeclaration(parent)) && path.length) {
      const exported = parent.modifiers?.some(modifier => modifier.kind === ast.SyntaxKind.ExportKeyword);
      return exported && !parent.typeParameters?.length ? [parent.name.text, ...path].join("_") : undefined;
    } else if (!ast.isTypeLiteralNode(parent) && !ast.isArrayTypeNode(parent) && !ast.isPropertySignatureDeclaration(parent)) return;
  }
}

const cache = new WeakMap<Program, Destinations>();

const isLibrary = (file: string) => file.endsWith(".d.ts") || file.includes("/node_modules/");

export function destinations(program: Program, checker: Checker): Destinations {
  let found = cache.get(program);
  if (!found) cache.set(program, found = collect(program, checker));
  return found;
}

function collect(program: Program, checker: Checker): Destinations {
  const chosen = new Map<string, TsType>();
  const mismatches: Mismatch[] = [];
  const seen = new Set<string>();

  const keyOf = (node: ast.Node) => `${node.getSourceFile().fileName}:${node.pos}`;
  const declarationOf = (symbol: TsSymbol | undefined) => symbol?.declarations[0]?.resolve();
  /** The literal which made an object type. */
  const literalOf = (type: TsType): ast.Node | undefined => {
    if (!(type.flags & TypeFlags.Object) || type.getAliasSymbol()) return;
    const declared = declarationOf(type.getSymbol());
    return declared && ast.isObjectLiteralExpression(declared) ? declared : undefined;
  };
  /** A type the project declares, and the symbol which names it. */
  const declaredOf = (type: TsType): { symbol: TsSymbol | undefined; name: string; inline: boolean } | undefined => {
    if (!(type.flags & TypeFlags.Object) && !type.isUnionType() && !type.isIntersectionType()) return;
    const symbol = type.getAliasSymbol() ?? type.getSymbol();
    const declared = declarationOf(symbol);
    if (!declared || isLibrary(declared.getSourceFile().fileName)) return;
    if (ast.isInterfaceDeclaration(declared) || ast.isTypeAliasDeclaration(declared)) {
      return { symbol, name: symbol!.name, inline: false };
    }
    if (ast.isTypeLiteralNode(declared)) {
      const name = inlineName(type);
      return { symbol, name: name ?? "an inline object type", inline: !name };
    }
  };
  const members = (type: TsType): TsType[] => type.isUnionType()
    ? type.getTypes().filter(t => !(t.flags & (TypeFlags.Null | TypeFlags.Undefined)) && t.getSymbol()?.name !== "PromiseLike")
    : [type];
  // A ternary of two literals gives each the other's properties as `?: undefined`: they are not there.
  const propertiesOf = (type: TsType, node: ast.Node) => new Map(checker.getPropertiesOfType(type)
    .filter(p => !(p.flags & SymbolFlags.Optional && checker.getTypeOfSymbolAtLocation(p, node).flags & TypeFlags.Undefined))
    .map(p => [p.name, { symbol: p, type: () => checker.getTypeOfSymbolAtLocation(p, node) }]));

  /** The member of a union which an object with these properties is: the one its tag names. */
  function variantFor(source: TsType, candidates: TsType[], node: ast.Node): TsType | undefined {
    if (candidates.length === 1) return candidates[0];
    const own = propertiesOf(source, node);
    const fitting = candidates.filter(candidate => {
      if (!(candidate.flags & TypeFlags.Object) && !candidate.isIntersectionType()) return false;
      const theirs = propertiesOf(candidate, node);
      if ([...own.keys()].some(name => !theirs.has(name))) return false;
      return [...theirs].every(([name, property]) => {
        const mine = own.get(name);
        if (!mine) return Boolean(property.symbol.flags & SymbolFlags.Optional);
        const wanted = property.type();
        return !(wanted.flags & TypeFlags.Literal) || checker.isTypeAssignableTo(mine.type(), wanted);
      });
    });
    return fitting.length === 1 ? fitting[0] : undefined;
  }

  function flow(source: TsType, target: TsType, node: ast.Node): void {
    if (source.id === target.id) return;
    // Per place: every place which passes the pair gets its own message; the key still ends recursion.
    const key = `${keyOf(node)}:${source.id}>${target.id}`;
    if (seen.has(key)) return;
    seen.add(key);

    if (source.isUnionType()) {
      for (const member of members(source)) flow(member, target, node);
      return;
    }
    const targets = members(target);
    if (target.isUnionType() && targets.length !== 1) {
      const literal = literalOf(source);
      const variant = variantFor(source, targets, node);
      // A literal of a tagged union is lowered against the union, which its tag then divides.
      if (literal && variant && declaredOf(target)) choose(literal, target, node);
      if (variant) structure(source, variant, node);
      return;
    }
    const goal = targets[0];
    if (!goal || goal === source) return;
    const literal = literalOf(source);
    const to = declaredOf(goal);
    if (literal && to && !to.inline) {
      const theirs = propertiesOf(goal, node);
      // A property the target lacks would be lost: the literal keeps its own class.
      if ([...propertiesOf(source, node).keys()].every(name => theirs.has(name))) choose(literal, goal, node);
      else mismatches.push({ node, from: "an object with more fields", to: to.name });
    } else if (!literal && to) {
      const from = declaredOf(source);
      if (from && !from.inline && from.symbol?.id !== to.symbol?.id) {
        mismatches.push({ node, from: from.name, to: to.name });
        return;
      }
    }
    structure(source, goal, node);
  }

  function structure(source: TsType, target: TsType, node: ast.Node): void {
    if (source.isTypeReference() && target.isTypeReference()) {
      const from = checker.getTypeArguments(source as TypeReference);
      const to = checker.getTypeArguments(target as TypeReference);
      if (checker.isTupleType(source) && !checker.isTupleType(target)) {
        // A tuple met as a list or `Iterable<T>`: every element is a `T`.
        for (const element of from) flow(element, to[0], node);
      } else if (from.length === to.length) from.forEach((element, i) => flow(element, to[i], node));
      // `Array<T>` met as `Iterable<T, TReturn, TNext>`.
      else if (from.length === 1 && to.length) flow(from[0], to[0], node);
      return;
    }
    if (!(source.flags & TypeFlags.Object) || !(target.flags & TypeFlags.Object)) return;
    const [mine] = checker.getSignaturesOfType(source, 0);
    const [theirs] = checker.getSignaturesOfType(target, 0);
    if (mine && theirs) {
      flow(checker.getReturnTypeOfSignature(mine), checker.getReturnTypeOfSignature(theirs), node);
      // Arguments go the other way: `keyed={(row: Row) => row.id}` receives the items.
      const own = mine.getParameters();
      theirs.getParameters().forEach((parameter, i) => {
        if (own[i]) flow(checker.getTypeOfSymbolAtLocation(parameter, node), checker.getTypeOfSymbolAtLocation(own[i], node), node);
      });
      return;
    }
    const wanted = propertiesOf(target, node);
    const index = checker.getIndexInfosOfType(target)[0]?.valueType;
    // Only literals and declared records: the members of library objects are not data.
    if (!literalOf(source) && !declaredOf(source)) return;
    for (const [name, property] of propertiesOf(source, node)) {
      const into = wanted.get(name)?.type() ?? index;
      if (into) flow(property.type(), into, node);
    }
  }

  function choose(literal: ast.Node, type: TsType, node: ast.Node): void {
    const key = keyOf(literal);
    const before = chosen.get(key);
    const symbol = (t: TsType) => (t.getAliasSymbol() ?? t.getSymbol())?.id;
    if (!before) chosen.set(key, type);
    else if (symbol(before) !== symbol(type)) {
      mismatches.push({ node, from: declaredOf(before)?.name ?? "one type", to: declaredOf(type)?.name ?? "another" });
    }
  }

  /** Expressions which hand their value to something with a type of its own. */
  function handsOver(node: ast.Node): node is ast.Expression {
    const parent = node.parent;
    if (ast.isVariableDeclaration(parent) || ast.isPropertyDeclaration(parent)) return parent.initializer === node;
    if (ast.isReturnStatement(parent) || ast.isSpreadElement(parent) || ast.isJsxExpression(parent)) return true;
    if (ast.isArrowFunction(parent)) return parent.body === node;
    if (ast.isCallExpression(parent) || ast.isNewExpression(parent)) return parent.arguments?.includes(node as ast.Expression) ?? false;
    if (ast.isPropertyAssignment(parent)) return parent.initializer === node;
    if (ast.isShorthandPropertyAssignment(parent)) return parent.name === node;
    if (ast.isArrayLiteralExpression(parent)) return true;
    if (ast.isConditionalExpression(parent)) return parent.condition !== node;
    if (ast.isParenthesizedExpression(parent) || ast.isAwaitExpression(parent)) return false;
    if (ast.isBinaryExpression(parent)) {
      const operator = parent.operatorToken.kind;
      return parent.right === node &&
        (operator === ast.SyntaxKind.EqualsToken || operator === ast.SyntaxKind.QuestionQuestionToken);
    }
    return false;
  }

  function walk(node: ast.Node): void {
    if (ast.isTypeNode(node)) return;
    if (node.parent && handsOver(node)) {
      const contextual = checker.getContextualType(node);
      const expected = contextual && valueExpected(checker, contextual, node);
      if (expected && !(expected.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.TypeParameter))) {
        flow(checker.getTypeAtLocation(node), expected, node);
      }
    }
    // `{ ...source, title }` handed to `Row`: what the source holds becomes `Row`'s properties.
    if (ast.isSpreadAssignment(node)) {
      const expected = checker.getContextualType(node.parent as ast.ObjectLiteralExpression);
      const [goal, ...rest] = expected ? members(expected) : [];
      if (goal && !rest.length && declaredOf(goal)) {
        const wanted = propertiesOf(goal, node);
        for (const [name, property] of propertiesOf(checker.getTypeAtLocation(node.expression), node)) {
          const into = wanted.get(name)?.type();
          if (into) flow(property.type(), into, node);
        }
      }
    }
    node.forEachChild(walk);
  }

  for (const file of program.getSourceFileNames()) {
    if (isLibrary(file)) continue;
    const source = program.getSourceFile(file);
    if (source) walk(source);
  }

  const of = (value: TsType | ast.Node): TsType | undefined => {
    if ("pos" in value) return chosen.get(keyOf(value as ast.Node));
    const type = value as TsType;
    const each = members(type).map(member => {
      const literal = literalOf(member);
      return literal && chosen.get(keyOf(literal));
    });
    const first = each[0];
    const symbol = (t: TsType) => (t.getAliasSymbol() ?? t.getSymbol())?.id;
    return first && each.every(other => other && symbol(other) === symbol(first)) ? first : undefined;
  };
  return { of: of as Destinations["of"], mismatches };
}
