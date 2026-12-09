(function () {
  const { call, inr2, short, date, dateTime, h, label, statusBadge, byNewest, param } = window.KSYS;
  const $ = (s) => document.querySelector(s);

  // Same rules as the Claims Service (claims-service/src/domain.ts).
  const REQUIRED = {
    DEATH: ["DEATH_CERTIFICATE", "CLAIM_FORM", "NOMINEE_ID", "BANK_PROOF"],
    MATURITY: ["CLAIM_FORM", "BANK_PROOF"],
    SURRENDER: ["SURRENDER_FORM", "BANK_PROOF"],
    RIDER: ["CLAIM_FORM", "MEDICAL_RECORDS", "BANK_PROOF"],
  };
  const FILTERS = [
    { key: "open", name: "Open", test: (c) => ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED"].includes(c.status) },
    { key: "approved", name: "Approved", test: (c) => c.status === "APPROVED" },
    { key: "settled", name: "Settled", test: (c) => c.status === "SETTLED" },
    { key: "rejected", name: "Rejected", test: (c) => c.status === "REJECTED" },
    { key: "all", name: "All", test: () => true },
  ];
  // Buttons offered for each status: [action, button text, style]
  const ACTIONS = {
    SUBMITTED: [["review", "Start review", "primary"]],
    INFO_REQUESTED: [["review", "Resume review", "primary"]],
    UNDER_REVIEW: [["approve", "Approve", "primary"], ["requestInfo", "Request information", "secondary"], ["reject", "Reject", "secondary danger"]],
    APPROVED: [["settle", "Mark as settled", "primary"]],
  };

  const STEP_TEXT = {
    submit: "Claim registered", review: "Review started", requestInfo: "Information requested",
    approve: "Approved", reject: "Rejected", settle: "Settled",
  };

  const state = { claims: [], filter: "open", selected: param("claim") };
  const rupees = (s) => Number(String(s).replace(/[^\d.]/g, ""));

  // ---------- list ----------
  async function loadClaims() {
    $("#list-error").textContent = "";
    try {
      state.claims = (await call("Claims", "GET", "/api/claims")).sort(byNewest);
    } catch (e) {
      $("#list-error").textContent = e.message;
      state.claims = [];
    }
    const sel = state.claims.find((c) => c.id === state.selected);
    if (sel && !FILTERS.find((f) => f.key === state.filter).test(sel)) state.filter = "all";
    renderFilters();
    renderList();
    renderDetail();
  }

  function renderFilters() {
    $("#filters").replaceChildren(...FILTERS.map((f) =>
      h("button", { type: "button", "aria-pressed": String(state.filter === f.key), onClick: () => { state.filter = f.key; renderFilters(); renderList(); } },
        f.name, h("span", { class: "n" }, state.claims.filter(f.test).length))));
  }

  function renderList() {
    const f = FILTERS.find((x) => x.key === state.filter);
    const rows = state.claims.filter(f.test);
    const tbody = $("#claims-body");
    if (!rows.length) {
      tbody.replaceChildren(h("tr", null, h("td", { colspan: 6 }, h("p", { class: "empty" }, `No ${f.key === "all" ? "" : f.name.toLowerCase() + " "}claims.`))));
      return;
    }
    tbody.replaceChildren(...rows.map((c) => {
      const select = () => { state.selected = c.id; history.replaceState(null, "", `?claim=${c.id}`); renderList(); renderDetail(); };
      return h("tr", { class: "clickable", "aria-selected": String(c.id === state.selected), onClick: select },
        h("td", null, h("button", { type: "button", class: "row-link", onClick: (e) => { e.stopPropagation(); select(); } }, c.id)),
        h("td", { class: "id" }, c.policyId),
        h("td", null, label(c.claimType)),
        h("td", { class: "num" }, short(c.claimedAmount)),
        h("td", null, statusBadge(c.status)),
        h("td", null, dateTime(c.updatedAt)));
    }));
  }

  // ---------- detail ----------
  function renderDetail() {
    const c = state.claims.find((x) => x.id === state.selected);
    $("#detail").hidden = !c;
    if (!c) return;
    $("#d-error").textContent = "";
    $("#d-title").textContent = `Claim ${c.id}`;
    $("#d-status").replaceChildren(statusBadge(c.status));

    const facts = [
      ["Policy", c.policyId], ["Customer", c.customerId], ["Type", label(c.claimType)],
      ["Claimed", inr2.format(c.claimedAmount)],
      c.approvedAmount != null && ["Approved", inr2.format(c.approvedAmount)],
      ["Submitted", date(c.createdAt)], c.description && ["Description", c.description],
    ].filter(Boolean);
    $("#d-facts").replaceChildren(...facts.flatMap(([k, v]) => [h("dt", null, k), h("dd", null, v)]));

    const required = REQUIRED[c.claimType] || [];
    const extra = c.documents.filter((d) => !required.includes(d));
    const missing = required.filter((d) => !c.documents.includes(d));
    $("#d-docs").replaceChildren(
      ...required.map((d) => c.documents.includes(d)
        ? h("li", null, h("span", { class: "doc-ok", "aria-hidden": "true" }, "✓"), label(d))
        : h("li", null, h("span", { class: "doc-missing", "aria-hidden": "true" }, "✕"), `${label(d)} — missing`)),
      ...extra.map((d) => h("li", null, h("span", { class: "doc-ok", "aria-hidden": "true" }, "✓"), label(d))));
    const closed = c.status === "SETTLED" || c.status === "REJECTED";
    $("#d-add-docs").hidden = closed || missing.length === 0;
    $("#d-missing-checks").replaceChildren(...missing.map((d) =>
      h("label", null, h("input", { type: "checkbox", value: d }), label(d))));

    const actions = ACTIONS[c.status] || [];
    $("#d-actions").hidden = actions.length === 0;
    $("#d-amount-field").hidden = c.status !== "UNDER_REVIEW";
    $("#d-amount").value = String(c.claimedAmount);
    $("#d-note").value = "";
    $("#d-buttons").replaceChildren(...actions.map(([action, text, cls]) => {
      const blocked = action === "approve" && missing.length > 0;
      return h("button", { type: "button", class: cls, disabled: blocked, title: blocked ? "Mark all required documents as received first" : null, onClick: () => act(c, action) }, text);
    }));
    if (c.status === "UNDER_REVIEW" && missing.length) {
      $("#d-error").textContent = `Approval needs every required document. Missing: ${missing.map(label).join(", ")}.`;
    }

    $("#d-history").replaceChildren(...[...c.history].reverse().map((e) =>
      h("li", null, h("strong", null, STEP_TEXT[e.action] || label(e.to)),
        h("span", { class: "when" }, dateTime(e.at)), e.note && h("span", { class: "note" }, `“${e.note}”`))));
  }

  async function act(c, action) {
    const note = $("#d-note").value.trim();
    if ((action === "reject" || action === "requestInfo") && !note) {
      $("#d-error").textContent = action === "reject" ? "Add a note giving the reason for rejecting." : "Add a note saying what information is needed.";
      $("#d-note").focus();
      return;
    }
    if (action === "reject" && !confirm(`Reject claim ${c.id}? This can't be undone.`)) return;
    const body = { note: note || undefined };
    if (action === "approve") body.approvedAmount = rupees($("#d-amount").value);
    try {
      await call("Claims", "POST", `/api/claims/${c.id}/${action}`, body);
      await loadClaims();
    } catch (e) {
      $("#d-error").textContent = e.message;
    }
  }

  $("#d-add-docs-btn").addEventListener("click", async () => {
    const docs = [...document.querySelectorAll("#d-missing-checks input:checked")].map((i) => i.value);
    if (!docs.length) return ($("#d-error").textContent = "Tick the documents you have received.");
    try {
      await call("Claims", "POST", `/api/claims/${state.selected}/documents`, { documents: docs });
      await loadClaims();
    } catch (e) {
      $("#d-error").textContent = e.message;
    }
  });

  // ---------- register ----------
  let lookedUp = null;
  function renderDocChecks() {
    $("#r-docs").replaceChildren(...REQUIRED[$("#r-type").value].map((d) =>
      h("label", null, h("input", { type: "checkbox", value: d }), label(d))));
  }
  $("#r-type").addEventListener("change", renderDocChecks);

  async function lookUpPolicy() {
    const id = $("#r-policy").value.trim().toUpperCase();
    $("#r-policy").value = id;
    const info = $("#r-policy-info");
    lookedUp = null;
    info.textContent = "";
    if (!/^POL-\d+$/.test(id)) return (info.textContent = "Enter a policy number like POL-500001.");
    try {
      const p = await call("Policy", "GET", `/api/policies/${id}`);
      lookedUp = p;
      info.textContent = `${label(p.productType)} for ${p.customerId} · ${short(p.sumAssured)} cover · status ${label(p.status)}` +
        (p.status === "Active" ? "" : ". Note: this policy is not active.");
      if (!$("#r-amount").value) $("#r-amount").value = new Intl.NumberFormat("en-IN").format(Number(p.sumAssured));
    } catch (e) {
      info.textContent = e.status === 404 ? `No policy found with number ${id}.` : e.message;
    }
  }
  $("#r-lookup").addEventListener("click", lookUpPolicy);
  $("#r-policy").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); lookUpPolicy(); } });

  $("#r-submit").addEventListener("click", async () => {
    const err = $("#r-error");
    err.textContent = "";
    if (!lookedUp || lookedUp.id !== $("#r-policy").value.trim().toUpperCase()) await lookUpPolicy();
    if (!lookedUp) return (err.textContent = "Look up a valid policy first.");
    const amount = rupees($("#r-amount").value);
    if (!(amount > 0)) return (err.textContent = "Enter the amount claimed.");
    try {
      const c = await call("Claims", "POST", "/api/claims", {
        policyId: lookedUp.id,
        customerId: lookedUp.customerId,
        claimType: $("#r-type").value,
        claimedAmount: amount,
        description: $("#r-desc").value.trim() || undefined,
        documents: [...document.querySelectorAll("#r-docs input:checked")].map((i) => i.value),
      });
      $("#register-panel").hidden = true;
      ["#r-policy", "#r-amount", "#r-desc"].forEach((s) => ($(s).value = ""));
      $("#r-policy-info").textContent = "";
      state.selected = c.id;
      state.filter = "open";
      history.replaceState(null, "", `?claim=${c.id}`);
      await loadClaims();
    } catch (e) {
      err.textContent = e.message;
    }
  });

  $("#open-register").addEventListener("click", () => {
    $("#register-panel").hidden = false;
    const p = param("policy");
    if (p && !$("#r-policy").value) { $("#r-policy").value = p; lookUpPolicy(); }
    $("#r-policy").focus();
  });
  $("#close-register").addEventListener("click", () => ($("#register-panel").hidden = true));
  $("#refresh").addEventListener("click", loadClaims);

  renderDocChecks();
  if (param("policy")) $("#open-register").click();
  loadClaims();
})();
