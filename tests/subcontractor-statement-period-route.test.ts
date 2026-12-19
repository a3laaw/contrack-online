import { expect, test } from "bun:test";

test("subcontractor statement rejects malformed and inverted HTTP periods and accepts same-day periods after Kuwait midnight", () => {
  const child = Bun.spawnSync({
    cmd: [process.execPath, new URL("./fixtures/subcontractor-statement-period-check.ts", import.meta.url).pathname],
    env: { ...process.env, TZ: "UTC" },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (!child.success) throw new Error(child.stderr.toString());
  expect(child.exitCode).toBe(0);
});
