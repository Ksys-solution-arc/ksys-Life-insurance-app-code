// Regenerates docs/API.md from frontend/api-endpoints.js:
//   node scripts/gen-api-md.js frontend/api-endpoints.js docs/API.md
const fs = require("fs");
const window = {};
eval(fs.readFileSync(process.argv[2], "utf8"));
const out = [];
out.push("# KSYS Life – API reference", "");
out.push("Generated from `frontend/api-endpoints.js`, the same list the staff portal's API page shows.", "");
out.push("All endpoints are reached through the gateway on either portal address:", "");
out.push("| What | Address |", "| --- | --- |");
out.push("| Customer portal | http://localhost:8080 |", "| Staff portal | http://localhost:8090 |");
out.push("| API base (either portal) | http://localhost:8080/api/… or http://localhost:8090/api/… |");
out.push("| Premium API interactive docs | http://localhost:8083/docs |", "");
out.push("Conventions: JSON bodies, camelCase fields, ISO-8601 dates. Errors return `{ \"error\": \"<CODE>\", \"message\": \"…\" }`.", "");
for (const s of window.KSYS_ENDPOINTS) {
  out.push(`## ${s.service} Service`, "");
  out.push(`${s.language} · port ${s.port} · database \`${s.database}\``, "");
  out.push("| Method | Path | Purpose |", "| --- | --- | --- |");
  for (const [m, p, w] of s.endpoints) out.push(`| \`${m}\` | \`${p}\` | ${w.replace(/\|/g, "\\|")} |`);
  out.push("");
}
fs.writeFileSync(process.argv[3], out.join("\n"));
