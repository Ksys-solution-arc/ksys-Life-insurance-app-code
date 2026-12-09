import { createApp } from "./app.js";
import { ClaimsService } from "./claimsService.js";
import { type ClaimStore, MemoryClaimStore, PgClaimStore } from "./store.js";

const port = Number(process.env.PORT ?? 8085);

let store: ClaimStore;
if (process.env.DATABASE_URL) {
  store = await PgClaimStore.connect(process.env.DATABASE_URL);
  console.log("storage: PostgreSQL (claims_db)");
} else {
  store = new MemoryClaimStore();
  console.log("storage: in-memory (set DATABASE_URL to use PostgreSQL)");
}

createApp(new ClaimsService(store)).listen(port, () => {
  console.log(`claims-service listening on ${port}`);
});
