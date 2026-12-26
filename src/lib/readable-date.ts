/** "2027-01-22" → "22.01.2027"; anything else is shown as it came. */
export function readableDate(value: string | null | undefined, empty = "Дата не выбрана"): string {
  const text = value?.trim();
  if (!text) return empty;
  const match = /^(\d{4})-(\d{2})-(\d{2})/u.exec(text);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : text;
}
