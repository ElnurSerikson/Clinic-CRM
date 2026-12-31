import { expect, test } from "vitest";
import { dateText, maskDate, parseDate } from "../src/lib/format";

/** Печатает по одному символу, как в поле. */
const type = (keys: string, from = "") => [...keys].reduce((t, k) => maskDate(t + k, t, true), from);

test("дата набирается подряд и с точками", () => {
  expect(type("15051983")).toBe("15.05.1983");
  expect(type("15.05.1983")).toBe("15.05.1983");
  expect(parseDate(type("1.5.1983"))).toBe("1983-05-01");
  expect(maskDate("1983-05-15", "", true)).toBe("15.05.1983");
});

test("стирание не возвращает точку, а после него можно печатать дальше", () => {
  expect(maskDate("15.05", "15.05.", true)).toBe("15.05");
  expect(type("1983", "15.05")).toBe("15.05.1983");
  expect(maskDate("1.05.1983", "15.05.1983", false)).toBe("1.05.1983");
});

test("недописанные и несуществующие даты не принимаются", () => {
  for (const s of ["", "15.05", "15.05.19", "31.02.2026", "15.05.0198"]) expect(parseDate(s)).toBe("");
  expect(parseDate("29.02.2028")).toBe("2028-02-29");
  expect(dateText("")).toBe("");
});
