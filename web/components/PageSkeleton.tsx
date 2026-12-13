export default function PageSkeleton() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="h-4 w-32 rounded bg-stone-200" />
      <div className="mt-4 h-8 w-2/3 rounded bg-stone-200" />
      <div className="mt-3 h-4 w-40 rounded bg-stone-200" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-56 rounded-xl bg-stone-200" />
        ))}
      </div>
    </div>
  );
}
