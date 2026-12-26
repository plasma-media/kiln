#!/usr/bin/env python3
"""Проверка контрактов Kiln v1 без зависимостей."""
import argparse
import json
import math
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SPEC = ROOT / "spec"
RESEARCH = ROOT / "docs/research/css-catalog-2026-12.md"
FORBIDDEN = re.compile(r"^(?:grid(?:-|$)|justify-self$|place-items$|list-style(?:-|$)|hyphens$|float$)")
REFERENCE_FIELDS = {
    "focus", "pending", "scrollAnchor", "actions", "hover", "active",
    "dpadAnchor", "target", "unmounted",
}


class InvalidSpec(ValueError):
    """Нарушение схемы или связи между файлами."""


def need(ok, message):
    if not ok:
        raise InvalidSpec(message)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        need(key not in result, f"повторный ключ JSON: {key}")
        result[key] = value
    return result


def read(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_object,
                          parse_constant=fail_number)
    except (OSError, ValueError) as exc:
        raise InvalidSpec(f"{path.name}: {exc}") from exc


def fail_number(value):
    raise InvalidSpec(f"недопустимое число JSON: {value}")


def validate_schema(value, schema, root, path):
    """Подмножество JSON Schema, используемое схемами в spec/."""
    if "$ref" in schema:
        prefix = "#/$defs/"
        link = schema["$ref"]
        need(link.startswith(prefix), f"{path}: неподдерживаемый $ref")
        validate_schema(value, root["$defs"][link[len(prefix):]], root, path)
        return
    if "oneOf" in schema:
        matches = 0
        errors = []
        for choice in schema["oneOf"]:
            try:
                validate_schema(value, choice, root, path)
                matches += 1
            except InvalidSpec as exc:
                errors.append(str(exc))
        need(matches == 1, f"{path}: oneOf ({matches}); " + " / ".join(errors))
        return
    if "const" in schema:
        expected = schema["const"]
        need(type(value) is type(expected) and value == expected, f"{path}: ожидается {expected!r}")
    if "enum" in schema:
        need(any(type(value) is type(option) and value == option for option in schema["enum"]),
             f"{path}: допустимы {schema['enum']}")
    kind = schema.get("type")
    native = dict(object=dict, array=list, string=str, boolean=bool, integer=int, null=type(None))
    if kind == "number":
        need(type(value) in (int, float) and math.isfinite(value), f"{path}: ожидается конечное число")
    elif kind is not None:
        need(kind in native and type(value) is native[kind], f"{path}: ожидается {kind}")
    if kind == "object":
        missing = set(schema.get("required", ())) - value.keys()
        need(not missing, f"{path}: отсутствуют {sorted(missing)}")
        properties = schema.get("properties", {})
        extra = schema.get("additionalProperties", True)
        for key, item in value.items():
            rule = properties.get(key, extra)
            need(rule is not False, f"{path}: лишнее поле {key}")
            if rule is not True:
                validate_schema(item, rule, root, f"{path}.{key}")
    elif kind == "array":
        need(len(value) >= schema.get("minItems", 0), f"{path}: мало элементов")
        need(len(value) <= schema.get("maxItems", len(value)), f"{path}: много элементов")
        if schema.get("uniqueItems"):
            encoded = [json.dumps(item, sort_keys=True) for item in value]
            need(len(set(encoded)) == len(encoded), f"{path}: повторные элементы")
        prefix = schema.get("prefixItems", [])
        for index, item in enumerate(value):
            rule = prefix[index] if index < len(prefix) else schema.get("items")
            if rule is not None:
                validate_schema(item, rule, root, f"{path}[{index}]")
    elif kind == "string":
        need(len(value) >= schema.get("minLength", 0), f"{path}: пустая строка")
        need("pattern" not in schema or re.search(schema["pattern"], value), f"{path}: неверная строка")
    elif kind in ("number", "integer"):
        need("minimum" not in schema or value >= schema["minimum"], f"{path}: ниже минимума")
        need("maximum" not in schema or value <= schema["maximum"], f"{path}: выше максимума")


def load_schema(path, version=1):
    schema = read(path)
    need(type(schema.get("version")) is int and schema["version"] == version, f"{path.name}: версия схемы")
    return schema


def checked(path, schema, definition=None):
    content = read(path)
    rule = schema["$defs"][definition] if definition else schema
    validate_schema(content, rule, schema, path.name)
    return content


