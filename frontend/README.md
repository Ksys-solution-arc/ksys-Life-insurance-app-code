# Frontend – KSYS Life theme

Plain HTML, CSS and JavaScript pages styled with the KSYS Life theme; no build step. The gateway
serves them on two addresses, and each address only serves its own pages:

| Portal | Address | Pages |
|--------|---------|-------|
| Customer | http://localhost:8080 | `index.html` sign in · `register.html` register and reset password · `my.html` the customer's policies, payments, claims, messages and profile |
| Staff | http://localhost:8090 | `dashboard.html` · `policy-new.html` new customer and policy · `claims.html` · `payments.html` · `api.html` API reference |

Opening a page on the wrong address redirects to the right one.

Shared files: `theme.css` (theme tokens, light and dark), `app.css` (staff and portal layout),
`login.css` (sign-in layout), `common.js` (API calls, formatting, safe DOM building) and
`api-endpoints.js` (the endpoint list behind `api.html` and `docs/API.md`).

## Sign-in is for testing only

There is no authentication service yet. The OTP is always `123456`, any password of 8 or more
characters is accepted, and the customer is found by reading the customer list in the browser.
The staff portal has no sign-in at all. Add an authentication service before real use.

## Changing a page

Edit the file and refresh the browser. The gateway reads this folder directly and tells browsers
not to cache it, so no rebuild or restart is needed.

## Kubernetes image

`Dockerfile` builds `ksys-life/frontend` (NGINX 1.30, non-root, port 8080) for EKS, pushed by
`.github/workflows/ci-frontend.yml`. `nginx-k8s.conf` serves both portals from one image and picks
the customer or staff portal from the `X-Ksys-Viewer-Host` header CloudFront sets; the `/api/*`
routes are handled by Kong there. Locally, `docker compose` still uses `gateway/` as before.
