/** Текст для поиска: регистр не важен, «Семёнов» и «Семенов» — одно и то же. */
export const plain = (s: string) => s.trim().toLowerCase().replaceAll("ё", "е");

/** Подходит ли пациент под запрос: части ФИО в любом порядке, телефон или ИИН. */
export function matches(text: string) {
  const words = plain(text).split(/\s+/).filter(Boolean);
  const digits = text.replace(/\D/g, "");
  const isNumber = digits.length >= 3 && !/\p{L}/u.test(text);
  const tail = digits.replace(/^8(?=\d)/, "7");
  return (p: { name: string; phoneDigits: string; iin?: string }) =>
    isNumber
      ? p.phoneDigits.includes(digits) || p.phoneDigits.includes(tail) || !!p.iin?.includes(digits)
      : words.every((w) => plain(p.name).includes(w));
}
