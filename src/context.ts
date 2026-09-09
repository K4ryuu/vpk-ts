import { AsyncLocalStorage } from "node:async_hooks";
import type { MeasureResult, ScanContext, ScanMetrics, Timer } from "./types.js";

/**
 * Creates a high-resolution timer.
 * The returned function returns elapsed time in milliseconds when invoked,
 * and also exposes an `.elapsed()` method.
 */
export function startTimer(): Timer {
  const start = performance.now();
  const timer = (() => performance.now() - start) as Timer;
  timer.elapsed = () => performance.now() - start;
  return timer;
}

/**
 * Measures the execution time of a synchronous function.
 */
export function measure<T>(fn: () => T): MeasureResult<T> {
  const start = performance.now();
  const result = fn();
  const durationMs = performance.now() - start;
  return { result, durationMs };
}

/**
 * Measures the execution time of an asynchronous function.
 */
export async function measureAsync<T>(fn: () => Promise<T>): Promise<MeasureResult<T>> {
  const start = performance.now();
  const result = await fn();
  const durationMs = performance.now() - start;
  return { result, durationMs };
}

const asyncLocalStorage = new AsyncLocalStorage<ScanContext>();

/**
 * Creates a blank metrics container for tracking I/O and cache calls.
 */
export function createScanMetrics(): ScanMetrics {
  return {
    readCount: 0,
    bytesRead: 0,
    cacheHits: 0,
    cacheMisses: 0,
    durationMs: 0,
    timings: new Map<string, number>(),
  };
}

/**
 * Runs a function within the scope of an asynchronous scan context.
 */
export function runWithContext<T>(context: ScanContext, fn: () => T): T {
  return asyncLocalStorage.run(context, fn);
}

/**
 * Returns the currently active scan context, if any.
 */
export function getScanContext(): ScanContext | undefined {
  return asyncLocalStorage.getStore();
}
