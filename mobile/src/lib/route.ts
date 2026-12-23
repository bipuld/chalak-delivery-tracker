export interface Place { lat: number; lng: number }

/** Straight-line distance in metres. */
export function metres(a: Place, b: Place) {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function routeLength(start: Place | null, stops: Place[]) {
  let total = 0;
  let at = start;
  for (const s of stops) {
    if (at) total += metres(at, s);
    at = s;
  }
  return total;
}

/**
 * A short order for the stops, worked out on the phone so it needs no signal.
 * Goes to the nearest stop each time, then keeps turning stretches around and
 * moving single stops while that makes the whole route shorter.
 */
export function bestOrder<T extends Place>(start: Place | null, stops: T[]): T[] {
  if (stops.length < 2) return [...stops];
  // Without a starting point, try each stop as the first one.
  const firsts = start ? [null] : stops;
  let best: T[] = stops;
  let bestLength = routeLength(start, stops);
  for (const first of firsts) {
    const route = improve(start, nearestFirst(start, stops, first));
    const length = routeLength(start, route);
    if (length < bestLength - 1) {
      best = route;
      bestLength = length;
    }
  }
  return [...best];
}

function nearestFirst<T extends Place>(start: Place | null, stops: T[], first: T | null) {
  const left = [...stops];
  const route: T[] = [];
  let at: Place = first ?? start!;
  while (left.length) {
    let next = 0;
    for (let i = 1; i < left.length; i++) if (metres(at, left[i]) < metres(at, left[next])) next = i;
    at = left[next];
    route.push(...left.splice(next, 1));
  }
  return route;
}

function improve<T extends Place>(start: Place | null, first: T[]) {
  let route = first;
  let length = routeLength(start, route);
  for (let round = 0; round < 30; round++) {
    const before = length;
    for (let i = 0; i < route.length; i++)
      for (let j = 0; j < route.length; j++) {
        if (i === j) continue;
        const turned = i < j ? [...route.slice(0, i), ...route.slice(i, j + 1).reverse(), ...route.slice(j + 1)] : route;
        const moved = route.filter((_, k) => k !== i);
        moved.splice(j, 0, route[i]);
        for (const option of [turned, moved]) {
          const l = routeLength(start, option);
          if (l < length - 0.5) {
            route = option;
            length = l;
          }
        }
      }
    if (length === before) break;
  }
  return route;
}
