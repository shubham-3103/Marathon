"use client";

import { useRouter } from "next/navigation";

type Option = { name: string; slug: string; count: number };

export default function CityPicker({ regions }: { regions: Option[] }) {
  const router = useRouter();
  return (
    <label className="block">
      <span className="mb-2 block text-sm font-medium text-stone-700">Choose a city</span>
      <select
        defaultValue=""
        onChange={(e) => e.target.value && router.push(`/city/${e.target.value}`)}
        className="w-full rounded-lg border border-stone-300 bg-white px-4 py-3 text-base shadow-sm focus:border-orange-500 focus:outline-none focus:ring-2 focus:ring-orange-200"
      >
        <option value="" disabled>
          Select a location…
        </option>
        {[...regions]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((r) => (
            <option key={r.slug} value={r.slug}>
              {r.name} ({r.count})
            </option>
          ))}
      </select>
    </label>
  );
}
