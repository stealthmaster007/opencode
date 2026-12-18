import { expect } from "bun:test"
import { Deferred, Duration, Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { ModelRateLimit } from "../src/model-rate-limit"
import { it } from "./lib/effect"

it.effect("paces requests to requestsPerMinute in a sliding 60s window", () =>
  Effect.gen(function* () {
    ModelRateLimit.reset()
    const key = "custom-openai-compatible:https://example.test/v1"

    for (let i = 0; i < 10; i++) {
      yield* ModelRateLimit.pace(key, 10)
    }

    const eleventh = yield* Deferred.make<void>()
    const fiber = yield* ModelRateLimit.pace(key, 10).pipe(
      Effect.andThen(Deferred.succeed(eleventh, undefined)),
      Effect.forkChild,
    )

    yield* TestClock.adjust(Duration.seconds(59))
    expect(yield* Deferred.isDone(eleventh)).toBe(false)

    yield* TestClock.adjust(Duration.seconds(1))
    yield* Fiber.join(fiber)
    expect(yield* Deferred.isDone(eleventh)).toBe(true)
  }),
)

it.effect("does not consume a slot when a waiting request is interrupted", () =>
  Effect.gen(function* () {
    ModelRateLimit.reset()
    const key = "custom-openai-compatible:https://interrupt.test/v1"

    for (let i = 0; i < 10; i++) {
      yield* ModelRateLimit.pace(key, 10)
    }

    const waiting = yield* ModelRateLimit.pace(key, 10).pipe(Effect.forkChild)
    yield* TestClock.adjust(Duration.seconds(10))
    yield* Fiber.interrupt(waiting)

    yield* TestClock.adjust(Duration.seconds(50))
    for (let i = 0; i < 10; i++) {
      yield* ModelRateLimit.pace(key, 10)
    }
  }),
)