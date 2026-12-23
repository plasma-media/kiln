export const kotlinString = (value: string) => JSON.stringify(value)
  .replaceAll("$", "\\$").replace(/\\(?:\\|f)/g, escape => escape === "\\f" ? "\\u000c" : escape);
// Every generated identifier starts with a letter and escapes punctuation, including underscores.
export const kotlinIdentifier = (name: string) => Array.from(name, char => /[a-zA-Z0-9]/.test(char)
  ? char : `_${char.codePointAt(0)!.toString(16)}_`).join("");