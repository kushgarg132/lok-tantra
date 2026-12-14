import type { FastifyInstance } from "fastify";

/** Body value when an application/json request body is empty or not valid JSON. */
export const INVALID_JSON: unique symbol = Symbol("invalid-json");

/**
 * Replaces the JSON body parser for one plugin (encapsulated), so a malformed or empty body
 * reaches the handler as INVALID_JSON instead of Fastify's own 400. The ported Next routes
 * parsed `req.json()` themselves and answered with their own message ("Invalid JSON", ...),
 * which the UIs show, so they keep doing that.
 */
export function lenientJson(app: FastifyInstance): void {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => {
    try {
      done(null, body === "" ? INVALID_JSON : JSON.parse(body as string));
    } catch {
      done(null, INVALID_JSON);
    }
  });
}

/** The parsed body, or INVALID_JSON when it was missing, empty or malformed (like `await req.json()` throwing). */
export function jsonBody(body: unknown): unknown {
  return body === undefined ? INVALID_JSON : body;
}
