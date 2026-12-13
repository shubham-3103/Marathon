// Town lookup and distances, in the browser. Towns come from /towns.json (GeoNames, CC BY 4.0),
// loaded only when someone searches, so normal page loads stay small.

export type Town = { name: string; state: string; lat: number; lon: number };

let towns: Promise<Town[]> | null = null;

export function loadTowns(): Promise<Town[]> {
  towns ??= fetch("/towns.json")
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`towns.json ${r.status}`))))
    .then((d: { states: string[]; towns: [string, number, number, number][] }) =>
      d.towns.map(([name, s, lat, lon]) => ({ name, state: d.states[s], lat, lon })),
    )
    .catch((e) => {
      towns = null; // let a later search try again
      throw e;
    });
  return towns;
}

const ALIASES: Record<string, string> = {
  gurgaon: "gurugram", bangalore: "bengaluru", bombay: "mumbai", calcutta: "kolkata", madras: "chennai",
  poona: "pune", trivandrum: "thiruvananthapuram", cochin: "kochi", mysore: "mysuru", baroda: "vadodara",
  allahabad: "prayagraj", pondicherry: "puducherry", delhi: "new delhi",
};

export const normName = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

/** Towns whose name starts with the query (biggest first), e.g. "jait" -> Jaitaran. */
export function searchTowns(all: Town[], query: string, limit = 5): Town[] {
  const q = normName(query);
  if (q.length < 2) return [];
  const target = ALIASES[q] ?? q;
  const exact = all.filter((t) => normName(t.name) === target);
  const prefix = all.filter((t) => normName(t.name) !== target && normName(t.name).startsWith(q));
  return [...exact, ...prefix].slice(0, limit);
}

/** The single best town for a name, preferring one in the given state. */
export function findTown(all: Town[], name: string, state?: string | null): Town | null {
  const hits = searchTowns(all, name, 50);
  if (state) {
    const inState = hits.find((t) => t.state.toLowerCase() === state.toLowerCase());
    if (inState) return inState;
  }
  return hits[0] ?? null;
}

/** Straight-line distance in km. */
export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export function nearHref(t: { name: string; state?: string }): string {
  const p = new URLSearchParams({ town: t.name });
  if (t.state) p.set("state", t.state);
  return `/near?${p}`;
}
