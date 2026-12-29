import { deleteUserAccount } from "../_shared/account.ts";
import {
  enforceRateLimit,
  jsonResponse,
  preflightResponse,
  readJsonBody,
  requestErrorResponse,
  requireModerator,
  writeModeratorAudit,
} from "../_shared/oauth.ts";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (request) => {
  const preflight = preflightResponse(request);
  if (preflight) return preflight;
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Method not allowed." }, 405);
  }

  try {
    const { user, admin } = await requireModerator(request);
    await enforceRateLimit(admin, user.id, "moderator-delete-user", 3, 3600);
    const body = await readJsonBody(request);
    const targetUserId = body?.userId;
    if (typeof targetUserId !== "string" || !UUID_PATTERN.test(targetUserId)) {
      return jsonResponse(request, { error: "Select a valid member account." }, 400);
    }
    if (body?.confirmation !== "DELETE") {
      return jsonResponse(request, { error: "Type DELETE to confirm account removal." }, 400);
    }
    if (targetUserId === user.id) {
      return jsonResponse(request, { error: "You cannot remove your own moderator account here." }, 400);
    }

    const { data: targetRole, error: roleError } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", targetUserId)
      .eq("role", "moderator")
      .maybeSingle();
    if (roleError) throw new Error("Could not verify the selected member's role.");
    if (targetRole) {
      return jsonResponse(request, { error: "Moderator accounts cannot be removed from this screen." }, 403);
    }

    await writeModeratorAudit(admin, user.id, targetUserId, "moderator-delete-user");
    await deleteUserAccount(admin, targetUserId);
    return jsonResponse(request, { deleted: true });
  } catch (error) {
    return requestErrorResponse(
      request,
      error,
      "Member account could not be removed. Check the function logs or try again.",
    );
  }
});
