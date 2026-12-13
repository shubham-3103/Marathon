"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { monthLabel } from "@/lib/format";
import { BUCKETS, type BucketId, type RaceCard } from "@/lib/race";
import RaceCardView from "./RaceCard";
import Link from "next/link";
import { nearHref } from "@/lib/geo";
import { IconNavigate, IconSearch, IconX } from "./icons";

// Read ?d= and ?q= from the address bar so links like /races?d=half open pre-filtered.
const subscribe = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  return () => window.removeEventListener("popstate", cb);
};
const getSearch = () => window.location.search;
const getServerSearch = () => "";

type Sort = "soon" | "low" | "high";

// Entry price bands (the cheapest category of each race).
const PRICE_BANDS: { id: string; label: string; test: (p: number) => boolean }[] = [
  { id: "free", label: "Free", test: (p) => p === 0 },
  { id: "u500", label: "Under ₹500", test: (p) => p > 0 && p < 500 },
  { id: "500", label: "₹500 – ₹1,000", test: (p) => p >= 500 && p <= 1000 },
  { id: "1000", label: "₹1,000 – ₹2,000", test: (p) => p > 1000 && p <= 2000 },
  { id: "2000", label: "Above ₹2,000", test: (p) => p > 2000 },
];
const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ");

function setUrlParam(key: string, value: string | null) {
  const p = new URLSearchParams(window.location.search);
  if (value) p.set(key, value);
  else p.delete(key);
  const qs = p.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
}

