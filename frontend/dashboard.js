(function () {
  const { call, inr0, inr2, count, dateTime, short, h, label, statusBadge, byNewest } = window.KSYS;
  let customerById = new Map();
  const $ = (s) => document.querySelector(s);
  const OPEN_CLAIMS = ["SUBMITTED", "UNDER_REVIEW", "INFO_REQUESTED", "APPROVED"];
  const POLICY_STATUSES = ["Proposed", "Active", "Lapsed", "Surrendered", "Matured", "Cancelled"];

  // Each service is loaded on its own, so one service being down doesn't blank the page.
  async function load(service, path, errorEl) {
    $(errorEl).textContent = "";
    try {
      return await call(service, "GET", path);
    } catch (e) {
      $(errorEl).textContent = e.message;
      return null;
    }
  }

  function age(dob) {
    const d = new Date(dob), t = new Date();
    let a = t.getFullYear() - d.getFullYear();
    if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) a--;
    return a;
  }

  /** Customer name with the ID underneath; just the ID if the customer can't be loaded. */
  function customerCell(id) {
    const c = customerById.get(id);
    return h("td", null,
      c ? h("span", { class: "cell-name" }, `${c.firstName} ${c.lastName}`) : null,
      h("span", { class: c ? "cell-sub" : "id" }, id));
  }

  function emptyRow(tbody, cols, text) {
    tbody.replaceChildren(h("tr", null, h("td", { colspan: cols }, h("p", { class: "empty" }, text))));
  }

  async function refresh() {
    const [customers, policies, payments, claims] = await Promise.all([
      load("Customer", "/api/customers", "#customers-error"),
      load("Policy", "/api/policies", "#policies-error"),
      load("Payment", "/api/payments", "#payments-error"),
      load("Claims", "/api/claims", "#claims-error"),
    ]);
    $("#as-of").textContent = `Updated ${dateTime(new Date())}.`;

    // Customers
    customerById = new Map((customers || []).map((c) => [c.id, c]));
    if (customers) {
      const policyCount = new Map();
      (policies || []).forEach((p) => policyCount.set(p.customerId, (policyCount.get(p.customerId) || 0) + 1));
      const LIMIT = 10;
      const newest = [...customers].sort(byNewest).slice(0, LIMIT);
      $("#customers-note").textContent = customers.length > LIMIT ? `The ${LIMIT} newest of ${customers.length}` : "";
      const fmtDob = (d) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(d));
      const fmtPhone = (p) => `+91 ${String(p).slice(0, 5)} ${String(p).slice(5)}`;
      const kycBadge = (k) => { const b = statusBadge(k); b.textContent = `KYC ${b.textContent.toLowerCase()}`; return b; };
      if (!newest.length) emptyRow($("#customers-body"), 9, "No customers yet. Add one from the New policy page.");
      else $("#customers-body").replaceChildren(...newest.map((c) => {
        const n = policyCount.get(c.id) || 0;
        return h("tr", null,
          h("td", null, h("span", { class: "cell-name" }, `${c.firstName} ${c.lastName}`), h("span", { class: "cell-sub" }, c.id)),
          h("td", null, h("span", { class: "nowrap" }, fmtDob(c.dateOfBirth)), h("span", { class: "cell-sub" }, `Age ${age(c.dateOfBirth)}`)),
          h("td", { class: "id" }, fmtPhone(c.phone)),
          h("td", null, c.email ? h("a", { href: `mailto:${c.email}` }, c.email) : "—"),
          h("td", { class: "id" }, c.panNumber),
          h("td", { class: "wrap" }, c.address || "—"),
          h("td", null, kycBadge(c.kycStatus)),
          h("td", { class: "num" }, policies ? n : "—"),
          h("td", null, h("a", { class: "nowrap", href: `policy-new.html?customer=${encodeURIComponent(c.id)}` }, "New policy")));
      }));
      const pending = customers.filter((c) => c.kycStatus !== "VERIFIED").length;
      $("#t-customers").textContent = count.format(customers.length);
      $("#t-customers-sub").textContent = pending ? `${pending} awaiting KYC` : "All KYC verified";
    } else $("#t-customers").textContent = "—";

    // Policies
    if (policies) {
      const active = policies.filter((p) => p.status === "Active");
      const cover = active.reduce((s, p) => s + Number(p.sumAssured), 0);
      $("#t-policies").textContent = count.format(active.length);
      $("#t-policies-sub").textContent = `${short(cover)} cover in force · ${policies.length} policies in total`;

      const max = Math.max(1, ...POLICY_STATUSES.map((s) => policies.filter((p) => p.status === s).length));
      $("#status-bars").replaceChildren(
        ...POLICY_STATUSES.map((s) => {
          const n = policies.filter((p) => p.status === s).length;
          return h("li", { class: "bar-row" },
            h("span", null, label(s)),
            h("span", { class: "bar-track", "aria-hidden": "true" }, h("span", { class: "bar-fill", style: `display:block;width:${(n / max) * 100}%` })),
            h("span", { class: "num" }, n));
        }));

      const tbody = $("#recent-policies");
      const recent = [...policies].sort(byNewest).slice(0, 6);
      if (!recent.length) emptyRow(tbody, 6, "No policies yet. Issue the first one from New policy.");
      else tbody.replaceChildren(...recent.map((p) => h("tr", null,
        h("td", { class: "id" }, p.id),
        customerCell(p.customerId),
        h("td", null, label(p.productType)),
        h("td", { class: "num" }, short(p.sumAssured)),
        h("td", { class: "num" }, `${inr0.format(Number(p.premiumAmount))} / ${{ Monthly: "mo", Quarterly: "qtr", HalfYearly: "half-yr", Yearly: "yr" }[p.premiumFrequency] || ""}`),
        h("td", null, statusBadge(p.status)))));
    }

    // Payments
    if (payments) {
      const ok = payments.filter((p) => p.status === "SUCCESS");
      const failed = payments.filter((p) => p.status === "FAILED").length;
      $("#t-collected").textContent = short(ok.reduce((s, p) => s + p.amountPaise, 0) / 100);
      $("#t-collected-sub").textContent = `${ok.length} successful payment${ok.length === 1 ? "" : "s"}` + (failed ? ` · ${failed} failed` : "");
      $("#t-collected-sub").className = "tile-sub" + (failed ? " bad" : "");

      const tbody = $("#latest-payments");
      const latest = [...payments].sort(byNewest).slice(0, 5);
      if (!latest.length) emptyRow(tbody, 3, "No payments yet.");
      else tbody.replaceChildren(...latest.map((p) => h("tr", null,
        h("td", { class: "id" }, p.policyId),
        h("td", { class: "num" }, inr2.format(p.amountPaise / 100)),
        h("td", null, statusBadge(p.status)))));
    }

    // Claims
    if (claims) {
      const open = claims.filter((c) => OPEN_CLAIMS.includes(c.status));
      const review = open.filter((c) => c.status === "SUBMITTED" || c.status === "UNDER_REVIEW").length;
      $("#t-claims").textContent = count.format(open.length);
      $("#t-claims-sub").textContent = open.length
        ? `${short(open.reduce((s, c) => s + c.claimedAmount, 0))} claimed · ${review} to review`
        : "Nothing waiting";

      const tbody = $("#open-claims");
      const list = [...open].sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt))).slice(0, 6);
      if (!list.length) emptyRow(tbody, 6, "No claims need action.");
      else tbody.replaceChildren(...list.map((c) => h("tr", null,
        h("td", null, h("a", { class: "row-link", href: `claims.html?claim=${encodeURIComponent(c.id)}` }, c.id), h("span", { class: "cell-sub" }, c.policyId)),
        customerCell(c.customerId),
        h("td", null, label(c.claimType)),
        h("td", { class: "num" }, short(c.claimedAmount)),
        h("td", null, statusBadge(c.status)),
        h("td", null, dateTime(c.updatedAt)))));
    }
  }

  $("#refresh").addEventListener("click", refresh);
  refresh();
})();
