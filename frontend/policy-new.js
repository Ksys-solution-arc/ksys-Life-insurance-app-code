// New policy page: calls the Customer, Premium, Policy and Notification services
// through the API gateway (same origin, /api/...).
(function () {
  const API = window.KSYS_API_BASE || "";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));

  const inr = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const grouped = new Intl.NumberFormat("en-IN");
  const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const PER = { Monthly: "/ month", Quarterly: "/ quarter", HalfYearly: "/ half-year", Yearly: "/ year" };
  const PLAN_NAMES = { TermLife: "Term Life", WholeLife: "Whole Life", Endowment: "Endowment", Ulip: "ULIP" };

  const state = { customer: null, age: null, quote: null, policy: null };

  // ---------- helpers ----------
  async function call(service, method, path, body) {
    let res;
    try {
      // Keycloak access token for Kong (auth.js); nothing on localhost
      const auth = window.KSYS_AUTH ? await window.KSYS_AUTH.headers() : {};
      res = await fetch(API + path, {
        method,
        headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...auth },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error(`Can't reach the ${service} Service. Is the platform running (docker compose up)?`);
    }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      let msg = data.message;
      if (!msg && Array.isArray(data.detail)) msg = data.detail.map((d) => d.msg).join("; ");
      if (!msg && typeof data.detail === "string") msg = data.detail;
      const err = new Error(msg || `${service} Service returned ${res.status}.`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const digits = (s) => String(s).replace(/\D/g, "");
  const sumAssured = () => Number(digits($("#sumAssured").value) || 0);
  const termYears = () => Number($("#termYears").value || 0);
  const radio = (name) => document.querySelector(`input[name="${name}"]:checked`).value;

  function ageFrom(dob) {
    const d = new Date(dob), t = new Date();
    let a = t.getFullYear() - d.getFullYear();
    if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) a--;
    return a;
  }

  function words(n) {
    if (n >= 1e7) return `₹${+(n / 1e7).toFixed(2)} crore`;
    if (n >= 1e5) return `₹${+(n / 1e5).toFixed(2)} lakh`;
    return inr.format(n);
  }

  // ---------- 1. customer ----------
  const PICK_LIMIT = 10;

  async function findCustomer() {
    const input = $("#customerId");
    const text = input.value.trim();
    const err = $("#customer-error");
    err.textContent = "";
    input.removeAttribute("aria-invalid");
    state.customer = null;
    $("#customer-card").hidden = true;
    $("#kyc-warning").hidden = true;
    $("#customer-results").hidden = true;

    // A full customer ID: load that customer directly.
    if (/^cus-\d+$/i.test(text)) {
      const id = text.toUpperCase();
      input.value = id;
      try {
        showCustomer(await call("Customer", "GET", `/api/customers/${id}`));
      } catch (e) {
        err.textContent = e.status === 404 ? `No customer found with ID ${id}.` : e.message;
      }
      return update();
    }

    // Empty, a name, a mobile number or part of an ID: show a list to pick from.
    try {
      const all = await call("Customer", "GET", "/api/customers");
      showResults(all, text);
    } catch (e) {
      err.textContent = e.message;
    }
    update();
  }

  function showResults(all, text) {
    const q = text.toLowerCase();
    const qDigits = digits(text);
    const matches = all
      .filter((c) =>
        !q ||
        `${c.firstName} ${c.lastName}`.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        (qDigits.length >= 3 && c.phone.includes(qDigits)))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    const shown = matches.slice(0, PICK_LIMIT);

    const list = $("#result-list");
    list.replaceChildren();
    for (const c of shown) {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "result";
      const left = document.createElement("span");
      const name = document.createElement("span");
      name.className = "result-name";
      name.textContent = `${c.firstName} ${c.lastName}`;
      const meta = document.createElement("span");
      meta.className = "result-meta";
      meta.textContent = `${c.id} · Age ${ageFrom(c.dateOfBirth)} · +91 ••••• ${c.phone.slice(-5)}`;
      left.append(name, meta);
      const badge = document.createElement("span");
      badge.className = "badge " + (c.kycStatus === "VERIFIED" ? "ok" : c.kycStatus === "REJECTED" ? "bad" : "");
      badge.textContent = { VERIFIED: "KYC verified", PENDING: "KYC pending", REJECTED: "KYC rejected" }[c.kycStatus] || c.kycStatus;
      btn.append(left, badge);
      btn.addEventListener("click", () => {
        $("#customer-results").hidden = true;
        $("#customerId").value = c.id;
        showCustomer(c);
        update();
      });
      li.append(btn);
      list.append(li);
    }

    const note = $("#results-note");
    if (all.length === 0) note.textContent = "There are no customers yet. Use New customer to add one.";
    else if (shown.length === 0) note.textContent = `No customer matches "${text}".`;
    else if (!q) note.textContent = `The ${shown.length} newest of ${all.length} customers. Type a name or mobile number to narrow it down.`;
    else note.textContent = `${matches.length} match${matches.length === 1 ? "" : "es"}` + (matches.length > shown.length ? `, showing the ${shown.length} newest.` : ".");
    $("#customer-results").hidden = false;
  }

  function showCustomer(c) {
    state.customer = c;
    state.age = ageFrom(c.dateOfBirth);
    $("#c-name").textContent = `${c.firstName} ${c.lastName} · ${c.id}`;
    const pan = c.panNumber ? `${c.panNumber.slice(0, 5)}••••${c.panNumber.slice(-1)}` : "";
    const phone = c.phone ? `+91 ${c.phone.slice(0, 5)} ${c.phone.slice(5)}` : "";
    $("#c-meta").textContent = [`Age ${state.age}`, phone, pan && `PAN ${pan}`].filter(Boolean).join(" · ");
    const kyc = $("#c-kyc");
    kyc.textContent = { VERIFIED: "KYC verified", PENDING: "KYC pending", REJECTED: "KYC rejected" }[c.kycStatus] || c.kycStatus;
    kyc.className = "badge " + (c.kycStatus === "VERIFIED" ? "ok" : c.kycStatus === "REJECTED" ? "bad" : "");
    $("#verify-kyc").hidden = c.kycStatus === "VERIFIED";
    $("#customer-card").hidden = false;
    $("#kyc-warning").hidden = c.kycStatus === "VERIFIED";
    $("#kyc-error").textContent = "";
  }

  // ---------- 1b. existing or new customer ----------
  $$('input[name="customerMode"]').forEach((r) =>
    r.addEventListener("change", () => {
      const isNew = radio("customerMode") === "new";
      $("#existing-customer").hidden = isNew;
      $("#new-customer").hidden = !isNew;
      (isNew ? $("#nc-first") : $("#customerId")).focus();
    })
  );

  $("#nc-pan").addEventListener("input", (e) => (e.target.value = e.target.value.toUpperCase()));

  $("#create-customer").addEventListener("click", async () => {
    const err = $("#new-customer-error");
    const v = (id) => $(id).value.trim();
    const body = {
      firstName: v("#nc-first"),
      lastName: v("#nc-last"),
      dateOfBirth: v("#nc-dob"),
      email: v("#nc-email"),
      phone: digits(v("#nc-phone")),
      panNumber: v("#nc-pan").toUpperCase(),
      address: v("#nc-address") || null,
    };
    const problems = [];
    if (!body.firstName || !body.lastName) problems.push("first and last name");
    if (!body.dateOfBirth || new Date(body.dateOfBirth) >= new Date()) problems.push("a past date of birth");
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(body.panNumber)) problems.push("a PAN like ABCDE1234F");
    if (!/^[6-9]\d{9}$/.test(body.phone)) problems.push("a 10-digit mobile number starting 6–9");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(body.email)) problems.push("a valid email");
    if (problems.length) {
      err.textContent = "Enter " + problems.join(", ") + ".";
      return;
    }
    if (body.dateOfBirth && (ageFrom(body.dateOfBirth) < 18 || ageFrom(body.dateOfBirth) > 65)) {
      err.textContent = "The customer must be 18 to 65 years old to take a policy.";
      return;
    }
    err.textContent = "";
    const btn = $("#create-customer");
    btn.disabled = true;
    btn.textContent = "Creating…";
    try {
      const c = await call("Customer", "POST", "/api/customers", body);
      showCustomer(c);
      $("#customer-results").hidden = true;
      // Switch to "existing" with the new ID filled in, ready for the rest of the form.
      document.querySelector('input[name="customerMode"][value="existing"]').checked = true;
      $("#existing-customer").hidden = false;
      $("#new-customer").hidden = true;
      $("#customerId").value = c.id;
      ["#nc-first", "#nc-last", "#nc-dob", "#nc-email", "#nc-phone", "#nc-pan", "#nc-address"].forEach((id) => ($(id).value = ""));
      update();
    } catch (e) {
      err.textContent = e.status === 409 ? "A customer with this PAN already exists. Use Existing customer and find them by ID." : e.message;
    } finally {
      btn.disabled = false;
      btn.textContent = "Create customer";
    }
  });

  $("#verify-kyc").addEventListener("click", async () => {
    const btn = $("#verify-kyc");
    btn.disabled = true;
    try {
      showCustomer(await call("Customer", "PATCH", `/api/customers/${state.customer.id}/kyc`, { status: "VERIFIED" }));
    } catch (e) {
      $("#kyc-error").textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });
  $("#find-customer").addEventListener("click", findCustomer);
  $("#customerId").addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); findCustomer(); }
  });

  // ---------- 3. cover inputs ----------
  function setSum(n) {
    $("#sumAssured").value = n ? grouped.format(n) : "";
    syncChips();
  }
  function syncChips() {
    const n = sumAssured();
    $$(".chip").forEach((c) => c.setAttribute("aria-pressed", String(Number(c.dataset.amount) === n)));
    const hint = $("#sa-hint");
    const bad = n > 0 && n < 100000;
    $(".affix").dataset.invalid = String(bad);
    hint.textContent = bad ? "Sum assured must be at least ₹1,00,000." : n ? `${words(n)} of cover. Minimum ₹1,00,000.` : "Minimum ₹1,00,000.";
    hint.style.color = bad ? "var(--danger)" : "";
  }
  $$(".chip").forEach((c) => c.addEventListener("click", () => { setSum(Number(c.dataset.amount)); update(); }));
  $("#sumAssured").addEventListener("input", () => { syncChips(); update(); });
  $("#sumAssured").addEventListener("blur", () => setSum(sumAssured()));

  function syncTerm() {
    const t = termYears();
    const ok = t >= 5 && t <= 40;
    $("#termYears").setAttribute("aria-invalid", String(!ok));
    const hint = $("#term-hint");
    hint.textContent = !ok ? "Term must be between 5 and 40 years."
      : state.age != null ? `5 to 40 years. Matures when the customer is ${state.age + t}.` : "5 to 40 years.";
    hint.style.color = ok ? "" : "var(--danger)";
  }
  $("#termYears").addEventListener("input", update);
  $$('input[name="productType"], input[name="smoker"], input[name="frequency"]').forEach((r) => r.addEventListener("change", update));

  // ---------- quote ----------
  let quoteTimer = null, quoteSeq = 0;
  function scheduleQuote() {
    clearTimeout(quoteTimer);
    quoteTimer = setTimeout(getQuote, 300);
  }
  async function getQuote() {
    const err = $("#quote-error");
    const t = termYears(), sa = sumAssured();
    if (!state.customer || sa < 100000 || t < 5 || t > 40) {
      state.quote = null;
      $("#quote-box").hidden = true;
      $("#quote-empty").hidden = false;
      $("#quote-empty").textContent = !state.customer ? "Find a customer to see the premium." : "Complete the cover details to see the premium.";
      err.textContent = "";
      return validate();
    }
    const seq = ++quoteSeq;
    try {
      const q = await call("Premium", "POST", "/api/premiums/quote", {
        productType: radio("productType"),
        sumAssured: sa,
        termYears: t,
        age: state.age,
        smoker: radio("smoker") === "true",
        frequency: radio("frequency"),
      });
      if (seq !== quoteSeq) return;
      state.quote = q;
      err.textContent = "";
      const b = q.breakdown;
      $("#q-installment").textContent = inr2.format(Number(q.installmentAmount));
      $("#q-per").textContent = PER[q.frequency];
      $("#q-annual").textContent = inr2.format(Number(b.annualPremium));
      $("#q-base").textContent = inr2.format(Number(b.baseAnnualPremium));
      $("#q-age").textContent = "× " + Number(b.ageFactor).toFixed(2);
      $("#q-smoker").textContent = "× " + Number(b.smokerLoading).toFixed(2);
      $("#q-tax").textContent = inr2.format(Number(b.tax));
      $("#q-id").textContent = q.id;
      $("#quote-box").hidden = false;
      $("#quote-empty").hidden = true;
    } catch (e) {
      if (seq !== quoteSeq) return;
      state.quote = null;
      $("#quote-box").hidden = true;
      $("#quote-empty").hidden = true;
      err.textContent = e.message;
    }
    validate();
  }

  // ---------- 4. nominees ----------
  function addNominee(share) {
    const node = $("#nominee-row").content.firstElementChild.cloneNode(true);
    const n = $$(".nominee").length + 1;
    node.querySelectorAll("label").forEach((l, i) => {
      const input = node.querySelectorAll("[data-k]")[i];
      input.id = `nominee-${n}-${input.dataset.k}`;
      l.htmlFor = input.id;
    });
    node.querySelector('[data-k="sharePercent"]').value = share;
    node.querySelector("[data-remove]").addEventListener("click", () => { node.remove(); validate(); });
    node.querySelectorAll("input, select").forEach((el) => el.addEventListener("input", validate));
    $("#nominees").appendChild(node);
    validate();
    return node;
  }
  $("#add-nominee").addEventListener("click", () => {
    const used = nominees().reduce((s, x) => s + x.sharePercent, 0);
    addNominee(Math.max(0, 100 - used)).querySelector("input").focus();
  });
  function nominees() {
    return $$(".nominee").map((row) => ({
      name: row.querySelector('[data-k="name"]').value.trim(),
      relationship: row.querySelector('[data-k="relationship"]').value,
      sharePercent: Number(row.querySelector('[data-k="sharePercent"]').value || 0),
    }));
  }

  // ---------- validation ----------
  function validate() {
    const list = nominees();
    const total = list.reduce((s, x) => s + x.sharePercent, 0);
    const namesOk = list.length > 0 && list.every((x) => x.name.length > 1 && x.sharePercent > 0);
    const totalEl = $("#share-total");
    totalEl.textContent = `Shares total ${total}%`;
    totalEl.className = "share-total " + (total === 100 ? "ok" : "bad");
    $$("[data-remove]").forEach((b) => (b.disabled = list.length === 1));

    const checks = {
      customer: !!state.customer,
      quote: !!state.quote,
      nominees: namesOk && total === 100,
      declaration: $("#declaration").checked,
    };
    $$("#checklist li").forEach((li) => li.classList.toggle("done", checks[li.dataset.check]));
    $("#issue").disabled = !Object.values(checks).every(Boolean);
  }
  $("#declaration").addEventListener("change", validate);

  function update() {
    syncTerm();
    scheduleQuote();
    validate();
  }

  // ---------- issue ----------
  $("#issue").addEventListener("click", async () => {
    const btn = $("#issue"), err = $("#issue-error");
    btn.disabled = true;
    btn.textContent = "Issuing…";
    err.textContent = "";
    try {
      const policy = await call("Policy", "POST", "/api/policies", {
        customerId: state.customer.id,
        productType: radio("productType"),
        sumAssured: sumAssured(),
        termYears: termYears(),
        premiumAmount: Number(state.quote.installmentAmount),
        premiumFrequency: radio("frequency"),
        nominees: nominees(),
      });
      state.policy = policy;
      showIssued(policy);
      notifyCustomer(policy);
    } catch (e) {
      err.textContent = e.message;
      btn.disabled = false;
    }
    btn.textContent = "Issue policy";
  });

  function showIssued(p) {
    $("#summary").hidden = true;
    $("#issued").hidden = false;
    $("#i-id").textContent = p.id;
    $("#i-status").textContent = p.status;
    $("#i-status").className = "badge" + (p.status === "Active" ? " ok" : "");
    $("#i-text").textContent =
      `${PLAN_NAMES[p.productType] || p.productType} for ${state.customer.firstName} ${state.customer.lastName}: ` +
      `${words(Number(p.sumAssured))} cover for ${p.termYears} years at ${inr2.format(Number(p.premiumAmount))} ${PER[p.premiumFrequency]}.`;
    if (p.commencementDate) {
      $("#i-dates").hidden = false;
      $("#i-start").textContent = dateFmt.format(new Date(p.commencementDate));
      $("#i-maturity").textContent = dateFmt.format(new Date(p.maturityDate));
    }
    $("#activate").hidden = p.status !== "Proposed";
    $("#collect-premium").href = `payments.html?policy=${encodeURIComponent(p.id)}`;
    $("#issued").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function notifyCustomer(p) {
    const note = $("#i-notify");
    try {
      await call("Notification", "POST", "/api/notifications", {
        customerId: state.customer.id,
        recipient: "+91" + state.customer.phone,
        channels: ["SMS", "EMAIL"],
        template: "POLICY_ISSUED",
        variables: { name: state.customer.firstName, policyId: p.id, sumAssured: grouped.format(Number(p.sumAssured)) },
      });
      note.textContent = "The customer has been sent an SMS and email confirmation.";
    } catch {
      note.textContent = "The policy was created, but the confirmation message could not be sent.";
    }
  }

  $("#activate").addEventListener("click", async () => {
    const err = $("#activate-error");
    err.textContent = "";
    if (state.customer.kycStatus !== "VERIFIED" &&
        !confirm("KYC is not verified for this customer. Activate anyway?")) return;
    try {
      const p = await call("Policy", "POST", `/api/policies/${state.policy.id}/activate`);
      state.policy = p;
      showIssued(p);
    } catch (e) {
      err.textContent = e.message;
    }
  });

  // ---------- start ----------
  addNominee(100);
  const preset = new URLSearchParams(location.search).get("customer");
  if (preset) { $("#customerId").value = preset; findCustomer(); }
  update();
})();
