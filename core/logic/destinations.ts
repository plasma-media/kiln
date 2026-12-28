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
    if (ast.isTypeLiteralNode(declared)) return { symbol, name: "an object type without a name", inline: true };
  };
  const members = (type: TsType): TsType[] => type.isUnionType()
    ? type.getTypes().filter(t => !(t.flags & (TypeFlags.Null | TypeFlags.Undefined)) && t.getSymbol()?.name !== "PromiseLike")
    : [type];

  interface UnionAlias { symId: number; name: string; fileName: string }
  const unionAliasesByComposition = new Map<string, UnionAlias[]>();
  const fileImportedAliases = new Map<string, Map<string, string>>();
  const isObjectMember = (t: TsType): boolean => {
    if (!(t.flags & TypeFlags.Object) || checker.isArrayType(t)) return false;
    if (checker.getIndexInfosOfType(t).length > 0) return false;
    if (checker.getSignaturesOfType(t, 0).length > 0 || checker.getSignaturesOfType(t, 1).length > 0) return false;
    const decl = declarationOf(t.getSymbol());
    if (decl && isLibrary(decl.getSourceFile().fileName)) return false;
    return true;
  };
  for (const file of [...program.getSourceFileNames()].sort()) {
    if (isLibrary(file)) continue;
    const sf = program.getSourceFile(file);
    if (!sf) continue;
    const imported = new Map<string, string>();
    for (const stmt of sf.statements) {
      if (ast.isImportDeclaration(stmt) && ast.isStringLiteral(stmt.moduleSpecifier)) {
        const resolved = program.getResolvedModuleFromModuleSpecifier(stmt.moduleSpecifier, file);
        const nb = stmt.importClause?.namedBindings;
        if (resolved && nb && ast.isNamedImports(nb)) {
          for (const el of nb.elements) imported.set((el.propertyName ?? el.name).text, resolved.resolvedFileName);
        }
      }
      if (!ast.isTypeAliasDeclaration(stmt)) continue;
      const sym = checker.getSymbolAtLocation(stmt.name);
      if (!sym) continue;
      const declared = checker.getDeclaredTypeOfSymbol(sym);
      if (!declared.isUnionType()) continue;
      const ms = members(declared);
      if (ms.length < 2 || !ms.every(isObjectMember)) continue;
      const comp = ms.map(m => m.id).sort((a, b) => a - b).join();
      const aliasSym = declared.getAliasSymbol() ?? sym;
      const list = unionAliasesByComposition.get(comp) ?? [];
      list.push({ symId: aliasSym.id, name: aliasSym.name, fileName: file });
      unionAliasesByComposition.set(comp, list);
    }
    fileImportedAliases.set(file, imported);
  }

  function unionInfo(type: TsType, fileName: string): { id: string; name: string } | undefined {
    const ms = members(type);
    if (ms.length < 2 || !ms.every(isObjectMember)) return undefined;
    if (ms.every(m => Boolean(literalOf(m)))) return undefined;
    const own = type.getAliasSymbol();
    if (own) {
      const decl = declarationOf(own);
      if (decl && !isLibrary(decl.getSourceFile().fileName)) return { id: `sym:${own.id}`, name: own.name };
    }
    const comp = ms.map(m => m.id).sort((a, b) => a - b).join();
    const candidates = unionAliasesByComposition.get(comp);
    if (candidates?.length) {
      const local = candidates.find(c => c.fileName === fileName);
      if (local) return { id: `sym:${local.symId}`, name: local.name };
      const imported = fileImportedAliases.get(fileName);
      const viaImport = imported ? candidates.find(c => imported.get(c.name) === c.fileName) : undefined;
      if (viaImport) return { id: `sym:${viaImport.symId}`, name: viaImport.name };
      return { id: `sym:${candidates[0].symId}`, name: candidates[0].name };
    }
    // Generic union instantiation (`Res<string> | null`): match enclosing generic TypeAliasDeclaration.
    let aliasDecl: ast.TypeAliasDeclaration | undefined;
    for (const branch of ms) {
      let cur: ast.Node | undefined = declarationOf(branch.getSymbol());
      if (!cur) { aliasDecl = undefined; break; }
      while (cur.parent && (ast.isUnionTypeNode(cur.parent) || ast.isParenthesizedTypeNode(cur.parent))) cur = cur.parent;
      if (!cur.parent || !ast.isTypeAliasDeclaration(cur.parent)) { aliasDecl = undefined; break; }
      if (!aliasDecl) aliasDecl = cur.parent;
      else if (aliasDecl !== cur.parent) { aliasDecl = undefined; break; }
    }
    if (aliasDecl && !isLibrary(aliasDecl.getSourceFile().fileName)) {
      const sym = checker.getSymbolAtLocation(aliasDecl.name);
      if (sym) return { id: `sym:${sym.id}`, name: sym.name };
    }
    return { id: `anon:${comp}`, name: "a union type" };
  }

  function declaredUnionOfExpr(node: ast.Node, fileName: string): { id: string; name: string } | undefined {
    if (!ast.isIdentifier(node) && !ast.isPropertyAccessExpression(node)) return undefined;
    const sym = checker.getSymbolAtLocation(node);
    const decl = declarationOf(sym);
    if (!sym || !decl) return undefined;
    const declType = checker.getTypeOfSymbolAtLocation(sym, decl);
    return unionInfo(declType, fileName);
  }
  // A ternary of two literals gives each the other's properties as `?: undefined`: they are not there.
  const propertiesOf = (type: TsType, node: ast.Node) => new Map(checker.getPropertiesOfType(type)
    .filter(p => !(p.flags & SymbolFlags.Optional && checker.getTypeOfSymbolAtLocation(p, node).flags & TypeFlags.Undefined))
    .map(p => [p.name, { symbol: p, type: () => checker.getTypeOfSymbolAtLocation(p, node) }]));

  /**
   * The property names of an object type without a declared name, which make its class (KILN-34);
   * nothing for declared types, arrays, functions, dictionaries and objects of libraries.
   */
  function shapeOf(type: TsType, node: ast.Node): string[] | undefined {
    if (!(type.flags & TypeFlags.Object) || declaredOf(type)?.inline === false) return;
    const declared = declarationOf(type.getSymbol());
    if (declared && !ast.isObjectLiteralExpression(declared) && !ast.isTypeLiteralNode(declared) && !ast.isMappedTypeNode(declared)) return;
    if (checker.getSignaturesOfType(type, 0).length || checker.getSignaturesOfType(type, 1).length) return;
    if (checker.getIndexInfosOfType(type).length) return;
    const names = [...propertiesOf(type, node).keys()];
    return names.length ? names : undefined;
  }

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

  /** `Readonly<X>` of an object is the class of `X`. */
  const writable = (type: TsType): TsType => {
    const alias = type.getAliasSymbol();
    if (alias?.name !== "Readonly" || !isLibrary(declarationOf(alias)?.getSourceFile().fileName ?? "")) return type;
    const [given] = type.getAliasTypeArguments();
    return given && given.flags & (TypeFlags.Object | TypeFlags.Intersection) ? writable(given) : type;
  };

  function flow(source: TsType, target: TsType, node: ast.Node, top = true, targetFile?: string): void {
    source = writable(source);
    target = writable(target);
    const fileName = node.getSourceFile().fileName;
    const tgtUnion = unionInfo(target, targetFile ?? fileName);
    const srcUnion = unionInfo(source, fileName);
    const origUnion = top ? declaredUnionOfExpr(node, fileName) : undefined;
    if (tgtUnion) {
      if (origUnion) {
        if (origUnion.id !== tgtUnion.id) {
          mismatches.push({ node, from: origUnion.name, to: tgtUnion.name });
        }
        return;
      }
      if (srcUnion) {
        if (srcUnion.id !== tgtUnion.id) {
          mismatches.push({ node, from: srcUnion.name, to: tgtUnion.name });
        }
        return;
      }
      if (!source.isUnionType() && !literalOf(source)) {
        const fromDecl = declaredOf(source);
        if (fromDecl && !fromDecl.inline) {
          mismatches.push({ node, from: fromDecl.name, to: tgtUnion.name });
          return;
        }
      }
    } else if (origUnion) {
      const goal = members(target)[0];
      const toDecl = goal && declaredOf(goal);
      if (toDecl && !toDecl.inline) {
        mismatches.push({ node, from: origUnion.name, to: toDecl.name });
        return;
      }
    }
    if (source.id === target.id) return;
    // Per place: every place which passes the pair gets its own message; the key still ends recursion.
    const key = `${keyOf(node)}:${source.id}>${target.id}`;
    if (seen.has(key)) return;
    seen.add(key);

    if (source.isUnionType()) {
      for (const member of members(source)) flow(member, target, node, false);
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
    if (to && !to.inline) {
      if (literal) {
        const theirs = propertiesOf(goal, node);
        // A property the target lacks would be lost: the literal keeps its own class.
        if ([...propertiesOf(source, node).keys()].every(name => theirs.has(name))) choose(literal, goal, node);
        else mismatches.push({ node, from: "an object with more fields", to: to.name });
      } else {
        const from = declaredOf(source);
        const other = from && !from.inline ? from.symbol?.id !== to.symbol?.id && from.name
          : shapeOf(source, node) && "an object type without a name";
        if (other) {
          mismatches.push({ node, from: other, to: to.name });
          return;
        }
      }
    } else {
      // A target without a name: its class is the set of its field names, and a literal is built with them.
      const theirs = shapeOf(goal, node);
      const from = declaredOf(source);
      if (theirs && from && !from.inline) {
        // A declared class is not the class of the shape, even with the same fields.
        if (source.flags & TypeFlags.Object && !checker.getSignaturesOfType(source, 0).length &&
          !checker.getIndexInfosOfType(source).length && checker.getPropertiesOfType(source).length) {
          mismatches.push({ node, from: from.name, to: describe(theirs) });
          return;
        }
      } else if (theirs) {
        const mine = shapeOf(source, node);
        if (mine) {
          const same = mine.length === theirs.length && mine.every(name => theirs.includes(name));
          const properties = propertiesOf(goal, node);
          const fits = mine.every(name => theirs.includes(name)) &&
            theirs.every(name => mine.includes(name) || properties.get(name)!.symbol.flags & SymbolFlags.Optional);
          if (!same && literal && fits) choose(literal, goal, node);
          else if (!same) {
            mismatches.push({ node, from: describe(mine), to: describe(theirs) });
            return;
          }
        }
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

  const describe = (names: string[]) => `{ ${[...names].sort().join(", ")} }`;
  const sameShape = (a: TsType, b: TsType, node: ast.Node) => {
    const [mine, theirs] = [shapeOf(a, node), shapeOf(b, node)];
    return Boolean(mine && theirs && describe(mine) === describe(theirs));
  };

  function choose(literal: ast.Node, type: TsType, node: ast.Node): void {
    const key = keyOf(literal);
    const before = chosen.get(key);
    const symbol = (t: TsType) => (t.getAliasSymbol() ?? t.getSymbol())?.id;
    if (!before) chosen.set(key, type);
    else if (symbol(before) !== symbol(type) && !sameShape(before, type, node)) {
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
    // `const { n } = row` and `({ n } = row)`: the pattern only reads, the type TypeScript infers from it is not a target.
    const destrAssignRhs = node.parent && ast.isBinaryExpression(node.parent) &&
      node.parent.operatorToken.kind === ast.SyntaxKind.EqualsToken && node.parent.right === node &&
      (ast.isObjectLiteralExpression(node.parent.left) || ast.isArrayLiteralExpression(node.parent.left));
    const pattern = destrAssignRhs || (node.parent && ast.isVariableDeclaration(node.parent) && !node.parent.type && !ast.isIdentifier(node.parent.name));
    if (node.parent && !pattern && handsOver(node)) {
      const contextual = checker.getContextualType(node);
      const expected = contextual && valueExpected(checker, contextual, node);
      if (expected && !(expected.flags & (TypeFlags.Any | TypeFlags.Unknown | TypeFlags.TypeParameter))) {
        const callParent = ast.isCallExpression(node.parent) || ast.isNewExpression(node.parent) ? node.parent : undefined;
        const targetFile = callParent ? checker.getResolvedSignature(callParent)?.declaration?.resolve()?.getSourceFile().fileName : undefined;
        flow(checker.getTypeAtLocation(node), expected, node, true, targetFile);
      }
    }
    if (ast.isConditionalExpression(node) && !checker.getContextualType(node)) {
      const joined = checker.getTypeAtLocation(node);
      if (unionInfo(joined, node.getSourceFile().fileName)) {
        flow(checker.getTypeAtLocation(node.whenTrue), joined, node.whenTrue);
        flow(checker.getTypeAtLocation(node.whenFalse), joined, node.whenFalse);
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
