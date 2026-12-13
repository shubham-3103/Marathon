"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { distanceKm, findTown, loadTowns, nearHref, searchTowns, type Town } from "@/lib/geo";
import type { RaceCard } from "@/lib/race";
import RaceCardView from "./RaceCard";
import { IconNavigate, IconPin, IconSearch } from "./icons";

const subscribe = (cb: () => void) => {
  window.addEventListener("popstate", cb);
  return () => window.removeEventListener("popstate", cb);
};
const getSearch = () => window.location.search;
const getServerSearch = () => "";

const RADII = [50, 100, 200, 500] as const;
type Origin = { label: string; sub: string; lat: number; lon: number };

export default function NearbyRaces({ races }: { races: RaceCard[] }) {
  const router = useRouter();
  const search = useSyncExternalStore(subscribe, getSearch, getServerSearch);
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const townParam = params.get("town") ?? "";
  const stateParam = params.get("state");

  const [towns, setTowns] = useState<Town[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [here, setHere] = useState<Origin | null>(null);
  const [locating, setLocating] = useState<"idle" | "busy" | "denied">("idle");
  const [radius, setRadius] = useState<number | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => {
    let live = true;
    loadTowns().then(
      (t) => live && setTowns(t),
      () => live && setLoadError(true),
    );
    return () => {
      live = false;
    };
  }, []);

  const town = useMemo(
    () => (towns && townParam ? findTown(towns, townParam, stateParam) : null),
    [towns, townParam, stateParam],
  );
  const origin = useMemo<Origin | null>(
    () => here ?? (town ? { label: town.name, sub: town.state, lat: town.lat, lon: town.lon } : null),
    [here, town],
  );

  const ranked = useMemo(() => {
    if (!origin) return [];
    return races
      .filter((r): r is RaceCard & { lat: number; lon: number } => r.lat != null && r.lon != null)
      .map((r) => ({ race: r, km: distanceKm(origin, r) }))
      .sort((a, b) => a.km - b.km || (a.race.date ?? "").localeCompare(b.race.date ?? ""));
  }, [races, origin]);

  const counts = Object.fromEntries(RADII.map((r) => [r, ranked.filter((x) => x.km <= r).length]));
  // Default: the smallest radius that has a few races; otherwise everything, nearest first.
  const autoRadius = RADII.find((r) => counts[r] >= 3) ?? null;
  const activeRadius = radius === null ? autoRadius : radius === 0 ? null : radius;
  const shown = activeRadius == null ? ranked.slice(0, 30) : ranked.filter((x) => x.km <= activeRadius);
  const inTown = ranked.filter((x) => x.km <= 15).length;

  const suggestions = towns && q.trim().length >= 2 ? searchTowns(towns, q, 6) : [];

  function useMyLocation() {
    if (!navigator.geolocation) return setLocating("denied");
    setLocating("busy");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Stays in this tab only: never sent anywhere or put in the address bar.
        setHere({ label: "your location", sub: "", lat: pos.coords.latitude, lon: pos.coords.longitude });
        setRadius(null);
        setLocating("idle");
      },
      () => setLocating("denied"),
      { maximumAge: 600_000, timeout: 15_000 },
    );
  }

  function pickTown(t: Town) {
    setHere(null);
    setRadius(null);
    setQ("");
    router.push(nearHref(t));
  }

  const picker = (
    <div className="glass rounded-3xl p-4 sm:p-5">
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <IconSearch className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-white/50" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && suggestions[0]) pickTown(suggestions[0]);
            }}
            placeholder="Type any town, e.g. Ajmer, Jaitaran, Nashik…"
            aria-label="Type a town"
            className="w-full rounded-2xl border border-white/10 bg-white/5 py-3 pr-4 pl-12 text-white placeholder:text-white/40 focus:border-cyan-300/60 focus:outline-none"
          />
          {suggestions.length > 0 && (
            <ul className="absolute inset-x-0 top-full z-30 mt-2 rounded-2xl bg-white p-2 text-ink shadow-2xl">
              {suggestions.map((t) => (
                <li key={`${t.name}-${t.state}`}>
                  <button
                    type="button"
                    onClick={() => pickTown(t)}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-indigo-50"
                  >
                    <IconPin className="size-4 text-indigo-500" />
                    <span className="font-semibold">{t.name}</span>
                    <span className="text-sm text-slate-500">{t.state}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          onClick={useMyLocation}
          disabled={locating === "busy"}
          className="flex items-center justify-center gap-2 rounded-2xl bg-cyan-300 px-5 py-3 font-semibold text-ink transition hover:bg-cyan-200 disabled:opacity-60"
        >
          <IconNavigate />
          {locating === "busy" ? "Finding you…" : "Use my location"}
        </button>
      </div>
      {locating === "denied" && (
        <p className="mt-2 text-sm text-coral-300">
          Couldn&apos;t get your location. Allow location access in your browser, or type your town instead.
        </p>
      )}
    </div>
  );

  return (
    <div>
      <header className="rise mb-6">
        <p className="flex items-center gap-1.5 text-sm font-semibold text-cyan-300">
          <IconNavigate /> Races near you
        </p>
        <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight text-balance sm:text-6xl">
          {origin ? (
            <>
              Races near <span className="text-cyan-300">{origin.label}</span>
            </>
          ) : (
            "Find races near any town"
          )}
        </h1>
        {origin?.sub && <p className="mt-2 text-lg text-white/60">{origin.sub}</p>}
      </header>

      {picker}

      {townParam && towns && !town && !here && (
        <p className="glass mt-6 rounded-3xl p-6 text-white/75">
          We couldn&apos;t find a town called “{townParam}”. Check the spelling, or type it above.
        </p>
      )}
      {loadError && (
        <p className="glass mt-6 rounded-3xl p-6 text-white/75">The town list didn&apos;t load. Please refresh the page.</p>
      )}

      {origin && (
        <>
          <p className="mt-8 text-white/75">
            {inTown > 0 ? (
              <>
                <span className="font-semibold text-white">{inTown}</span> {inTown === 1 ? "race" : "races"} in or right
                around {origin.label}.
              </>
            ) : (
              <>
                No races in {origin.label} itself right now. Here are the{" "}
                <span className="font-semibold text-white">nearest ones</span>.
              </>
            )}
          </p>

          <div className="scrollbar-none mt-4 -mx-1 flex gap-2 overflow-x-auto px-1" role="group" aria-label="Distance">
            {[...RADII.map((r) => ({ id: r, label: `Within ${r} km`, n: counts[r] })), { id: 0, label: "Nearest 30", n: Math.min(30, ranked.length) }].map(
              (c) => {
                const on = c.id === 0 ? activeRadius == null : activeRadius === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setRadius(c.id)}
                    aria-pressed={on}
                    disabled={c.n === 0 && !on}
                    className={`flex shrink-0 items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition disabled:opacity-35 ${
                      on ? "bg-cyan-300 text-ink" : "bg-white/5 text-white/80 ring-1 ring-white/10 hover:bg-white/10"
                    }`}
                  >
                    {c.label}
                    <span className={on ? "text-ink/60" : "text-white/45"}>{c.n}</span>
                  </button>
                );
              },
            )}
          </div>

          <ul className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {shown.map(({ race, km }) => (
              <li key={race.slug}>
                <RaceCardView race={race} awayKm={km} />
              </li>
            ))}
          </ul>
          <p className="mt-6 text-xs text-white/40">
            Distances are straight-line, as the crow flies. Town locations: GeoNames.
          </p>
        </>
      )}
    </div>
  );
}
