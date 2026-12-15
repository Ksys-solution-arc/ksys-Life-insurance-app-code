// Customer portal: everything the signed-in customer can see and do.
// Signed in through Keycloak (auth.js): the customer record is the one with the account's email.
// On localhost (no Keycloak) the test sign-in page (login.js) keeps the customer ID in sessionStorage.
(function () {
  const { call, inr0, inr2, date, dateTime, short, h, label, statusBadge, byNewest } = window.KSYS;
  const $ = (s) => document.querySelector(s);
  const auth = window.KSYS_AUTH;
  const sso = !!(auth && auth.enabled);

  let customerId = sessionStorage.getItem("ksys.customerId");
  if (!sso && !customerId) {
    location.replace("index.html");
    return;
  }
  $("#sign-out").addEventListener("click", (e) => {
    sessionStorage.removeItem("ksys.customerId");
    if (sso) {
      e.preventDefault();
      auth.logout();
    }
  });

  /** The customer record that belongs to the signed-in Keycloak account (matched by email). */
  async function findMyCustomerId() {
    await auth.ready;
    if (auth.error) throw new Error(auth.error);
    await auth.token();
    const me = auth.profile();
    if (!me || !me.email) throw new Error("Your account has no email address. Please contact us.");
    const all = await call("Customer", "GET", "/api/customers");
    const mine = (all || []).find((c) => (c.email || "").toLowerCase() === me.email);
    if (!mine) {
      const err = new Error(`No KSYS Life policy is registered with ${me.email}. If you have a policy, call us to add this email to it.`);
      err.status = 404;
      throw err;
    }
    sessionStorage.setItem("ksys.customerId", mine.id);
    return mine.id;
  }

  const MONTHS = { Monthly: 1, Quarterly: 3, HalfYearly: 6, Yearly: 12 };
  const PER = { Monthly: "a month", Quarterly: "a quarter", HalfYearly: "every 6 months", Yearly: "a year" };
  const DOCS = {
    DEATH: "death certificate, claim form, nominee's ID proof and bank proof",
    MATURITY: "claim form and bank proof",
    SURRENDER: "surrender form and bank proof",
    RIDER: "claim form, medical records and bank proof",
  };
  const CLAIM_STEPS = ["SUBMITTED", "UNDER_REVIEW", "APPROVED", "SETTLED"];
  const state = { customer: null, policies: [], payments: [], claims: [] };

  function showResult(text, tone) {
    const el = $("#result");
    el.className = `banner ${tone}`;
    el.textContent = text;
    el.hidden = false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  // ---------- premium dates ----------
  function addMonths(d, n) {
    const x = new Date(d);
    x.setMonth(x.getMonth() + n);
    return x;
  }
  /**
   * The first premium not yet paid. Premiums fall due every `step` months from the start
   * date; each successful payment covers the next one in order. A date before today means
   * the premium is overdue.
   */
  function nextDue(p) {
    if (p.status !== "Active" || !p.commencementDate) return null;
    const step = MONTHS[p.premiumFrequency] || 12;
    const paid = state.payments.filter((x) => x.policyId === p.id && x.status === "SUCCESS").length;
    const due = addMonths(new Date(p.commencementDate), paid * step);
    const end = p.maturityDate ? new Date(p.maturityDate) : null;
    return end && due >= end ? null : due;
  }
  function isOverdue(d) {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    return d < today;
  }

  // ---------- load ----------
  async function load() {
    $("#page-error").textContent = "";
    try {
      if (sso) customerId = await findMyCustomerId();
      state.customer = await call("Customer", "GET", `/api/customers/${encodeURIComponent(customerId)}`);
    } catch (e) {
      $("#page-error").textContent = e.status === 404 && !sso ? "We couldn't find your account. Please sign in again." : e.message;
      return;
    }
    const safe = async (service, path) => { try { return await call(service, "GET", path); } catch { return null; } };
    const [policies, payments, claims, messages] = await Promise.all([
      safe("Policy", `/api/policies?customerId=${encodeURIComponent(customerId)}`),
      safe("Payment", "/api/payments"),
      safe("Claims", "/api/claims"),
      safe("Notification", `/api/notifications?customerId=${encodeURIComponent(customerId)}`),
    ]);
    state.policies = (policies || []).sort(byNewest);
    const mine = new Set(state.policies.map((p) => p.id));
    state.payments = (payments || []).filter((p) => p.customerId === customerId || mine.has(p.policyId)).sort(byNewest);
    state.claims = (claims || []).filter((c) => c.customerId === customerId || mine.has(c.policyId)).sort(byNewest);
    if (!policies) $("#page-error").textContent = "Your policies can't be shown right now. Please try again in a few minutes.";

    renderWelcome();
    renderPolicies();
    renderPayments();
    renderClaims();
    renderMessages(messages || []);
    renderProfile();
  }

  // ---------- welcome ----------
  function renderWelcome() {
    const c = state.customer;
    $("#hello").textContent = `Namaste, ${c.firstName}`;
    const active = state.policies.filter((p) => p.status === "Active");
    $("#hello-sub").textContent = state.policies.length
      ? `You have ${state.policies.length} polic${state.policies.length === 1 ? "y" : "ies"} with KSYS Life` +
        (active.length ? `, ${active.length} active with ${short(active.reduce((s, p) => s + Number(p.sumAssured), 0))} of cover.` : ".")
      : "You don't have any policies with us yet.";

    const dues = state.policies.map((p) => ({ p, due: nextDue(p) })).filter((x) => x.due).sort((a, b) => a.due - b.due);
    $("#due-card").hidden = dues.length === 0;
    if (dues.length) {
      const { p, due } = dues[0];
      const late = isOverdue(due);
      $("#due-card").querySelector(".tile-label").textContent = late ? "Premium overdue" : "Next premium due";
      $("#due-card").classList.toggle("overdue", late);
      $("#due-amount").textContent = inr2.format(Number(p.premiumAmount));
      $("#due-when").textContent = `${late ? "Was due" : "Due"} ${date(due)} · ${label(p.productType)} ${p.id}`;
      $("#due-pay").onclick = () => openPay(p);
    }
  }

  // ---------- policies ----------
  function renderPolicies() {
    const box = $("#policy-cards");
    if (!state.policies.length) {
      box.replaceChildren(h("p", { class: "empty" }, "No policies yet. Speak to your KSYS Life advisor to get covered."));
      return;
    }
    box.replaceChildren(...state.policies.map((p) => {
      const due = nextDue(p);
      const lastPaid = state.payments.find((x) => x.policyId === p.id && x.status === "SUCCESS");
      const canPay = ["Proposed", "Active", "Lapsed"].includes(p.status);
      const card = h("article", { class: "policy-card", id: `card-${p.id}` },
        h("div", { class: "policy-top" },
          h("div", null, h("h3", null, label(p.productType)), h("span", { class: "policy-no" }, p.id)),
          statusBadge(p.status)),
        h("div", { class: "policy-figures" },
          h("div", null, h("span", { class: "tile-label" }, "Cover"), h("strong", null, short(p.sumAssured))),
          h("div", null, h("span", { class: "tile-label" }, "Premium"), h("strong", null, inr2.format(Number(p.premiumAmount))), h("span", { class: "tile-sub" }, PER[p.premiumFrequency])),
          h("div", null, h("span", { class: "tile-label" }, p.maturityDate ? "Matures" : "Term"), h("strong", null, p.maturityDate ? date(p.maturityDate) : `${p.termYears} years`))),
        h("dl", { class: "policy-facts" },
          p.commencementDate && [h("dt", null, "Started"), h("dd", null, date(p.commencementDate))],
          due && [h("dt", null, "Next premium"), h("dd", { class: isOverdue(due) ? "overdue-text" : null }, isOverdue(due) ? `${date(due)} (overdue)` : date(due))],
          [h("dt", null, "Last paid"), h("dd", null, lastPaid ? `${inr2.format(lastPaid.amountPaise / 100)} on ${date(lastPaid.createdAt)}` : "No payments yet")],
          [h("dt", null, "Nominees"), h("dd", null, p.nominees && p.nominees.length ? p.nominees.map((n) => `${n.name} (${n.relationship}, ${n.sharePercent}%)`).join(", ") : "None recorded")]),
        p.status === "Proposed" && h("p", { class: "banner warn-soft" }, "Your policy starts once the first premium is paid and our team activates it."),
        p.status === "Lapsed" && h("p", { class: "banner bad" }, "This policy has lapsed because a premium was missed. Pay now and call us to reinstate it."),
        h("div", { class: "action-row" },
          canPay && h("button", { type: "button", class: "primary", onClick: () => openPay(p) }, "Pay premium"),
          ["Active", "Matured", "Lapsed"].includes(p.status) && h("button", { type: "button", class: "secondary", onClick: () => openClaim(p) }, "Make a claim")),
        h("div", { class: "form-slot" }));
      return card;
    }));
  }

  function slotFor(p) {
    document.querySelectorAll(".form-slot").forEach((s) => s.replaceChildren());
    return document.querySelector(`#card-${CSS.escape(p.id)} .form-slot`);
  }

  // ---------- pay premium ----------
  function openPay(p) {
    const slot = slotFor(p);
    const form = $("#pay-template").content.firstElementChild.cloneNode(true);
    const key = crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    form.querySelector(".pay-line").textContent = `${inr2.format(Number(p.premiumAmount))} for ${label(p.productType)} ${p.id}.`;
    form.querySelectorAll('input[name="pay-method"]').forEach((r) => (r.name = `pay-method-${p.id}`));
    form.querySelector(".pay-cancel").addEventListener("click", () => slot.replaceChildren());
    form.querySelector(".pay-confirm").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = "Paying…";
      try {
        const pay = await call("Payment", "POST", "/api/payments", {
          policyId: p.id,
          customerId,
          amountPaise: Math.round(Number(p.premiumAmount) * 100),
          method: form.querySelector(`input[name="pay-method-${p.id}"]:checked`).value,
        }, { "Idempotency-Key": key });
        if (pay.status === "SUCCESS") {
          showResult(`Thank you. We received ${inr2.format(pay.amountPaise / 100)} for ${p.id}. Your reference is ${pay.id}.`, "ok");
          notify("PAYMENT_RECEIVED", { name: state.customer.firstName, policyId: p.id, amount: (pay.amountPaise / 100).toFixed(2), paymentId: pay.id });
        } else {
          showResult(`Your payment didn't go through (${pay.failureReason || "declined"}). Nothing was charged. Please try another method.`, "bad");
          notify("PAYMENT_FAILED", { name: state.customer.firstName, policyId: p.id, amount: (pay.amountPaise / 100).toFixed(2) });
        }
        await load();
      } catch (ex) {
        form.querySelector(".pay-error").textContent = ex.message;
        btn.disabled = false;
        btn.textContent = "Pay";
      }
    });
    slot.replaceChildren(form);
    form.querySelector("input").focus();
  }

  // ---------- make a claim ----------
  function openClaim(p) {
    const slot = slotFor(p);
    const form = $("#claim-template").content.firstElementChild.cloneNode(true);
    form.querySelectorAll(".field > label").forEach((l, i) => {
      const input = l.parentElement.querySelector("input, select, textarea");
      input.id = `claim-${p.id}-${i}`;
      l.htmlFor = input.id;
    });
    const type = form.querySelector(".claim-type");
    const docs = () => (form.querySelector(".claim-docs").textContent = `After you submit, our team will ask you for the ${DOCS[type.value]}.`);
    type.addEventListener("change", docs);
    if (p.status === "Matured") type.value = "MATURITY";
    docs();
    form.querySelector(".claim-amount").value = new Intl.NumberFormat("en-IN").format(Number(p.sumAssured));
    form.querySelector(".claim-cancel").addEventListener("click", () => slot.replaceChildren());
    form.querySelector(".claim-confirm").addEventListener("click", async (e) => {
      const err = form.querySelector(".claim-error");
      const amount = Number(form.querySelector(".claim-amount").value.replace(/[^\d.]/g, ""));
      const desc = form.querySelector(".claim-desc").value.trim();
      if (!(amount > 0)) return (err.textContent = "Enter the amount you are claiming.");
      if (desc.length < 10) return (err.textContent = "Tell us briefly what happened, so we can review your claim.");
      e.currentTarget.disabled = true;
      try {
        const c = await call("Claims", "POST", "/api/claims", { policyId: p.id, customerId, claimType: type.value, claimedAmount: amount, description: desc });
        showResult(`Your claim ${c.id} has been registered. We'll contact you about the documents we need.`, "ok");
        notify("CLAIM_STATUS_CHANGED", { name: state.customer.firstName, claimId: c.id, status: "submitted" });
        await load();
        document.querySelector("#claims").scrollIntoView({ behavior: "smooth" });
      } catch (ex) {
        err.textContent = ex.message;
        e.currentTarget.disabled = false;
      }
    });
    slot.replaceChildren(form);
    type.focus();
  }

  // Confirmation SMS and email; a failure here never blocks the customer.
  function notify(template, variables) {
    call("Notification", "POST", "/api/notifications", {
      customerId, recipient: "+91" + state.customer.phone, channels: ["SMS", "EMAIL"], template, variables,
    }).catch(() => {});
  }

  // ---------- payments ----------
  function renderPayments() {
    const tbody = $("#payments-body");
    if (!state.payments.length) {
      tbody.replaceChildren(h("tr", null, h("td", { colspan: 6 }, h("p", { class: "empty" }, "No payments yet."))));
      return;
    }
    tbody.replaceChildren(...state.payments.slice(0, 12).map((p) => h("tr", null,
      h("td", null, dateTime(p.createdAt)),
      h("td", { class: "id" }, p.policyId),
      h("td", { class: "num" }, inr2.format(p.amountPaise / 100)),
      h("td", null, label(p.method)),
      h("td", null, statusBadge(p.status)),
      h("td", { class: "id" }, p.id))));
  }

  // ---------- claims ----------
  function renderClaims() {
    const box = $("#claims-list");
    if (!state.claims.length) {
      box.replaceChildren(h("p", { class: "empty" }, "You haven't made any claims. Use Make a claim on a policy if you need to."));
      return;
    }
    box.replaceChildren(...state.claims.map((c) => {
      const rejected = c.status === "REJECTED";
      const reached = CLAIM_STEPS.indexOf(c.status === "INFO_REQUESTED" ? "UNDER_REVIEW" : c.status);
      const lastNote = [...c.history].reverse().find((x) => x.note);
      return h("article", { class: "claim-card" },
        h("div", { class: "policy-top" },
          h("div", null, h("h3", null, `${label(c.claimType)} claim`), h("span", { class: "policy-no" }, `${c.id} · ${c.policyId} · ${short(c.claimedAmount)}`)),
          statusBadge(c.status)),
        !rejected && h("ol", { class: "progress", "aria-label": "Claim progress" },
          CLAIM_STEPS.map((s, i) => h("li", { class: i <= reached ? "done" : "", "aria-current": i === reached ? "step" : null }, label(s)))),
        c.status === "INFO_REQUESTED" && h("p", { class: "banner warn-soft" }, "We need more information from you." + (lastNote ? ` ${lastNote.note}` : "") + " Please call us or visit a branch."),
        c.status === "APPROVED" && h("p", { class: "banner ok" }, `Approved for ${inr2.format(c.approvedAmount)}. The money will reach your bank account shortly.`),
        c.status === "SETTLED" && h("p", { class: "banner ok" }, `Paid: ${inr2.format(c.approvedAmount)}.`),
        rejected && h("p", { class: "banner bad" }, "This claim was not approved." + (lastNote ? ` Reason: ${lastNote.note}` : "") + " Call us if you'd like to discuss it."),
        h("p", { class: "hint" }, `Registered ${date(c.createdAt)} · last update ${dateTime(c.updatedAt)}`));
    }));
  }

  // ---------- messages ----------
  function renderMessages(list) {
    const ul = $("#messages-list");
    const recent = [...list].sort(byNewest).slice(0, 8);
    if (!recent.length) {
      ul.replaceChildren(h("li", null, h("p", { class: "empty" }, "No messages yet.")));
      return;
    }
    ul.replaceChildren(...recent.map((m) => h("li", null,
      h("p", null, m.message),
      h("span", { class: "tile-sub" }, `${dateTime(m.createdAt)} · ${m.deliveries.map((d) => label(d.channel)).join(", ")}`))));
  }

  // ---------- profile ----------
  function renderProfile() {
    const c = state.customer;
    const facts = [
      ["Name", `${c.firstName} ${c.lastName}`],
      ["Customer ID", c.id],
      ["Date of birth", date(c.dateOfBirth)],
      ["Mobile", `+91 ••••• ${c.phone.slice(-5)}`],
      ["Email", c.email],
      ["PAN", `${c.panNumber.slice(0, 5)}••••${c.panNumber.slice(-1)}`],
      ["Address", c.address || "—"],
      ["KYC", { VERIFIED: "Verified", PENDING: "Pending — our team will contact you", REJECTED: "Not accepted — please call us" }[c.kycStatus] || c.kycStatus],
    ];
    $("#profile-facts").replaceChildren(...facts.flatMap(([k, v]) => [h("dt", null, k), h("dd", null, v)]));
  }

  // Keep the menu highlight in step with the section in view.
  const links = [...document.querySelectorAll(".appbar nav a")];
  window.addEventListener("hashchange", () => links.forEach((a) => (a.getAttribute("href") === location.hash ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current"))));

  load();
})();
