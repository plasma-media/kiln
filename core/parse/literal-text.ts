import * as ast from "tsrs/ast";

/**
 * Значение строкового литерала или куска шаблона. tsrs хранит строки в UTF-8 и заменяет
 * одиночный суррогат на U+FFFD, поэтому такие литералы разбираются по исходному тексту.
 */
export function literalText(node: ast.StringLiteral | ast.NoSubstitutionTemplateLiteral | ast.TemplateHead | ast.TemplateMiddle | ast.TemplateTail | ast.Identifier, source: ast.SourceFile): string {
  if (!node.text.includes("\uFFFD") || ast.isIdentifier(node)) return node.text;
  const raw = source.text.slice(node.getStart(source), node.getEnd());
  const body = raw.slice(1, raw.endsWith("${") ? -2 : -1);
  const template = !ast.isStringLiteral(node);
  return decodeEscapes(template ? body.replaceAll("\r\n", "\n").replaceAll("\r", "\n") : body);
}

const SIMPLE_ESCAPES: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f", v: "\v", "0": "\0" };

function decodeEscapes(body: string): string {
  return body.replace(/\\(?:u\{([0-9a-fA-F]+)\}|u([0-9a-fA-F]{4})|x([0-9a-fA-F]{2})|(\r\n|[\n\r\u2028\u2029])|([\s\S]))/g,
    (_match, point?: string, unit?: string, byte?: string, lineBreak?: string, other?: string) => {
      if (point !== undefined) return String.fromCodePoint(parseInt(point, 16));
      if (unit !== undefined || byte !== undefined) return String.fromCharCode(parseInt((unit ?? byte)!, 16));
      if (lineBreak !== undefined) return "";
      return SIMPLE_ESCAPES[other!] ?? other!;
    });
}

/** Суррогат без пары. */
export function hasLoneSurrogate(value: string): boolean {
  return /\p{Surrogate}/u.test(value);
}
