/// <reference types="bun-types" />
import { describe, expect, it } from "bun:test";
import {
  startTimer,
  measure,
  measureAsync,
  createScanMetrics,
  runWithContext,
  getScanContext,
  VpkReader,
  VpkWriter,
  AsyncVpkReader,
} from "../src/index.js";
import type { ScanContext } from "../src/index.js";

describe("context & profiling tools", () => {
  it("startTimer calculates elapsed time", async () => {
    const timer = startTimer();
    await new Promise((r) => setTimeout(r, 15));
    const elapsed1 = timer();
    const elapsed2 = timer.elapsed();

    expect(elapsed1).toBeGreaterThanOrEqual(10);
    expect(elapsed2).toBeGreaterThanOrEqual(elapsed1);
  });

  it("measure tracks sync function duration and result", () => {
    const { result, durationMs } = measure(() => {
      let sum = 0;
      for (let i = 0; i < 1000; i++) sum += i;
      return sum;
    });

    expect(result).toBe(499500);
    expect(durationMs).toBeGreaterThanOrEqual(0);
  });

  it("measureAsync tracks async function duration and result", async () => {
    const { result, durationMs } = await measureAsync(async () => {
      await new Promise((r) => setTimeout(r, 10));
      return "done";
    });

    expect(result).toBe("done");
    expect(durationMs).toBeGreaterThanOrEqual(8);
  });

  it("createScanMetrics initializes zeroed counters", () => {
    const metrics = createScanMetrics();
    expect(metrics.readCount).toBe(0);
    expect(metrics.bytesRead).toBe(0);
    expect(metrics.cacheHits).toBe(0);
    expect(metrics.cacheMisses).toBe(0);
    expect(metrics.durationMs).toBe(0);
    expect(metrics.timings.size).toBe(0);
  });

  it("runWithContext and getScanContext propagate context across async boundaries", async () => {
    expect(getScanContext()).toBeUndefined();

    const context: ScanContext = {
      id: "scan-test-1",
      metrics: createScanMetrics(),
    };

    await runWithContext(context, async () => {
      expect(getScanContext()).toBe(context);
      expect(getScanContext()?.id).toBe("scan-test-1");

      await new Promise((r) => setTimeout(r, 5));
      expect(getScanContext()?.id).toBe("scan-test-1");
    });

    expect(getScanContext()).toBeUndefined();
  });

  it("tracks read counts, bytes, and WeakMap cache hits in VpkReader", () => {
    const writer = new VpkWriter();
    writer.addFile("scripts/items.txt", Buffer.from("item data 12345"));
    writer.addFile("cfg/autoexec.cfg", Buffer.from("bind e +use"));
    const vpkBuf = writer.toBuffer();

    const reader = VpkReader.fromBuffer(vpkBuf);
    const context: ScanContext = {
      id: "scan-vpk",
      metrics: createScanMetrics(),
    };

    runWithContext(context, () => {
      // First read: cache miss
      const data1 = reader.readFile("scripts/items.txt");
      expect(data1.toString()).toBe("item data 12345");
      expect(context.metrics.readCount).toBe(1);
      expect(context.metrics.bytesRead).toBe(15);
      expect(context.metrics.cacheMisses).toBe(1);
      expect(context.metrics.cacheHits).toBe(0);

      // Second read of the same entry: cache hit via internal WeakMap!
      const data2 = reader.readFile("scripts/items.txt");
      expect(data2).toBe(data1);
      expect(context.metrics.readCount).toBe(2);
      expect(context.metrics.cacheHits).toBe(1);

      // Range read on the same cached entry: cache hit!
      const sub = reader.readFileRange("scripts/items.txt", 0, 4);
      expect(sub.toString()).toBe("item");
      expect(context.metrics.cacheHits).toBe(2);

      // files() caching: identity check
      const f1 = reader.files();
      const f2 = reader.files();
      expect(f1).toBe(f2);
    });

    reader.close();
  });

  it("tracks async operations with AsyncVpkReader", async () => {
    const tmpPath = `/tmp/vpk-async-ctx-test-${Date.now()}.vpk`;
    new VpkWriter().addFile("cfg/game.cfg", "mp_warmup_end").write(tmpPath);

    const asyncReader = await AsyncVpkReader.open(tmpPath);
    const context: ScanContext = {
      id: "async-scan",
      metrics: createScanMetrics(),
    };

    await runWithContext(context, async () => {
      const buf1 = await asyncReader.readFile("cfg/game.cfg");
      expect(buf1.toString()).toBe("mp_warmup_end");
      expect(context.metrics.readCount).toBe(1);
      expect(context.metrics.cacheMisses).toBe(1);

      const buf2 = await asyncReader.readFile("cfg/game.cfg");
      expect(buf2).toBe(buf1);
      expect(context.metrics.readCount).toBe(2);
      expect(context.metrics.cacheHits).toBe(1);

      const f1 = asyncReader.files();
      const f2 = asyncReader.files();
      expect(f1).toBe(f2);
    });

    await asyncReader.close();
    const { rmSync } = await import("fs");
    rmSync(tmpPath, { force: true });
  });
});

