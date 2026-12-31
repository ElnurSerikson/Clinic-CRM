import { expect, test } from "vitest";
import { maskTime, readTime } from "../src/lib/format";

const type = (keys: string, from = "") => [...keys].reduce((t, k) => maskTime(t + k, t), from);

test("время набирается подряд, с двоеточием и без первого нуля", () => {
  for (const s of ["0930", "09:30", "930", "9:30"]) expect(type(s)).toBe("09:30");
  expect(type("1530")).toBe("15:30");
  expect(type("1:30")).toBe("1:30");
  expect(readTime("1:30")).toBe(90);
  expect(maskTime("1545", "")).toBe("15:45");
});

test("новое время набирается поверх выделенного старого", () => {
  expect(type("30", maskTime("8", "09:00"))).toBe("08:30");
  expect(type("545", maskTime("1", "15:30"))).toBe("15:45");
});

test("стирание не возвращает двоеточие", () => {
  expect(maskTime("09", "09:")).toBe("09");
  expect(type("45", "09")).toBe("09:45");
});

test("неполное, несуществующее и не кратное пяти время не принимается", () => {
  for (const s of ["", "09", "09:3", "24:00", "12:60", "12:03"]) expect(readTime(s)).toBe(null);
  expect(readTime("23:55")).toBe(1435);
});
