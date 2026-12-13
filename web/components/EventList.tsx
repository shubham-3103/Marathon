"use client";

import Link from "next/link";
import { useState } from "react";
import { formatDate, formatPrice } from "@/lib/format";

export type EventCard = {
  slug: string;
  name: string;
  date: string | null;
  venue: string | null;
  city: string | null;
  imageUrl: string | null;
  fromPrice: number | null;
  labels: string[];
};

const FILTERS = ["All", "5K", "10K", "21K", "42K"] as const;

export default function EventList({ events }: { events: EventCard[] }) {
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const shown = filter === "All" ? events : events.filter((e) => e.labels.includes(filter));

  return (
    <div>
      <div className="mb-5 flex flex-wrap gap-2" role="group" aria-label="Filter by distance">
        {FILTERS.map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            aria-pressed={filter === f}
            className={`rounded-full border px-4 py-1.5 text-sm font-medium transition ${
              filter === f
                ? "border-orange-600 bg-orange-600 text-white"
                : "border-stone-300 bg-white text-stone-700 hover:border-stone-400"
            }`}
          >
            {f === "21K" ? "21K · Half" : f === "42K" ? "42K · Full" : f}
          </button>
        ))}
      </div>

      {shown.length === 0 ? (
        <p className="rounded-lg border border-dashed border-stone-300 bg-white p-8 text-center text-stone-500">
          No upcoming {filter} races here right now.
        </p>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2">
          {shown.map((e) => (
            <li key={e.slug}>
              <Link
                href={`/event/${e.slug}`}
                className="group flex h-full flex-col overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm transition hover:border-orange-300 hover:shadow-md"
              >
                <div className="aspect-[3/1] bg-stone-100">
                  {e.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={e.imageUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
                  )}
                </div>
                <div className="flex flex-1 flex-col p-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-orange-700">{formatDate(e.date)}</p>
                  <h2 className="mt-1 font-semibold leading-snug group-hover:text-orange-700">{e.name}</h2>
                  <p className="mt-1 text-sm text-stone-500">{e.venue ?? e.city}</p>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {e.labels.map((l) => (
                      <span key={l} className="rounded bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-700">
                        {l}
                      </span>
                    ))}
                  </div>
                  <p className="mt-auto pt-4 text-sm text-stone-600">
                    {e.fromPrice != null ? (
                      <>
                        From <span className="font-semibold text-stone-900">{formatPrice(e.fromPrice)}</span>
                      </>
                    ) : (
                      "See pricing"
                    )}
                    <span className="float-right font-medium text-orange-700">View prices →</span>
                  </p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
