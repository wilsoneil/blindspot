/**
 * Waits for a request, but not for ever: rejects if it hasn't answered in time. A phone that
 * drops its connection can leave a request that neither finishes nor fails.
 */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out")), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/** How long training waits for more puzzles before saying they couldn't be loaded. */
export const LOAD_TIMEOUT_MS = 20_000;
