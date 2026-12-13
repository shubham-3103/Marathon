import Link from "next/link";
import CityPicker from "@/components/CityPicker";
import { allEvents, regions } from "@/lib/data";

export default function Home() {
  const all = regions();
  const total = allEvents().length;

  return (
    <div>
      <section className="rounded-2xl bg-gradient-to-br from-orange-600 to-amber-500 px-6 py-10 text-white sm:px-10">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Find your next race</h1>
        <p className="mt-2 max-w-xl text-orange-50">
          {total} upcoming marathons, half marathons, 10K and 5K runs across India, with every category&apos;s
          registration price.
        </p>
        <div className="mt-6 max-w-md rounded-xl bg-white p-4 text-stone-900 shadow-lg">
          <CityPicker regions={all} />
        </div>
      </section>

      <h2 className="mt-10 mb-4 text-lg font-semibold">All locations</h2>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
        {all.map((r) => (
          <li key={r.slug}>
            <Link
              href={`/city/${r.slug}`}
              className="flex items-baseline justify-between rounded-lg border border-stone-200 bg-white px-4 py-3 shadow-sm transition hover:border-orange-300 hover:shadow"
            >
              <span className="font-medium">{r.name}</span>
              <span className="text-sm text-stone-500">{r.count}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
