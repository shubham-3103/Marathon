import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton";
import RaceBrowser from "@/components/RaceBrowser";
import { IconArrowLeft, IconPin } from "@/components/icons";
import { bySoonest, eventsInRegion, regionBySlug, regions, toCard } from "@/lib/data";
import { formatDate, formatPrice } from "@/lib/format";

export function generateStaticParams() {
  return regions().map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({ params }: PageProps<"/city/[slug]">): Promise<Metadata> {
  const region = regionBySlug((await params).slug);
  return {
    title: region ? `Marathons & runs in ${region.name}` : "City not found",
    description: region ? `${region.count} upcoming races in ${region.name} with prices for every category.` : undefined,
  };
}

export default function CityPage({ params }: PageProps<"/city/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CityRaces params={params} />
    </Suspense>
  );
}

async function CityRaces({ params }: { params: Promise<{ slug: string }> }) {
  const region = regionBySlug((await params).slug);
  if (!region) notFound();

  const races = eventsInRegion(region.name).map(toCard).sort(bySoonest);
  const prices = races.map((r) => r.fromPrice).filter((p): p is number => p != null && p > 0);
  const others = regions().filter((r) => r.slug !== region.slug).slice(0, 10);

  return (
    <div>
      <Link href="/#cities" className="inline-flex items-center gap-1.5 text-sm font-medium text-white/60 hover:text-white">
        <IconArrowLeft /> All cities
      </Link>

      <header className="rise relative mt-4 mb-8 overflow-hidden rounded-[2rem] bg-linear-to-br from-indigo-600/80 via-violet-600/70 to-fuchsia-600/60 px-5 py-8 ring-1 ring-white/10 sm:px-10 sm:py-10">
        <div aria-hidden className="absolute -top-20 -right-10 size-72 rounded-full bg-coral-500/40 blur-3xl" />
        <p className="relative flex items-center gap-1.5 text-sm font-semibold text-coral-200">
          <IconPin /> {region.name}
        </p>
        <h1 className="relative mt-2 font-display text-4xl font-extrabold tracking-tight sm:text-6xl">
          Races in {region.name}
        </h1>
        <dl className="relative mt-6 grid grid-cols-3 gap-2 text-sm sm:flex sm:flex-wrap sm:gap-3">
          <Stat label="Upcoming races" value={String(races.length)} />
          {region.nextDate && <Stat label="Next race" value={formatDate(region.nextDate).replace(/^\w+, /, "")} />}
          {prices.length > 0 && <Stat label="Entry from" value={formatPrice(Math.min(...prices))} />}
        </dl>
      </header>

      <RaceBrowser races={races} showRegion={false} />

      {others.length > 0 && (
        <section className="mt-16">
          <h2 className="mb-4 font-display text-2xl font-bold">Other cities</h2>
          <div className="flex flex-wrap gap-2">
            {others.map((r) => (
              <Link
                key={r.slug}
                href={`/city/${r.slug}`}
                className="glass rounded-full px-4 py-2 text-sm font-medium text-white/80 transition hover:border-white/25 hover:text-white"
              >
                {r.name} <span className="text-white/45">{r.count}</span>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-white/12 px-3 py-2.5 ring-1 sm:px-4 ring-white/15 backdrop-blur">
      <dt className="text-[11px] text-white/70 sm:text-xs">{label}</dt>
      <dd className="font-display text-base font-bold sm:text-xl">{value}</dd>
    </div>
  );
}
