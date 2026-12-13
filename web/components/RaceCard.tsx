import Link from "next/link";
import { dateParts, formatPrice } from "@/lib/format";
import type { RaceCard } from "@/lib/race";
import { IconArrow, IconFlag, IconNavigate, IconPin } from "./icons";

export default function RaceCardView({
  race,
  showRegion = true,
  awayKm,
}: {
  race: RaceCard;
  showRegion?: boolean;
  awayKm?: number;
}) {
  const d = dateParts(race.date);
  return (
    <Link
      href={`/event/${race.slug}`}
      className="group glass relative flex h-full flex-col overflow-hidden rounded-3xl transition duration-300 hover:-translate-y-1 hover:border-white/25 hover:shadow-[0_24px_60px_-24px_rgb(168_85_247/0.7)]"
    >
      <div className="relative aspect-[16/9] overflow-hidden bg-linear-to-br from-[#1a1c4a] to-[#0d1530]">
        {race.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={race.imageUrl}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
          />
        ) : (
          <IconFlag className="absolute inset-0 m-auto size-12 text-white/40" />
        )}
        <div className="absolute inset-0 bg-linear-to-t from-ink/90 via-ink/10 to-transparent" />
        {d && (
          <div className="absolute top-3 left-3 rounded-2xl bg-ink/70 px-3 py-1.5 text-center ring-1 ring-white/15 backdrop-blur-md">
            <div className="text-[10px] font-semibold tracking-widest text-white/60 uppercase">{d.weekday}</div>
            <div className="font-display text-2xl leading-none font-extrabold">{d.day}</div>
            <div className="text-xs font-semibold text-coral-300 uppercase">{d.month}</div>
          </div>
        )}
        {awayKm != null && (
          <div className="absolute bottom-3 left-3 flex items-center gap-1 rounded-full bg-cyan-300 px-2.5 py-1 text-xs font-bold text-ink shadow-lg">
            <IconNavigate className="size-3.5" />
            {awayKm < 1 ? "Right here" : `${Math.round(awayKm)} km away`}
          </div>
        )}
        {race.fromPrice != null && (
          <div className="absolute top-3 right-3 rounded-full bg-coral-500 px-3 py-1 text-sm font-bold text-white shadow-lg shadow-coral-600/40">
            {race.fromPrice === 0 ? "Free" : `from ${formatPrice(race.fromPrice)}`}
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 p-5">
        <h3 className="font-display text-lg leading-snug font-bold text-balance group-hover:text-coral-200">
          {race.name}
        </h3>
        <p className="-mt-1 flex items-start gap-1.5 text-sm text-white/60">
          <IconPin className="mt-0.5 size-4 shrink-0 text-coral-400" />
          <span className="line-clamp-1">
            {race.place}
            {showRegion && !race.place.toLowerCase().includes(race.region.toLowerCase()) && ` · ${race.region}`}
          </span>
        </p>
        <div className="flex flex-wrap gap-1.5">
          {race.labels.slice(0, 5).map((l) => (
            <span key={l} className="rounded-full bg-white/8 px-2.5 py-0.5 text-xs font-semibold text-white/85 ring-1 ring-white/10">
              {l}
            </span>
          ))}
          {race.labels.length > 5 && <span className="px-1 text-xs text-white/50">+{race.labels.length - 5}</span>}
        </div>
        <span className="mt-auto flex items-center gap-1 pt-1 text-sm font-semibold text-coral-300">
          Compare prices
          <IconArrow className="size-4 transition group-hover:translate-x-1" />
        </span>
      </div>
    </Link>
  );
}
