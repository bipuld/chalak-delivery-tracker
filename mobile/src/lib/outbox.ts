import * as SQLite from 'expo-sqlite';

import type { Op } from './types';

/**
 * Everything a driver does goes here first, then to the server. Rows are only
 * removed once the server has answered, so nothing is lost without a signal or
 * if the app is closed. Rows belong to one driver, for shared phones.
 */
let opening: Promise<SQLite.SQLiteDatabase> | null = null;

function db() {
  opening ??= (async () => {
    const d = await SQLite.openDatabaseAsync('outbox.db');
    await d.execAsync(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS ops (
        seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT NOT NULL UNIQUE, user INTEGER NOT NULL,
        type TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL);`);
    return d;
  })();
  opening.catch(() => (opening = null));
  return opening;
}

interface Row { id: string; type: Op['type']; at: string; data: string }
const toOp = (r: Row): Op => ({ ...r, data: JSON.parse(r.data) });

export async function addOp(user: number, op: Op) {
  await (await db()).runAsync(
    'INSERT INTO ops (id, user, type, at, data) VALUES (?, ?, ?, ?, ?)',
    op.id, user, op.type, op.at, JSON.stringify(op.data),
  );
}

export async function firstOps(user: number, limit: number) {
  const rows = await (await db()).getAllAsync<Row>(
    'SELECT id, type, at, data FROM ops WHERE user = ? ORDER BY seq LIMIT ?', user, limit,
  );
  return rows.map(toOp);
}

export async function statusOps(user: number) {
  const rows = await (await db()).getAllAsync<Row>(
    "SELECT id, type, at, data FROM ops WHERE user = ? AND type = 'status' ORDER BY seq", user,
  );
  return rows.map(toOp);
}

export async function removeOps(ids: string[]) {
  if (!ids.length) return;
  await (await db()).runAsync(`DELETE FROM ops WHERE id IN (${ids.map(() => '?').join(',')})`, ids);
}

export async function countOps(user: number) {
  const r = await (await db()).getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM ops WHERE user = ?', user,
  );
  return r?.n ?? 0;
}
