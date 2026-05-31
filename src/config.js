export const DEFAULT_OPENAI_MODEL = "gpt-5.4-mini";
export const DEFAULT_OPENAI_TIMEOUT_MS = 120000;
export const DEFAULT_OPENAI_API_ENDPOINT = "responses";
export const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";

export function getConfig(env = process.env) {
  const dryRun = parseBoolean(env.DRY_RUN);
  const llmBackend = (env.LLM_BACKEND || "openai").toLowerCase();

  return {
    db: readDbConfig(env),
    llmBackend,
    openaiApiKey: llmBackend === "gemini" ? env.OPENAI_API_KEY || "" : required(env.OPENAI_API_KEY, "OPENAI_API_KEY"),
    openaiModel: env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
    openaiTimeoutMs: clampInteger(env.OPENAI_TIMEOUT_MS, 1000, 300000, DEFAULT_OPENAI_TIMEOUT_MS),
    openaiApiEndpoint: env.OPENAI_API_ENDPOINT || DEFAULT_OPENAI_API_ENDPOINT,
    openaiBaseUrl: env.OPENAI_BASE_URL || undefined,
    openaiApiPath: env.OPENAI_API_PATH || undefined,
    geminiApiKey: llmBackend === "gemini" ? required(env.GEMINI_API_KEY, "GEMINI_API_KEY") : "",
    geminiModel: env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL,
    resendApiKey: dryRun ? env.RESEND_API_KEY || "" : required(env.RESEND_API_KEY, "RESEND_API_KEY"),
    emailTo: parseEmailList(required(env.EMAIL_TO, "EMAIL_TO")),
    emailFrom: required(env.EMAIL_FROM, "EMAIL_FROM"),
    forumBaseUrl: normalizeBaseUrl(required(env.FORUM_BASE_URL, "FORUM_BASE_URL")),
    communityName: env.COMMUNITY_NAME || "Community",
    communityTimeZone: env.COMMUNITY_TIME_ZONE || "UTC",
    logoUrl: env.LOGO_URL || "",
    maxPosts: clampInteger(env.MAX_POSTS_PER_RUN, 1, 1000, 500),
    dryRun,
  };
}

export function getSmokeTestConfig(env = process.env) {
  return {
    db: readDbConfig(env),
    forumBaseUrl: normalizeBaseUrl(required(env.FORUM_BASE_URL, "FORUM_BASE_URL")),
    communityName: env.COMMUNITY_NAME || "Community",
    communityTimeZone: env.COMMUNITY_TIME_ZONE || "UTC",
    logoUrl: env.LOGO_URL || "",
    maxPosts: clampInteger(env.MAX_POSTS_PER_RUN, 1, 25, 10),
  };
}

function readDbConfig(env) {
  return {
    host: required(env.DB_HOST, "DB_HOST"),
    database: required(env.DB_NAME, "DB_NAME"),
    user: required(env.DB_USER, "DB_USER"),
    password: required(env.DB_PASSWORD, "DB_PASSWORD"),
    port: clampInteger(env.DB_PORT, 1, 65535, 3306),
  };
}

function required(value, name) {
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

function parseBoolean(value) {
  return String(value || "false").toLowerCase() === "true";
}

function clampInteger(value, min, max, fallback) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

function normalizeBaseUrl(value) {
  return value.replace(/\/+$/, "");
}

function parseEmailList(value) {
  const emails = String(value || "")
    .split(",")
    .map((email) => email.trim())
    .filter(Boolean);
  if (emails.length === 0) throw new Error("EMAIL_TO must include at least one recipient");
  return emails;
}
