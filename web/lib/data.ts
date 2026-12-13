import "server-only";
import raw from "@/data/marathons.json";
import { bucketOf, type BucketId, type RaceCard } from "@/lib/race";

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
  lat?: number | null;
  lon?: number | null;
  url: string;
  /** The race's own website, when one was found and checked; else null. */
  officialUrl?: string | null;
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

export type Region = { name: string; slug: string; count: number; nextDate: string | null };

export function regions(): Region[] {
  const byRegion = new Map<string, Region>();
  for (const e of data.events) {
    const r = byRegion.get(e.region) ?? { name: e.region, slug: regionSlug(e.region), count: 0, nextDate: null };
    r.count += 1;
    if (e.date && (!r.nextDate || e.date < r.nextDate)) r.nextDate = e.date;
    byRegion.set(e.region, r);
  }
  return [...byRegion.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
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

/** Cheapest paid entry; 0 if the only prices are free entries; null if no prices. */
export function lowestPrice(e: MarathonEvent): number | null {
  const prices = e.categories.map(currentPrice).filter((p): p is number => p != null);
  const paid = prices.filter((p) => p > 0);
  if (paid.length) return Math.min(...paid);
  return prices.length ? 0 : null;
}

/** Longest distance first. */
export function sortedCategories(e: MarathonEvent): Category[] {
  return [...e.categories].sort((a, b) => (b.distanceKm ?? -1) - (a.distanceKm ?? -1));
}

export function bySoonest(a: { date: string | null }, b: { date: string | null }): number {
  return (a.date ?? "9999").localeCompare(b.date ?? "9999");
}

export function toCard(e: MarathonEvent): RaceCard {
  const cats = sortedCategories(e);
  return {
    slug: e.slug,
    name: e.name,
    date: e.date,
    region: e.region,
    // "Noida, Noida" -> "Noida"
    place: [...new Set((e.venue || e.city || e.region).split(",").map((s) => s.trim()).filter(Boolean))].join(", "),
    imageUrl: e.imageUrl,
    lat: e.lat ?? null,
    lon: e.lon ?? null,
    fromPrice: lowestPrice(e),
    labels: [...new Set(cats.map((c) => c.label))],
    buckets: [...new Set(cats.map((c) => bucketOf(c.distanceKm)).filter((b): b is BucketId => b != null))],
  };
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
