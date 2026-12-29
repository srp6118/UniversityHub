import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Vercel config includes the reviewed browser security headers", async () => {
  const config = JSON.parse(await readFile(new URL("../../vercel.json", import.meta.url), "utf8"));
  const headers = config.headers.find((rule) => rule.source === "/(.*)")?.headers ?? [];
  const value = (name) => headers.find((header) => header.key.toLowerCase() === name.toLowerCase())?.value;

  assert.match(value("Content-Security-Policy-Report-Only") ?? "", /frame-ancestors 'none'/);
  assert.equal(value("X-Content-Type-Options"), "nosniff");
  assert.equal(value("X-Frame-Options"), "DENY");
  assert.equal(value("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.match(value("Permissions-Policy") ?? "", /microphone=\(self\)/);
  assert.match(value("Strict-Transport-Security") ?? "", /^max-age=63072000$/);
});
