// KSYS Life sign-in page behaviour.
// DEVELOPMENT ONLY: there is no authentication service yet. The OTP is always 123456,
// any password of 8+ characters is accepted, and the customer is found by reading the
// customer list. Replace the api* functions with a real authentication service.

(function () {
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));

  // ---- Keycloak sign-in (every address except localhost) -------------
  // The test forms below stay for local development only.
  const auth = window.KSYS_AUTH;
  if (auth && auth.enabled) {
    $(".tabs").hidden = true;
    ["#form-mobile", "#form-otp", "#form-password"].forEach((id) => ($(id).hidden = true));
    $$(".register").forEach((p) => { if (!p.closest("#sso")) p.hidden = true; });
    $("#sso").hidden = false;
    auth.ready.then(() => {
      if (auth.error) {
        $("#sso-error").textContent = auth.error;
        return;
      }
      if (auth.signedIn()) location.replace("my.html");
    });
    $("#sso-login").addEventListener("click", () => auth.login({ returnTo: "/my.html" }));
    $("#sso-register").addEventListener("click", () => auth.register({ returnTo: "/my.html" }));
    return;
  }

  const tabOtp = $("#tab-otp");
  const tabPassword = $("#tab-password");
  const formMobile = $("#form-mobile");
  const formOtp = $("#form-otp");
  const formPassword = $("#form-password");
  const otpInputs = $$(".otp input");
  const resendBtn = $("#resend");
  let resendTimer = null;
  let mobileNumber = "";

  // ---- Backend stubs ---------------------------------------------------
  async function apiSendOtp(mobile) {
    // e.g. return fetch("/api/auth/otp", { method: "POST", body: JSON.stringify({ mobile }) })
    return new Promise((r) => setTimeout(r, 400));
  }
  // Finds the customer for a mobile number, email or customer ID.
  async function findCustomer(match) {
    try {
      const res = await fetch("/api/customers");
      if (!res.ok) return null;
      return (await res.json()).find(match) || null;
    } catch {
      return null;
    }
  }
  async function apiVerifyOtp(mobile, code) {
    if (code !== "123456") return { ok: false, message: "That code didn't match. Check the SMS and try again." };
    const c = await findCustomer((x) => x.phone === mobile);
    return c ? { ok: true, customerId: c.id } : { ok: false, message: "No KSYS Life policyholder is registered with this mobile number." };
  }
  async function apiPasswordLogin(username, password) {
    const u = username.toLowerCase();
    const c = await findCustomer((x) => x.id.toLowerCase() === u || (x.email || "").toLowerCase() === u);
    return c && password.length >= 8 ? { ok: true, customerId: c.id } : { ok: false, message: "Those details didn't match our records." };
  }
  function signedIn(customerId) {
    sessionStorage.setItem("ksys.customerId", customerId);
    window.location.href = "my.html";
  }

  // ---- Tabs ------------------------------------------------------------
  function selectTab(mode) {
    const otp = mode === "otp";
    tabOtp.setAttribute("aria-selected", String(otp));
    tabPassword.setAttribute("aria-selected", String(!otp));
    tabOtp.tabIndex = otp ? 0 : -1;
    tabPassword.tabIndex = otp ? -1 : 0;
    formPassword.hidden = otp;
    formMobile.hidden = !otp;
    formOtp.hidden = true;
  }
  tabOtp.addEventListener("click", () => selectTab("otp"));
  tabPassword.addEventListener("click", () => selectTab("password"));
  $(".tabs").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const next = document.activeElement === tabOtp ? tabPassword : tabOtp;
    next.click();
    next.focus();
  });

  // ---- Language switch (wire to your i18n) -----------------------------
  $$(".lang button").forEach((btn) =>
    btn.addEventListener("click", () => {
      $$(".lang button").forEach((b) => b.setAttribute("aria-pressed", String(b === btn)));
      document.documentElement.lang = btn.dataset.lang;
    })
  );

  // ---- Mobile OTP ------------------------------------------------------
  function setBusy(form, busy) {
    const btn = form.querySelector(".primary");
    btn.disabled = busy;
  }

  formMobile.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("#mobile");
    const digits = input.value.replace(/\D/g, "");
    const error = $("#mobile-error");
    if (!/^[6-9]\d{9}$/.test(digits)) {
      error.textContent = "Enter the 10-digit mobile number registered on your policy.";
      input.parentElement.style.borderColor = "var(--danger)";
      input.setAttribute("aria-invalid", "true");
      return;
    }
    error.textContent = "";
    input.parentElement.style.borderColor = "";
    input.removeAttribute("aria-invalid");
    mobileNumber = digits;

    setBusy(formMobile, true);
    await apiSendOtp(digits);
    setBusy(formMobile, false);

    $("#otp-number").textContent = "+91 " + digits.slice(0, 2) + "••• ••" + digits.slice(7);
    formMobile.hidden = true;
    formOtp.hidden = false;
    otpInputs.forEach((i) => (i.value = ""));
    otpInputs[0].focus();
    startResendTimer();
  });

  otpInputs.forEach((input, idx) => {
    input.addEventListener("input", () => {
      input.value = input.value.replace(/\D/g, "").slice(0, 1);
      if (input.value && idx < otpInputs.length - 1) otpInputs[idx + 1].focus();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Backspace" && !input.value && idx > 0) otpInputs[idx - 1].focus();
    });
    input.addEventListener("paste", (e) => {
      const code = (e.clipboardData.getData("text") || "").replace(/\D/g, "").slice(0, 6);
      if (!code) return;
      e.preventDefault();
      code.split("").forEach((d, i) => (otpInputs[i].value = d));
      otpInputs[Math.min(code.length, 5)].focus();
    });
  });

  formOtp.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = otpInputs.map((i) => i.value).join("");
    const error = $("#otp-error");
    if (code.length !== 6) {
      error.textContent = "Enter all 6 digits of the code.";
      return;
    }
    setBusy(formOtp, true);
    const res = await apiVerifyOtp(mobileNumber, code);
    setBusy(formOtp, false);
    error.textContent = res.ok ? "" : res.message;
    if (res.ok) signedIn(res.customerId);
  });

  $("#change-number").addEventListener("click", () => {
    clearInterval(resendTimer);
    formOtp.hidden = true;
    formMobile.hidden = false;
    $("#mobile").focus();
  });

  function startResendTimer() {
    let left = 30;
    resendBtn.disabled = true;
    clearInterval(resendTimer);
    const tick = () => {
      resendBtn.textContent = left > 0 ? `Resend code in 0:${String(left).padStart(2, "0")}` : "Resend code";
      resendBtn.disabled = left > 0;
      if (left-- <= 0) clearInterval(resendTimer);
    };
    tick();
    resendTimer = setInterval(tick, 1000);
  }
  resendBtn.addEventListener("click", async () => {
    await apiSendOtp(mobileNumber);
    startResendTimer();
  });

  // ---- Email and password ---------------------------------------------
  formPassword.addEventListener("submit", async (e) => {
    e.preventDefault();
    const username = $("#username").value.trim();
    const password = $("#password").value;
    const error = $("#password-error");
    if (!username || !password) {
      error.textContent = "Enter your email or customer ID and your password.";
      return;
    }
    setBusy(formPassword, true);
    const res = await apiPasswordLogin(username, password);
    setBusy(formPassword, false);
    error.textContent = res.ok ? "" : res.message;
    if (res.ok) signedIn(res.customerId);
  });
})();
