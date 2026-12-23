import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(__dirname, "..");
const pkg = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  main?: string;
  module?: string;
  types?: string;
  exports?: Record<string, string | Record<string, string>>;
  files?: string[];
};

const distReady = existsSync(resolve(root, "dist/index.js"));

function collect(value: string | Record<string, string> | undefined): string[] {
  if (!value) return [];
  if (typeof value === "string") return [value];
  return Object.values(value);
}

describe("package.json entry points", () => {
  it("points main, module and types at files under dist", () => {
    for (const field of ["main", "module", "types"] as const) {
      const target = pkg[field];
      expect(target, field).toBeDefined();
      expect(target!.startsWith("./dist/"), field).toBe(true);
    }
  });

  it("exports an import entry and its types", () => {
    const entry = pkg.exports?.["."];
    expect(entry).toBeDefined();
    const paths = collect(entry);
    expect(paths.length).toBeGreaterThanOrEqual(2);
    expect(paths.some((p) => p.endsWith(".d.ts"))).toBe(true);
    expect(paths.some((p) => p.endsWith(".js"))).toBe(true);
  });

  it("includes dist in published files", () => {
    expect(pkg.files).toContain("dist");
  });

  it("every path in package.json exists after a build", () => {
    if (!distReady) return;
    const paths = new Set<string>([
      pkg.main!,
      pkg.module!,
      pkg.types!,
      ...collect(pkg.exports?.["."]),
    ]);
    for (const path of paths) {
      const full = resolve(root, path);
      expect(existsSync(full), `${path} exists in the build`).toBe(true);
      // The declaration file's directory must exist alongside the module.
      expect(existsSync(dirname(full))).toBe(true);
    }
  });

  it("the built entry can be imported and exposes the public API", async () => {
    if (!distReady) return;
    const built = (await import(resolve(root, "dist/index.js"))) as Record<string, unknown>;
    expect(typeof built.preset).toBe("function");
    expect(typeof built.render).toBe("function");
    expect(typeof built.compensationEQ).toBe("function");
  });
});