export default function RaceBrowser({ races, showRegion }: { races: RaceCard[]; showRegion: boolean }) {
  const search = useSyncExternalStore(subscribe, getSearch, getServerSearch);
  const params = useMemo(() => new URLSearchParams(search), [search]);

  const [bucketPick, setBucketPick] = useState<BucketId | "all" | null>(null);
  const [queryPick, setQueryPick] = useState<string | null>(null);
  const [month, setMonth] = useState("all");
  const [sort, setSort] = useState<Sort>("soon");
  const [price, setPrice] = useState("all");

  const urlBucket = params.get("d");
  const bucket: BucketId | "all" =
    bucketPick ?? (BUCKETS.some((b) => b.id === urlBucket) ? (urlBucket as BucketId) : "all");
  const query = queryPick ?? params.get("q") ?? "";

  const months = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of races) if (r.date) m.set(r.date.slice(0, 7), (m.get(r.date.slice(0, 7)) ?? 0) + 1);
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [races]);

  // Races matching the text and month (distance counts are shown against these).
  const base = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean);
    return races.filter((r) => {
      if (month !== "all" && r.date?.slice(0, 7) !== month) return false;
      if (price !== "all") {
        const band = PRICE_BANDS.find((b) => b.id === price);
        if (!band || r.fromPrice == null || !band.test(r.fromPrice)) return false;
      }
      const hay = norm(`${r.name} ${r.place} ${r.region} ${r.labels.join(" ")}`);
      return words.every((w) => hay.includes(w));
    });
  }, [races, query, month, price]);

  const shown = useMemo(() => {
    const list = bucket === "all" ? base : base.filter((r) => r.buckets.includes(bucket));
    // Races without a published price go last either way.
    if (sort === "low") {
      return [...list].sort((a, b) => (a.fromPrice ?? Infinity) - (b.fromPrice ?? Infinity));
    }
    if (sort === "high") {
      return [...list].sort((a, b) => (b.fromPrice ?? -Infinity) - (a.fromPrice ?? -Infinity));
    }
    return list;
  }, [base, bucket, sort]);

  const active = bucket !== "all" || query.trim() !== "" || month !== "all" || price !== "all";
  // Price-band counts against the other filters (text, month), so empty bands can be spotted.
  const priceCounts = useMemo(() => {
    const words = norm(query).split(/\s+/).filter(Boolean);
    const pool = races.filter(
      (r) =>
        (month === "all" || r.date?.slice(0, 7) === month) &&
        words.every((w) => norm(`${r.name} ${r.place} ${r.region} ${r.labels.join(" ")}`).includes(w)),
    );
    return Object.fromEntries(
      PRICE_BANDS.map((b) => [b.id, pool.filter((r) => r.fromPrice != null && b.test(r.fromPrice)).length]),
    );
  }, [races, query, month]);
  const clearAll = () => {
    setBucketPick("all");
    setQueryPick("");
    setMonth("all");
    setPrice("all");
    setUrlParam("d", null);
    setUrlParam("q", null);
  };

  const chips: { id: BucketId | "all"; label: string; count: number }[] = [
    { id: "all", label: "All", count: base.length },
    ...BUCKETS.map((b) => ({ id: b.id, label: b.chip, count: base.filter((r) => r.buckets.includes(b.id)).length })),
  ];

  return (
    <div>
      <div className="glass z-20 sm:sticky sm:top-[4.25rem] space-y-3 rounded-3xl bg-ink/70 p-3 sm:p-4">
        <div className="flex flex-col gap-2 lg:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">Search races</span>
            <IconSearch className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-white/50" />
            <input
              value={query}
              onChange={(e) => {
                setQueryPick(e.target.value);
                setUrlParam("q", e.target.value.trim() || null);
              }}
              placeholder="Search by race name or area…"
              className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 pr-10 pl-12 text-white placeholder:text-white/40 focus:border-coral-400/60 focus:bg-white/10 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQueryPick("");
                  setUrlParam("q", null);
                }}
                aria-label="Clear search"
                className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <IconX />
              </button>
            )}
          </label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex">
            <label className="min-w-0">
              <span className="sr-only">Month</span>
              <select value={month} onChange={(e) => setMonth(e.target.value)} className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-white focus:border-coral-400/60 focus:outline-none sm:px-4 [&>option]:bg-ink-2">
                <option value="all">Any month</option>
                {months.map(([key, n]) => (
                  <option key={key} value={key}>
                    {monthLabel(key)} ({n})
                  </option>
                ))}
              </select>
            </label>
            <label className="min-w-0">
              <span className="sr-only">Entry price</span>
              <select value={price} onChange={(e) => setPrice(e.target.value)} className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-white focus:border-coral-400/60 focus:outline-none sm:px-4 [&>option]:bg-ink-2">
                <option value="all">Any price</option>
                {PRICE_BANDS.map((b) => (
                  <option key={b.id} value={b.id} disabled={priceCounts[b.id] === 0 && price !== b.id}>
                    {b.label} ({priceCounts[b.id]})
                  </option>
                ))}
              </select>
            </label>
            <label className="col-span-2 min-w-0 sm:col-span-1">
              <span className="sr-only">Sort races</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-white focus:border-coral-400/60 focus:outline-none sm:px-4 [&>option]:bg-ink-2">
                <option value="soon">Sort: Soonest first</option>
                <option value="low">Price: Low to High</option>
                <option value="high">Price: High to Low</option>
              </select>
            </label>
          </div>
        </div>

        <div className="scrollbar-none -mx-1 flex gap-2 overflow-x-auto px-1" role="group" aria-label="Filter by distance">
          {chips.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setBucketPick(c.id);
                setUrlParam("d", c.id === "all" ? null : c.id);
              }}
              aria-pressed={bucket === c.id}
              disabled={c.count === 0 && bucket !== c.id}
              className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition disabled:opacity-35 ${
                bucket === c.id
                  ? "bg-linear-to-r from-coral-500 to-fuchsia-500 text-white shadow-lg shadow-coral-500/25"
                  : "bg-white/5 text-white/80 ring-1 ring-white/10 hover:bg-white/10"
              }`}
            >
              {c.label}
              <span className={`text-xs ${bucket === c.id ? "text-white/85" : "text-white/45"}`}>{c.count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 mb-4 flex items-center justify-between gap-3" aria-live="polite">
        <p className="text-sm text-white/60">
          Showing <span className="font-semibold text-white">{shown.length}</span> {shown.length === 1 ? "race" : "races"}
          {sort === "low" ? ", price low to high" : sort === "high" ? ", price high to low" : ", soonest first"}
        </p>
        {active && (
          <button type="button" onClick={clearAll} className="text-sm font-semibold text-coral-300 hover:text-coral-200">
            Clear filters
          </button>
        )}
      </div>

      {shown.length === 0 ? (
        <div className="glass rounded-3xl p-10 text-center">
          <p className="font-display text-2xl font-bold">No races match</p>
          <p className="mt-1 text-white/60">Try another distance, month or price, or clear your filters.</p>
          {query.trim().length >= 2 && (
            <Link
              href={nearHref({ name: query.trim() })}
              className="mt-5 mr-2 inline-flex items-center gap-2 rounded-full bg-cyan-300 px-5 py-2.5 font-semibold text-ink hover:bg-cyan-200"
            >
              <IconNavigate /> See races near “{query.trim()}”
            </Link>
          )}
          <button
            type="button"
            onClick={clearAll}
            className="mt-5 rounded-full bg-white px-5 py-2.5 font-semibold text-ink hover:bg-coral-200"
          >
            Show all races
          </button>
        </div>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((r) => (
            <li key={r.slug}>
              <RaceCardView race={r} showRegion={showRegion} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
