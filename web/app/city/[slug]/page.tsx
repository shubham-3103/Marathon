import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EventList, { type EventCard } from "@/components/EventList";
import { eventsInRegion, lowestPrice, regionBySlug, regions } from "@/lib/data";
import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton";

export function generateStaticParams() {
  return regions().map((r) => ({ slug: r.slug }));
}

export async function generateMetadata({ params }: PageProps<"/city/[slug]">): Promise<Metadata> {
  const region = regionBySlug((await params).slug);
  return { title: region ? `Marathons in ${region.name}` : "City not found" };
}

export default function CityPage({ params }: PageProps<"/city/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <CityEvents params={params} />
    </Suspense>
  );
}

async function CityEvents({ params }: { params: Promise<{ slug: string }> }) {
  const region = regionBySlug((await params).slug);
  if (!region) notFound();

  const cards: EventCard[] = eventsInRegion(region.name).map((e) => ({
    slug: e.slug,
    name: e.name,
    date: e.date,
    venue: e.venue,
    city: e.city,
    imageUrl: e.imageUrl,
    fromPrice: lowestPrice(e),
    labels: [...new Set(e.categories.map((c) => c.label))],
  }));

  return (
    <div>
      <Link href="/" className="text-sm text-stone-500 hover:text-orange-700">
        ← All locations
      </Link>
      <h1 className="mt-2 text-3xl font-bold tracking-tight">Marathons in {region.name}</h1>
      <p className="mt-1 mb-6 text-stone-600">
        {cards.length} upcoming {cards.length === 1 ? "race" : "races"}, soonest first.
      </p>
      <EventList events={cards} />
    </div>
  );
}
