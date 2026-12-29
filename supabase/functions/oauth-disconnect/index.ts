import {
  createAdminClient,
  enforceRateLimit,
  jsonResponse,
  preflightResponse,
  readJsonBody,
  requestErrorResponse,
  requireUser,
} from "../_shared/oauth.ts";

Deno.serve(async (request) => {
  const preflight = preflightResponse(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Method not allowed." }, 405);
  }

  try {
    const user = await requireUser(request);
    const admin = createAdminClient();
    await enforceRateLimit(admin, user.id, "oauth-disconnect", 10, 60);
    const body = await readJsonBody(request, 4096);
    const provider = body.provider;
    if (provider !== "google" && provider !== "microsoft" && provider !== "canvas") {
      return jsonResponse(request, { error: "Choose Google, Microsoft, or Canvas." }, 400);
    }

    const { error } = await admin.rpc("disconnect_oauth_provider", {
      p_user_id: user.id,
      p_provider: provider,
    });
    if (error) throw new Error("Could not remove the provider connection.");
    return jsonResponse(request, { disconnected: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (
      message === "Unauthorized" ||
      message === "RATE_LIMITED" ||
      message === "REQUEST_TOO_LARGE" ||
      message === "INVALID_JSON" ||
      message === "INVALID_CONTENT_TYPE"
    ) {
      return requestErrorResponse(request, error, "Could not disconnect this provider.");
    }
    return jsonResponse(
      request,
      { error: message === "Unauthorized" ? message : "Could not disconnect this provider." },
      message === "Unauthorized" ? 401 : 500,
    );
  }
});
