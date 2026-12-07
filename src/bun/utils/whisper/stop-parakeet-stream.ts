import type { ProcessSupervisorClock } from './engines/process-supervisor'

/**
 * How long a stopped Live Transcription helper gets to finish before it is killed.
 *
 * On SIGINT the macOS helper does not exit at once: it reads the audio it already captured,
 * runs one last pass on the audio after the words it has already typed (about 60-120 ms, since
 * its window stays a few seconds long) and types the rest, so the words said just before the
 * stop reach the field. That normally takes well under a second. The bound is for a helper
 * that cannot finish, such as one still compiling its Metal shaders on its first run.
 */
export const PARAKEET_STREAM_FINISH_TIMEOUT_MS = 3_000

/** What stopping needs of the helper process. */
export interface StoppableStreamProcess {
  readonly exited: Promise<number>
  kill(signal?: number | NodeJS.Signals): void
}

export interface StopStreamHelperOptions {
  /**
   * Let the helper finish the open segment and type it (SIGINT, then wait). False kills it at
   * once (SIGKILL), for a cancel. Default true.
   */
  finish?: boolean
  finishTimeoutMs?: number
  /** Test seam for the deadline. */
  clock?: ProcessSupervisorClock
}

const systemClock: ProcessSupervisorClock = {
  setTimeout: (callback, delayMs) => setTimeout(callback, delayMs),
  clearTimeout: (handle) =>
    clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/**
 * Stops the helper and resolves once it has exited: `finished` when it exited on its own after
 * SIGINT, `killed` when it was killed (a cancel, or no exit by the deadline).
 */
export async function stopStreamHelper(
  proc: StoppableStreamProcess,
  {
    finish = true,
    finishTimeoutMs = PARAKEET_STREAM_FINISH_TIMEOUT_MS,
    clock = systemClock,
  }: StopStreamHelperOptions = {}
): Promise<'finished' | 'killed'> {
  if (!finish) {
    proc.kill('SIGKILL')
    await proc.exited
    return 'killed'
  }
  proc.kill('SIGINT')
  let timer: unknown
  const deadline = new Promise<'killed'>((resolve) => {
    timer = clock.setTimeout(() => resolve('killed'), finishTimeoutMs)
  })
  const outcome = await Promise.race([
    proc.exited.then(() => 'finished' as const),
    deadline,
  ])
  clock.clearTimeout(timer)
  if (outcome === 'killed') {
    proc.kill('SIGKILL')
    await proc.exited
  }
  return outcome
}
