import { useState } from "react";
import { Select } from "./select";

const USUAL = [15, 30, 45, 60, 120];

/** Длительность в минутах. Нестандартное значение, например 20 минут, остаётся в списке, даже если выбрали другое. */
export function DurationSelect({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  const [own, setOwn] = useState<number | null>(null);
  if (value !== own && !USUAL.includes(value)) setOwn(value);
  const list = own === null ? USUAL : [...USUAL, own].sort((a, b) => a - b);
  return (
    <Select value={String(value)} onChange={(e) => onChange(Number(e.target.value))}>
      {list.map((m) => (
        <option key={m} value={String(m)}>
          {String(m)}
        </option>
      ))}
    </Select>
  );
}
