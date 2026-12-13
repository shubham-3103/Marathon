import type { Metadata } from "next";
import RaceBrowser from "@/components/RaceBrowser";
import { allEvents, bySoonest, regions, toCard } from "@/lib/data";

export const metadata: Metadata = {
  title: "All upcoming races in India",
  description: "Every upcoming marathon, half marathon, 10K and 5K in India. Filter by distance and month, sort by price.",
};

export default function RacesPage() {
  const races = allEvents().map(toCard).sort(bySoonest);
  return (
    <div>
      <header className="rise mb-8">
        <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-6xl">
          All races <span className="text-coral-300">in India</span>
        </h1>
        <p className="mt-3 max-w-2xl text-lg text-white/65">
          {races.length} upcoming races across {regions().length} cities. Filter by distance or month, or sort by price.
        </p>
      </header>
      <RaceBrowser races={races} showRegion />
    </div>
  );
}
