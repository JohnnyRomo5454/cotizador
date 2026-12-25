/** Number words in English and Spanish, without accents. */
const UNITS: Readonly<Record<string, number>> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
  eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70,
  eighty: 80, ninety: 90,
  un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
  diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
  dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintiuna: 21, veintidos: 22,
  veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28,
  veintinueve: 29, treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80,
  noventa: 90, cien: 100, ciento: 100, doscientos: 200, doscientas: 200, trescientos: 300,
  trescientas: 300, cuatrocientos: 400, cuatrocientas: 400, quinientos: 500, quinientas: 500,
  seiscientos: 600, seiscientas: 600, setecientos: 700, setecientas: 700, ochocientos: 800,
  ochocientas: 800, novecientos: 900, novecientas: 900,
};
/** They multiply what comes before: "two dozen", "un par". */
const MULTIPLIERS: Readonly<Record<string, number>> = {
  hundred: 100, thousand: 1_000, mil: 1_000,
  couple: 2, pair: 2, pairs: 2, dozen: 12, par: 2, pares: 2, docena: 12, docenas: 12,
};

const WORD = Object.keys({ ...UNITS, ...MULTIPLIERS }).sort((a, b) => b.length - a.length).join("|");
/** One or more number words in a row, such as "two hundred and fifty" or "treinta y cinco". */
export const NUMBER_WORDS = `(?:${WORD})(?:(?:[ -]+| and | y )(?:${WORD}))*`;

/** With what goes before, instead of a lookbehind: Safari did not have them until 2023. */
const PATTERN = new RegExp(`(^|[^\\p{L}\\p{N}])(${NUMBER_WORDS})(?![\\p{L}\\p{N}])`, "gu");

function valueOf(phrase: string): number {
  let total = 0;
  let current = 0;
  for (const word of phrase.split(/[ -]+/)) {
    const multiplier = MULTIPLIERS[word];
    if (multiplier === undefined) current += UNITS[word] ?? 0;
    else if (multiplier === 1_000) {
      total += (current === 0 ? 1 : current) * 1_000;
      current = 0;
    } else current = (current === 0 ? 1 : current) * multiplier;
  }
  return total + current;
}

/** Writes number words as digits. Expects lowercase text without accents. */
export function digitsForWords(text: string): string {
  return text.replace(PATTERN, (_, before: string, phrase: string) => `${before}${String(valueOf(phrase))}`);
}
