import { createClient } from "npm:@supabase/supabase-js@2";
import {
  createAdminClient,
  getEnv,
  jsonResponse,
  preflightResponse,
  requireModerator,
} from "../_shared/oauth.ts";
import {
  deduplicateOpportunityPostings,
  normalizeOpportunityPosting,
  parseOpportunityBoardUrl,
} from "../_shared/opportunity-domain.js";

const MAX_BODY_BYTES = 16_384;
const MAX_SOURCE_RESPONSE_BYTES = 2_000_000;
const MAX_POSTINGS_PER_SOURCE = 500;
const MAX_SOURCE_REFRESHES_PER_TICK = 10;
const MAX_ALERTS_PER_TICK = 25;
const MAX_ITEMS_PER_EMAIL = 10;
const SOURCE_REFRESH_MS = 6 * 60 * 60 * 1000;
const ALERT_FREQUENCIES = new Set([
  "hourly",
  "daily",
  "every_2_days",
  "every_3_days",
  "weekly",
  "every_2_weeks",
  "monthly",
  "off",
]);

type SourceRecord = {
  id: string;
  provider: "greenhouse" | "lever" | "ashby";
  board_slug: string;
  board_region: "global" | "eu";
  employer_name: string;
  industry: string | null;
  board_url: string;
  enabled: boolean;
  consecutive_failures: number;
  last_attempt_at: string | null;
  next_refresh_at: string | null;
};

type AlertPreference = {
  id: string;
  user_id: string;
  saved_search_id: string;
  enabled: boolean;
  frequency: string;
  new_opportunities_only: boolean;
  deadline_reminders: boolean;
  delivery_time: string;
  timezone: string;
  created_at: string;
  last_sent_at: string | null;
  next_delivery_at: string;
};

type SearchFilters = Record<string, unknown>;

function privateJsonResponse(request: Request, body: unknown, status = 200): Response {
  const response = jsonResponse(request, body, status);
  response.headers.set("Cache-Control", "no-store");
  return response;
}

async function readJsonBody(request: Request): Promise<Record<string, unknown>> {
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  if (contentLength > MAX_BODY_BYTES) throw new RequestError("Request is too large.", 413);
  const text = await request.text();
  if (new TextEncoder().encode(text).byteLength > MAX_BODY_BYTES) {
    throw new RequestError("Request is too large.", 413);
  }
  if (!text) return {};
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new RequestError("Send a JSON object.", 400);
    }
    return body as Record<string, unknown>;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError("Send valid JSON.", 400);
  }
}

class RequestError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) {
    super(message);
  }
}

function statusForError(error: unknown): number {
  if (error instanceof RequestError) return error.status;
  const message = error instanceof Error ? error.message : "";
  if (message === "Unauthorized") return 401;
  if (message === "Forbidden" || message === "MFA_REQUIRED" || message === "MFA_ENROLL_REQUIRED") return 403;
  return 500;
}