def check_catalog(path):
    css = SPEC / "css"
    catalog = checked(path, load_schema(css / "catalog.schema.json"))
    properties = catalog["properties"]
    internal = catalog["internalLonghands"]
    # Каталог CSS-возможностей цели: ключи совпадают с каталогом в обе стороны.
    support = json.loads((ROOT / "targets/compose/css-support.json").read_text(encoding="utf-8"))
    catalog_keys = set(properties) | set(internal) | set(catalog["vendorRules"])
    need(set(support) == catalog_keys,
         f"ключи targets/compose/css-support.json расходятся с каталогом: {sorted(set(support) ^ catalog_keys)}")
    need(all(isinstance(value, str) and value for value in support.values()),
         "css-support: пустое или нестроковое значение")
    deferred, rejected = catalog["deferred"], catalog["rejected"]
    prohibited = FORBIDDEN.search
    for name in properties.keys() | internal.keys():
        need(not prohibited(name), f"запрещённое свойство в каталоге: {name}")
    need(not (properties.keys() & internal.keys()), "авторские и внутренние имена пересекаются")
    need(not re.search(r"\bgrid\b", properties["display"]["grammar"]), "display: grid запрещён")
    need(not re.search(r"\bsticky\b", properties["position"]["grammar"]), "position: sticky запрещён")
    need({"float", "position:sticky", "::before", "::after", "list-style", "hyphens"} <= rejected.keys(),
         "неполный список rejected")
    need({"display:grid", "grid-template-columns", "grid-template-rows", "grid-column",
          "justify-self", "place-items"} <= deferred.keys(), "неполный список deferred")
    need(catalog["deferredEn"].keys() == deferred.keys() and catalog["rejectedEn"].keys() == rejected.keys(),
         "английские тексты deferred/rejected расходятся с русскими")
    for name in ("filter", "clip-path", "mask-image"):
        need(properties[name]["cost"] == "expensive", f"{name}: отсутствует отметка стоимости")
    need((css / catalog["source"]).resolve() == RESEARCH, "неверный источник каталога")
    need(catalog["dialect"] == "dialect.json", "неверная ссылка на диалект")
    sections = RESEARCH.read_text(encoding="utf-8").split("## Каталог-кандидат", 1)
    research_rows = {name: int(tier) for name, tier in re.findall(
        r"^\| `([\w-]+)` .+\| Tier ([12]) \|$", sections[1], re.M)}
    required = research_rows.keys() - deferred.keys() - rejected.keys()
    need(properties.keys() == required, f"расхождение с Tier 1/2: {sorted(properties.keys() ^ required)}")
    all_properties = properties | internal
    normal = {name for name, prop in all_properties.items() if prop["kind"] == "longhand"}
    lowered = set()
    for name, prop in all_properties.items():
        source = prop["source"].removeprefix("catalog:")
        need(source in research_rows, f"{name}: потеряна строка каталога {source}")
        if name in properties:
            need(source == name and research_rows[source] == prop["tier"], f"{name}: неверный Tier или строка")
        if prop["kind"] == "longhand":
            continue
        targets = prop["expandsTo"]
        need(set(targets) <= normal, f"{name}: неизвестный longhand")
        lowered.update(targets)
        need(prop["initial"] == {key: all_properties[key]["initial"] for key in targets},
             f"{name}: расходятся initial сокращения и longhand")
    need(internal.keys() <= lowered, "внутренний longhand без сокращения")
    inventory = set(re.findall(r"^\| `([\w-]+)` \| \d+", sections[0], re.M))
    vendors = {name for rule in catalog["vendorRules"].values() for name in rule["properties"]}
    need({key for key in inventory if key.startswith("--")} == set(catalog["inventoryTokens"]),
         "инвентарь custom properties изменился")
    covered = properties.keys() | deferred.keys() | rejected.keys() | set(catalog["inventoryTokens"]) | vendors
    need(inventory <= covered, f"имена из инвентаря без покрытия: {sorted(inventory - covered)}")
    return properties, normal, vendors


def check_message(messages, record, path, example=None):
    code = record.get("code", example)
    need(code in messages, f"{path}: неизвестная диагностика {code}")
    for lang, template in messages[code]["message"].items():
        args = set(re.findall(r"\{(\w+)\}", template))
        need(record["args"].keys() == args, f"{path}: {code}, аргументы шаблона {lang}")
        need(template.format(**record["args"]) == record[lang], f"{path}: {code}, текст {lang}")


