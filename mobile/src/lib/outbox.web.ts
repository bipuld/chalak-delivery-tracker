import type { Op } from './types';

// The browser version is for dispatchers and for trying things out, so
// localStorage is enough here. Phones use SQLite (outbox.ts).
type Row = Op & { user: number };
const read = (): Row[] => JSON.parse(localStorage.getItem('outbox') ?? '[]');
const write = (rows: Row[]) => localStorage.setItem('outbox', JSON.stringify(rows));
const strip = ({ user: _, ...op }: Row): Op => op;

export async function addOp(user: number, op: Op) {
  write([...read(), { ...op, user }]);
}
export async function firstOps(user: number, limit: number) {
  return read().filter((r) => r.user === user).slice(0, limit).map(strip);
}
export async function statusOps(user: number) {
  return read().filter((r) => r.user === user && r.type === 'status').map(strip);
}
export async function removeOps(ids: string[]) {
  write(read().filter((r) => !ids.includes(r.id)));
}
export async function countOps(user: number) {
  return read().filter((r) => r.user === user).length;
}
