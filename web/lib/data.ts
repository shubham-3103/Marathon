import "server-only";
import raw from "@/data/marathons.json";

export type Category = {
  label: string;
  title: string;
  distanceKm: number | null;
  price: number | null;
  discountedPrice: number | null;
  currency: string;
};

export type MarathonEvent = {
  slug: string;
  name: string;
  date: string | null;
  region: string;
  city: string | null;
  state: string | null;
  venue: string | null;
  imageUrl: string | null;
  url: string;
  source: string;
  extractedBy: string;
  descriptionHtml: string | null;
  lastCheckedAt: string;
  categories: Category[];
};

const data = raw as unknown as { generatedAt: string; events: MarathonEvent[] };

export const generatedAt = data.generatedAt;

export function allEvents(): MarathonEvent[] {
  return data.events;
}

export function regionSlug(region: string): string {
  return region.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export type Region = { name: string; slug: string; count: number };

export function regions(): Region[] {
  const counts = new Map<string, number>();
  for (const e of data.events) counts.set(e.region, (counts.get(e.region) ?? 0) + 1);
  return [...counts.entries()]
    .map(([name, count]) => ({ name, slug: regionSlug(name), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function regionBySlug(slug: string): Region | undefined {
  return regions().find((r) => r.slug === slug);
}

export function eventsInRegion(regionName: string): MarathonEvent[] {
  return data.events.filter((e) => e.region === regionName);
}

export function eventBySlug(slug: string): MarathonEvent | undefined {
  return data.events.find((e) => e.slug === slug);
}

/** What a runner actually pays now: the discounted price if there is one. */
export function currentPrice(c: Category): number | null {
  return c.discountedPrice ?? c.price;
}

export function lowestPrice(e: MarathonEvent): number | null {
  const prices = e.categories.map(currentPrice).filter((p): p is number => p != null && p > 0);
  return prices.length ? Math.min(...prices) : null;
}

export function plainText(html: string | null, maxChars = 1200): string {
  if (!html) return "";
  const text = html
    .replace(/<(br|\/p|\/li|\/h\d)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .trim();
  return text.length > maxChars ? text.slice(0, maxChars).replace(/\s+\S*$/, "") + "…" : text;
}
