import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-lg py-20 text-center">
      <p className="font-display text-8xl font-extrabold text-coral-300">404</p>
      <h1 className="mt-4 font-display text-3xl font-bold">This race has left the course</h1>
      <p className="mt-2 text-white/60">The page may have moved, or the race has already finished.</p>
      <div className="mt-8 flex justify-center gap-3">
        <Link href="/races" className="rounded-full bg-linear-to-r from-coral-500 to-fuchsia-500 px-5 py-3 font-semibold">
          Browse races
        </Link>
        <Link href="/" className="glass rounded-full px-5 py-3 font-semibold">
          Home
        </Link>
      </div>
    </div>
  );
}
