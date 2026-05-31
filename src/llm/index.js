import { OpenAiProvider } from "./openaiProvider.js";
import { GeminiProvider } from "./geminiProvider.js";

export function createProvider(config) {
  if (config.llmBackend === "gemini") {
    return new GeminiProvider(config);
  }
  return new OpenAiProvider(config);
}
