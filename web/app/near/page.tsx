import type { Metadata } from "next";
import NearbyRaces from "@/components/NearbyRaces";
import { allEvents, bySoonest, toCard } from "@/lib/data";

export const metadata: Metadata = {
  title: "Races near you",
  description: "Find the nearest marathons, half marathons, 10K and 5K runs to any town in India.",
};

export default function NearPage() {
  return <NearbyRaces races={allEvents().map(toCard).sort(bySoonest)} />;
}
