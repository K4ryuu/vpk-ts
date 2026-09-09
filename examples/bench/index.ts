/// <reference types="bun-types" />
import { bench, do_not_optimize, group, run } from "mitata";
import { crc32, diffVpks, VpkReader, VpkWriter } from "../../src/index.js";

// Setup fixture archives in memory
const smallWriter = new VpkWriter();
for (let i = 0; i < 20; i++) {
  smallWriter.addFile(`scripts/item_${i}.txt`, Buffer.from(`item content payload ${i}`));
}
const smallArchive = smallWriter.toBuffer();
const reader = VpkReader.fromBuffer(smallArchive);

const modWriter = VpkWriter.from(reader);
modWriter.addFile("scripts/item_new.txt", Buffer.from("brand new item"));
modWriter.removeFile("scripts/item_0.txt");
const modArchive = modWriter.toBuffer();
const modReader = VpkReader.fromBuffer(modArchive);

const buf64b = Buffer.alloc(64, 0x5a);
const buf4k = Buffer.alloc(4096, 0xa5);
const buf64k = Buffer.alloc(65536, 0x3c);

group("CRC32 computation", () => {
  bench("64 B buffer", () => {
    do_not_optimize(crc32(buf64b));
  });

  bench("4 KB buffer", () => {
    do_not_optimize(crc32(buf4k));
  });

  bench("64 KB buffer", () => {
    do_not_optimize(crc32(buf64k));
  });
});

group("Archive creation & parsing", () => {
  bench("VpkWriter.toBuffer (20 files)", () => {
    const w = new VpkWriter();
    for (let i = 0; i < 20; i++) {
      w.addFile(`scripts/item_${i}.txt`, Buffer.from(`item content payload ${i}`));
    }
    do_not_optimize(w.toBuffer());
  });

  bench("VpkReader.fromBuffer (20 files)", () => {
    const r = VpkReader.fromBuffer(smallArchive);
    do_not_optimize(r);
    r.close();
  });
});

group("Hot path operations (zero-allocation caching)", () => {
  bench("reader.get(path) lookup", () => {
    do_not_optimize(reader.get("scripts/item_5.txt"));
  });

  bench("reader.files() listing (cached)", () => {
    do_not_optimize(reader.files());
  });

  bench("reader.readFile(path) (WeakMap cache hit)", () => {
    do_not_optimize(reader.readFile("scripts/item_5.txt"));
  });

  bench("diffVpks (2 archives, 20 files)", () => {
    do_not_optimize(diffVpks(reader, modReader));
  });
});

await run();
