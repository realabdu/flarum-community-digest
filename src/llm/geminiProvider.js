export class GeminiProvider {
  #config;

  constructor(config) {
    this.#config = config;
  }

  async generate(activityJson) {
    const { GoogleGenAI } = await import("@google/genai");
    const genAI = new GoogleGenAI({ apiKey: this.#config.geminiApiKey });

    const prompt = `${USER_PROMPT_PREFIX}${activityJson}`;
    const schema = digestSchema();

    const res = await genAI.models.generateContent({
      model: this.#config.geminiModel,
      contents: prompt,
      config: {
        systemInstruction: SYSTEM_PROMPT,
        responseMimeType: "application/json",
        responseSchema: schema,
      },
    });

    return res.text;
  }
}

import { SYSTEM_PROMPT } from "../prompts.js";
import { USER_PROMPT_PREFIX } from "../prompts.js";
import { digestSchema } from "../schema.js";
