import type { FastifyInstance } from "fastify";
import sjson from "secure-json-parse";

/** Body value when a request body is empty, not valid JSON, or carries __proto__/constructor.prototype keys. */
export const INVALID_JSON: unique symbol = Symbol("invalid-json");

/** JSON.parse with Fastify's prototype-poisoning protection; INVALID_JSON instead of throwing. */
export function parseJsonBody(body: string | Buffer): unknown {
  const text = body.toString();
  if (text === "") return INVALID_JSON;
  try {
    return sjson.parse(text, undefined, { protoAction: "error", constructorAction: "error" });
  } catch {
    return INVALID_JSON;
  }
}

/**
 * Replaces the body parsers of one plugin (encapsulated) so every body is read as JSON whatever
 * its content type (none, text/plain, application/*+json...), like the old Next routes'
 * `req.json()`, and a malformed or empty one reaches the handler as INVALID_JSON instead of
 * Fastify's own 400/415. The ported routes answer with their own message ("Invalid JSON", ...),
 * which the UIs show.
 */
export function lenientJson(app: FastifyInstance): void {
  app.removeAllContentTypeParsers();
  app.addContentTypeParser("*", { parseAs: "string" }, (_req, body, done) => {
    done(null, parseJsonBody(body));
  });
}

/** The parsed body, or INVALID_JSON when it was missing, empty or malformed (like `await req.json()` throwing). */
export function jsonBody(body: unknown): unknown {
  return body === undefined ? INVALID_JSON : body;
}
