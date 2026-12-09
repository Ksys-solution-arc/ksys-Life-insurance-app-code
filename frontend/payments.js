(function () {
  const { call, inr2, short, dateTime, h, label, statusBadge, byNewest, param } = window.KSYS;
  const $ = (s) => document.querySelector(s);

  const state = { payments: [], lookedUp: null, idempotencyKey: null };
  const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);

  function showResult(text, tone) {
    const el = $("#result");
    el.className = `banner ${tone}`;
    el.textContent = text;
    el.hidden = false;
  }

  // ---------- list ----------
  async function loadPayments() {
    $("#list-error").textContent = "";
    try {
      state.payments = (await call("Payment", "GET", "/api/payments")).sort(byNewest);
    } catch (e) {
      $("#list-error").textContent = e.message;
      state.payments = [];
    }
    renderTotals();
    renderList();
  }

  function renderTotals() {
    const by = (s) => state.payments.filter((p) => p.status === s);
    const sum = (list) => list.reduce((t, p) => t + p.amountPaise, 0) / 100;
    const ok = by("SUCCESS"), refunded = by("REFUNDED"), failed = by("FAILED");
    $("#t-collected").textContent = short(sum(ok));
    $("#t-collected-sub").textContent = `${ok.length} successful`;
    $("#t-refunded").textContent = short(sum(refunded));
    $("#t-refunded-sub").textContent = `${refunded.length} refunded`;
    $("#t-failed").textContent = String(failed.length);
    $("#t-count").textContent = String(state.payments.length);
    const policies = new Set(state.payments.map((p) => p.policyId)).size;
    $("#t-count-sub").textContent = `across ${policies} polic${policies === 1 ? "y" : "ies"}`;
  }

  function renderList() {
    const f = $("#filter-policy").value.trim().toUpperCase();
    const rows = state.payments.filter((p) => !f || p.policyId.includes(f));
    const tbody = $("#payments-body");
    if (!rows.length) {
      tbody.replaceChildren(h("tr", null, h("td", { colspan: 8 }, h("p", { class: "empty" }, f ? `No payments for ${f}.` : "No payments yet. Use Record payment to collect the first premium."))));
      return;
    }
    tbody.replaceChildren(...rows.map((p) => h("tr", null,
      h("td", { class: "id" }, p.id),
      h("td", { class: "id" }, p.policyId),
      h("td", { class: "id" }, p.customerId),
      h("td", { class: "num" }, inr2.format(p.amountPaise / 100)),
      h("td", null, label(p.method)),
      h("td", null, statusBadge(p.status), p.failureReason && h("span", { class: "tile-sub bad", style: "display:block" }, p.failureReason)),
      h("td", null, dateTime(p.createdAt)),
      h("td", null, p.status === "SUCCESS" && h("button", { type: "button", class: "small-button danger", onClick: () => refund(p) }, "Refund")))));
  }

  async function refund(p) {
    if (!confirm(`Refund ${inr2.format(p.amountPaise / 100)} for ${p.policyId} (payment ${p.id})?`)) return;
    try {
      await call("Payment", "POST", `/api/payments/${p.id}/refund`);
      showResult(`Payment ${p.id} refunded: ${inr2.format(p.amountPaise / 100)}.`, "ok");
      await loadPayments();
    } catch (e) {
      showResult(`Refund failed: ${e.message}`, "bad");
    }
  }

  $("#filter-policy").addEventListener("input", renderList);
  $("#clear-filter").addEventListener("click", () => { $("#filter-policy").value = ""; renderList(); });

  // ---------- record ----------
  async function lookUpPolicy() {
    const id = $("#p-policy").value.trim().toUpperCase();
    $("#p-policy").value = id;
    const info = $("#p-policy-info");
    state.lookedUp = null;
    info.textContent = "";
    if (!/^POL-\d+$/.test(id)) return (info.textContent = "Enter a policy number like POL-500001.");
    try {
      const p = await call("Policy", "GET", `/api/policies/${id}`);
      state.lookedUp = p;
      info.textContent = `${label(p.productType)} for ${p.customerId} · ${inr2.format(Number(p.premiumAmount))} ${label(p.premiumFrequency).toLowerCase()} · status ${label(p.status)}` +
        (["Proposed", "Active", "Lapsed"].includes(p.status) ? "" : ". Note: this policy no longer takes premiums.");
      $("#p-amount").value = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2 }).format(Number(p.premiumAmount));
    } catch (e) {
      info.textContent = e.status === 404 ? `No policy found with number ${id}.` : e.message;
    }
  }
  $("#p-lookup").addEventListener("click", lookUpPolicy);
  $("#p-policy").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); lookUpPolicy(); } });

  $("#p-submit").addEventListener("click", async () => {
    const err = $("#p-error");
    err.textContent = "";
    if (!state.lookedUp || state.lookedUp.id !== $("#p-policy").value.trim().toUpperCase()) await lookUpPolicy();
    if (!state.lookedUp) return (err.textContent = "Look up a valid policy first.");
    const rupees = Number($("#p-amount").value.replace(/[^\d.]/g, ""));
    const paise = Math.round(rupees * 100);
    if (!(paise > 0)) return (err.textContent = "Enter the amount to collect.");
    const btn = $("#p-submit");
    btn.disabled = true;
    try {
      // The same key is reused if this click is retried, so the customer is never charged twice.
      const p = await call("Payment", "POST", "/api/payments",
        { policyId: state.lookedUp.id, customerId: state.lookedUp.customerId, amountPaise: paise, method: $("#p-method").value },
        { "Idempotency-Key": state.idempotencyKey });
      if (p.status === "SUCCESS") showResult(`Payment ${p.id} received: ${inr2.format(p.amountPaise / 100)} by ${label(p.method)} for ${p.policyId}.`, "ok");
      else showResult(`Payment ${p.id} failed: ${p.failureReason || "declined"}. Nothing was charged.`, "bad");
      state.idempotencyKey = newKey();
      $("#record-panel").hidden = true;
      await loadPayments();
    } catch (e) {
      err.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  });

  $("#open-record").addEventListener("click", () => {
    state.idempotencyKey = newKey();
    $("#record-panel").hidden = false;
    $("#result").hidden = true;
    const p = param("policy");
    if (p && !$("#p-policy").value) { $("#p-policy").value = p; lookUpPolicy(); }
    $("#p-policy").focus();
  });
  $("#close-record").addEventListener("click", () => ($("#record-panel").hidden = true));

  if (param("policy")) {
    $("#filter-policy").value = param("policy");
    $("#open-record").click();
  }
  loadPayments();
})();
