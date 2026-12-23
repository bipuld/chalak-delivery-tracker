import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bestOrder, routeLength, type Place } from './route.ts';

let seed = 1;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const town = (n: number): Place[] =>
  Array.from({ length: n }, () => ({ lat: 27.66 + random() * 0.05, lng: 84.4 + random() * 0.05 }));

function shortest(start: Place | null, stops: Place[]): number {
  const visit = (done: Place[], left: Place[]): number =>
    left.length ? Math.min(...left.map((s) => visit([...done, s], left.filter((x) => x !== s)))) : routeLength(start, done);
  return visit([], stops);
}

test('keeps every stop exactly once and never makes the route longer', () => {
  for (let n = 0; n < 13; n++) {
    const stops = town(n);
    for (const start of [town(1)[0], null]) {
      const route = bestOrder(start, stops);
      assert.equal(new Set(route).size, n);
      assert.ok(route.every((s) => stops.includes(s)));
      assert.ok(routeLength(start, route) <= routeLength(start, stops) + 1);
    }
  }
});

test('is close to the true shortest route', () => {
  let ours = 0;
  let best = 0;
  for (let i = 0; i < 40; i++) {
    const start = i % 2 ? town(1)[0] : null;
    const stops = town(6);
    ours += routeLength(start, bestOrder(start, stops));
    best += shortest(start, stops);
  }
  assert.ok(ours / best < 1.02, `${((ours / best - 1) * 100).toFixed(2)}% longer than the shortest`);
});

test('handles stops at the same place and 40 stops quickly', () => {
  const same = { lat: 27.7, lng: 84.4 };
  assert.equal(bestOrder(same, [{ ...same }, { ...same }, { ...same }]).length, 3);
  const began = Date.now();
  bestOrder(null, town(40));
  assert.ok(Date.now() - began < 5000, `${Date.now() - began} ms`);
});
