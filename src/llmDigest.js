import { createProvider } from "./llm/index.js";
import { buildModelActivity } from "./transform.js";
import { validateDigestForActivity } from "./validate.js";
import { emptyDigest, fallbackDigest } from "./fallback.js";

const MAX_RETRIES = 1;

export async function generateDigest(config, activity, options = {}) {
  if (activity.metrics.comments === 0 &&
      activity.metrics.newDiscussions === 0 &&
      activity.metrics.newUsers === 0) {
    return emptyDigest(activity);
  }

  const modelActivity = buildModelActivity(activity);
  const provider = options.provider ?? createProvider(config);

  const raw = await retry(
    async () => provider.generate(JSON.stringify(modelActivity)),
    MAX_RETRIES,
    options.retryDelayMs ?? 1000,
  );

  try {
    const digest = JSON.parse(stripCodeFences(raw));
    return validateDigestForActivity(digest, activity);
  } catch {
    return fallbackDigest(activity);
  }
}

export { buildModelActivity } from "./transform.js";
export { validateDigestForActivity } from "./validate.js";
export { emptyDigest } from "./fallback.js";

function stripCodeFences(text) {
  return text.replace(/^```(?:json)?\s*\n?/i, "").replace(/\n?```\s*$/i, "").trim();
}

async function retry(operation, retries, delayMs) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}