async function requireModeratorWithMfa(request: Request) {
  const { user, admin } = await requireModerator(request);
  const authorization = request.headers.get("authorization") ?? "";
  const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) throw new Error("Unauthorized");
  const client = createClient(getEnv("SUPABASE_URL"), getEnv("SUPABASE_ANON_KEY"), {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw new Error("Could not verify moderator MFA status.");
  const enrolled = data.nextLevel === "aal2";
  const verified = data.currentLevel === "aal2";
  if (enrolled && !verified) throw new Error("MFA_REQUIRED");
  if (Deno.env.get("OPPORTUNITY_REQUIRE_MODERATOR_MFA") === "true" && !verified) {
    throw new Error(enrolled ? "MFA_REQUIRED" : "MFA_ENROLL_REQUIRED");
  }
  return { user, admin };
}

function apiUrl(source: SourceRecord): string {
  const slug = encodeURIComponent(source.board_slug);
  if (source.provider === "greenhouse") {
    return `https://boards-api.greenhouse.io/v1/boards/${slug}/jobs?content=true`;
  }
  if (source.provider === "lever") {
    const host = source.board_region === "eu" ? "api.eu.lever.co" : "api.lever.co";
    return `https://${host}/v0/postings/${slug}?mode=json`;
  }
  return `https://api.ashbyhq.com/posting-api/job-board/${slug}?includeCompensation=true`;
}

function readPostings(source: SourceRecord, payload: unknown): unknown[] {
  if (source.provider === "greenhouse") {
    if (!payload || typeof payload !== "object" || !Array.isArray((payload as { jobs?: unknown }).jobs)) {
      throw new RequestError("Source response was not a supported Greenhouse job list.", 502, "invalid_response");
    }
    return (payload as { jobs: unknown[] }).jobs;
  }
  if (source.provider === "lever") {
    if (!Array.isArray(payload)) {
      throw new RequestError("Source response was not a supported Lever job list.", 502, "invalid_response");
    }
    return payload;
  }
  if (!payload || typeof payload !== "object" || !Array.isArray((payload as { jobs?: unknown }).jobs)) {
    throw new RequestError("Source response was not a supported Ashby job list.", 502, "invalid_response");
  }
  return (payload as { jobs: unknown[] }).jobs;
}

async function fetchSourceListings(source: SourceRecord) {
  const response = await fetch(apiUrl(source), {
    headers: { Accept: "application/json" },
    redirect: "manual",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    const status = response.status;
    throw new RequestError(
      "The public job board could not be refreshed.",
      502,
      status === 429 ? "upstream_rate_limited" : status >= 500 ? "upstream_unavailable" : "upstream_rejected",
    );
  }
  const declaredLength = Number(response.headers.get("content-length") ?? 0);
  if (declaredLength > MAX_SOURCE_RESPONSE_BYTES) {
    throw new RequestError("Source response exceeded the size limit.", 502, "response_too_large");
  }
  if (!response.body) {
    throw new RequestError("Source response body was empty.", 502, "invalid_response");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_SOURCE_RESPONSE_BYTES) {
      await reader.cancel();
      throw new RequestError("Source response exceeded the size limit.", 502, "response_too_large");
    }
    chunks.push(value);
  }
  const buffer = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const text = new TextDecoder().decode(buffer);
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new RequestError("Source returned invalid JSON.", 502, "invalid_json");
  }
  const postings = readPostings(source, payload);
  if (postings.length > MAX_POSTINGS_PER_SOURCE) {
    throw new RequestError("Source exceeds the supported listing limit.", 502, "listing_limit_exceeded");
  }
  const normalized = postings
    .map((posting) => normalizeOpportunityPosting(source, posting))
    .filter((posting): posting is Record<string, unknown> => Boolean(posting));
  return deduplicateOpportunityPostings(normalized);
}

function backoffMs(failures: number): number {
  return Math.min(24 * 60 * 60 * 1000, 10 * 60 * 1000 * 2 ** Math.min(failures, 7));
}

async function runSourceRefresh(
  admin: ReturnType<typeof createAdminClient>,
  sourceId: string,
  force: boolean,
) {
  const { data: claimedRows, error: claimError } = await admin.rpc("claim_opportunity_source_refresh", {
    p_source_id: sourceId,
    p_force: force,
  });
  if (claimError) throw new Error("Could not claim the source refresh.");
  const source = (claimedRows as SourceRecord[] | null)?.[0];
  if (!source) return { sourceId, status: "skipped" };

  const { data: run, error: runError } = await admin
    .from("opportunity_source_runs")
    .insert({ source_id: source.id, status: "running" })
    .select("id")
    .single();
  if (runError || !run) throw new Error("Could not record the source refresh.");

  try {
    const listings = await fetchSourceListings(source);
    const { data: counts, error: applyError } = await admin.rpc("apply_opportunity_source_batch", {
      p_source_id: source.id,
      p_items: listings,
    });
    if (applyError) throw new RequestError("The source listing batch could not be saved.", 500, "storage_failed");
    const now = new Date().toISOString();
    const { error: sourceUpdateError } = await admin
      .from("opportunity_sources")
      .update({
        last_success_at: now,
        consecutive_failures: 0,
        next_refresh_at: new Date(Date.now() + SOURCE_REFRESH_MS).toISOString(),
        updated_at: now,
      })
      .eq("id", source.id);
    if (sourceUpdateError) throw new Error("Could not update source health.");
    const countValues = counts as { inserted?: number; updated?: number; closed?: number } | null;
    const { error: finishError } = await admin
      .from("opportunity_source_runs")
      .update({
        status: "succeeded",
        finished_at: now,
        discovered_count: listings.length,
        inserted_count: countValues?.inserted ?? 0,
        updated_count: countValues?.updated ?? 0,
      })
      .eq("id", run.id);
    if (finishError) throw new Error("Could not finish the source run.");
    return {
      sourceId: source.id,
      status: "succeeded",
      discovered: listings.length,
      inserted: countValues?.inserted ?? 0,
      updated: countValues?.updated ?? 0,
      closed: countValues?.closed ?? 0,
    };
  } catch (error) {
    const failureCode = error instanceof RequestError
      ? error.code ?? "source_refresh_failed"
      : error instanceof DOMException && error.name === "TimeoutError"
        ? "upstream_timeout"
        : "source_refresh_failed";
    const nextFailures = source.consecutive_failures + 1;
    const now = new Date().toISOString();
    const [sourceFailure, runFailure] = await Promise.all([
      admin.from("opportunity_sources").update({
        consecutive_failures: nextFailures,
        next_refresh_at: new Date(Date.now() + backoffMs(nextFailures)).toISOString(),
        updated_at: now,
      }).eq("id", source.id),
      admin.from("opportunity_source_runs").update({
        status: "failed",
        finished_at: now,
        failure_code: failureCode,
        failure_message: failureCode,
      }).eq("id", run.id),
    ]);
    if (sourceFailure.error || runFailure.error) {
      throw new Error("Could not record the failed source refresh.");
    }
    console.warn("Opportunity source refresh failed", source.provider, failureCode);
    return { sourceId: source.id, status: "failed", error: failureCode };
  }
}

