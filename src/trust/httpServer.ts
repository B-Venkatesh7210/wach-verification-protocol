/**
 * HTTP server for trust endpoints.
 *
 * Minimal Express API:
 * - GET /health         → basic readiness check
 * - GET /trust/:agentId → trust snapshot (average, latest, counts, tags)
 *
 * This layer is intentionally thin: it delegates all business logic to
 * TrustService so the same code can power both CLI and HTTP APIs.
 */

import express, { type Express, type Request, type Response } from "express";
import type { TrustService } from "./TrustService";
import type { ResponseStore } from "../storage/ResponseStore";

/**
 * Options required to build the HTTP server.
 */
export interface HttpServerOptions {
  port: number;
  trustService: TrustService;
  responseStore: ResponseStore;
}

/**
 * Create and configure an Express application exposing the trust API.
 *
 * DevRel note: this is intentionally small and readable. There is no
 * global middleware stack or complex architecture – just a couple of
 * routes wired to the existing TrustService.
 */
export function createHttpServer(options: HttpServerOptions): Express {
  const app = express();

  // GET /health – simple readiness endpoint.
  app.get("/health", (_req: Request, res: Response) => {
    res.json({ status: "ok" });
  });

  // GET /trust/:agentId – trust snapshot for an agent.
  app.get("/trust/:agentId", async (req: Request, res: Response) => {
    const agentId = req.params.agentId;

    if (!agentId) {
      res.status(400).json({ error: "agentId is required" });
      return;
    }

    try {
      // For now we always request swap@1 tag breakdown; this can be extended
      // or made dynamic via query parameters without changing TrustService.
      const snapshot = await options.trustService.getAgentTrust(agentId, {
        tags: ["swap@1"],
      });

      res.json({
        agentId: snapshot.agentId,
        validationCount: snapshot.validationCount,
        averageScore: snapshot.averageScore,
        latestScore: snapshot.latestScore,
        tagBreakdown: snapshot.tagBreakdown ?? null,
        recentObservations: snapshot.recentObservations ?? [],
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      // Keep the error response minimal but informative for developers.
      res.status(500).json({ error: "Failed to fetch trust snapshot", message });
    }
  });

  return app;
}

