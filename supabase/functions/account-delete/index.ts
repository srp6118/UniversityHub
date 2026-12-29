import { deleteUserAccount } from "../_shared/account.ts";
import {
  createAdminClient,
  enforceRateLimit,
  jsonResponse,
  preflightResponse,
  readJsonBody,
  requireMfaIfEnrolled,
  requestErrorResponse,
  requireUser,
  writeModeratorAudit,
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
    await enforceRateLimit(admin, user.id, "account-delete", 1, 3600);
    const body = await readJsonBody(request, 4096);
    if (body?.confirmation !== "DELETE") {
      return jsonResponse(request, { error: "Type DELETE to confirm account removal." }, 400);
    }

    const { data: moderatorRole, error: roleError } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "moderator")
      .maybeSingle();
    if (roleError) throw new Error("Could not verify account permissions.");
    if (moderatorRole) {
      await requireMfaIfEnrolled(request);
      await writeModeratorAudit(admin, user.id, user.id, "moderator-account-delete");
    }
    await deleteUserAccount(admin, user.id);
    return jsonResponse(request, { deleted: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (
      message === "Unauthorized" ||
      message === "MFA_REQUIRED" ||
      message === "RATE_LIMITED" ||
      message === "REQUEST_TOO_LARGE" ||
      message === "INVALID_JSON" ||
      message === "INVALID_CONTENT_TYPE"
    ) {
      return requestErrorResponse(request, error, "Account deletion failed. Please try again.");
    }
    return jsonResponse(
      request,
      { error: message === "Unauthorized" ? message : "Account deletion failed. Please try again." },
      message === "Unauthorized" ? 401 : 500,
    );
  }
});
