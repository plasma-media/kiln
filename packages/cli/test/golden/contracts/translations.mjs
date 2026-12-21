import { createSignal } from "solid-js";

const catalog = JSON.parse("{\"locales\":[\"ru\",\"en\",\"uk\",\"kk\"],\"namespaces\":{\"catalog\":{\"home\":{\"plural\":false,\"parameters\":[],\"texts\":{\"ru\":{\"\":\"Главная\"},\"en\":{\"\":\"Home\"},\"uk\":{\"\":\"Головна\"},\"kk\":{\"\":\"Басты бет\"}}},\"player\":{\"plural\":false,\"parameters\":[],\"texts\":{\"ru\":{\"\":\"Плеер\"},\"en\":{\"\":\"Player\"},\"uk\":{\"\":\"Плеєр\"},\"kk\":{\"\":\"Ойнатқыш\"}}},\"results.count\":{\"plural\":true,\"parameters\":[\"count\",\"name\"],\"texts\":{\"ru\":{\"one\":\"{{name}}: {{count}} результат\",\"few\":\"{{name}}: {{count}} результата\",\"many\":\"{{name}}: {{count}} результатов\",\"other\":\"{{name}}: {{count}} результата\"},\"en\":{\"one\":\"{{name}}: {{count}} result\",\"other\":\"{{name}}: {{count}} results\",\"zero\":\"{{name}}: no results\"},\"uk\":{\"one\":\"{{name}}: {{count}} результат\",\"few\":\"{{name}}: {{count}} результати\",\"many\":\"{{name}}: {{count}} результатів\",\"other\":\"{{name}}: {{count}} результату\"},\"kk\":{\"one\":\"{{name}}: {{count}} нәтиже\",\"other\":\"{{name}}: {{count}} нәтижелер\"}}},\"search\":{\"plural\":false,\"parameters\":[],\"texts\":{\"ru\":{\"\":\"Поиск\"},\"en\":{\"\":\"Search\"},\"uk\":{\"\":\"Пошук\"},\"kk\":{\"\":\"Іздеу\"}}},\"settings\":{\"plural\":false,\"parameters\":[],\"texts\":{\"ru\":{\"\":\"Настройки\"},\"en\":{\"\":\"Settings\"},\"uk\":{\"\":\"Налаштування\"},\"kk\":{\"\":\"Баптаулар\"}}}}}}");
const rules = new Map(catalog.locales.map(locale => [locale, new Intl.PluralRules(locale)]));
const [locale, setLocaleSignal] = createSignal(catalog.locales[0]);

export function setLocale(next) {
  if (!rules.has(next)) throw new RangeError("Unknown translation locale");
  setLocaleSignal(next);
}

export function useTranslation(namespace) {
  if (!Object.hasOwn(catalog.namespaces, namespace)) throw new RangeError("Unknown translation namespace");
  return { t(key, args = {}) {
    const language = locale();
    const messages = catalog.namespaces[namespace];
    if (!Object.hasOwn(messages, key)) throw new RangeError("Unknown translation key");
    const message = messages[key];
    const texts = message.texts[language];
    const category = message.plural
      ? args.count === 0 && Object.hasOwn(texts, "zero") ? "zero" : rules.get(language).select(args.count)
      : "";
    return texts[category].replace(/\{\{\s*([A-Za-z_][\w]*)\s*\}\}/g, (_, name) => String(args[name]));
  } };
}
