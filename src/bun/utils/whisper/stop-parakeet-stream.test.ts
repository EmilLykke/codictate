import { describe, expect, test } from 'bun:test'
import type { ProcessSupervisorClock } from './engines/process-supervisor'
import {
  PARAKEET_STREAM_FINISH_TIMEOUT_MS,
  stopStreamHelper,
  type StoppableStreamProcess,
} from './stop-parakeet-stream'

/** A helper that exits when `exit()` is called, and at once on SIGKILL. */
function fakeHelper() {
  const signals: (number | NodeJS.Signals | undefined)[] = []
  let exit!: (code: number) => void
  const exited = new Promise<number>((resolve) => {
    exit = resolve
  })
  const proc: StoppableStreamProcess = {
    exited,
    kill(signal) {
      signals.push(signal)
      if (signal === 'SIGKILL') exit(137)
    },
  }
  return { proc, signals, exit }
}

/** A clock whose deadlines fire only when the test says so. */
function manualClock() {
  const timers = new Map<number, { callback: () => void; delayMs: number }>()
  let next = 0
  const clock: ProcessSupervisorClock = {
    setTimeout(callback, delayMs) {
      const id = ++next
      timers.set(id, { callback, delayMs })
      return id
    },
    clearTimeout(handle) {
      timers.delete(handle as number)
    },
  }
  const fireAll = () => {
    for (const [id, timer] of timers) {
      timers.delete(id)
      timer.callback()
    }
  }
  return { clock, timers, fireAll }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('stopStreamHelper', () => {
  test('asks with SIGINT and waits for the helper to finish typing and exit', async () => {
    const helper = fakeHelper()
    const { clock, timers } = manualClock()
    let resolved = false
    const stopping = stopStreamHelper(helper.proc, {
      finishTimeoutMs: 3_000,
      clock,
    }).then((outcome) => {
      resolved = true
      return outcome
    })

    await tick()
    expect(helper.signals).toEqual(['SIGINT'])
    // Still finishing the open segment: the stop has not resolved and nothing killed it.
    expect(resolved).toBe(false)
    expect([...timers.values()].map((t) => t.delayMs)).toEqual([3_000])

    helper.exit(0)
    expect(await stopping).toBe('finished')
    expect(helper.signals).toEqual(['SIGINT'])
    expect(timers.size).toBe(0)
  })

  test('kills a helper that has not exited by the deadline, then waits for the exit', async () => {
    const helper = fakeHelper()
    const { clock, fireAll } = manualClock()
    const stopping = stopStreamHelper(helper.proc, {
      finishTimeoutMs: 3_000,
      clock,
    })

    await tick()
    fireAll()
    expect(await stopping).toBe('killed')
    expect(helper.signals).toEqual(['SIGINT', 'SIGKILL'])
  })

  test('a cancel kills the helper at once, with no chance to type', async () => {
    const helper = fakeHelper()
    const { clock, timers } = manualClock()
    expect(await stopStreamHelper(helper.proc, { finish: false, clock })).toBe(
      'killed'
    )
    expect(helper.signals).toEqual(['SIGKILL'])
    expect(timers.size).toBe(0)
  })

  test('waits PARAKEET_STREAM_FINISH_TIMEOUT_MS by default', async () => {
    const helper = fakeHelper()
    const { clock, timers } = manualClock()
    const stopping = stopStreamHelper(helper.proc, { clock })

    await tick()
    expect([...timers.values()].map((t) => t.delayMs)).toEqual([
      PARAKEET_STREAM_FINISH_TIMEOUT_MS,
    ])
    helper.exit(0)
    expect(await stopping).toBe('finished')
  })
})
