// Online registration and password reset (register.html, register.html?mode=reset).
// Step 1 checks the details against the Policy and Customer services through the gateway.
// Steps 2 and 3 are stubs until an authentication service exists: see apiSendOtp,
// apiVerifyOtp and apiSavePassword.
(function () {
  // With Keycloak (every address except localhost), customers create their account on
  // Keycloak's registration page; passwords are reset from its sign-in page.
  const auth = window.KSYS_AUTH;
  if (auth && auth.enabled) {
    if (new URLSearchParams(location.search).get("mode") === "reset") auth.login({ returnTo: "/my.html" });
    else auth.register({ returnTo: "/my.html" });
    return;
  }
  const API = window.KSYS_API_BASE || "";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const reset = new URLSearchParams(location.search).get("mode") === "reset";
  const NO_MATCH = "We couldn't match those details to a policy. Check them against your policy document, or call us.";
  const UNAVAILABLE = "We can't check your details right now. Please try again in a few minutes.";

  const state = { customerId: null, mobile: "" };
  const forms = { details: $("#step-details"), otp: $("#step-otp"), password: $("#step-password") };

  // ---------- wording for password reset ----------
  if (reset) {
    document.title = "Reset password – KSYS Life";
    $("#title").textContent = "Reset your password";
    $("#subtitle").textContent = "Confirm it's you and we'll let you set a new one.";
    $("#pitch-title").textContent = "Reset your password in three steps.";
    $("#step3-label").textContent = "Set a new password";
    $("#pw-title").textContent = "Set a new password";
    $("#save-password").textContent = "Save new password";
    $("#done-title").textContent = "Your password has been changed";
  }

  // ---------- backend ----------
  async function call(method, path, body) {
    let res;
    try {
      res = await fetch(API + path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error("We can't reach KSYS Life right now. Please try again in a minute.");
    }
    return { status: res.status, data: await res.json().catch(() => ({})) };
  }

  // Stubs: replace with your authentication service.
  async function apiSendOtp(customerId, mobile) { return new Promise((r) => setTimeout(r, 300)); }
  async function apiVerifyOtp(customerId, code) { return code === "123456"; }
  async function apiSavePassword(customerId, password) { return new Promise((r) => setTimeout(r, 300)); }

  // ---------- step navigation ----------
  function show(step) {
    Object.entries(forms).forEach(([name, f]) => (f.hidden = name !== step));
    $("#step-done").hidden = step !== "done";
    const n = { details: 1, otp: 2, password: 3, done: 4 }[step];
    $$(".steps-list li").forEach((li) => {
      const s = Number(li.dataset.step);
      li.classList.toggle("done", s < n);
      if (s === n) li.setAttribute("aria-current", "step");
      else li.removeAttribute("aria-current");
    });
    const first = (step === "done" ? $("#step-done a") : forms[step].querySelector("input"));
    first && first.focus();
  }

  function busy(form, on) {
    const b = form.querySelector(".primary");
    b.disabled = on;
  }

  // ---------- step 1: details ----------
  forms.details.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#details-error");
    const policyId = $("#policyId").value.trim().toUpperCase();
    const dob = $("#dob").value;
    const mobile = $("#mobile").value.replace(/\D/g, "");
    $("#policyId").value = policyId;

    if (!/^POL-\d+$/.test(policyId)) return (err.textContent = "Enter the policy number as shown on your document, like POL-500001.");
    if (!dob) return (err.textContent = "Enter the policyholder's date of birth.");
    if (!/^[6-9]\d{9}$/.test(mobile)) return (err.textContent = "Enter the 10-digit mobile number registered on your policy.");
    err.textContent = "";

    busy(forms.details, true);
    try {
      const policy = await call("GET", `/api/policies/${encodeURIComponent(policyId)}`);
      if (policy.status === 404) {
        err.textContent = NO_MATCH;
        return;
      }
      if (policy.status !== 200) {
        err.textContent = UNAVAILABLE;
        return;
      }
      const check = await call("POST", `/api/customers/${encodeURIComponent(policy.data.customerId)}/verify`, {
        dateOfBirth: dob,
        phone: mobile,
      });
      // The identity check answers 200 with verified true or false. Anything else means the
      // Customer Service is down or out of date, which is not the customer's mistake.
      if (check.status !== 200) {
        err.textContent = UNAVAILABLE;
        return;
      }
      if (check.data.verified !== true) {
        err.textContent = NO_MATCH;
        return;
      }
      state.customerId = policy.data.customerId;
      state.mobile = mobile;
      await apiSendOtp(state.customerId, mobile);
      $("#otp-number").textContent = `+91 ${mobile.slice(0, 2)}••• ••${mobile.slice(7)}`;
      $$(".otp input").forEach((i) => (i.value = ""));
      $("#otp-error").textContent = "";
      show("otp");
      startResendTimer();
    } catch (ex) {
      err.textContent = ex.message;
    } finally {
      busy(forms.details, false);
    }
  });

  // ---------- step 2: OTP ----------
  const otpInputs = $$(".otp input");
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

  forms.otp.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#otp-error");
    const code = otpInputs.map((i) => i.value).join("");
    if (code.length !== 6) return (err.textContent = "Enter all 6 digits of the code.");
    busy(forms.otp, true);
    const ok = await apiVerifyOtp(state.customerId, code);
    busy(forms.otp, false);
    if (!ok) return (err.textContent = "That code didn't match. Check the SMS and try again.");
    clearInterval(timer);
    show("password");
  });

  $("#back-details").addEventListener("click", () => {
    clearInterval(timer);
    show("details");
  });

  let timer = null;
  function startResendTimer() {
    const btn = $("#resend");
    let left = 30;
    clearInterval(timer);
    const tick = () => {
      btn.textContent = left > 0 ? `Resend code in 0:${String(left).padStart(2, "0")}` : "Resend code";
      btn.disabled = left > 0;
      if (left-- <= 0) clearInterval(timer);
    };
    tick();
    timer = setInterval(tick, 1000);
  }
  $("#resend").addEventListener("click", async () => {
    await apiSendOtp(state.customerId, state.mobile);
    startResendTimer();
  });

  // ---------- step 3: password ----------
  const rules = {
    length: (p) => p.length >= 8,
    letter: (p) => /[A-Za-z]/.test(p),
    digit: (p) => /\d/.test(p),
  };
  $("#new-password").addEventListener("input", (e) => {
    const p = e.target.value;
    $$("#pw-rules li").forEach((li) => li.classList.toggle("ok", rules[li.dataset.rule](p)));
  });

  forms.password.addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = $("#password-error");
    const p = $("#new-password").value;
    if (!Object.values(rules).every((r) => r(p))) return (err.textContent = "Your password doesn't meet the rules above yet.");
    if (p !== $("#confirm-password").value) return (err.textContent = "The two passwords don't match.");
    err.textContent = "";
    busy(forms.password, true);
    await apiSavePassword(state.customerId, p);
    busy(forms.password, false);
    $("#done-customer").textContent = state.customerId;
    show("done");
  });
})();
