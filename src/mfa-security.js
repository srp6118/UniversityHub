export function initializeMfaSecurity({ supabase }) {
  const status = document.querySelector("#mfa-status");
  const enrollButton = document.querySelector("#mfa-enroll");
  const verifyForm = document.querySelector("#mfa-verify-form");
  const verifyCode = document.querySelector("#mfa-verify-code");
  const verifyButton = document.querySelector("#mfa-verify-button");
  const enrollmentSubmit = document.querySelector("#mfa-enrollment-submit");
  const removeButton = document.querySelector("#mfa-remove");
  const setup = document.querySelector("#mfa-enrollment-setup");
  const qrCode = document.querySelector("#mfa-qr-code");
  const secret = document.querySelector("#mfa-enrollment-secret");
  const enrollmentCode = document.querySelector("#mfa-enrollment-code");
  const enrollmentForm = document.querySelector("#mfa-enrollment-form");
  const cancelEnrollment = document.querySelector("#mfa-enrollment-cancel");
  const message = document.querySelector("#mfa-message");
  let userId = null;
  let factorId = null;
  let enrollmentFactorId = null;

  function showMessage(text) {
    message.textContent = text;
  }

  function clearEnrollment() {
    enrollmentFactorId = null;
    enrollmentCode.value = "";
    secret.textContent = "";
    setup.hidden = true;
    qrCode.removeAttribute("src");
    qrCode.hidden = false;
  }

  async function refresh() {
    if (!supabase || !userId) return;
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) {
      showMessage(`Multi-factor status could not be loaded: ${error.message}`);
      return;
    }
    const factor = (data?.totp ?? []).find((item) => item.status === "verified");
    factorId = factor?.id ?? null;
    enrollButton.hidden = Boolean(factorId);
    verifyForm.hidden = !factorId;
    removeButton.hidden = !factorId;
    status.textContent = factorId
      ? "Authenticator app enrolled. Moderator account actions require a verified code."
      : "Not enrolled. Existing moderator access will continue until you choose to enroll.";
  }

  async function challengeAndVerify(id, code) {
    const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
      factorId: id,
    });
    if (challengeError) throw challengeError;
    const { error: verifyError } = await supabase.auth.mfa.verify({
      factorId: id,
      challengeId: challenge.id,
      code: code.trim(),
    });
    if (verifyError) throw verifyError;
  }

  enrollButton.addEventListener("click", async () => {
    if (!supabase || !userId || enrollButton.disabled) return;
    enrollButton.disabled = true;
    showMessage("Preparing authenticator enrollment…");
    try {
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "University Hub",
      });
      if (error) throw error;
      enrollmentFactorId = data.id;
      secret.textContent = data.totp.secret;
      if (
        typeof data.totp.qr_code === "string" &&
        data.totp.qr_code.startsWith("data:image/svg+xml;utf-8,")
      ) {
        qrCode.src = data.totp.qr_code;
        qrCode.hidden = false;
        showMessage("Scan the QR code with your authenticator app, then enter its current code.");
      } else {
        qrCode.hidden = true;
        showMessage("Enter the setup key manually in your authenticator app, then enter its current code.");
      }
      setup.hidden = false;
      enrollmentCode.focus();
    } catch (error) {
      showMessage(`Authenticator enrollment could not start: ${error.message}`);
    } finally {
      enrollButton.disabled = false;
    }
  });

  enrollmentForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supabase || !enrollmentFactorId || enrollmentSubmit.disabled) return;
    enrollmentSubmit.disabled = true;
    showMessage("Verifying authenticator code…");
    try {
      await challengeAndVerify(enrollmentFactorId, enrollmentCode.value);
      clearEnrollment();
      await refresh();
      showMessage("Multi-factor authentication is enabled for this account.");
    } catch (error) {
      showMessage(`That code could not be verified: ${error.message}`);
    } finally {
      enrollmentSubmit.disabled = false;
    }
  });

  verifyForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supabase || !factorId || verifyButton.disabled) return;
    verifyButton.disabled = true;
    showMessage("Verifying this session…");
    try {
      await challengeAndVerify(factorId, verifyCode.value);
      verifyCode.value = "";
      showMessage("This session is verified for moderator actions.");
    } catch (error) {
      showMessage(`This code could not be verified: ${error.message}`);
    } finally {
      verifyButton.disabled = false;
    }
  });

  cancelEnrollment.addEventListener("click", async () => {
    if (!supabase || !enrollmentFactorId || cancelEnrollment.disabled) return;
    cancelEnrollment.disabled = true;
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId: enrollmentFactorId });
      if (error) throw error;
      clearEnrollment();
      showMessage("Authenticator enrollment was cancelled.");
    } catch (error) {
      showMessage(`Unfinished enrollment could not be removed: ${error.message}`);
    } finally {
      cancelEnrollment.disabled = false;
    }
  });

  removeButton.addEventListener("click", async () => {
    if (!supabase || !factorId || removeButton.disabled) return;
    if (!window.confirm("Remove multi-factor authentication from this account?")) return;
    removeButton.disabled = true;
    try {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      await refresh();
      showMessage("Authenticator removed. Moderator actions no longer require a second factor.");
    } catch (error) {
      showMessage(`Authenticator could not be removed. Verify this session first or contact support: ${error.message}`);
    } finally {
      removeButton.disabled = false;
    }
  });

  return {
    reset() {
      userId = null;
      factorId = null;
      clearEnrollment();
      status.textContent = "";
      message.textContent = "";
      enrollButton.hidden = true;
      verifyForm.hidden = true;
      removeButton.hidden = true;
    },
    setUser(id) {
      if (userId === id) return;
      userId = id;
      void refresh();
    },
  };
}
