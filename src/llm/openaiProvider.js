import { DEFAULT_OPENAI_TIMEOUT_MS } from "../config.js";

const OPENAI_BASE_URL = "https://api.openai.com";

export class OpenAiProvider {
  #config;

  constructor(config) {
    this.#config = config;
  }

  async generate(activityJson) {
    const fetchImpl = globalThis.fetch;
    if (!fetchImpl) throw new Error("No fetch implementation is available");

    const prompt = `${USER_PROMPT_PREFIX}${activityJson}`;
    const endpoint = this.#config.openaiApiEndpoint || "responses";
    const baseUrl = this.#config.openaiBaseUrl || OPENAI_BASE_URL;
    const path = this.#config.openaiApiPath || (endpoint === "chat" ? "/v1/chat/completions" : "/v1/responses");
    const url = new URL(path, baseUrl);

    if (endpoint === "chat") {
      return this.#requestChat(fetchImpl, url, prompt);
    }

    return this.#requestResponses(fetchImpl, url, prompt);
  }

  async #requestChat(fetchImpl, url, prompt) {
    const res = await this.#fetchWithTimeout(fetchImpl, url.toString(), {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.#config.openaiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.#config.openaiModel,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        response_format: { type: "json_object" },
      }),
    }, this.#config.openaiTimeoutMs || DEFAULT_OPENAI_TIMEOUT_MS);

    const text = await res.text();
    if (!res.ok) throw new Error(`OpenAI chat API error: ${text}`);

    const choice = parseJsonSafe(text)?.choices?.[0];
    if (!choice?.message?.content) throw new Error("No content in OpenAI chat response");
    return choice.message.content;
  }

  async #requestResponses(fetchImpl, url, prompt) {
    const res = await this.#fetchWithTimeout(fetchImpl, url.toString(), {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.#config.openaiApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.#config.openaiModel,
        input: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
        text: {
          format: {
            type: "json_schema",
            name: "community_digest",
            strict: true,
            schema: digestSchema(),
          },
        },
      }),
    }, this.#config.openaiTimeoutMs || DEFAULT_OPENAI_TIMEOUT_MS);

    const text = await res.text();
    if (!res.ok) throw new Error(`OpenAI responses API error: ${text}`);

    const payload = parseJsonSafe(text);
    const extracted = extractResponsesText(payload);
    if (!extracted) throw new Error("No output text in OpenAI responses response");
    return extracted;
  }

  #fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    return fetchImpl(url, { ...init, signal: controller.signal }).finally(() => {
      clearTimeout(timeout);
    });
  }
}

import { SYSTEM_PROMPT } from "../prompts.js";
import { digestSchema } from "../schema.js";

function parseJsonSafe(str) {
  try { return JSON.parse(str); } catch { return null; }
}

function extractResponsesText(payload) {
  if (payload.output_text) return payload.output_text;
  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && content.text) return content.text;
    }
  }
  return null;
}
