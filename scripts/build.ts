/// <reference types="bun-types" />
import { chmodSync, existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";

const startTime = performance.now();

// 1. Clean dist
rmSync("dist", { recursive: true, force: true });

// 2. Read metadata
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const version = pkg.version || "1.0.0";

// 3. Parallel compilation: ESM, CJS, and TypeScript declarations
const esmTask = Bun.build({
  entrypoints: ["src/index.ts", "src/cli.ts"],
  outdir: "dist",
  target: "node",
  format: "esm",
  naming: "[name].mjs",
  sourcemap: "none",
  minify: false,
  define: {
    __CLI_VERSION__: JSON.stringify(version),
  },
});

const cjsTask = Bun.build({
  entrypoints: ["src/index.ts", "src/cli.ts"],
  outdir: "dist",
  target: "node",
  format: "cjs",
  naming: "[name].js",
  sourcemap: "none",
  minify: false,
  define: {
    __CLI_VERSION__: JSON.stringify(version),
  },
});

const dtsTask = (async () => {
  const program = ts.createProgram(["src/index.ts", "src/cli.ts"], {
    declaration: true,
    emitDeclarationOnly: true,
    outDir: "dist",
    rootDir: "src",
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    skipLibCheck: true,
  });

  const emitResult = program.emit();
  if (emitResult.emitSkipped) {
    throw new Error("Declaration emit skipped with errors");
  }

  // Create .d.mts counterparts for ESM resolution
  const files = readdirSync("dist");
  for (const file of files) {
    if (file.endsWith(".d.ts")) {
      const base = file.slice(0, -5);
      const content = readFileSync(join("dist", file), "utf8");
      const mjsContent = content.replace(/from\s+["'](\.[^"']+)\.js["']/g, 'from "$1.mjs"');
      writeFileSync(join("dist", `${base}.d.mts`), mjsContent);
    }
  }
})();

const [esmRes, cjsRes] = await Promise.all([esmTask, cjsTask, dtsTask]);

if (!esmRes.success) {
  console.error("ESM build errors:", esmRes.logs);
  process.exit(1);
}

if (!cjsRes.success) {
  console.error("CJS build errors:", cjsRes.logs);
  process.exit(1);
}

// 4. Set executable chmod for CLI entries
if (pkg.bin) {
  const bins = typeof pkg.bin === "string" ? [pkg.bin] : Object.values(pkg.bin);
  for (const binPath of bins) {
    const fullPath = resolve(binPath as string);
    if (existsSync(fullPath)) {
      let content = readFileSync(fullPath, "utf8");
      if (!content.startsWith("#!/usr/bin/env node")) {
        content = `#!/usr/bin/env node\n${content}`;
        writeFileSync(fullPath, content);
      }
      chmodSync(fullPath, 0o755);
    }
  }
}

// 5. Zero Path Leakage assertion
const distFiles = readdirSync("dist");
for (const file of distFiles) {
  const p = join("dist", file);
  if (statSync(p).isFile()) {
    const text = readFileSync(p, "utf8");
    if (text.includes("/Users/") || text.includes("\\Users\\")) {
      console.error(`Zero Path Leakage violation in dist/${file}: found local user path!`);
      process.exit(1);
    }
  }
}

const duration = (performance.now() - startTime).toFixed(1);
console.log(`Build completed in ${duration}ms: ${distFiles.length} files generated in dist/`);
