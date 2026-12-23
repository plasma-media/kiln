#!/usr/bin/env python3
"""Извлечение и сверка CSS из HTML-макетов с каталогом и диалектом Kiln.

Без внешних зависимостей (только стандартная библиотека Python 3).
Использование:
    python3 tools/mockup-css-inventory.py <путь_к_html_или_каталогу> [...]
    python3 tools/mockup-css-inventory.py --json <путь> [...]
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import defaultdict
from dataclasses import dataclass, field
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_CATALOG = ROOT / "spec" / "css" / "catalog.json"
DEFAULT_DIALECT = ROOT / "spec" / "css" / "dialect.json"
DEFAULT_TOKENS = ROOT / "spec" / "css" / "tokens-v2.json"

COMMENT_RE = re.compile(r"/\*.*?\*/", re.DOTALL)
VAR_RE = re.compile(r"var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*([^)]+))?\)")
PSEUDO_RE = re.compile(r"(::?[a-zA-Z-]+(?:\([^)]*\))?)")
HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")
UNIT_RE = re.compile(r"(?<![A-Za-z0-9_-])-?(?:\d+(?:\.\d+)?|\.\d+)([a-zA-Z%]+)")
FUNC_RE = re.compile(r"([a-zA-Z_-][a-zA-Z0-9_-]*)\(")

ALLOWED_UNITS_GLOBAL = {"px", "%", "em", "rem", "deg", "ms", "s"}
ALLOWED_AT_RULES = {"@media", "@keyframes", "@starting-style"}
ALLOWED_PSEUDOS = {":root", ":disabled", ":focus-visible", ":active", ":hover", ":focus", ":leaving"}
REJECTED_PSEUDOS = {"::before", "::after"}


@dataclass
class Occurrence:
    file: str
    line: int
    source: str  # "inline" | "style" | "@font-face" | "@keyframes" | "@media"
    context: str  # selector, tag, or at-rule header
    prop: str
    value: str
    important: bool = False
    vars_used: list[str] = field(default_factory=list)


@dataclass
class AtRuleHit:
    file: str
    line: int
    name: str
    prelude: str


@dataclass
class SelectorHit:
    file: str
    line: int
    selector: str
    pseudos: list[str]
    status: str
    note: str


def strip_comments(text: str) -> str:
    """Удаляет CSS-комментарии, сохраняя переводы строк для точных номеров строк."""
    return COMMENT_RE.sub(lambda m: "\n" * m.group(0).count("\n"), text)


def split_top_level(text: str, sep: str) -> list[tuple[str, int]]:
    """Делит CSS-строку по разделителю вне скобок и кавычек, возвращая (часть, смещение)."""
    parts: list[tuple[str, int]] = []
    depth = 0
    quote: str | None = None
    start = 0
    i = 0
    n = len(text)
    while i < n:
        ch = text[i]
        if quote:
            if ch == "\\" and i + 1 < n:
                i += 2
                continue
            if ch == quote:
                quote = None
        else:
            if ch in ("'", '"'):
                quote = ch
            elif ch == "(":
                depth += 1
            elif ch == ")":
                depth = max(0, depth - 1)
            elif ch == sep and depth == 0:
                parts.append((text[start:i], start))
                start = i + 1
        i += 1
    parts.append((text[start:], start))
    return parts


def parse_declarations(
    block: str,
    base_line: int,
    file_label: str,
    source: str,
    context: str,
) -> list[Occurrence]:
    out: list[Occurrence] = []
    cleaned = strip_comments(block)
    for chunk, offset in split_top_level(cleaned, ";"):
        stripped = chunk.strip()
        if not stripped:
            continue
        colon = chunk.find(":")
        if colon < 0:
            continue
        prop = chunk[:colon].strip().lower()
        val_raw = chunk[colon + 1 :].strip()
        if not prop or not val_raw:
            continue
        important = False
        if re.search(r"!\s*important\s*$", val_raw, re.IGNORECASE):
            important = True
            val_raw = re.sub(r"\s*!\s*important\s*$", "", val_raw, flags=re.IGNORECASE).strip()
        line_no = base_line + cleaned.count("\n", 0, offset)
        vars_used = [m.group(1) for m in VAR_RE.finditer(val_raw)]
        out.append(
            Occurrence(
                file=file_label,
                line=line_no,
                source=source,
                context=context,
                prop=prop,
                value=re.sub(r"\s+", " ", val_raw),
                important=important,
                vars_used=vars_used,
            )
        )
    return out


def classify_selector(selector: str, dialect: dict[str, Any]) -> tuple[str, str]:
    sel = selector.strip()
    if sel == ":root":
        return "в каталоге", "объявление токенов (:root)"
    pseudos = PSEUDO_RE.findall(sel)
    for p in pseudos:
        if p in REJECTED_PSEUDOS:
            return "отклонено", f"псевдоэлемент {p} отклонён (использовать явный элемент)"
        if p not in ALLOWED_PSEUDOS:
            return "требует согласования", f"псевдокласс/элемент {p} вне диалекта"
    # Kiln dialect: .class[:state] without tag selectors, combinators, or conjunctions
    if re.fullmatch(r"\.[A-Za-z_-][A-Za-z0-9_-]*(?::[a-z-]+)?", sel):
        return "в каталоге", "селектор класса по диалекту"
    return "требует согласования", "HTML-обвязка макета (тег-селектор/комбинатор вне CSS Modules Kiln)"


def parse_stylesheet(
    css_text: str,
    base_line: int,
    file_label: str,
    dialect: dict[str, Any],
    occurrences: list[Occurrence],
    at_rules: list[AtRuleHit],
    selectors: list[SelectorHit],
    outer_source: str = "style",
) -> None:
    cleaned = strip_comments(css_text)
    i = 0
    n = len(cleaned)
    while i < n:
        while i < n and cleaned[i].isspace():
            i += 1
        if i >= n:
            break
        start = i
        brace_idx = -1
        semi_idx = -1
        quote: str | None = None
        while i < n:
            ch = cleaned[i]
            if quote:
                if ch == "\\" and i + 1 < n:
                    i += 2
                    continue
                if ch == quote:
                    quote = None
            else:
                if ch in ("'", '"'):
                    quote = ch
                elif ch == "{":
                    brace_idx = i
                    break
                elif ch == ";":
                    semi_idx = i
                    break
            i += 1
        if semi_idx != -1 and (brace_idx == -1 or semi_idx < brace_idx):
            stmt = cleaned[start:semi_idx].strip()
            line_no = base_line + cleaned.count("\n", 0, start)
            if stmt.startswith("@"):
                parts = stmt.split(None, 1)
                at_rules.append(
                    AtRuleHit(file_label, line_no, parts[0].lower(), parts[1] if len(parts) > 1 else "")
                )
            i = semi_idx + 1
            continue
        if brace_idx == -1:
            break
        header = re.sub(r"\s+", " ", cleaned[start:brace_idx]).strip()
        header_line = base_line + cleaned.count("\n", 0, start)
        # Find matching closing brace
        depth = 1
        j = brace_idx + 1
        quote = None
        while j < n and depth > 0:
            ch = cleaned[j]
            if quote:
                if ch == "\\" and j + 1 < n:
                    j += 2
                    continue
                if ch == quote:
                    quote = None
            else:
                if ch in ("'", '"'):
                    quote = ch
                elif ch == "{":
                    depth += 1
                elif ch == "}":
                    depth -= 1
            j += 1
        body = cleaned[brace_idx + 1 : j - 1]
        body_line = base_line + cleaned.count("\n", 0, brace_idx + 1)
        i = j

        if header.startswith("@"):
            parts = header.split(None, 1)
            at_name = parts[0].lower()
            prelude = parts[1] if len(parts) > 1 else ""
            at_rules.append(AtRuleHit(file_label, header_line, at_name, prelude))
            if at_name in ("@media", "@starting-style", "@supports"):
                parse_stylesheet(body, body_line, file_label, dialect, occurrences, at_rules, selectors, at_name)
            elif at_name == "@keyframes":
                parse_stylesheet(body, body_line, file_label, dialect, occurrences, at_rules, selectors, "@keyframes")
            elif at_name == "@font-face":
                occurrences.extend(parse_declarations(body, body_line, file_label, "@font-face", header))
            else:
                occurrences.extend(parse_declarations(body, body_line, file_label, at_name, header))
        else:
            if outer_source != "@keyframes":
                for sel_part, sel_off in split_top_level(header, ","):
                    sel_clean = sel_part.strip()
                    if not sel_clean:
                        continue
                    status, note = classify_selector(sel_clean, dialect)
                    selectors.append(
                        SelectorHit(
                            file=file_label,
                            line=header_line,
                            selector=sel_clean,
                            pseudos=PSEUDO_RE.findall(sel_clean),
                            status=status,
                            note=note,
                        )
                    )
            occurrences.extend(parse_declarations(body, body_line, file_label, outer_source, header))


class MockupHTMLParser(HTMLParser):
    def __init__(self, file_label: str, dialect: dict[str, Any]) -> None:
        super().__init__(convert_charrefs=True)
        self.file_label = file_label
        self.dialect = dialect
        self.in_style = False
        self.style_chunks: list[str] = []
        self.style_start_line = 1
        self.occurrences: list[Occurrence] = []
        self.at_rules: list[AtRuleHit] = []
        self.selectors: list[SelectorHit] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        line, _ = self.getpos()
        if tag.lower() == "style":
            self.in_style = True
            self.style_chunks = []
            self.style_start_line = line
        for k, v in attrs:
            if k.lower() == "style" and v:
                self.occurrences.extend(
                    parse_declarations(v, line, self.file_label, "inline", f"<{tag}>")
                )

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "style" and self.in_style:
            self.in_style = False
            css_text = "".join(self.style_chunks)
            parse_stylesheet(
                css_text,
                self.style_start_line,
                self.file_label,
                self.dialect,
                self.occurrences,
                self.at_rules,
                self.selectors,
            )

    def handle_data(self, data: str) -> None:
        if self.in_style:
            self.style_chunks.append(data)


def build_classifier(
    catalog: dict[str, Any], dialect: dict[str, Any], tokens: dict[str, Any]
):
    props = catalog.get("properties", {})
    internal_longhands = catalog.get("internalLonghands", {})
    deferred = catalog.get("deferred", {})
    rejected = catalog.get("rejected", {})
    vendor_rules = catalog.get("vendorRules", {})
    known_tokens = {v["css"] for v in tokens.get("tokens", {}).values() if "css" in v}
    known_tokens.update(catalog.get("inventoryTokens", []))

    vendor_props: set[str] = set()
    for rule in vendor_rules.values():
        vendor_props.update(rule.get("properties", []))

    def classify(occ: Occurrence) -> tuple[str, str]:
        p = occ.prop
        v = occ.value
        v_norm = re.sub(r"\s+", " ", v).strip()

        if occ.source == "@font-face":
            return "требует согласования", "декларация внутри @font-face (в Kiln шрифт Inter поставляется конфигом)"

        if p.startswith("--"):
            if p in known_tokens:
                return "в каталоге", "CSS-переменная из tokens-v2 / inventoryTokens"
            return "требует согласования", "пользовательская переменная вне tokens-v2"

        if occ.important:
            return "отклонено", "!important запрещён диалектом (KCSS0005)"

        # Check specific prop:value entries in deferred / rejected first
        pv_key = f"{p}:{v_norm.lower()}"
        if pv_key in rejected:
            return "отклонено", rejected[pv_key]
        if pv_key in deferred:
            return "отложено", deferred[pv_key]
        if p in rejected:
            return "отклонено", rejected[p]
        if p in deferred:
            return "отложено", deferred[p]

        # Check vendor rules (line-clamp triple)
        if p == "display" and v_norm.lower() == "-webkit-box":
            return "в каталоге", "vendorRules.line-clamp (тройка с -webkit-line-clamp и -webkit-box-orient)"
        if p in vendor_props:
            return "в каталоге", "vendorRules.line-clamp (→ Text maxLines)"

        entry = props.get(p) or internal_longhands.get(p)
        if entry is None:
            return "нет в каталоге", "свойство отсутствует в spec/css/catalog.json"

        # Check var(--...) token names
        unknown_vars = [t for t in occ.vars_used if t not in known_tokens]
        if unknown_vars:
            return "требует согласования", f"токены вне tokens-v2: {', '.join(unknown_vars)}"

        # Check units
        units_found = set(UNIT_RE.findall(v_norm))
        # Ignore hex colors mistakenly matched (e.g. #100C1A -> not matched because of #? Wait: #100C1A has 100C1A!)
        v_no_hex = re.sub(r"#[0-9a-fA-F]{3,8}\b", "", v_norm)
        units_found = set(UNIT_RE.findall(v_no_hex))
        bad_units = units_found - ALLOWED_UNITS_GLOBAL
        if bad_units:
            return "требует согласования", f"единицы вне диалекта: {', '.join(sorted(bad_units))}"

        allowed_prop_units = set(entry.get("units", []))
        if p in ("font", "font-size", "line-height", "letter-spacing"):
            allowed_prop_units.update({"px", "em", "rem"})
        if units_found and allowed_prop_units and not units_found.issubset(allowed_prop_units):
            extra = sorted(units_found - allowed_prop_units)
            return "требует согласования", f"единица {', '.join(extra)} не указана для {p} (разрешены: {', '.join(sorted(allowed_prop_units))})"

        # Specific grammar checks
        if p == "overflow" and v_norm.lower() not in ("hidden", "visible"):
            return "требует согласования", f"значение overflow:{v_norm} вне грамматики (hidden | visible)"
        if p == "display" and v_norm.lower() not in ("flex", "inline-flex", "block", "inline-block", "none"):
            return "требует согласования", f"значение display:{v_norm} вне грамматики"
        if p == "position" and v_norm.lower() not in ("static", "relative", "absolute"):
            return "требует согласования", f"значение position:{v_norm} вне грамматики"
        if p == "outline" and v_norm.lower() not in ("0", "none"):
            return "отклонено", "outline кроме 0/none запрещён (KCSS0010)"
        if p == "white-space" and v_norm.lower() not in ("normal", "nowrap", "pre-line"):
            return "требует согласования", f"значение white-space:{v_norm} вне грамматики"
        if p == "text-decoration" and v_norm.lower() not in ("none", "underline"):
            return "требует согласования", f"значение text-decoration:{v_norm} вне грамматики"
        if p == "box-shadow" and v_norm.lower() != "none":
            parts = [s.strip() for s, _ in split_top_level(v_norm, ",") if s.strip()]
            # Just note if non-inset shadow exists (Plasma focus v2 rule forbids outer shadows on focus)
            if any("inset" not in part.lower() for part in parts):
                return "требует согласования", "внешняя тень (в фокусе v2 запрещена, проверьте контекст)"
        if p == "background" or p == "background-image":
            funcs = {m.group(1).lower() for m in FUNC_RE.finditer(v_norm)}
            unsupported_funcs = funcs - {"linear-gradient", "radial-gradient", "rgb", "rgba", "var"}
            if unsupported_funcs:
                return "требует согласования", f"функции вне грамматики: {', '.join(sorted(unsupported_funcs))}"
        if p == "transform" and v_norm.lower() != "none":
            funcs = {m.group(1) for m in FUNC_RE.finditer(v_norm)}
            allowed_tf = {"translate", "translateX", "translateY", "scale", "scaleX", "scaleY", "rotate", "var"}
            bad_tf = funcs - allowed_tf
            if bad_tf:
                return "требует согласования", f"функции transform вне диалекта: {', '.join(sorted(bad_tf))}"

        if entry.get("cost") == "expensive":
            return "в каталоге (дорогое)", f"Tier {entry.get('tier', '?')}, cost=expensive (KCSS0011, замер на ТВ)"

        tier = entry.get("tier")
        tier_label = f"Tier {tier}" if tier else "internalLonghand"
        return "в каталоге", f"{tier_label}, {entry.get('compose', '')}".strip(", ")

    return classify


def collect_html_files(paths: list[str]) -> list[Path]:
    files: list[Path] = []
    for raw in paths:
        p = Path(raw)
        if p.is_dir():
            files.extend(sorted(p.glob("*.html")))
        elif p.is_file():
            files.append(p)
        else:
            raise FileNotFoundError(f"путь не найден: {raw}")
    return files


def analyze_files(
    files: list[Path],
    catalog: dict[str, Any],
    dialect: dict[str, Any],
    tokens: dict[str, Any],
) -> dict[str, Any]:
    classify = build_classifier(catalog, dialect, tokens)
    all_occurrences: list[Occurrence] = []
    all_at_rules: list[AtRuleHit] = []
    all_selectors: list[SelectorHit] = []
    per_file_summary: dict[str, dict[str, int]] = {}

    for path in files:
        text = path.read_text(encoding="utf-8")
        parser = MockupHTMLParser(path.name, dialect)
        parser.feed(text)
        parser.close()
        all_occurrences.extend(parser.occurrences)
        all_at_rules.extend(parser.at_rules)
        all_selectors.extend(parser.selectors)
        per_file_summary[path.name] = {
            "declarations": len(parser.occurrences),
            "at_rules": len(parser.at_rules),
            "selectors": len(parser.selectors),
        }

    grouped: dict[tuple[str, str, str], dict[str, Any]] = {}
    status_counts: dict[str, int] = defaultdict(int)
    prop_counts: dict[str, int] = defaultdict(int)
    vars_found: set[str] = set()

    for occ in all_occurrences:
        status, note = classify(occ)
        status_counts[status] += 1
        prop_counts[occ.prop] += 1
        vars_found.update(occ.vars_used)
        key = (occ.prop, occ.value, status)
        rec = grouped.get(key)
        if rec is None:
            rec = {
                "property": occ.prop,
                "value": occ.value,
                "status": status,
                "note": note,
                "count": 0,
                "sources": set(),
                "locations": [],
            }
            grouped[key] = rec
        rec["count"] += 1
        rec["sources"].add(occ.source)
        loc = f"{occ.file}:{occ.line}"
        if loc not in rec["locations"]:
            rec["locations"].append(loc)

    entries = []
    for rec in sorted(grouped.values(), key=lambda r: (r["status"], r["property"], -r["count"], r["value"])):
        entries.append(
            {
                "property": rec["property"],
                "value": rec["value"],
                "status": rec["status"],
                "note": rec["note"],
                "count": rec["count"],
                "sources": sorted(rec["sources"]),
                "first_location": rec["locations"][0],
                "locations": rec["locations"],
            }
        )

    at_rule_summary: dict[str, dict[str, Any]] = {}
    for hit in all_at_rules:
        st = "в каталоге" if hit.name in ALLOWED_AT_RULES else "требует согласования"
        if hit.name == "@font-face":
            note = "HTML-обвязка макета (в Kiln шрифт Inter задаётся конфигом)"
        elif hit.name in ALLOWED_AT_RULES:
            note = "поддерживается диалектом"
        else:
            note = "at-правило вне диалекта (KCSS0007)"
        rec = at_rule_summary.setdefault(
            hit.name, {"name": hit.name, "status": st, "note": note, "count": 0, "locations": []}
        )
        rec["count"] += 1
        loc = f"{hit.file}:{hit.line}"
        if loc not in rec["locations"]:
            rec["locations"].append(loc)

    selector_summary: dict[str, dict[str, Any]] = {}
    for hit in all_selectors:
        rec = selector_summary.setdefault(
            hit.selector,
            {
                "selector": hit.selector,
                "pseudos": hit.pseudos,
                "status": hit.status,
                "note": hit.note,
                "count": 0,
                "locations": [],
            },
        )
        rec["count"] += 1
        loc = f"{hit.file}:{hit.line}"
        if loc not in rec["locations"]:
            rec["locations"].append(loc)

    return {
        "files": [p.name for p in files],
        "per_file": per_file_summary,
        "totals": {
            "files": len(files),
            "declarations": len(all_occurrences),
            "unique_properties": len(prop_counts),
            "unique_prop_values": len(entries),
            "vars_used": sorted(vars_found),
            "by_status": dict(sorted(status_counts.items())),
        },
        "at_rules": sorted(at_rule_summary.values(), key=lambda r: r["name"]),
        "selectors": sorted(selector_summary.values(), key=lambda r: r["selector"]),
        "declarations": entries,
    }


def print_text_report(result: dict[str, Any], max_val_len: int = 80) -> None:
    totals = result["totals"]
    print(f"Файлов: {totals['files']}, деклараций: {totals['declarations']}, "
          f"уникальных свойств: {totals['unique_properties']}, пар свойство/значение: {totals['unique_prop_values']}")
    print("Статусы:", ", ".join(f"{k}={v}" for k, v in totals["by_status"].items()))
    print("var(--…):", ", ".join(totals["vars_used"]) if totals["vars_used"] else "не используются")
    if result["at_rules"]:
        print("\nAt-правила:")
        for r in result["at_rules"]:
            print(f"  {r['name']} ({r['count']}×) -> {r['status']} [{r['locations'][0]}] — {r['note']}")
    if result["selectors"]:
        print("\nСелекторы (<style>):")
        for s in result["selectors"]:
            print(f"  {s['selector']} ({s['count']}×) -> {s['status']} [{s['locations'][0]}] — {s['note']}")

    non_ok = [d for d in result["declarations"] if d["status"] != "в каталоге"]
    print(f"\nПозиции, требующие внимания ({len(non_ok)}):")
    for d in non_ok:
        val = d["value"] if len(d["value"]) <= max_val_len else d["value"][: max_val_len - 1] + "…"
        print(f"  [{d['status']}] {d['property']}: {val} ({d['count']}×, {d['first_location']}) — {d['note']}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("paths", nargs="+", help="HTML-файлы или каталоги с макетами")
    parser.add_argument("--catalog", type=Path, default=DEFAULT_CATALOG, help="путь к catalog.json")
    parser.add_argument("--dialect", type=Path, default=DEFAULT_DIALECT, help="путь к dialect.json")
    parser.add_argument("--tokens", type=Path, default=DEFAULT_TOKENS, help="путь к tokens-v2.json")
    parser.add_argument("--json", action="store_true", help="вывести полный отчёт в JSON")
    args = parser.parse_args()

    try:
        files = collect_html_files(args.paths)
    except FileNotFoundError as exc:
        print(f"Ошибка: {exc}", file=sys.stderr)
        return 2
    if not files:
        print("Ошибка: HTML-файлы не найдены", file=sys.stderr)
        return 2

    catalog = json.loads(args.catalog.read_text(encoding="utf-8"))
    # compose-поле каталога перенесён в targets/compose/css-support.json (KILN-18-4).
    support_path = ROOT / "targets/compose/css-support.json"
    if support_path.exists():
        support = json.loads(support_path.read_text(encoding="utf-8"))
        for section in ("properties", "internalLonghands"):
            for name, entry in catalog.get(section, {}).items():
                if isinstance(entry, dict) and name in support:
                    entry.setdefault("compose", support[name])
        for name, rule in catalog.get("vendorRules", {}).items():
            if name in support:
                rule.setdefault("compose", support[name])
    dialect = json.loads(args.dialect.read_text(encoding="utf-8"))
    tokens = json.loads(args.tokens.read_text(encoding="utf-8"))

    result = analyze_files(files, catalog, dialect, tokens)
    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print_text_report(result)
    return 0


if __name__ == "__main__":
    sys.exit(main())