def check_css(schema, properties, normal, vendors):
    css = SPEC / "css"
    messages = checked(SPEC / "diagnostics.json", schema, "diagnostics")["diagnostics"]
    for code, entry in messages.items():
        need(re.fullmatch(r"K(?:(?:CSS|FOC|FR|I18N|ROUTE|LOG|TGT)\d{4}|[1-4]\d{2})", code), f"формат кода: {code}")
        check_message(messages, entry["example"], "diagnostics.json", code)
    dialect = checked(css / "dialect.json", schema, "dialect")
    selectors = dialect["selectors"]
    need(selectors["states"] == ["disabled", "focus-visible", "active", "hover", "focus", "focus-within"],
         "неверный приоритет псевдосостояний")
    need(dialect["cascade"]["statePriority"] == selectors["states"] + ["base"], "расходится каскад")
    need(dialect["animation"]["exit"] == ":" + selectors["presenceState"], "расходится состояние ухода")
    need(set(dialect["normalization"]["diagnostics"].values()) <= messages.keys(), "коды диалекта отсутствуют")
    token_data = checked(css / "tokens-v2.json", schema, "tokens")
    tokens = token_data["tokens"]
    css_tokens = {entry["css"] for entry in tokens.values()}
    need(len(tokens) == len(css_tokens), "повторное CSS-имя токена")
    for token in tokens.values():
        need((css / token["source"].split("#")[0]).is_file(), f"источник токена: {token['source']}")
    for variant in token_data["variants"].values():
        need(set(re.findall(r"var\((--[\w-]+)\)", variant["css"])) <= css_tokens, "пример использует неизвестный токен")
    for inv in token_data["invariants"]:
        refs = [inv[key] for key in ("token", "verticalToken", "roundIconCornerInsetToken") if key in inv]
        need(set(refs + inv.get("tokens", [])) <= tokens.keys(), "инвариант использует неизвестный токен")
    seen_css, covered = set(), set()
    fixtures = css / "fixtures"
    paths = sorted(fixtures.glob("*.json"))
    for path in paths:
        fixture = checked(path, schema, "fixture")
        css_path = fixtures / fixture["css"]
        need(css_path == path.with_suffix(".css") and css_path.is_file(), f"{path.name}: отсутствует парный CSS")
        seen_css.add(css_path)
        for record in fixture.get("diagnostics", []):
            check_message(messages, record, path.name)
            expected = "error" if "rules" not in fixture else "warning"
            need(messages[record["code"]]["level"] == expected, f"{path.name}: неверный уровень")
        if "rules" not in fixture:
            continue
        names = set(re.findall(r"(?:[;{])\s*([\w-]+)\s*:", css_path.read_text(encoding="utf-8")))
        claims = set(fixture["covers"])
        need(claims <= names, f"{path.name}: заявленные свойства отсутствуют в CSS: {sorted(claims - names)}")
        need(claims <= properties.keys(), f"{path.name}: в covers имя вне каталога")
        need(names <= claims | vendors | {name for name in names if name.startswith("--")},
             f"{path.name}: входное свойство отсутствует в covers")
        covered.update(claims)
        groups = ([entry["declarations"] for entry in fixture["rules"]]
                  + [entry["computed"] for entry in fixture.get("assertions", [])]
                  + [frame["declarations"] for frames in fixture.get("keyframes", {}).values() for frame in frames])
        for group in groups:
            need(group.keys() <= normal, f"{path.name}: не longhand в ожидании: {sorted(group.keys() - normal)}")
    need(seen_css == set(fixtures.glob("*.css")), "есть CSS без ожидаемого результата")
    need(covered == properties.keys(), f"позитивные fixtures отсутствуют: {sorted(properties.keys() - covered)}")
    return len(paths), len(messages)


def references(record):
    for key, value in record.items():
        if key == "actions":
            # "menu:<id>" is the long action of the target.
            yield from (item.removeprefix("menu:") for item in value)
        elif key in REFERENCE_FIELDS:
            if value is not None:
                yield from value if isinstance(value, list) else (value,)
        elif key == "rects":
            yield from value
        elif key == "rowMemory":
            yield from value.values()
        elif key in ("rows", "visibleItems"):
            for targets in value.values():
                yield from targets
        elif key == "effect":
            yield from references(value)


