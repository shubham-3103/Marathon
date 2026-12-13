const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });

export function formatPrice(value: number | null | undefined): string {
  if (value == null) return "—";
  if (value === 0) return "Free";
  return inr.format(value);
}

export function formatDate(iso: string | null, long = false): string {
  if (!iso) return "Date TBA";
  const d = new Date(`${iso.slice(0, 10)}T00:00:00+05:30`);
  return d.toLocaleDateString("en-IN", {
    weekday: long ? "long" : "short",
    day: "numeric",
    month: long ? "long" : "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** Day, short month and weekday for a date badge, e.g. { day: "27", month: "Dec", weekday: "Sun" }. */
export function dateParts(iso: string | null): { day: string; month: string; weekday: string } | null {
  if (!iso) return null;
  const d = new Date(`${iso.slice(0, 10)}T00:00:00+05:30`);
  const part = (o: Intl.DateTimeFormatOptions) => d.toLocaleDateString("en-IN", { ...o, timeZone: "Asia/Kolkata" });
  return { day: part({ day: "numeric" }), month: part({ month: "short" }), weekday: part({ weekday: "short" }) };
}

/** "2027-01" -> "Jan 2027" */
export function monthLabel(key: string): string {
  return new Date(`${key}-01T00:00:00+05:30`).toLocaleDateString("en-IN", {
    month: "short", year: "numeric", timeZone: "Asia/Kolkata",
  });
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata",
  });
}
