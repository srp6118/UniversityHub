import { createAdminClient, getEnv, jsonResponse, preflightResponse } from "../_shared/oauth.ts";

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function expectedSignature(preferenceId: string): Promise<string> {
  const secret = getEnv("OPPORTUNITY_UNSUBSCRIBE_SECRET");
  if (secret.length < 32) throw new Error("Unsubscribe signing key is not configured securely.");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(preferenceId));
  return base64Url(new Uint8Array(signature));
}

function safeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function parseToken(request: Request): Promise<string | null> {
  const url = new URL(request.url);
  const token = url.searchParams.get("token") ?? "";
  const [preferenceId, signature, extra] = token.split(".");
  if (
    extra ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(preferenceId ?? "") ||
    !/^[A-Za-z0-9_-]{40,50}$/.test(signature ?? "")
  ) {
    return null;
  }
  const expected = await expectedSignature(preferenceId);
  return safeEqual(signature, expected) ? preferenceId : null;
}

function htmlResponse(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; form-action 'self'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

const pageStyle = "<style>body{font:16px/1.6 system-ui,sans-serif;max-width:38rem;margin:10vh auto;padding:0 1.25rem;color:#173b32}button{background:#173b32;color:white;border:0;border-radius:999px;padding:.8rem 1.2rem;font:inherit;cursor:pointer}</style>";

Deno.serve(async (request) => {
  const preflight = preflightResponse(request);
  if (preflight) return preflight;
  if (request.method !== "GET" && request.method !== "POST") {
    return jsonResponse(request, { error: "Method not allowed." }, 405);
  }
  let preferenceId: string | null;
  try {
    preferenceId = await parseToken(request);
  } catch {
    return htmlResponse(`<main>${pageStyle}<h1>Unsubscribe unavailable</h1><p>This email link could not be verified. Open University Hub and update your email-alert preferences.</p></main>`, 503);
  }
  if (!preferenceId) {
    return htmlResponse(`<main>${pageStyle}<h1>Invalid unsubscribe link</h1><p>This link could not be verified. Open University Hub and update your email-alert preferences.</p></main>`, 400);
  }

  if (request.method === "GET") {
    const action = new URL(request.url);
    return htmlResponse(`<main>${pageStyle}<h1>Manage opportunity emails</h1><p>Confirm to turn off opportunity alerts for this saved search. Other account emails are not affected.</p><form method="post" action="${action.pathname}?token=${encodeURIComponent(action.searchParams.get("token") ?? "")}"><button type="submit">Unsubscribe from opportunity alerts</button></form></main>`);
  }

  const admin = createAdminClient();
  const { error } = await admin
    .from("opportunity_alert_preferences")
    .update({ enabled: false, frequency: "off" })
    .eq("id", preferenceId);
  if (error) {
    return htmlResponse(`<main>${pageStyle}<h1>Unsubscribe incomplete</h1><p>We could not update this preference right now. Please try again later or change alerts in University Hub.</p></main>`, 503);
  }
  return htmlResponse(`<main>${pageStyle}<h1>You're unsubscribed</h1><p>Opportunity alerts for this saved search are now turned off.</p><p><a href="https://www.universityhub.org.uk/#work-experience">Return to University Hub</a></p></main>`);
});
