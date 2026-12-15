// Shared helpers for the KSYS Life staff pages (dashboard, claims, payments).
window.KSYS = (function () {
  const API = window.KSYS_API_BASE || "";

  /** Calls a service through the gateway. Throws an Error with .status on failure. */
  async function call(service, method, path, body, headers = {}) {
    let res;
    try {
      // Keycloak access token for Kong (auth.js); nothing on localhost
      const auth = window.KSYS_AUTH ? await window.KSYS_AUTH.headers() : {};
      res = await fetch(API + path, {
        method,
        headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...auth, ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new Error(`Can't reach the ${service} Service. Is the platform running?`);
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

  const inr0 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 });
  const inr2 = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const count = new Intl.NumberFormat("en-IN");
  const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const dateTimeFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

  const date = (d) => (d ? dateFmt.format(new Date(d)) : "—");
  const dateTime = (d) => (d ? dateTimeFmt.format(new Date(d)) : "—");

  /** Short rupee amounts for headline figures: ₹12.5 lakh, ₹3.2 crore. */
  function short(n) {
    n = Number(n) || 0;
    if (n >= 1e7) return `₹${+(n / 1e7).toFixed(2)} crore`;
    if (n >= 1e5) return `₹${+(n / 1e5).toFixed(2)} lakh`;
    return inr0.format(n);
  }

  /** Builds DOM safely (text is never parsed as HTML). */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (v === true) el.setAttribute(k, "");
      else el.setAttribute(k, v);
    }
    for (const c of kids.flat()) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : String(c));
    }
    return el;
  }

  const LABELS = {
    TermLife: "Term Life", WholeLife: "Whole Life", Endowment: "Endowment", Ulip: "ULIP",
    HalfYearly: "Half-yearly", NOMINEE_ID: "Nominee ID", PAN_CARD: "PAN card", NETBANKING: "Net banking", UPI: "UPI", CARD: "Card", NACH: "NACH",
  };
  function label(s) {
    if (!s) return "—";
    if (LABELS[s]) return LABELS[s];
    const t = String(s).replace(/_/g, " ").toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  const TONE = {
    Active: "ok", Matured: "ok", SUCCESS: "ok", APPROVED: "ok", SETTLED: "ok", VERIFIED: "ok",
    Lapsed: "bad", Cancelled: "bad", FAILED: "bad", REJECTED: "bad",
    INFO_REQUESTED: "warn", PENDING: "warn",
  };
  const statusBadge = (s) => h("span", { class: "badge " + (TONE[s] || "") }, label(s));

  const byNewest = (a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  const param = (name) => new URLSearchParams(location.search).get(name);

  return { call, inr0, inr2, count, date, dateTime, short, h, label, statusBadge, byNewest, param };
})();
