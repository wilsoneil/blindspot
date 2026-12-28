import { expect, test, vi } from "vitest";
import { withTimeout } from "@/lib/with-timeout";

test("passes on the answer, or the failure", async () => {
  await expect(withTimeout(Promise.resolve(1), 1000)).resolves.toBe(1);
  await expect(withTimeout(Promise.reject(new Error("offline")), 1000)).rejects.toThrow("offline");
});

test("gives up on a request that never answers", async () => {
  vi.useFakeTimers();
  try {
    const waiting = expect(withTimeout(new Promise(() => {}), 1000)).rejects.toThrow("Timed out");
    await vi.advanceTimersByTimeAsync(1000);
    await waiting;
  } finally {
    vi.useRealTimers();
  }
});
