/**
 * Имя модуля в выводе (KILN-31). `file` — путь от `sourceRoot`; у модуля из внешней папки он
 * начинается с `../`, а `..` не должно попадать ни в каталог вывода, ни в имя пакета цели. Диагностики и
 * карты исходников берут сам `file` — он показывает настоящий файл.
 */
export function outputName(file: string): string {
  let up = 0;
  while (file.startsWith("../", up * 3)) up++;
  return up ? `kilnext/up${up}/${file.slice(up * 3)}` : file;
}

export const isExternalModule = (file: string) => file.startsWith("../");
