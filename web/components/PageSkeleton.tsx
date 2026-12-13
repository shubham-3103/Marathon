export default function PageSkeleton() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="h-4 w-28 rounded-full bg-white/10" />
      <div className="mt-4 h-48 rounded-[2rem] bg-white/8" />
      <div className="mt-8 h-24 rounded-3xl bg-white/6" />
      <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className="h-80 rounded-3xl bg-white/6" />
        ))}
      </div>
    </div>
  );
}
