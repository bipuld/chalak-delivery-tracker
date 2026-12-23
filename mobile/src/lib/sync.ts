import { randomUUID } from 'expo-crypto';
import { create } from 'zustand';

import { api, currentUser, loadSession } from './api';
import { addOp, countOps, firstOps, removeOps } from './outbox';
import type { Op, OpType } from './types';

interface Result { id: string; result: 'ok' | 'rejected'; code?: string }
export interface Problem { id: string; code: string; delivery?: number }

/** `waiting`: not sent yet. `problems`: what the server refused, to tell the driver. */
export const useSync = create<{ waiting: number; problems: Problem[] }>(() => ({ waiting: 0, problems: [] }));

const BATCH = 200;
let running: Promise<void> | null = null;
let again = false;
let lastSend = 0;

export async function countWaiting() {
  const user = currentUser();
  useSync.setState({ waiting: user?.role === 'driver' ? await countOps(user.id) : 0 });
}

/** Photos are big, so a batch also ends at about a megabyte. */
function fitting(ops: Op[]) {
  let size = 0;
  const end = ops.findIndex((o, i) => (size += o.type === 'proof' ? String(o.data.photo).length : 200) > 1_000_000 && i > 0);
  return end < 0 ? ops : ops.slice(0, end);
}

async function sendAll() {
  await loadSession();
  const user = currentUser();
  if (user?.role !== 'driver') return;
  for (;;) {
    const ops = fitting(await firstOps(user.id, BATCH));
    if (!ops.length) break;
    lastSend = Date.now();
    const { results } = await api<{ results: Result[] }>('/api/sync/', { method: 'POST', body: { ops } });
    const answered = new Set(results.map((r) => r.id));
    const done = ops.filter((o) => answered.has(o.id));
    if (!done.length) break; // never spin on an answer that makes no sense
    const byId = new Map(ops.map((o) => [o.id, o]));
    const problems = results
      .filter((r) => r.result === 'rejected' && byId.get(r.id)?.type !== 'point')
      .map((r) => ({
        id: r.id, code: r.code ?? 'invalid', delivery: byId.get(r.id)?.data.delivery as number | undefined,
      }));
    await removeOps(done.map((o) => o.id));
    if (problems.length) useSync.setState((s) => ({ problems: [...s.problems, ...problems] }));
    await countWaiting();
  }
}

/** Send what is waiting. Fails quietly without a signal: the next attempt picks it up. */
export function flush(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    try {
      do {
        again = false;
        await sendAll();
      } while (again);
    } catch {
      again = false;
    } finally {
      running = null;
      await countWaiting().catch(() => undefined);
    }
  })();
  return running;
}

export async function queue(type: OpType, data: Record<string, unknown>, at = new Date()) {
  const user = currentUser();
  if (!user) return;
  const op: Op = { id: randomUUID(), type, at: at.toISOString(), data };
  await addOp(user.id, op);
  await countWaiting();
  // Positions go out in small groups to save battery and data.
  if (type !== 'point') await flush();
  else if (Date.now() - lastSend > 10000) void flush();
}
