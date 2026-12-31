/** Текст для поиска: регистр не важен, «Семёнов» и «Семенов» — одно и то же. */
export const plain = (s: string) => s.trim().toLowerCase().replaceAll("ё", "е");
