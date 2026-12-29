import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("Edge Function CORS reflects only explicitly allowed origins", async () => {
  const source = await readFile(
    new URL("../../supabase/functions/_shared/oauth.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /"https:\/\/universityhub\.org\.uk"/);
  assert.match(source, /"https:\/\/www\.universityhub\.org\.uk"/);
  assert.match(source, /requestedOrigin && allowedOrigins\.includes\(requestedOrigin\)/);
  assert.doesNotMatch(source, /Access-Control-Allow-Origin["']\s*,\s*["']\*/);
});