def check_focus():
    focus = SPEC / "focus"
    schema = load_schema(focus / "scenario.schema.json", version=2)
    scenarios = sorted((focus / "scenarios").glob("*.json"))
    seen = set()
    for path in scenarios:
        scenario = checked(path, schema)
        name = scenario["id"]
        need(name == path.stem and name not in seen, f"{path.name}: повторный или неверный ID сценария")
        seen.add(name)
        for source in scenario["sources"]:
            if not source.startswith("plasma-tv:"):
                need((path.parent / source.split("#")[0]).is_file(), f"{name}: источник {source}")
        targets = {}
        zones = scenario["screen"]["zones"]
        for target in scenario["screen"]["targets"]:
            ident = target["id"]
            need(ident not in targets, f"{name}: повторный ID цели {ident}")
            need(ident.split("/") == [target[key] for key in ("route", "zone", "key", "control")],
                 f"{name}: компоненты ID расходятся: {ident}")
            targets[ident] = target
        need(set(targets), f"{name}: нет целей")
        owned = set()
        scopes = {zone["scope"] for zone in zones.values()}
        for key, zone in zones.items():
            for ident in zone["targets"]:
                need(ident in targets and ident not in owned, f"{name}/{key}: цель отсутствует или повторена: {ident}")
                target = targets[ident]
                need(target["route"] == zone["route"] and target["zone"] == key, f"{name}/{key}: чужая цель {ident}")
                owned.add(ident)
            for dest in zone["edges"].values():
                need(dest in zones and zones[dest]["scope"] == zone["scope"] and zones[dest]["route"] == zone["route"],
                     f"{name}/{key}: недоступная зона {dest}")
            for field in ("entry", "fallback"):
                need(field not in zone or zone[field] in zone["targets"], f"{name}/{key}: неизвестный {field}")
        need(owned == targets.keys(), f"{name}: цель без группы")
        records = [(None, scenario["initial"])] + [(step["event"], step["expect"]) for step in scenario["steps"]]
        for index, (event, state) in enumerate(records):
            where = f"{name}, шаг {index}"
            if event and event["type"] == "snapshot":
                need(set(event["rowOrder"]) == event["rows"].keys(), f"{where}: rowOrder расходится с rows")
            for record in (event or {}, state):
                unknown = set(references(record)) - targets.keys()
                need(not unknown, f"{where}: неизвестные цели {sorted(unknown)}")
                for field in ("visibleRows", "deferredRows", "rows", "visibleItems"):
                    need(set(record.get(field, ())) <= zones.keys(), f"{where}: неизвестные зоны в {field}")
                for zone, ident in record.get("rowMemory", {}).items():
                    need(zone in zones and ident in zones[zone]["targets"], f"{where}: неверная память ряда {zone}")
                for field in ("rows", "visibleItems"):
                    for zone, items in record.get(field, {}).items():
                        need(set(items) <= set(zones[zone]["targets"]), f"{where}: элемент чужой зоны {zone}")
            scope, current = state["scope"], state["focus"]
            need(scope is None or scope in scopes, f"{where}: неизвестный scope")
            for ident in (current, state.get("pending"), state.get("active"), state.get("hover")):
                need(ident is None or zones[targets[ident]["zone"]]["scope"] == scope,
                     f"{where}: цель за пределами scope")
            need(not state["focusVisible"] or current is not None and state["modality"] == "dpad"
                 and targets[current]["control"] != "anchor", f"{where}: невозможный focus-visible")
    need(seen, "нет сценариев фокуса")
    return len(seen)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, default=SPEC / "css/catalog.json")
    args = parser.parse_args()
    try:
        properties, normal, vendors = check_catalog(args.catalog)
        fixtures, diagnostics = check_css(load_schema(SPEC / "data.schema.json"), properties, normal, vendors)
        scenarios = check_focus()
    except (InvalidSpec, KeyError, OSError, OverflowError) as exc:
        print(f"spec: {exc}", file=sys.stderr)
        return 1
    print(f"spec: OK ({len(properties)} CSS-свойств, {fixtures} CSS-фикстур, "
          f"{diagnostics} диагностик, {scenarios} сценариев фокуса)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