function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
  };
}

function localTimeAsUtc(parts: { year: number; month: number; day: number; hour: number; minute: number }, timeZone: string) {
  const target = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  let candidate = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const actual = zonedParts(new Date(candidate), timeZone);
    const represented = Date.UTC(actual.year, actual.month - 1, actual.day, actual.hour, actual.minute);
    candidate += target - represented;
  }
  return new Date(candidate);
}

function nextDeliveryAt(preference: AlertPreference, from = new Date()): string {
  if (preference.frequency === "hourly") return new Date(from.getTime() + 60 * 60 * 1000).toISOString();
  const timezone = preference.timezone || "Europe/London";
  const localNow = zonedParts(from, timezone);
  const [hour, minute] = String(preference.delivery_time || "09:00").split(":").map(Number);
  let date = new Date(Date.UTC(localNow.year, localNow.month - 1, localNow.day));
  const days = {
    daily: 1,
    every_2_days: 2,
    every_3_days: 3,
    weekly: 7,
    every_2_weeks: 14,
    monthly: 0,
  }[preference.frequency] ?? 1;
  if (preference.frequency === "monthly") date.setUTCMonth(date.getUTCMonth() + 1);
  else date.setUTCDate(date.getUTCDate() + (days === 1 ? 0 : days));
  let candidate = localTimeAsUtc({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
    hour: Number.isFinite(hour) ? hour : 9,
    minute: Number.isFinite(minute) ? minute : 0,
  }, timezone);
  if (candidate.getTime() <= from.getTime()) {
    if (preference.frequency === "monthly") date.setUTCMonth(date.getUTCMonth() + 1);
    else date.setUTCDate(date.getUTCDate() + days);
    candidate = localTimeAsUtc({
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: Number.isFinite(hour) ? hour : 9,
      minute: Number.isFinite(minute) ? minute : 0,
    }, timezone);
  }
  return candidate.toISOString();
}

