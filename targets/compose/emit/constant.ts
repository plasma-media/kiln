/**
 * The one rule of what may be a `private val` of the file (KILN-46): an expression built of constants
 * alone. It goes by what is named, not by a list of what is forbidden: everything which lives in a
 * component (a program value `u_…`, a local of the emitter, a receiver, a runtime reader) starts with
 * a lower-case letter or `_`, while the constants of Compose and Kiln are types, objects and their
 * members. A module-level `const` of the program is refused too: it is a property of another file or
 * of this one, and nothing here proves the order of their initialization.
 */
const literals = new Set(["null", "true", "false", "listOf", "floatArrayOf", "androidx", "kotlin", "app"]);
/** Valid only on the receiver of a layout scope, or reads the composition. */
const scoped = /\.(?:weight|align|alignBy|alignByBaseline|matchParentSize)\s*\(|\.current\b/;
/** A string (without a template), a number, or a name with what stands before and after it. */
const token = /"(?:\\.|[^"\\$])*"|\b\d[\w.]*?(?:[eE][+-]?\d+)?[fFL]?(?![\w])|(\.\s*)?([A-Za-z_]\w*)(\s*=(?!=))?|([$"'`])/g;

export function isKilnConstant(kt: string): boolean {
  if (scoped.test(kt)) return false;
  for (const [, member, name, named, stray] of kt.matchAll(token)) {
    if (stray) return false;
    if (name && !member && !named && !/^[A-Z]/.test(name) && !literals.has(name)) return false;
  }
  return true;
}
