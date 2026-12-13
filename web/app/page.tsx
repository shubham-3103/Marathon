import Link from "next/link";
import HeroSearch, { type SearchItem } from "@/components/HeroSearch";
import RaceCardView from "@/components/RaceCard";
import { IconArrow, IconPin, IconTag, IconExternal } from "@/components/icons";
import { allEvents, bySoonest, regions, toCard } from "@/lib/data";
import { formatDate } from "@/lib/format";
import { BUCKETS } from "@/lib/race";

export default function Home() {
  const cities = regions();
  const races = allEvents().map(toCard).sort(bySoonest);

  const cityItems: SearchItem[] = cities.map((c) => ({
    kind: "city",
    label: c.name,
    sub: `${c.count} upcoming ${c.count === 1 ? "race" : "races"}`,
    href: `/city/${c.slug}`,
  }));
  const raceItems: SearchItem[] = races.map((r) => ({
    kind: "race",
    label: r.name,
    sub: `${formatDate(r.date)} · ${r.region}`,
    href: `/event/${r.slug}`,
  }));
  const bucketCounts = new Map(BUCKETS.map((b) => [b.id, races.filter((r) => r.buckets.includes(b.id)).length]));

  return (
    <div className="space-y-20">
      {/* Hero */}
      <section className="rise relative overflow-visible rounded-[2rem] bg-linear-to-br from-[#1a1c4a] via-[#16163a] to-[#0d1530] px-6 py-12 shadow-2xl shadow-black/40 ring-1 ring-white/10 sm:px-12 sm:py-20">
        <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden rounded-[2rem]">
          <div className="absolute -top-24 -right-16 size-96 rounded-full bg-violet-500/20 blur-3xl" />
          <div className="absolute -bottom-32 -left-20 size-96 rounded-full bg-cyan-400/15 blur-3xl" />
          <div className="absolute top-1/2 right-[-8rem] size-[34rem] -translate-y-1/2 rounded-full border border-white/10" />
          <div className="absolute top-1/2 right-[-4rem] size-[26rem] -translate-y-1/2 rounded-full border border-white/10" />
          <div className="absolute top-1/2 right-0 size-[18rem] -translate-y-1/2 rounded-full border border-white/10" />
        </div>
        <div className="relative">
          <p className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold ring-1 ring-white/20 backdrop-blur">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-coral-300 opacity-75 motion-reduce:hidden" />
              <span className="relative inline-flex size-2 rounded-full bg-coral-300" />
            </span>
            {races.length} upcoming races · updated daily
          </p>
          <h1 className="mt-5 font-display text-5xl leading-[0.95] font-extrabold tracking-tight text-balance sm:text-7xl">
            Run somewhere <span className="text-coral-300">new.</span>
          </h1>
          <p className="mt-5 max-w-xl text-lg text-white/85">
            Every marathon, half marathon, 10K and 5K across India, with the price of every category side by side.
          </p>
          <div className="mt-8">
            <HeroSearch items={[...cityItems, ...raceItems]} popular={cityItems.slice(0, 8)} />
          </div>
        </div>
      </section>

      {/* Stats */}
      <section className="rise grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="At a glance">
        {[
          [races.length, "upcoming races"],
          [cities.length, "cities & towns"],
          [races.reduce((n, r) => n + r.labels.length, 0), "race categories"],
          ["Daily", "price refresh"],
        ].map(([value, label]) => (
          <div key={label} className="glass rounded-2xl px-5 py-4">
            <div className="font-display text-3xl font-extrabold">{value}</div>
            <div className="text-sm text-white/60">{label}</div>
          </div>
        ))}
      </section>

      {/* Happening soon */}
      <section>
        <SectionHead title="Happening soon" sub="The next races on the calendar, anywhere in India." href="/races" link="See all races" />
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {races.slice(0, 6).map((r) => (
            <li key={r.slug}>
              <RaceCardView race={r} />
            </li>
          ))}
        </ul>
      </section>

      {/* By distance */}
      <section>
        <SectionHead title="Pick your distance" sub="From a first 5K to a full marathon and beyond." />
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {BUCKETS.map((b) => (
            <li key={b.id}>
              <Link
                href={`/races?d=${b.id}`}
                className="group glass flex h-full flex-col rounded-2xl p-4 transition hover:-translate-y-0.5 hover:border-white/25"
              >
                <span className={`bg-linear-to-br ${b.tone} bg-clip-text font-display text-3xl font-extrabold text-transparent`}>
                  {b.id === "half" ? "21K" : b.id === "full" ? "42K" : b.label}
                </span>
                <span className="mt-1 text-sm font-semibold">{b.id === "half" || b.id === "full" ? b.label : b.hint}</span>
                <span className="mt-3 text-xs text-white/55">{bucketCounts.get(b.id)} races →</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Cities */}
      <section id="cities" className="scroll-mt-24">
        <SectionHead title="Browse by city" sub={`${cities.length} places with upcoming races.`} />
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {cities.map((c, i) => (
            <li key={c.slug}>
              <Link
                href={`/city/${c.slug}`}
                className={`group flex h-full items-center justify-between gap-3 rounded-2xl p-4 transition hover:-translate-y-0.5 ${
                  i < 4
                    ? "bg-linear-to-br from-indigo-400/15 to-cyan-400/10 ring-1 ring-white/12 hover:ring-white/30"
                    : "glass hover:border-white/25"
                }`}
              >
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 font-semibold">
                    <IconPin className="size-4 shrink-0 text-coral-400" />
                    <span className="truncate">{c.name}</span>
                  </span>
                  {c.nextDate && <span className="mt-0.5 block text-xs text-white/55">Next: {formatDate(c.nextDate)}</span>}
                </span>
                <span className="grid size-9 shrink-0 place-items-center rounded-full bg-white/10 text-sm font-bold group-hover:bg-coral-500">
                  {c.count}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* How it works */}
      <section>
        <SectionHead title="How it works" />
        <ol className="grid gap-4 sm:grid-cols-3">
          {[
            [IconPin, "Pick a city", "Search or tap your city to see every upcoming race there, soonest first."],
            [IconTag, "Compare prices", "Open a race to see every category, from fun runs to the full 42K, with current offers."],
            [IconExternal, "Register officially", "Book on the organiser's official page. We never take payments."],
          ].map(([Icon, title, text], i) => {
            const I = Icon as typeof IconPin;
            return (
              <li key={i} className="glass relative overflow-hidden rounded-3xl p-6">
                <span className="absolute -top-4 -right-2 font-display text-8xl font-extrabold text-white/5">{i + 1}</span>
                <span className="grid size-11 place-items-center rounded-2xl bg-linear-to-br from-coral-400 to-fuchsia-500">
                  <I className="size-5" />
                </span>
                <h3 className="mt-4 font-display text-xl font-bold">{title as string}</h3>
                <p className="mt-1 text-sm text-white/65">{text as string}</p>
              </li>
            );
          })}
        </ol>
      </section>
    </div>
  );
}

function SectionHead({ title, sub, href, link }: { title: string; sub?: string; href?: string; link?: string }) {
  return (
    <div className="mb-6 flex items-end justify-between gap-4">
      <div>
        <h2 className="font-display text-3xl font-extrabold tracking-tight sm:text-4xl">{title}</h2>
        {sub && <p className="mt-1 text-white/60">{sub}</p>}
      </div>
      {href && (
        <Link href={href} className="flex shrink-0 items-center gap-1 text-sm font-semibold text-coral-300 hover:text-coral-200">
          {link}
          <IconArrow className="size-4" />
        </Link>
      )}
    </div>
  );
}
