// KSYS Life sign-in with Keycloak (OpenID Connect authorization code flow with PKCE).
//
// The portal decides everything from the address it is opened on, so the same image works in
// every environment:
//   <domain>         customer portal -> realm ksys-customers, client customer-portal
//   staff.<domain>   staff portal    -> realm ksys-staff,     client staff-portal
//   Keycloak         https://auth.<domain>
// On localhost (docker compose) there is no Keycloak: sign-in is off and the pages keep their
// local test behaviour.
//
// Tokens are kept in sessionStorage (this browser tab only, gone when it closes) and renewed
// shortly before they expire. Every API call sends "Authorization: Bearer <access token>";
// Kong checks it.
//
// Use on a page:  <script src="auth.js" data-require-login></script>  (sends visitors without a
// session to the sign-in page first), then KSYS_AUTH.headers() / KSYS_AUTH.profile() / KSYS_AUTH.logout().
(function () {
  const host = location.hostname;
  const local = host === "localhost" || host === "127.0.0.1" || /^\d+\.\d+\.\d+\.\d+$/.test(host);
  const staff = host.startsWith("staff.");
  const domain = staff ? host.slice("staff.".length) : host;
  const realm = staff ? "ksys-staff" : "ksys-customers";
  const clientId = staff ? "staff-portal" : "customer-portal";
  const issuer = `https://auth.${domain}/realms/${realm}`;
  const endpoint = issuer + "/protocol/openid-connect";
  const STORE = "ksys.auth." + realm;
  const PENDING = STORE + ".pending";
  const script = document.currentScript;
  const requireLogin = !!(script && script.hasAttribute("data-require-login"));

  // ---------- helpers ----------
  function b64url(bytes) {
    let s = "";
    for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function random(n) {
    return b64url(crypto.getRandomValues(new Uint8Array(n)));
  }
  async function challengeFor(verifier) {
    return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  }
  /** Claims of a JWT (not verified here: Kong and the services verify; the page only displays them). */
  function claims(jwt) {
    try {
      const part = jwt.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), "="));
      return JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    } catch {
      return {};
    }
  }
  function load() {
    try {
      return JSON.parse(sessionStorage.getItem(STORE) || "null");
    } catch {
      return null;
    }
  }
  function save(t) {
    const now = Date.now();
    const data = {
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      id_token: t.id_token,
      expiresAt: now + (t.expires_in || 0) * 1000,
      refreshExpiresAt: t.refresh_expires_in ? now + t.refresh_expires_in * 1000 : 0,
    };
    sessionStorage.setItem(STORE, JSON.stringify(data));
    return data;
  }
  function clear() {
    sessionStorage.removeItem(STORE);
  }
  async function tokenRequest(params) {
    const res = await fetch(endpoint + "/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, ...params }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error_description || data.error || `Sign-in failed (${res.status})`);
    return data;
  }

  // ---------- sign-in ----------
  /** Goes to Keycloak's sign-in page (or its registration page). Never resolves: the page navigates away. */
  let leaving = false;
  async function login(options = {}) {
    // Only the first call navigates: a second one would replace the saved state and verifier
    if (!local && !leaving) {
      leaving = true;
      const verifier = random(48);
      const state = random(16);
      const returnTo = options.returnTo || location.pathname + location.search;
      // Keycloak sends the visitor back to this page path (allowed: https://<portal>/*)
      const path = returnTo.split("?")[0] || "/";
      sessionStorage.setItem(PENDING, JSON.stringify({ state, verifier, returnTo, redirectUri: location.origin + path }));
      const params = new URLSearchParams({
        client_id: clientId,
        response_type: "code",
        scope: "openid",
        redirect_uri: location.origin + path,
        state,
        code_challenge: await challengeFor(verifier),
        code_challenge_method: "S256",
      });
      if (options.loginHint) params.set("login_hint", options.loginHint);
      const page = options.register ? "/registrations" : "/auth";
      location.assign(endpoint + page + "?" + params.toString());
    }
    return new Promise(() => {});
  }

  /** Finishes a sign-in when Keycloak has just sent the visitor back with ?code=...&state=... */
  async function handleCallback() {
    const q = new URLSearchParams(location.search);
    if (!q.has("state") || (!q.has("code") && !q.has("error"))) return;
    let pending = null;
    try {
      pending = JSON.parse(sessionStorage.getItem(PENDING) || "null");
    } catch {
      pending = null;
    }
    sessionStorage.removeItem(PENDING);
    // Remove code and state from the address bar (and the browser history) straight away
    history.replaceState(null, "", pending ? pending.returnTo : location.pathname);
    if (q.has("error")) throw new Error(q.get("error_description") || q.get("error"));
    if (!pending || pending.state !== q.get("state")) throw new Error("Your sign-in expired. Please sign in again.");
    save(await tokenRequest({
      grant_type: "authorization_code",
      code: q.get("code"),
      redirect_uri: pending.redirectUri,
      code_verifier: pending.verifier,
    }));
  }

  // One renewal at a time: Keycloak accepts each refresh token only once
  let renewing = null;
  async function renew(t) {
    if (!renewing) {
      renewing = tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh_token })
        .then(save)
        .catch(() => {
          clear();
          return null;
        })
        .finally(() => {
          renewing = null;
        });
    }
    return renewing;
  }

  const ready = (local ? Promise.resolve() : handleCallback()).catch((e) => {
    clear();
    api.error = e.message;
  });

  /** A valid access token, renewed if it expires within 30 seconds; signs in again when the session has ended. */
  async function token() {
    if (local) return null;
    await ready;
    let t = load();
    if (t && Date.now() > t.expiresAt - 30000) t = await renew(t);
    if (!t) return login();
    return t.access_token;
  }

  /** Headers for fetch(): {Authorization: "Bearer ..."}, or {} on localhost. */
  async function headers() {
    const t = await token();
    return t ? { Authorization: "Bearer " + t } : {};
  }

  /** Who is signed in (from the ID and access tokens), or null. */
  function profile() {
    const t = load();
    if (!t) return null;
    const id = claims(t.id_token);
    const access = claims(t.access_token);
    return {
      id: id.sub,
      email: (id.email || access.email || "").toLowerCase(),
      name: id.name || id.preferred_username || id.email || "",
      roles: access.roles || [],
    };
  }

  /** Ends the Keycloak session too, then returns to the portal's start page. */
  function logout() {
    const t = load();
    clear();
    if (local) {
      location.assign("/");
      return;
    }
    const params = new URLSearchParams({ client_id: clientId, post_logout_redirect_uri: location.origin + "/" });
    if (t && t.id_token) params.set("id_token_hint", t.id_token);
    location.assign(endpoint + "/logout?" + params.toString());
  }

  const api = {
    enabled: !local,
    portal: staff ? "staff" : "customer",
    realm,
    ready,
    error: null,
    login,
    register: (options = {}) => login({ ...options, register: true }),
    logout,
    token,
    headers,
    profile,
    signedIn: () => !local && !!load(),
  };
  window.KSYS_AUTH = api;

  // Pages marked data-require-login (loaded in <head>): sign in first, and keep the page invisible
  // until then, so nobody sees it flash before the sign-in page. Staff pages also get a
  // "Sign out" link next to the existing header link.
  if (!local && requireLogin) {
    const page = document.documentElement;
    if (!load()) page.style.visibility = "hidden";
    ready.then(() => {
      if (load()) {
        page.style.visibility = "";
      } else if (api.error) {
        // Show the page with the reason instead of sending the visitor round in circles
        page.style.visibility = "";
        alert("Sign-in failed: " + api.error + "\nClose this tab and open the staff portal again.");
      } else {
        login();
      }
    });
    if (staff) {
      document.addEventListener("DOMContentLoaded", () => {
        const anchor = document.querySelector(".appbar .signout");
        if (!anchor || document.getElementById("sign-out")) return;
        const out = document.createElement("a");
        out.className = "signout";
        out.id = "sign-out";
        out.href = "/";
        out.textContent = "Sign out";
        out.addEventListener("click", (e) => {
          e.preventDefault();
          logout();
        });
        anchor.after(out);
      });
    }
  }
})();
