import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import test from "node:test";
import { createClient } from "@supabase/supabase-js";

const supabaseUrl = process.env.SUPABASE_URL ?? process.env.API_URL;
const anonKey = process.env.SUPABASE_ANON_KEY ?? process.env.ANON_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SERVICE_ROLE_KEY;
const localUrl = (() => {
  try {
    return ["localhost", "127.0.0.1", "::1"].includes(new URL(supabaseUrl).hostname);
  } catch {
    return false;
  }
})();
const integrationEnabled = process.env.SUPABASE_SECURITY_TESTS === "1" &&
  Boolean(supabaseUrl && anonKey && serviceRoleKey && localUrl);
const emailSuffix = `${Date.now()}-${randomUUID().slice(0, 8)}@example.test`;
const syntheticPassword = `UHub-test-${randomUUID()}-9!`;

function assertNoRows(result) {
  if (result.error) return;
  assert.equal(result.data?.length ?? 0, 0);
}

function currentTotp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const character of secret.toUpperCase()) {
    if (character === "=") break;
    const value = alphabet.indexOf(character);
    if (value < 0) throw new Error("Supabase returned an invalid TOTP secret.");
    bits += value.toString(2).padStart(5, "0");
  }
  const key = Buffer.from(
    bits.match(/.{8}/g)?.map((byte) => Number.parseInt(byte, 2)) ?? [],
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

test("synthetic accounts cannot cross private-data or privilege boundaries", {
  skip: integrationEnabled ? false : "Requires a local Supabase test stack and explicit opt-in.",
}, async () => {
  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const userClient = () => createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const createdUsers = [];
  let uploadedPath = null;

  try {
    const accounts = [];
    for (const suffix of ["a", "b"]) {
      const email = `security-${suffix}-${emailSuffix}`;
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password: syntheticPassword,
        email_confirm: true,
        user_metadata: { full_name: `Synthetic ${suffix.toUpperCase()}` },
      });
      assert.ifError(error);
      createdUsers.push(data.user.id);
      const client = userClient();
      const { data: sessionData, error: signInError } = await client.auth.signInWithPassword({
        email,
        password: syntheticPassword,
      });
      assert.ifError(signInError);
      assert.ok(sessionData.session?.access_token);
      accounts.push({ id: data.user.id, email, client });
    }

    const [accountA, accountB] = accounts;
    const { error: profileUpdateError } = await accountA.client
      .from("profiles")
      .update({ full_name: "Synthetic A Updated" })
      .eq("id", accountA.id);
    assert.ifError(profileUpdateError);
    const ownProfile = await accountA.client.from("profiles").select("id").eq("id", accountA.id);
    assert.ifError(ownProfile.error);
    assert.equal(ownProfile.data.length, 1);
    assertNoRows(await accountB.client.from("profiles").select("id").eq("id", accountA.id));
    const { data: crossProfileUpdate, error: crossProfileUpdateError } = await accountB.client
      .from("profiles")
      .update({ full_name: "Attempted cross-account profile update" })
      .eq("id", accountA.id)
      .select("id");
    assert.ifError(crossProfileUpdateError);
    assert.equal(crossProfileUpdate.length, 0);

    const { data: record, error: recordError } = await accountA.client
      .from("workspace_records")
      .insert({
        user_id: accountA.id,
        provider: "uploads",
        record_type: "security-test",
        title: "Synthetic private record",
      })
      .select("id")
      .single();
    assert.ifError(recordError);
    assertNoRows(await accountB.client.from("workspace_records").select("id").eq("id", record.id));
    const { data: crossUpdate, error: crossUpdateError } = await accountB.client
      .from("workspace_records")
      .update({ title: "Attempted cross-account update" })
      .eq("id", record.id)
      .select("id");
    assert.ifError(crossUpdateError);
    assert.equal(crossUpdate.length, 0);
    const { data: crossDelete, error: crossDeleteError } = await accountB.client
      .from("workspace_records")
      .delete()
      .eq("id", record.id)
      .select("id");
    assert.ifError(crossDeleteError);
    assert.equal(crossDelete.length, 0);
    const { error: forgedOwnerError } = await accountA.client.from("workspace_records").insert({
      user_id: accountB.id,
      provider: "uploads",
      record_type: "security-test",
      title: "Forged owner",
    });
    assert.ok(forgedOwnerError);

    const { error: studentProfileError } = await admin.from("student_profiles").insert({
      user_id: accountA.id,
      institution: "Synthetic University",
    });
    assert.ifError(studentProfileError);
    assert.equal(
      (await accountA.client.from("student_profiles").select("user_id").eq("user_id", accountA.id)).data.length,
      1,
    );
    assertNoRows(await accountB.client.from("student_profiles").select("user_id").eq("user_id", accountA.id));
    const { data: crossStudentUpdate, error: crossStudentUpdateError } = await accountB.client
      .from("student_profiles")
      .update({ institution: "Attempted cross-account update" })
      .eq("user_id", accountA.id)
      .select("user_id");
    assert.ifError(crossStudentUpdateError);
    assert.equal(crossStudentUpdate.length, 0);
    const { error: sectorError } = await admin.from("student_sector_preferences").insert({
      user_id: accountA.id,
      normalized_name: "synthetic research",
      sector_name: "Synthetic Research",
      preference: "preferred",
      preference_rank: 1,
    });
    assert.ifError(sectorError);
    assertNoRows(
      await accountB.client.from("student_sector_preferences").select("user_id")
        .eq("user_id", accountA.id),
    );

    const today = new Date().toISOString().slice(0, 10);
    const monday = new Date(`${today}T00:00:00.000Z`);
    monday.setUTCDate(monday.getUTCDate() - ((monday.getUTCDay() + 6) % 7));
    const periodStart = monday.toISOString().slice(0, 10);
    const { data: budget, error: budgetError } = await admin.from("budget_periods").insert({
      user_id: accountA.id,
      period_type: "weekly",
      period_start: periodStart,
      limit_cents: 50000,
    }).select("id").single();
    assert.ifError(budgetError);
    const { error: expenseError } = await admin.from("budget_expenses").insert({
      user_id: accountA.id,
      amount_cents: 1250,
      spent_on: today,
      category: "food",
    });
    assert.ifError(expenseError);
    assertNoRows(
      await accountB.client.from("budget_periods").select("id")
        .eq("user_id", accountA.id),
    );
    const { data: crossBudgetUpdate, error: crossBudgetUpdateError } = await accountB.client
      .from("budget_periods")
      .update({ limit_cents: 1 })
      .eq("id", budget.id)
      .select("id");
    assert.ifError(crossBudgetUpdateError);
    assert.equal(crossBudgetUpdate.length, 0);
    const { data: crossBudgetDelete, error: crossBudgetDeleteError } = await accountB.client
      .from("budget_periods")
      .delete()
      .eq("id", budget.id)
      .select("id");
    assert.ifError(crossBudgetDeleteError);
    assert.equal(crossBudgetDelete.length, 0);
    assertNoRows(
      await accountB.client.from("budget_expenses").select("user_id")
        .eq("user_id", accountA.id),
    );

    const { error: noteError } = await admin.from("lecture_notes").insert({
      user_id: accountA.id,
      title: "Synthetic lecture",
      duration_seconds: 30,
      transcript: "Synthetic private transcript.",
    });
    assert.ifError(noteError);
    assertNoRows(
      await accountB.client.from("lecture_notes").select("user_id")
        .eq("user_id", accountA.id),
    );

    const { error: connectionError } = await admin.from("connections").insert({
      user_id: accountA.id,
      provider: "google_drive",
      account_label: "synthetic@example.test",
    });
    assert.ifError(connectionError);
    assertNoRows(await accountB.client.from("connections").select("user_id").eq("user_id", accountA.id));

    const { error: oauthTokenError } = await admin.from("oauth_tokens").insert({
      user_id: accountA.id,
      provider: "canvas",
      encrypted_payload: "synthetic-ciphertext",
    });
    assert.ifError(oauthTokenError);
    const { error: aiTokenError } = await admin.from("ai_provider_tokens").insert({
      user_id: accountA.id,
      provider: "openai",
      encrypted_payload: "synthetic-ciphertext",
    });
    assert.ifError(aiTokenError);
    assert.ok((await accountA.client.from("oauth_tokens").select("encrypted_payload")).error);
    assert.ok((await accountA.client.from("ai_provider_tokens").select("encrypted_payload")).error);

    const { error: roleEscalationError } = await accountA.client.from("user_roles").insert({
      user_id: accountA.id,
      role: "moderator",
    });
    assert.ok(roleEscalationError);
    const { error: announcementError } = await accountA.client.from("shared_announcements").insert({
      title: "Synthetic announcement",
      body: "Synthetic",
      created_by: accountA.id,
    });
    assert.ok(announcementError);
    const { data: moderatorFlag, error: moderatorCheckError } = await accountA.client.rpc("is_moderator");
    assert.ifError(moderatorCheckError);
    assert.equal(moderatorFlag, false);
    assert.ok((await accountA.client.from("security_audit_events").select("id")).error);
    assert.ok((await accountA.client.rpc("consume_security_rate_limit", {
      p_user_id: accountA.id,
      p_action: "assistant-chat",
      p_limit: 1,
      p_window_seconds: 60,
    })).error);
    assert.equal(
      (await admin.rpc("consume_security_rate_limit", {
        p_user_id: accountA.id,
        p_action: "assistant-chat",
        p_limit: 1,
        p_window_seconds: 60,
      })).data,
      true,
    );
    assert.equal(
      (await admin.rpc("consume_security_rate_limit", {
        p_user_id: accountA.id,
        p_action: "assistant-chat",
        p_limit: 1,
        p_window_seconds: 60,
      })).data,
      false,
    );

    const { error: grantSyntheticModeratorError } = await admin.from("user_roles").insert({
      user_id: accountB.id,
      role: "moderator",
    });
    assert.ifError(grantSyntheticModeratorError);

    const { data: enrolledFactor, error: enrollError } = await accountB.client.auth.mfa.enroll({
      factorType: "totp",
      friendlyName: "Local security test",
    });
    assert.ifError(enrollError);

    const { data: enrollmentChallenge, error: enrollmentChallengeError } = await accountB.client.auth.mfa
      .challenge({ factorId: enrolledFactor.id });
    assert.ifError(enrollmentChallengeError);
    const { error: enrollmentVerifyError } = await accountB.client.auth.mfa.verify({
      factorId: enrolledFactor.id,
      challengeId: enrollmentChallenge.id,
      code: currentTotp(enrolledFactor.totp.secret),
    });
    assert.ifError(enrollmentVerifyError);
    assert.ifError((await accountB.client.auth.signOut()).error);
    const { error: mfaSignInError } = await accountB.client.auth.signInWithPassword({
      email: accountB.email,
      password: syntheticPassword,
    });
    assert.ifError(mfaSignInError);

    const { error: missingMfaError } = await accountB.client.functions.invoke(
      "moderator-activity",
      { body: { page: 1 } },
    );
    assert.ok(missingMfaError);
    assert.equal(missingMfaError.context?.status, 403);
    const missingMfaBody = await missingMfaError.context.clone().json();
    assert.match(missingMfaBody.error, /multi-factor verification/i);

    const { data: mfaChallenge, error: challengeError } = await accountB.client.auth.mfa
      .challenge({ factorId: enrolledFactor.id });
    assert.ifError(challengeError);
    const { error: verifyFactorError } = await accountB.client.auth.mfa.verify({
      factorId: enrolledFactor.id,
      challengeId: mfaChallenge.id,
      code: currentTotp(enrolledFactor.totp.secret),
    });
    assert.ifError(verifyFactorError);
    const { data: verifiedModeratorData, error: verifiedModeratorError } = await accountB.client.functions
      .invoke("moderator-activity", { body: { page: 1 } });
    assert.ifError(verifiedModeratorError);
    assert.ok(verifiedModeratorData.users.length > 0);

    uploadedPath = `${accountA.id}/synthetic-security-test.txt`;
    const { error: uploadError } = await accountA.client.storage.from("university-files").upload(
      uploadedPath,
      new Blob(["synthetic private file"], { type: "text/plain" }),
      { contentType: "text/plain" },
    );
    assert.ifError(uploadError);
    const { data: ownFile, error: ownFileError } = await accountA.client.storage
      .from("university-files").download(uploadedPath);
    assert.ifError(ownFileError);
    assert.ok(ownFile);
    const { data: otherFile, error: otherFileError } = await accountB.client.storage
      .from("university-files").download(uploadedPath);
    assert.ok(otherFileError || !otherFile);
    const anonymous = userClient();
    const { data: anonymousProfile, error: anonymousProfileError } = await anonymous
      .from("profiles").select("id").eq("id", accountA.id);
    assert.ok(anonymousProfileError || anonymousProfile?.length === 0);
    const { data: anonymousFile, error: anonymousFileError } = await anonymous.storage
      .from("university-files").download(uploadedPath);
    assert.ok(anonymousFileError || !anonymousFile);
    const { data: fileBucket, error: fileBucketError } = await admin.storage.getBucket("university-files");
    assert.ifError(fileBucketError);
    assert.equal(fileBucket.public, false);
    assert.equal(fileBucket.file_size_limit, 26_214_400);

    const { error: moderatorInvokeError } = await accountA.client.functions
      .invoke("moderator-activity", { body: { page: 1 } });
    assert.ok(moderatorInvokeError);
    assert.equal(moderatorInvokeError.context?.status, 403);
    assert.ok(budget.id);
  } finally {
    if (uploadedPath) {
      await admin.storage.from("university-files").remove([uploadedPath]);
    }
    for (const userId of createdUsers) {
      await admin.auth.admin.deleteUser(userId);
    }
  }
});

test("protected edge functions reject requests without a user token", {
  skip: integrationEnabled ? false : "Requires a local Supabase test stack and explicit opt-in.",
}, async () => {
  const functionsUrl = (process.env.SUPABASE_FUNCTIONS_URL ??
    `${supabaseUrl.replace(/\/$/, "")}/functions/v1`).replace(/\/$/, "");
  for (const authorization of [null, "Bearer invalid.invalid.invalid"]) {
    for (const functionName of [
      "account-delete",
      "assistant-chat",
      "calendar-events",
      "moderator-activity",
      "oauth-start",
      "workspace-search",
    ]) {
      const headers = {
        apikey: anonKey,
        "content-type": "application/json",
        origin: "https://untrusted.example",
      };
      if (authorization) headers.authorization = authorization;
      const response = await fetch(`${functionsUrl}/${functionName}`, {
        method: "POST",
        headers,
        body: "{}",
      });
      assert.equal(
        response.status,
        401,
        `${functionName} should reject ${authorization ? "an invalid" : "a missing"} user token`,
      );
    }
  }
});