function escapeHtml(value: string): string {
  const entities: Record<string, string> = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  };
  return value.replace(/[&<>"']/g, (character) => entities[character]);
}

function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

async function makeUnsubscribeToken(preferenceId: string): Promise<string> {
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
  return `${preferenceId}.${base64Url(new Uint8Array(signature))}`;
}

async function sendAlertDigest(
  admin: ReturnType<typeof createAdminClient>,
  preference: AlertPreference,
  searchName: string,
  filters: SearchFilters,
) {
  const emailKey = Deno.env.get("RESEND_API_KEY")?.trim();
  const unsubscribeSecret = Deno.env.get("OPPORTUNITY_UNSUBSCRIBE_SECRET")?.trim();
  if (!emailKey || !unsubscribeSecret) return { status: "email_not_configured" };

  const now = new Date();
  const cycleKey = preference.frequency === "hourly"
    ? now.toISOString().slice(0, 13)
    : now.toISOString().slice(0, 10);
  const { data: searchResults, error: searchError } = await admin.rpc("search_opportunities", {
    p_search: "",
    p_filters: filters,
    p_limit: 50,
    p_offset: 0,
    p_user_id: preference.user_id,
  });
  if (searchError) throw new Error("Could not search matching opportunities.");
  const matching = (searchResults ?? []) as Array<Record<string, unknown>>;
  const opportunities = preference.new_opportunities_only
    ? matching.filter((item) => new Date(String(item.first_seen_at)).getTime() > new Date(preference.created_at).getTime())
    : matching;
  const dueDeadlineItems = preference.deadline_reminders
    ? matching.filter((item) => {
      const deadline = item.application_deadline;
      if (typeof deadline !== "string") return false;
      const date = new Date(`${deadline}T00:00:00Z`);
      const days = Math.ceil((date.getTime() - Date.now()) / 86_400_000);
      return days >= 0 && days <= 3;
    }).slice(0, MAX_ITEMS_PER_EMAIL)
    : [];
  const scheduledItems = [
    ...dueDeadlineItems.map((opportunity) => ({
      opportunity,
      kind: "deadline_reminder",
      eventKey: `${String(opportunity.application_deadline)}:${String(opportunity.id)}`,
    })),
    ...opportunities.map((opportunity) => ({
      opportunity,
      kind: preference.new_opportunities_only ? "new_opportunity" : "digest",
      eventKey: preference.new_opportunities_only
        ? `${String(opportunity.first_seen_at)}:${String(opportunity.id)}`
        : `${cycleKey}:${String(opportunity.id)}`,
    })),
  ].filter((item, index, list) =>
    list.findIndex((other) => other.opportunity.id === item.opportunity.id) === index
  );
  const deliveryIds = new Set<string>();

  for (const { opportunity, kind, eventKey } of scheduledItems) {
    const id = String(opportunity.id);
    let deliveryId: string | null = null;
    const { data: created, error: insertError } = await admin
      .from("opportunity_email_deliveries")
      .insert({
        preference_id: preference.id,
        opportunity_id: id,
        delivery_kind: kind,
        event_key: eventKey,
      })
      .select("id")
      .maybeSingle();
    if (insertError?.code === "23505") {
      const { data: existing, error: readError } = await admin
        .from("opportunity_email_deliveries")
        .select("id")
        .eq("preference_id", preference.id)
        .eq("delivery_kind", kind)
        .eq("event_key", eventKey)
        .maybeSingle();
      if (readError) throw new Error("Could not check opportunity email history.");
      deliveryId = existing?.id ?? null;
    } else if (insertError) {
      throw new Error("Could not record opportunity email history.");
    } else {
      deliveryId = created?.id ?? null;
    }
    if (deliveryId) deliveryIds.add(deliveryId);
  }

  const claimed = [];
  for (const id of deliveryIds) {
    if (claimed.length >= MAX_ITEMS_PER_EMAIL) break;
    const { data, error } = await admin.rpc("claim_opportunity_email_delivery", {
      p_delivery_id: id,
    });
    if (error) throw new Error("Could not claim opportunity email delivery.");
    if (data) claimed.push(String(data));
  }
  if (!claimed.length) return { status: "nothing_due" };

  const { data: claimedDeliveries, error: deliveryReadError } = await admin
    .from("opportunity_email_deliveries")
    .select("id, opportunity_id, delivery_kind")
    .in("id", claimed);
  if (deliveryReadError) throw new Error("Could not read claimed opportunity email items.");
  const matchingById = new Map(matching.map((opportunity) => [opportunity.id, opportunity]));
  const includeIds = new Set((claimedDeliveries ?? []).map((delivery) => delivery.opportunity_id));
  const included = [...includeIds]
    .map((id) => matchingById.get(id))
    .filter((opportunity): opportunity is Record<string, unknown> => Boolean(opportunity));
  const missingDeliveryIds = (claimedDeliveries ?? [])
    .filter((delivery) => !matchingById.has(delivery.opportunity_id))
    .map((delivery) => delivery.id);
  for (const id of missingDeliveryIds) {
    await admin.rpc("complete_opportunity_email_delivery", { p_delivery_id: id, p_sent: true });
  }
  const sendableIds = claimed.filter((id) => !missingDeliveryIds.includes(id));
  if (!included.length || !sendableIds.length) {
    for (const id of sendableIds) {
      await admin.rpc("complete_opportunity_email_delivery", { p_delivery_id: id, p_sent: true });
    }
    return { status: "nothing_due" };
  }
  const { data: accountData, error: accountError } = await admin.auth.admin.getUserById(preference.user_id);
  const recipient = accountData.user?.email;
  if (accountError || !recipient) {
    await admin.from("opportunity_email_deliveries").update({
      status: "failed",
      next_attempt_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }).in("id", sendableIds).eq("status", "sending");
    return { status: "email_address_required" };
  }
  const orderedSendableIds = [...sendableIds].sort();
  const idempotencyBytes = new TextEncoder().encode(`${preference.id}:${orderedSendableIds.join(",")}`);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", idempotencyBytes));
  const idempotencyKey = `opportunity-${base64Url(digest)}`;
  const { data: reserved, error: budgetError } = await admin.rpc("reserve_opportunity_email_budget", {
    p_user_id: preference.user_id,
    p_batch_key: idempotencyKey,
  });
  if (budgetError) throw new Error("Could not reserve the opportunity email budget.");
  if (!reserved) {
    await admin.from("opportunity_email_deliveries").update({
      status: "failed",
      next_attempt_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    }).in("id", sendableIds).eq("status", "sending");
    return { status: "daily_limit_reached" };
  }
  const { error: batchError } = await admin
    .from("opportunity_email_deliveries")
    .update({ email_batch_key: idempotencyKey })
    .in("id", sendableIds)
    .eq("status", "sending");
  if (batchError) throw new Error("Could not reserve the email delivery budget.");

  const configuredAppUrl = Deno.env.get("APP_URL")?.trim() || "https://www.universityhub.org.uk";
  let appUrl: string;
  try {
    const parsedAppUrl = new URL(configuredAppUrl);
    if (parsedAppUrl.protocol !== "https:" || parsedAppUrl.username || parsedAppUrl.password) {
      throw new Error("Invalid app URL.");
    }
    appUrl = parsedAppUrl.origin;
  } catch {
    throw new Error("APP_URL must be a valid HTTPS origin.");
  }
  const unsubscribeUrl = `${getEnv("SUPABASE_URL")}/functions/v1/opportunity-unsubscribe?token=${encodeURIComponent(await makeUnsubscribeToken(preference.id))}`;
  const from = Deno.env.get("OPPORTUNITY_ALERT_FROM")?.trim() ||
    "University Hub <noreply@universityhub.org.uk>";
  const items = included.map((item) => {
    const title = String(item.title ?? "Opportunity");
    const employer = String(item.employer_name ?? "Employer not specified");
    const location = String(item.location ?? "Location unknown");
    const deadline = typeof item.application_deadline === "string"
      ? new Date(`${item.application_deadline}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC" })
      : "Unknown";
    const url = String(item.official_url);
    return {
      text: `- ${title} at ${employer} | ${location} | Deadline: ${deadline}\n  Apply: ${url}`,
      html: `<li><strong>${escapeHtml(title)}</strong> at ${escapeHtml(employer)}<br>${escapeHtml(location)} · Deadline: ${escapeHtml(deadline)}<br><a href="${escapeHtml(url)}">Apply on the official employer site</a></li>`,
    };
  });
  const subject = `${items.length} opportunit${items.length === 1 ? "y" : "ies"} for ${searchName}`;
  const text = `New opportunities matching “${searchName}”:\n\n${items.map((item) => item.text).join("\n\n")}\n\nOpen your Work Experience page: ${appUrl}/#work-experience\nManage email preferences: ${appUrl}/#work-experience\nUnsubscribe: ${unsubscribeUrl}`;
  const html = `<p>Opportunities matching <strong>${escapeHtml(searchName)}</strong>:</p><ul>${items.map((item) => item.html).join("")}</ul><p><a href="${escapeHtml(`${appUrl}/#work-experience`)}">Open Work Experience in University Hub</a></p><p><a href="${escapeHtml(`${appUrl}/#work-experience`)}">Manage email preferences</a> · <a href="${escapeHtml(unsubscribeUrl)}">Unsubscribe</a></p>`;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${emailKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
        "List-Unsubscribe": `<${unsubscribeUrl}>`,
        "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
      },
      body: JSON.stringify({ from, to: [recipient], subject, text, html }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("Resend could not deliver opportunity alerts.");
    for (const id of sendableIds) {
      const { error } = await admin.rpc("complete_opportunity_email_delivery", { p_delivery_id: id, p_sent: true });
      if (error) throw new Error("Could not record opportunity email delivery.");
    }
    return { status: "sent", count: items.length };
  } catch (error) {
    for (const id of sendableIds) {
      await admin.rpc("complete_opportunity_email_delivery", { p_delivery_id: id, p_sent: false });
    }
    throw error;
  }
}

async function processDueAlerts(admin: ReturnType<typeof createAdminClient>) {
  const now = new Date().toISOString();
  const { data: preferences, error } = await admin
    .from("opportunity_alert_preferences")
    .select("id, user_id, saved_search_id, enabled, frequency, new_opportunities_only, deadline_reminders, delivery_time, timezone, created_at, last_sent_at, next_delivery_at")
    .eq("enabled", true)
    .neq("frequency", "off")
    .lte("next_delivery_at", now)
    .order("next_delivery_at", { ascending: true })
    .limit(MAX_ALERTS_PER_TICK);
  if (error) throw new Error("Could not load due opportunity alert preferences.");
  const results = [];

  for (const row of (preferences ?? []) as AlertPreference[]) {
    const { data: savedSearch, error: searchError } = await admin
      .from("opportunity_saved_searches")
      .select("name, filters")
      .eq("id", row.saved_search_id)
      .eq("user_id", row.user_id)
      .maybeSingle();
    if (searchError || !savedSearch) {
      results.push({ preferenceId: row.id, status: "saved_search_unavailable" });
      continue;
    }
    try {
      const result = await sendAlertDigest(admin, row, savedSearch.name, savedSearch.filters as SearchFilters);
      const nowAt = new Date().toISOString();
      const { error: updateError } = await admin
        .from("opportunity_alert_preferences")
        .update({
          last_checked_at: nowAt,
          last_sent_at: result.status === "sent" ? nowAt : row.last_sent_at,
          next_delivery_at: nextDeliveryAt(row),
        })
        .eq("id", row.id);
      if (updateError) throw new Error("Could not schedule the next opportunity alert.");
      results.push({ preferenceId: row.id, ...result });
    } catch (error) {
      const nowAt = new Date().toISOString();
      await admin.from("opportunity_alert_preferences")
        .update({ last_checked_at: nowAt, next_delivery_at: nextDeliveryAt(row) })
        .eq("id", row.id);
      console.warn("Opportunity alert delivery failed", error instanceof RequestError ? error.code : "delivery_failed");
      results.push({ preferenceId: row.id, status: "failed" });
    }
  }
  return results;
}

async function runScheduledTick(admin: ReturnType<typeof createAdminClient>) {
  const now = new Date().toISOString();
  const { data: dueSources, error } = await admin
    .from("opportunity_sources")
    .select("id")
    .eq("enabled", true)
    .or(`next_refresh_at.is.null,next_refresh_at.lte.${now}`)
    .order("next_refresh_at", { ascending: true, nullsFirst: true })
    .limit(MAX_SOURCE_REFRESHES_PER_TICK);
  if (error) throw new Error("Could not load scheduled opportunity sources.");
  const sourceResults = [];
  for (const source of dueSources ?? []) {
    sourceResults.push(await runSourceRefresh(admin, source.id, false));
  }
  const alertResults = await processDueAlerts(admin);
  return {
    refreshed: sourceResults.filter((item) => item.status === "succeeded").length,
    failedSources: sourceResults.filter((item) => item.status === "failed").length,
    skippedSources: sourceResults.filter((item) => item.status === "skipped").length,
    alerts: alertResults.filter((item) => item.status === "sent").length,
    emailConfigurationRequired: alertResults.filter((item) => item.status === "email_not_configured").length,
  };
}

function validIndustry(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim().replace(/\s+/g, " ");
  if (!clean) return null;
  if (clean.length > 100) throw new RequestError("Industry names must be 100 characters or fewer.", 400);
  return clean;
}

function validName(value: unknown): string {
  if (typeof value !== "string") throw new RequestError("Enter an employer name.", 400);
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 120) throw new RequestError("Employer names must be 1–120 characters.", 400);
  return name;
}

async function writeAudit(
  admin: ReturnType<typeof createAdminClient>,
  actorId: string,
  action: string,
  sourceId?: string,
  opportunityId?: string,
  details: Record<string, unknown> = {},
) {
  const { error } = await admin.from("opportunity_audit_log").insert({
    actor_id: actorId,
    action,
    source_id: sourceId ?? null,
    opportunity_id: opportunityId ?? null,
    details,
  });
  if (error) throw new Error("Could not record the moderator action.");
}

async function adminAction(request: Request, body: Record<string, unknown>) {
  const { user, admin } = await requireModeratorWithMfa(request);
  const action = body.action;
  if (action === "list_admin") {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const [sources, runs, questionable, active, totals, sentEmails, failedEmails] = await Promise.all([
      admin.from("opportunity_sources")
        .select("id, provider, board_slug, board_region, employer_name, industry, board_url, enabled, created_at, last_attempt_at, last_success_at, next_refresh_at, consecutive_failures")
        .order("employer_name")
        .limit(100),
      admin.from("opportunity_source_runs")
        .select("id, source_id, status, started_at, finished_at, discovered_count, inserted_count, updated_count, failure_code")
        .order("started_at", { ascending: false })
        .limit(100),
      admin.from("opportunities")
        .select("id, employer_name, title, opportunity_type, location, official_url, source_name, last_verified_at")
        .eq("review_status", "questionable")
        .order("last_verified_at", { ascending: false })
        .limit(50),
      admin.from("opportunities")
        .select("id", { count: "exact", head: true })
        .eq("status", "open")
        .eq("review_status", "approved"),
      admin.from("opportunity_sources")
        .select("id", { count: "exact", head: true })
        .eq("enabled", true),
      admin.from("opportunity_email_deliveries")
        .select("id", { count: "exact", head: true })
        .eq("status", "sent")
        .gte("created_at", thirtyDaysAgo),
      admin.from("opportunity_email_deliveries")
        .select("id", { count: "exact", head: true })
        .eq("status", "failed")
        .gte("created_at", thirtyDaysAgo),
    ]);
    if (
      sources.error ||
      runs.error ||
      questionable.error ||
      active.error ||
      totals.error ||
      sentEmails.error ||
      failedEmails.error
    ) {
      throw new Error("Could not load opportunity source health.");
    }
    return {
      sources: sources.data ?? [],
      runs: runs.data ?? [],
      questionable: questionable.data ?? [],
      activeOpportunities: active.count ?? 0,
      enabledSources: totals.count ?? 0,
      sentEmailsLast30Days: sentEmails.count ?? 0,
      failedEmailsLast30Days: failedEmails.count ?? 0,
    };
  }

  if (action === "add_source") {
    let board;
    try {
      board = parseOpportunityBoardUrl(String(body.boardUrl ?? ""));
    } catch (error) {
      throw new RequestError(error instanceof Error ? error.message : "Enter a supported official job-board URL.", 400);
    }
    const employer = validName(body.employerName);
    const { data: source, error } = await admin
      .from("opportunity_sources")
      .insert({
        provider: board.provider,
        board_slug: board.slug,
        board_region: board.region,
        employer_name: employer,
        industry: validIndustry(body.industry),
        board_url: board.boardUrl,
        enabled: true,
        created_by: user.id,
      })
      .select("id")
      .single();
    if (error?.code === "23505") throw new RequestError("That employer board is already configured.", 409);
    if (error || !source) throw new Error("Could not add the opportunity source.");
    await writeAudit(admin, user.id, "source_added", source.id, undefined, { provider: board.provider });
    const refresh = await runSourceRefresh(admin, source.id, true);
    return { sourceId: source.id, refresh };
  }

  if (action === "set_source") {
    if (typeof body.sourceId !== "string" || typeof body.enabled !== "boolean") {
      throw new RequestError("Choose a source and whether it should be enabled.", 400);
    }
    const { data: updatedSource, error } = await admin
      .from("opportunity_sources")
      .update({ enabled: body.enabled, updated_at: new Date().toISOString() })
      .eq("id", body.sourceId)
      .select("id")
      .maybeSingle();
    if (error) throw new Error("Could not update the source.");
    if (!updatedSource) throw new RequestError("That source no longer exists.", 404);
    await writeAudit(admin, user.id, body.enabled ? "source_enabled" : "source_disabled", body.sourceId);
    return { updated: true };
  }

  if (action === "refresh_source") {
    if (typeof body.sourceId !== "string") throw new RequestError("Choose a source to refresh.", 400);
    const result = await runSourceRefresh(admin, body.sourceId, true);
    if (result.status === "skipped") throw new RequestError("This source was refreshed recently. Try again in a few minutes.", 429);
    await writeAudit(admin, user.id, "source_refreshed", body.sourceId);
    return result;
  }

  if (action === "review_listing") {
    const statuses = new Set(["approved", "questionable", "removed"]);
    if (typeof body.opportunityId !== "string" || typeof body.reviewStatus !== "string" || !statuses.has(body.reviewStatus)) {
      throw new RequestError("Choose a valid listing review action.", 400);
    }
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 300) : "";
    const { data: listing, error: listingError } = await admin
      .from("opportunities")
      .select("id, status, application_deadline")
      .eq("id", body.opportunityId)
      .maybeSingle();
    if (listingError) throw new Error("Could not load the listing to review.");
    if (!listing) throw new RequestError("That listing no longer exists.", 404);
    const patch: Record<string, unknown> = {
      review_status: body.reviewStatus,
      updated_at: new Date().toISOString(),
    };
    if (body.reviewStatus === "removed") {
      patch.status = "withdrawn";
      patch.closed_at = new Date().toISOString();
    } else if (
      body.reviewStatus === "approved" &&
      (!listing.application_deadline || listing.application_deadline >= new Date().toISOString().slice(0, 10))
    ) {
      const { data: activeListing, error: activeError } = await admin
        .from("opportunity_source_listings")
        .select("source_id")
        .eq("opportunity_id", body.opportunityId)
        .eq("listing_status", "open")
        .limit(1);
      if (activeError) throw new Error("Could not verify the listing source.");
      if ((activeListing ?? []).length > 0) {
        patch.status = "open";
        patch.closed_at = null;
      }
    }
    const { error } = await admin
      .from("opportunities")
      .update(patch)
      .eq("id", body.opportunityId);
    if (error) throw new Error("Could not update the listing review.");
    await writeAudit(admin, user.id, `listing_${body.reviewStatus}`, undefined, body.opportunityId, {
      note,
    });
    return { updated: true };
  }

  throw new RequestError("Choose a supported moderator action.", 400);
}

async function verifyJobToken(request: Request): Promise<boolean> {
  const expected = Deno.env.get("OPPORTUNITY_JOB_TOKEN")?.trim();
  const supplied = request.headers.get("x-opportunity-job-token") ?? "";
  if (!expected || !supplied || expected.length !== supplied.length) return false;
  const expectedBytes = new TextEncoder().encode(expected);
  const suppliedBytes = new TextEncoder().encode(supplied);
  let difference = 0;
  for (let index = 0; index < expectedBytes.length; index += 1) {
    difference |= expectedBytes[index] ^ suppliedBytes[index];
  }
  return difference === 0;
}

Deno.serve(async (request) => {
  const preflight = preflightResponse(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return privateJsonResponse(request, { error: "Method not allowed." }, 405);
  }
  try {
    const body = await readJsonBody(request);
    if (request.headers.has("x-opportunity-job-token")) {
      if (!await verifyJobToken(request)) {
        return privateJsonResponse(request, { error: "Unauthorized." }, 401);
      }
      if (body.action !== "scheduled") {
        return privateJsonResponse(request, { error: "Unsupported scheduled action." }, 400);
      }
      const result = await runScheduledTick(createAdminClient());
      return privateJsonResponse(request, result);
    }
    const result = await adminAction(request, body);
    return privateJsonResponse(request, result);
  } catch (error) {
    const status = statusForError(error);
    const message = error instanceof RequestError
      ? error.message
      : error instanceof Error && ["Unauthorized", "Forbidden", "MFA_REQUIRED", "MFA_ENROLL_REQUIRED"].includes(error.message)
        ? error.message
        : status === 403
          ? "Moderator access requires additional verification."
          : "The opportunity action could not be completed.";
    const code = error instanceof RequestError
      ? error.code
      : error instanceof Error && error.message === "MFA_REQUIRED"
        ? "mfa_required"
        : error instanceof Error && error.message === "MFA_ENROLL_REQUIRED"
          ? "mfa_enroll_required"
          : undefined;
    return privateJsonResponse(request, { error: message, ...(code ? { code } : {}) }, status);
  }
});
