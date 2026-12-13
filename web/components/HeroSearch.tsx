"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { loadTowns, nearHref, searchTowns, type Town } from "@/lib/geo";
import { IconArrow, IconFlag, IconNavigate, IconPin, IconSearch } from "./icons";

export type SearchItem = { kind: "city" | "race" | "town"; label: string; sub: string; href: string };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ");

export default function HeroSearch({ items, popular }: { items: SearchItem[]; popular: SearchItem[] }) {
  const router = useRouter();
  const listId = useId();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [towns, setTowns] = useState<Town[] | null>(null);

  const results = useMemo(() => {
    const words = norm(q).split(/\s+/).filter(Boolean);
    if (!words.length) return popular;
    const hit = (i: SearchItem) => {
      const hay = norm(`${i.label} ${i.sub}`);
      return words.every((w) => hay.includes(w));
    };
    const cities = items.filter((i) => i.kind === "city" && hit(i)).slice(0, 4);
    const races = items.filter((i) => i.kind === "race" && hit(i)).slice(0, 6);
    // Any Indian town, even with no race of its own: offer the nearest races.
    const cityNames = new Set(items.filter((i) => i.kind === "city").map((i) => norm(i.label).trim()));
    const nearby: SearchItem[] = (towns ? searchTowns(towns, q, 6) : [])
      .filter((t) => !cityNames.has(norm(t.name).trim()))
      .slice(0, cities.length + races.length ? 2 : 5)
      .map((t) => ({ kind: "town", label: `Races near ${t.name}`, sub: t.state, href: nearHref(t) }));
    return [...cities, ...(cities.length || races.length ? [] : nearby), ...races, ...(cities.length || races.length ? nearby : [])];
  }, [q, items, popular, towns]);

  function go(item?: SearchItem) {
    setOpen(false);
    if (item) router.push(item.href);
    else if (q.trim()) router.push(`/races?q=${encodeURIComponent(q.trim())}`);
  }

  return (
    <div className="relative w-full max-w-2xl">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go(results[active] ?? (q.trim() ? results[0] : undefined));
        }}
        className="flex items-center gap-2 rounded-2xl bg-white p-2 pl-4 shadow-2xl shadow-indigo-950/50 ring-1 ring-white/20"
      >
        <IconSearch className="size-5 shrink-0 text-indigo-500" />
        <input
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            if (!towns && e.target.value.trim().length >= 2) loadTowns().then(setTowns, () => {});
            setActive(-1);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => Math.min(a + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, -1));
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder="Search a city or race, e.g. Delhi, Jaipur, Tata…"
          aria-label="Search a city or race"
          role="combobox"
          aria-expanded={open && results.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          className="min-w-0 flex-1 bg-transparent py-2 text-base text-ink placeholder:text-slate-400 focus:outline-none sm:text-lg"
          autoComplete="off"
        />
        <button
          type="submit"
          className="flex items-center gap-1.5 rounded-xl bg-linear-to-r from-coral-500 to-fuchsia-500 px-4 py-3 font-semibold text-white shadow-lg shadow-coral-500/30 transition hover:brightness-110 sm:px-6"
        >
          <span className="hidden sm:inline">Find races</span>
          <IconArrow className="size-5" />
        </button>
      </form>

      {open && results.length > 0 && (
        <ul
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-2 max-h-96 overflow-auto rounded-2xl bg-white p-2 text-ink shadow-2xl shadow-indigo-950/60"
        >
          {!q.trim() && (
            <li className="px-3 pt-1 pb-2 text-xs font-semibold tracking-wide text-slate-400 uppercase" aria-hidden>
              Popular cities
            </li>
          )}
          {results.map((r, i) => (
            <li
              key={r.href}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(r)}
              onMouseEnter={() => setActive(i)}
              className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 ${
                i === active ? "bg-indigo-50" : ""
              }`}
            >
              <span
                className={`grid size-9 shrink-0 place-items-center rounded-lg ${
                  r.kind === "city"
                    ? "bg-indigo-100 text-indigo-600"
                    : r.kind === "town"
                      ? "bg-cyan-100 text-cyan-700"
                      : "bg-coral-200/60 text-coral-600"
                }`}
              >
                {r.kind === "city" ? <IconPin /> : r.kind === "town" ? <IconNavigate /> : <IconFlag />}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{r.label}</span>
                <span className="block truncate text-sm text-slate-500">{r.sub}</span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
        <span className="text-white/70">Popular:</span>
        {popular.slice(0, 6).map((p) => (
          <Link
            key={p.href}
            href={p.href}
            className="rounded-full bg-white/15 px-3 py-1.5 font-medium text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-white/25"
          >
            {p.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
