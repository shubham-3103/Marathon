import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { DaysAway, ShareButton } from "@/components/EventActions";
import PageSkeleton from "@/components/PageSkeleton";
import RaceCardView from "@/components/RaceCard";
import { IconArrowLeft, IconCalendar, IconExternal, IconNavigate, IconPin, IconTag } from "@/components/icons";
import {
  allEvents,
  bySoonest,
  currentPrice,
  eventBySlug,
  eventsInRegion,
  lowestPrice,
  plainText,
  regionSlug,
  sortedCategories,
  toCard,
  type MarathonEvent,
} from "@/lib/data";
import { formatDate, formatDateTime, formatPrice } from "@/lib/format";
import { toneFor } from "@/lib/race";

export function generateStaticParams() {
  return allEvents().map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: PageProps<"/event/[slug]">): Promise<Metadata> {
  const event = eventBySlug((await params).slug);
  if (!event) return { title: "Race not found" };
  return {
    title: `${event.name}: dates & prices`,
    description: `${event.name} on ${formatDate(event.date, true)} in ${event.region}. Prices for every category.`,
    openGraph: event.imageUrl ? { images: [event.imageUrl] } : undefined,
  };
}

const SOURCE_NAMES: Record<string, string> = { indiarunning: "IndiaRunning" };

export default function EventPage({ params }: PageProps<"/event/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EventDetails params={params} />
    </Suspense>
  );
}

