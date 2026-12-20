import { expect, test } from "bun:test";

test("statement routes enforce read and print permissions before financial data access", () => {
  const child = Bun.spawnSync({
    cmd: [process.execPath, new URL("./fixtures/customer-statement-permissions-check.ts", import.meta.url).pathname],
    stdout: "pipe",
    stderr: "pipe",
  });
  if (!child.success) throw new Error(child.stderr.toString());
  expect(child.exitCode).toBe(0);
});
