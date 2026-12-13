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

type Sort = "soon" | "cheap";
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
      const hay = norm(`${r.name} ${r.place} ${r.region} ${r.labels.join(" ")}`);
      return words.every((w) => hay.includes(w));
    });
  }, [races, query, month]);

  const shown = useMemo(() => {
    const list = bucket === "all" ? base : base.filter((r) => r.buckets.includes(bucket));
    if (sort === "cheap") {
      return [...list].sort((a, b) => (a.fromPrice ?? Infinity) - (b.fromPrice ?? Infinity));
    }
    return list;
  }, [base, bucket, sort]);

  const active = bucket !== "all" || query.trim() !== "" || month !== "all";
  const clearAll = () => {
    setBucketPick("all");
    setQueryPick("");
    setMonth("all");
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
        <div className="flex flex-col gap-2 sm:flex-row">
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
          <div className="flex gap-2">
            <label className="min-w-0 flex-1 sm:flex-none">
              <span className="sr-only">Month</span>
              <select
                value={month}
                onChange={(e) => setMonth(e.target.value)}
                className="w-full rounded-2xl border border-white/10 bg-white/5 px-3 py-3 text-sm text-white sm:px-4 sm:text-base focus:border-coral-400/60 focus:outline-none [&>option]:bg-ink-2"
              >
                <option value="all">Any month</option>
                {months.map(([key, n]) => (
                  <option key={key} value={key}>
                    {monthLabel(key)} ({n})
                  </option>
                ))}
              </select>
            </label>
            <div className="flex shrink-0 rounded-2xl border border-white/10 bg-white/5 p-1" role="group" aria-label="Sort races">
              {(
                [
                  ["soon", "Soonest"],
                  ["cheap", "Cheapest"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSort(id)}
                  aria-pressed={sort === id}
                  className={`rounded-xl px-3 py-2 text-sm font-semibold transition ${
                    sort === id ? "bg-white text-ink" : "text-white/70 hover:text-white"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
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
          {sort === "cheap" ? ", cheapest first" : ", soonest first"}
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
          <p className="mt-1 text-white/60">Try another distance or month, or clear your filters.</p>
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
