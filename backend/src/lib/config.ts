/**
 * Startup environment variable validator.
 * Call validateConfig() once at process start. Throws on missing required vars
 * so the process exits immediately rather than failing silently at runtime.
 */

interface EnvSpec {
  key: string;
  required: boolean;
  description: string;
}

const REQUIRED_ENV: EnvSpec[] = [
  { key: "DATABASE_URL",      required: true,  description: "PostgreSQL connection string" },
  { key: "AUTH_JWT_SECRET",   required: true,  description: "lt_session JWT signing secret (HS256, at least 32 bytes)" },
  { key: "GOOGLE_CLIENT_ID",  required: false, description: "Google sign-in client id (audience of the ID token)" },
  { key: "NEO4J_URI",         required: false, description: "Neo4j bolt URI (bolt://host:7687)" },
  { key: "NEO4J_USER",        required: false, description: "Neo4j username" },
  { key: "NEO4J_PASSWORD",    required: false, description: "Neo4j password" },
  { key: "REDIS_URL",         required: false, description: "Redis connection URL" },
  { key: "ANTHROPIC_API_KEY", required: false, description: "Anthropic Claude API key" },
  { key: "OMNIROUTE_URL",     required: false, description: "Updater AI: OmniRoute base URL (http://omniroute:20128/v1); unset = AI off" },
  { key: "OMNIROUTE_API_KEY", required: false, description: "Updater AI: OmniRoute gateway key" },
  { key: "OMNIROUTE_MODEL",   required: false, description: "Updater AI: model, provider/model format" },
  { key: "AI_DAILY_CALL_CAP", required: false, description: "Updater AI: calls per UTC day (default 50)" },
  { key: "ASK_LLM_DAILY_CAP", required: false, description: "Ask/assistant LLM calls per IST day (default 1000; 0 = template answers only)" },
];

const INSECURE_DEFAULTS: Record<string, string> = {
  NEO4J_PASSWORD: "password",
  NEO4J_USER:     "neo4j",
};

export function validateConfig(): void {
  const missing: string[] = [];
  const insecure: string[] = [];

  for (const spec of REQUIRED_ENV) {
    const value = process.env[spec.key];
    if (spec.required && !value) {
      missing.push(`  ${spec.key}: ${spec.description}`);
    }
    if (spec.key === "AUTH_JWT_SECRET" && value && Buffer.byteLength(value) < 32) {
      missing.push(`  ${spec.key}: must be at least 32 bytes (sign-in is disabled below that)`);
    }
    if (value && INSECURE_DEFAULTS[spec.key] === value) {
      insecure.push(`  ${spec.key} is using an insecure default value`);
    }
  }

  if (missing.length > 0) {
    console.error("[CONFIG] Missing required environment variables:\n" + missing.join("\n"));
    throw new Error("Missing required environment variables. Refusing to start.");
  }

  if (insecure.length > 0 && process.env.NODE_ENV === "production") {
    console.error("[CONFIG] Insecure default values detected in production:\n" + insecure.join("\n"));
    throw new Error("Insecure default credentials detected in production. Refusing to start.");
  }

  if (insecure.length > 0) {
    console.warn("[CONFIG] WARNING: Insecure default values in use (acceptable only in development):\n" + insecure.join("\n"));
  }
}

export function requireEnv(key: string): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}
