import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { allEvents, currentPrice, eventBySlug, plainText, regionSlug } from "@/lib/data";
import { formatDate, formatDateTime, formatPrice } from "@/lib/format";
import { Suspense } from "react";
import PageSkeleton from "@/components/PageSkeleton";

export function generateStaticParams() {
  return allEvents().map((e) => ({ slug: e.slug }));
}

export async function generateMetadata({ params }: PageProps<"/event/[slug]">): Promise<Metadata> {
  const event = eventBySlug((await params).slug);
  return { title: event ? `${event.name} – prices` : "Event not found" };
}

const SOURCE_NAMES: Record<string, string> = { indiarunning: "IndiaRunning" };

export default function EventPage({ params }: PageProps<"/event/[slug]">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <EventDetails params={params} />
    </Suspense>
  );
}

async function EventDetails({ params }: { params: Promise<{ slug: string }> }) {
  const event = eventBySlug((await params).slug);
  if (!event) notFound();

  const about = plainText(event.descriptionHtml);
  const hasDiscount = event.categories.some((c) => c.discountedPrice != null);

  return (
    <article>
      <Link href={`/city/${regionSlug(event.region)}`} className="text-sm text-stone-500 hover:text-orange-700">
        ← Marathons in {event.region}
      </Link>

      {event.imageUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={event.imageUrl} alt="" className="mt-4 aspect-[3/1] w-full rounded-xl object-cover" />
      )}

      <p className="mt-6 text-sm font-semibold uppercase tracking-wide text-orange-700">
        {formatDate(event.date, true)}
      </p>
      <h1 className="mt-1 text-3xl font-bold tracking-tight">{event.name}</h1>
      <p className="mt-1 text-stone-600">
        {[event.venue, event.state].filter(Boolean).join(", ")}
      </p>

      <section className="mt-8">
        <h2 className="mb-3 text-lg font-semibold">Categories &amp; pricing</h2>
        {event.categories.length === 0 ? (
          <p className="rounded-lg border border-dashed border-stone-300 bg-white p-6 text-stone-500">
            Pricing hasn&apos;t been published yet. Check the official page below.
          </p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-stone-100 text-xs uppercase tracking-wide text-stone-600">
                <tr>
                  <th className="px-4 py-3">Distance</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3 text-right">Price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {event.categories.map((c, i) => (
                  <tr key={i}>
                    <td className="px-4 py-3">
                      <span className="inline-block min-w-12 rounded bg-orange-50 px-2 py-1 text-center font-semibold text-orange-800">
                        {c.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-stone-700">{c.title}</td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      {c.discountedPrice != null && c.price != null && (
                        <span className="mr-2 text-stone-400 line-through">{formatPrice(c.price)}</span>
                      )}
                      <span className="font-semibold">{formatPrice(currentPrice(c))}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-stone-500">
          {hasDiscount && "Struck-out prices are regular prices; the bold price is the current offer. "}
          Prices exclude any platform or payment fees. Last checked {formatDateTime(event.lastCheckedAt)} IST
          {event.extractedBy === "ai" && " (read automatically from the event description)"}.
        </p>
      </section>

      <a
        href={event.url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-6 inline-block rounded-lg bg-orange-600 px-5 py-3 font-semibold text-white shadow hover:bg-orange-700"
      >
        Register on {SOURCE_NAMES[event.source] ?? "the official site"} ↗
      </a>

      {about && (
        <section className="mt-10">
          <h2 className="mb-2 text-lg font-semibold">About this race</h2>
          <p className="whitespace-pre-line text-sm leading-relaxed text-stone-700">{about}</p>
        </section>
      )}
    </article>
  );
}
