// Shared by server and client components (no server-only imports here).

export type BucketId = "5k" | "10k" | "half" | "full" | "ultra" | "fun";

export const BUCKETS: { id: BucketId; label: string; chip: string; hint: string; tone: string }[] = [
  { id: "5k", label: "5K", chip: "5K", hint: "Perfect first race", tone: "from-emerald-300 to-teal-400" },
  { id: "10k", label: "10K", chip: "10K", hint: "Step it up", tone: "from-amber-200 to-orange-400" },
  { id: "half", label: "Half marathon", chip: "Half · 21K", hint: "21.1 km", tone: "from-coral-300 to-pink-500" },
  { id: "full", label: "Full marathon", chip: "Full · 42K", hint: "42.2 km", tone: "from-fuchsia-300 to-violet-500" },
  { id: "ultra", label: "Ultra", chip: "Ultra", hint: "Beyond 42 km", tone: "from-rose-400 to-red-500" },
  { id: "fun", label: "Fun run", chip: "Fun run", hint: "Under 5 km", tone: "from-sky-300 to-cyan-400" },
];

const NEUTRAL_TONE = "from-slate-200 to-slate-400";

export function bucketOf(km: number | null): BucketId | null {
  if (km == null) return null;
  if (km < 4.9) return "fun";
  if (km <= 7) return "5k";
  if (km >= 9 && km < 16) return "10k";
  if (km >= 20 && km < 22.6) return "half";
  if (km >= 42 && km < 43.6) return "full";
  if (km >= 45) return "ultra";
  return null;
}

export function toneFor(km: number | null): string {
  const b = bucketOf(km);
  return BUCKETS.find((x) => x.id === b)?.tone ?? NEUTRAL_TONE;
}

export type RaceCard = {
  slug: string;
  name: string;
  date: string | null;
  region: string;
  place: string;
  imageUrl: string | null;
  lat: number | null;
  lon: number | null;
  fromPrice: number | null;
  labels: string[];
  buckets: BucketId[];
};
