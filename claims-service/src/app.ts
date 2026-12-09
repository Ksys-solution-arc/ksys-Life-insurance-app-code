import express, { type NextFunction, type Request, type RequestHandler, type Response } from "express";
import { ClaimError, ClaimsService } from "./claimsService.js";
import { validateNewClaim } from "./domain.js";

// Express 4 does not catch rejected promises; forward them to the error handler.
const route =
  (fn: (req: Request, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res).catch(next);
  };

export function createApp(service = new ClaimsService()) {
  const app = express();
  app.use(express.json());

  app.get("/health", (_req, res) => {
    res.json({ status: "UP", service: "claims-service" });
  });

  app.post(
    "/api/claims",
    route(async (req, res) => {
      const errors = validateNewClaim(req.body ?? {});
      if (errors.length > 0) {
        res.status(400).json({ error: "VALIDATION_FAILED", message: errors.join("; ") });
        return;
      }
      res.status(201).json(await service.submit(req.body));
    }),
  );

  app.get(
    "/api/claims",
    route(async (req, res) => {
      res.json(
        await service.list({
          policyId: req.query.policyId as string | undefined,
          status: req.query.status as string | undefined,
        }),
      );
    }),
  );

  app.get(
    "/api/claims/:id",
    route(async (req, res) => {
      res.json(await service.get(req.params.id));
    }),
  );

  app.post(
    "/api/claims/:id/documents",
    route(async (req, res) => {
      const docs = req.body?.documents;
      if (!Array.isArray(docs) || docs.some((d) => typeof d !== "string")) {
        res.status(400).json({ error: "BAD_REQUEST", message: "documents must be an array of strings" });
        return;
      }
      res.json(await service.addDocuments(req.params.id, docs));
    }),
  );

  // Workflow actions: review | requestInfo | approve | reject | settle
  app.post(
    "/api/claims/:id/:action",
    route(async (req, res) => {
      res.json(
        await service.transition(req.params.id, req.params.action, {
          note: req.body?.note,
          approvedAmount: req.body?.approvedAmount,
        }),
      );
    }),
  );

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof ClaimError) {
      res.status(err.status).json({ error: err.code, message: err.message });
      return;
    }
    console.error(err);
    res.status(500).json({ error: "INTERNAL_ERROR", message: "Unexpected error" });
  });

  return app;
}
