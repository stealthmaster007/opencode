export * as ModelRateLimit from "./model-rate-limit.js"

import { Clock, Duration, Effect, Semaphore } from "effect"

const WINDOW_MS = 60_000

interface Bucket {
  readonly lock: Semaphore.Semaphore
  readonly timestamps: number[]
}

const buckets = new Map<string, Bucket>()

function bucket(key: string): Bucket {
  const existing = buckets.get(key)
  if (existing) return existing
  const created: Bucket = { lock: Semaphore.makeUnsafe(1), timestamps: [] }
  buckets.set(key, created)
  return created
}

/**
 * Paces outbound model requests for `key` to at most `requestsPerMinute` within a sliding 60-second window.
 * Buckets are scoped by both `key` and the integer limit so distinct limits on the same endpoint never block each
 * other. Interrupting a waiting fiber cancels the sleep without consuming a request slot.
 */
export function pace(key: string, requestsPerMinute: number) {
  if (!Number.isFinite(requestsPerMinute) || requestsPerMinute <= 0) return Effect.void
  const limit = Math.floor(requestsPerMinute)
  const entry = bucket(`${key}|${limit}`)
  return Effect.gen(function* () {
    while (true) {
      const now = yield* Clock.currentTimeMillis
      const cutoff = now - WINDOW_MS
      while (entry.timestamps.length > 0 && entry.timestamps[0]! <= cutoff) {
        entry.timestamps.shift()
      }
      if (entry.timestamps.length < limit) {
        entry.timestamps.push(now)
        return
      }
      const waitMs = Math.min(WINDOW_MS, Math.max(1, entry.timestamps[0]! + WINDOW_MS - now))
      yield* Effect.sleep(Duration.millis(waitMs))
    }
  }).pipe(entry.lock.withPermits(1))
}

/** Visible for tests to reset process-local pacing state. */
export function reset() {
  buckets.clear()
}