function calendarUrl(e: MarathonEvent): string | null {
  if (!e.date) return null;
  const day = e.date.slice(0, 10).replaceAll("-", "");
  const next = new Date(Date.parse(e.date.slice(0, 10)) + 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
  const p = new URLSearchParams({
    action: "TEMPLATE",
    text: e.name,
    dates: `${day}/${next}`,
    details: `Registration: ${e.url}`,
    location: [e.venue, e.city, e.state].filter(Boolean).join(", "),
  });
  return `https://calendar.google.com/calendar/render?${p}`;
}

function mapsUrl(e: MarathonEvent): string {
  const q = [e.venue, e.city, e.state].filter(Boolean).join(", ") || e.region;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
}

async function EventDetails({ params }: { params: Promise<{ slug: string }> }) {
  const event = eventBySlug((await params).slug);
  if (!event) notFound();

  const cats = sortedCategories(event);
  const from = lowestPrice(event);
  const about = plainText(event.descriptionHtml, 1600);
  // "Venue, City, State" without repeating a name the venue already contains.
  const place = [event.venue, event.city, event.state]
    .filter((x): x is string => !!x)
    .reduce<string[]>((acc, x) => (acc.join(", ").toLowerCase().includes(x.toLowerCase()) ? acc : [...acc, x]), [])
    .join(", ");
  const source = SOURCE_NAMES[event.source] ?? "the official site";
  const cal = calendarUrl(event);
  const more = eventsInRegion(event.region)
    .filter((e) => e.slug !== event.slug)
    .map(toCard)
    .sort(bySoonest)
    .slice(0, 3);

  const fromText = from == null ? "See prices" : from === 0 ? "Free entry" : `From ${formatPrice(from)}`;
  // Open the race's own website when we found and verified one; otherwise its listing page.
  const registerUrl = event.officialUrl || event.url;
  const actionBtn =
    "flex items-center justify-center gap-2 rounded-2xl bg-white/8 px-4 py-3 text-sm font-semibold ring-1 ring-white/10 transition hover:bg-white/15";

  return (
    <article className="pb-28 lg:pb-0">
      <Link
        href={`/city/${regionSlug(event.region)}`}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-white/60 hover:text-white"
      >
        <IconArrowLeft /> Races in {event.region}
      </Link>

      {/* Hero */}
      <header className="rise mt-4">
        <div className="relative overflow-hidden rounded-[2rem] ring-1 ring-white/10">
          {event.imageUrl ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={event.imageUrl} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-50 blur-2xl" />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={event.imageUrl} alt={`${event.name} poster`} className="relative mx-auto max-h-[26rem] w-full object-contain" />
            </>
          ) : (
            <div className="aspect-[21/9] w-full bg-linear-to-br from-[#1a1c4a] via-[#16163a] to-[#0d1530]" />
          )}
        </div>
        <div className="mt-6 flex flex-wrap items-center gap-2 text-sm font-semibold">
          <span className="flex items-center gap-1.5 text-coral-200">
            <IconCalendar /> {formatDate(event.date, true)}
          </span>
          {event.date && <DaysAway date={event.date} />}
        </div>
        <h1 className="mt-2 max-w-4xl font-display text-4xl leading-tight font-extrabold tracking-tight text-balance sm:text-5xl">
          {event.name}
        </h1>
        {place && (
          <p className="mt-2 flex items-start gap-1.5 text-white/75">
            <IconPin className="mt-1 size-4 shrink-0 text-coral-400" /> {place}
          </p>
        )}
      </header>

      <div className="mt-8 grid gap-10 lg:grid-cols-[1fr_22rem]">
        <div className="space-y-12">
          {/* Prices */}
          <section>
            <h2 className="font-display text-3xl font-extrabold tracking-tight">Categories &amp; prices</h2>
            <p className="mt-1 text-white/60">
              {cats.length} {cats.length === 1 ? "category" : "categories"} · longest first
            </p>
            {cats.length === 0 ? (
              <p className="glass mt-5 rounded-3xl p-8 text-white/70">
                Prices haven&apos;t been published yet. Check the official page for updates.
              </p>
            ) : (
              <ul className="mt-5 grid gap-3 sm:grid-cols-2">
                {cats.map((c, i) => {
                  const now = currentPrice(c);
                  const save = c.discountedPrice != null && c.price != null ? c.price - c.discountedPrice : 0;
                  return (
                    <li key={i} className="glass relative overflow-hidden rounded-3xl p-5 transition hover:border-white/25">
                      <div className="flex items-start justify-between gap-3">
                        <span
                          className={`bg-linear-to-br ${toneFor(c.distanceKm)} bg-clip-text font-display text-4xl leading-none font-extrabold text-transparent`}
                        >
                          {c.label}
                        </span>
                        {save > 0 && (
                          <span className="rounded-full bg-coral-500/15 px-2.5 py-1 text-xs font-bold whitespace-nowrap text-coral-200 ring-1 ring-coral-400/30">
                            Save {formatPrice(save)}
                          </span>
                        )}
                      </div>
                      <p className="mt-2 line-clamp-2 text-sm text-white/70">{c.title}</p>
                      <div className="mt-4 flex items-baseline gap-2">
                        <span className="font-display text-3xl font-extrabold">{formatPrice(now)}</span>
                        {save > 0 && <span className="text-sm text-white/45 line-through">{formatPrice(c.price)}</span>}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="mt-3 flex items-start gap-1.5 text-xs text-white/50">
              <IconTag className="mt-0.5 size-3.5 shrink-0" />
              Crossed-out prices are regular prices; the big price is today&apos;s offer. Platform or payment fees may be
              extra. Checked {formatDateTime(event.lastCheckedAt)} IST
              {event.extractedBy === "ai" && ", read automatically from the event description"}.
            </p>
          </section>

          {about && (
            <section>
              <h2 className="font-display text-2xl font-bold">About this race</h2>
              <div className="glass mt-4 rounded-3xl p-6">
                <p className="text-sm leading-relaxed whitespace-pre-line text-white/75">{about}</p>
              </div>
            </section>
          )}
        </div>

        {/* Action panel */}
        <aside className="lg:sticky lg:top-24 lg:self-start">
          <div className="glass rounded-3xl p-6">
            <p className="text-sm text-white/60">Entry</p>
            <p className="font-display text-4xl font-extrabold">{fromText}</p>
            <a
              href={registerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-5 flex items-center justify-center gap-2 rounded-2xl bg-linear-to-r from-coral-500 to-fuchsia-500 px-5 py-4 text-lg font-bold shadow-lg shadow-coral-500/30 transition hover:brightness-110"
            >
              Register now <IconExternal className="size-5" />
            </a>
            <p className="mt-2 text-center text-xs text-white/50">Opens the official page on {source}</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              {cal && (
                <a href={cal} target="_blank" rel="noopener noreferrer" className={actionBtn}>
                  <IconCalendar /> Calendar
                </a>
              )}
              <a href={mapsUrl(event)} target="_blank" rel="noopener noreferrer" className={actionBtn}>
                <IconNavigate /> Directions
              </a>
              <ShareButton title={event.name} className={`${actionBtn} col-span-2`} />
            </div>
          </div>
        </aside>
      </div>

      {more.length > 0 && (
        <section className="mt-16">
          <div className="mb-6 flex items-end justify-between gap-4">
            <h2 className="font-display text-3xl font-extrabold tracking-tight">More in {event.region}</h2>
            <Link href={`/city/${regionSlug(event.region)}`} className="text-sm font-semibold text-coral-300 hover:text-coral-200">
              See all →
            </Link>
          </div>
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {more.map((r) => (
              <li key={r.slug}>
                <RaceCardView race={r} showRegion={false} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Mobile: register bar always in reach */}
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-ink/85 p-3 backdrop-blur-xl lg:hidden">
        <div className="mx-auto flex max-w-6xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-white/60">{event.name}</p>
            <p className="font-display text-lg font-extrabold">{fromText}</p>
          </div>
          <a
            href={registerUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-2xl bg-linear-to-r from-coral-500 to-fuchsia-500 px-5 py-3 font-bold shadow-lg shadow-coral-500/30"
          >
            Register <IconExternal className="size-4" />
          </a>
        </div>
      </div>
    </article>
  );
}
