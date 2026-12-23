export const kotlinString = (value: string) => JSON.stringify(value)
  .replaceAll("$", "\\$").replace(/\\(?:\\|f)/g, escape => escape === "\\f" ? "\\u000c" : escape);