import { DEFAULT_OPENAI_TIMEOUT_MS } from "./config.js";

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";

export async function generateDigest(config, activity, options = {}) {
  if (activity.metrics.comments === 0 && activity.metrics.newDiscussions === 0 && activity.metrics.newUsers === 0) {
    return emptyDigest(activity);
  }

  const modelActivity = buildModelActivity(activity);
  const response = await retry(
    async () => {
      const result = await requestOpenAiDigest(config, modelActivity, options.fetch);
      if (result.ok || !isRetryableResponse(result)) return result;
      throw new Error(`OpenAI request failed: ${result.status} ${await result.text()}`);
    },
    1,
    options.retryDelayMs ?? 1000,
  );

  if (!response.ok) {
    throw new Error(`OpenAI request failed: ${response.status} ${await response.text()}`);
  }

  try {
    const payload = await response.json();
    const digest = JSON.parse(extractResponseText(payload));
    return validateDigestForActivity(digest, activity);
  } catch {
    return fallbackDigest(activity);
  }
}

function isRetryableResponse(response) {
  return response.status === 429 || response.status >= 500;
}

async function requestOpenAiDigest(config, modelActivity, fetchImpl = globalThis.fetch) {
  if (!fetchImpl) throw new Error("No fetch implementation is available");

  return fetchWithTimeout(fetchImpl, OPENAI_RESPONSES_URL, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${config.openaiApiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: config.openaiModel,
      input: [
        {
          role: "system",
          content: "You summarize a Flarum community for maintainers. Write Arabic first, with short English labels only where useful. This is a compact digest, not an article or report: no introductions, no meta description, no source preamble, no window explanation. Write compact item text only. Do not expose private data, raw dumps, emails, IPs, or secrets. Source-ground every discussion and open question with the provided discussion ID and URL.",
        },
        {
          role: "user",
          content: `Create a short daily bilingual email digest from this JSON activity. Keep at most 3 themes, 3 discussions, 2 open questions, and 2 contributors. Every field must be one line. Use only discussion IDs and URLs present in the JSON.\n\n${JSON.stringify(modelActivity)}`,
        },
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
  }, config.openaiTimeoutMs || DEFAULT_OPENAI_TIMEOUT_MS);
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export function emptyDigest(activity) {
  const communityName = activity.presentation?.communityName || "Community";
  return {
    title: `${communityName} digest - ${activity.window.label}`,
    overview: "لم يتم رصد نشاط جديد خلال هذا اليوم. No new community activity was found for this day.",
    metrics: [
      `التعليقات: ${activity.metrics.comments}`,
      `النقاشات الجديدة: ${activity.metrics.newDiscussions}`,
      `الأعضاء الجدد: ${activity.metrics.newUsers}`,
    ],
    topThemes: [],
    importantDiscussions: [],
    openQuestions: [],
    notableContributors: [],
  };
}

function fallbackDigest(activity) {
  const communityName = activity.presentation?.communityName || "Community";
  return {
    title: `${communityName} digest - ${activity.window.label}`,
    overview: "تعذّر إنشاء ملخص مفصل لهذا اليوم. The model response could not be parsed, so only metrics are included.",
    metrics: [
      `التعليقات: ${activity.metrics.comments}`,
      `النقاشات الجديدة: ${activity.metrics.newDiscussions}`,
      `الأعضاء الجدد: ${activity.metrics.newUsers}`,
      `المساهمون: ${activity.metrics.activeContributors ?? activity.metrics.activeCommentAuthors ?? 0}`,
    ],
    topThemes: [],
    importantDiscussions: [],
    openQuestions: [],
    notableContributors: [],
  };
}

function digestSchema() {
  const stringList = {
    type: "array",
    items: { type: "string" },
  };
  const idList = {
    type: "array",
    items: { type: "integer" },
  };
  const linkedItem = {
    type: "object",
    additionalProperties: false,
    required: ["title", "summary", "discussionId", "url"],
    properties: {
      title: { type: "string" },
      summary: { type: "string" },
      discussionId: { type: "integer" },
      url: { type: "string" },
    },
  };
  return {
    type: "object",
    additionalProperties: false,
    required: ["title", "overview", "metrics", "topThemes", "importantDiscussions", "openQuestions", "notableContributors"],
    properties: {
      title: { type: "string" },
      overview: { type: "string" },
      metrics: stringList,
      topThemes: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["theme", "evidenceDiscussionIds"],
          properties: {
            theme: { type: "string" },
            evidenceDiscussionIds: idList,
          },
        },
      },
      importantDiscussions: {
        type: "array",
        items: linkedItem,
      },
      openQuestions: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["question", "discussionId", "url"],
          properties: {
            question: { type: "string" },
            discussionId: { type: "integer" },
            url: { type: "string" },
          },
        },
      },
      notableContributors: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name", "contribution", "discussionIds"],
          properties: {
            name: { type: "string" },
            contribution: { type: "string" },
            discussionIds: idList,
          },
        },
      },
    },
  };
}

export function buildModelActivity(activity) {
  const discussions = new Map();

  for (const discussion of activity.newDiscussions || []) {
    discussions.set(discussion.id, {
      id: discussion.id,
      title: discussion.title,
      url: discussion.url,
      author: discussion.author,
      createdAt: discussion.createdAt,
      tags: discussion.tags,
      commentCount: discussion.commentCount,
      participantCount: discussion.participantCount,
      isNewDiscussion: true,
      comments: [],
    });
  }

  for (const comment of activity.comments || []) {
    const existing = discussions.get(comment.discussionId) || {
      id: comment.discussionId,
      title: comment.discussionTitle,
      url: stripPostNumber(comment.discussionUrl),
      author: null,
      createdAt: null,
      tags: comment.tags,
      commentCount: null,
      participantCount: null,
      isNewDiscussion: false,
      comments: [],
    };
    existing.comments.push({
      postNumber: comment.postNumber,
      createdAt: comment.createdAt,
      author: comment.author,
      url: comment.discussionUrl,
      content: comment.content,
    });
    discussions.set(comment.discussionId, existing);
  }

  const discussionList = [...discussions.values()]
    .sort((a, b) => {
      if (a.isNewDiscussion !== b.isNewDiscussion) return a.isNewDiscussion ? -1 : 1;
      return b.comments.length - a.comments.length;
    })
    .slice(0, 100)
    .map((discussion) => ({
      ...discussion,
      comments: discussion.comments.slice(0, 8),
    }));

  return {
    presentation: activity.presentation || { communityName: "Community" },
    window: activity.window,
    metrics: activity.metrics,
    discussions: discussionList,
    newUsers: (activity.newUsers || []).map((user) => ({
      username: user.username,
      nickname: user.nickname,
      joinedAt: user.joinedAt,
    })),
  };
}

export function validateDigestForActivity(digestValue, activity) {
  const digest = digestValue && typeof digestValue === "object" ? digestValue : {};
  const refs = digestRefs(activity);
  const communityName = activity.presentation?.communityName || "Community";
  const safeDiscussionIds = (ids = []) => ids
    .filter((id) => refs.discussionIds.has(id))
    .slice(0, 5);
  const validLinkedItem = (item) => item && refs.discussionIds.has(item.discussionId) && refs.urlIsKnown(item.url, item.discussionId);

  return {
    title: oneLine(stringOrDefault(digest.title, `${communityName} digest - ${activity.window.label}`), 90),
    overview: oneLine(stringOrDefault(digest.overview, "تعذّر إنشاء ملخص مفصل لهذا اليوم."), 220),
    metrics: Array.isArray(digest.metrics) ? digest.metrics.filter(Boolean).map((item) => oneLine(item, 80)).slice(0, 4) : [],
    topThemes: Array.isArray(digest.topThemes) ? digest.topThemes
      .map((item) => ({
        theme: oneLine(stringOrDefault(item.theme, ""), 120),
        evidenceDiscussionIds: safeDiscussionIds(item.evidenceDiscussionIds),
      }))
      .filter((item) => item.theme && item.evidenceDiscussionIds.length > 0)
      .slice(0, 3) : [],
    importantDiscussions: Array.isArray(digest.importantDiscussions) ? digest.importantDiscussions
      .filter(validLinkedItem)
      .map((item) => ({
        title: oneLine(stringOrDefault(item.title, ""), 80),
        summary: oneLine(stringOrDefault(item.summary, ""), 140),
        discussionId: item.discussionId,
        url: item.url,
      }))
      .filter((item) => item.title && item.summary)
      .slice(0, 3) : [],
    openQuestions: Array.isArray(digest.openQuestions) ? digest.openQuestions
      .filter(validLinkedItem)
      .map((item) => ({
        question: oneLine(stringOrDefault(item.question, ""), 140),
        discussionId: item.discussionId,
        url: item.url,
      }))
      .filter((item) => item.question)
      .slice(0, 2) : [],
    notableContributors: Array.isArray(digest.notableContributors) ? digest.notableContributors
      .map((item) => ({
        name: oneLine(stringOrDefault(item.name, ""), 80),
        contribution: oneLine(stringOrDefault(item.contribution, ""), 140),
        discussionIds: safeDiscussionIds(item.discussionIds),
      }))
      .filter((item) => item.name && item.contribution && item.discussionIds.length > 0)
      .slice(0, 2) : [],
  };
}

function extractResponseText(payload) {
  if (payload.output_text) return payload.output_text;

  for (const item of payload.output || []) {
    for (const content of item.content || []) {
      if (content.type === "output_text" && content.text) return content.text;
    }
  }

  throw new Error("OpenAI response did not include output text");
}

function stringOrDefault(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed || fallback;
}

function oneLine(value, maxLength) {
  const text = String(value || "").replace(/\s+/g, " ").trim();
  if (text.length <= maxLength) return text;
  return `${text.slice(0, Math.max(0, maxLength - 3)).trim()}...`;
}

function stripPostNumber(url) {
  return String(url || "").replace(/\/\d+$/, "");
}

function digestRefs(activity) {
  const discussionUrlsById = new Map();
  const exactUrls = new Set();

  for (const discussion of activity.newDiscussions || []) {
    exactUrls.add(discussion.url);
    discussionUrlsById.set(discussion.id, stripPostNumber(discussion.url));
  }

  for (const comment of activity.comments || []) {
    exactUrls.add(comment.discussionUrl);
    const baseUrl = stripPostNumber(comment.discussionUrl);
    exactUrls.add(baseUrl);
    if (!discussionUrlsById.has(comment.discussionId)) {
      discussionUrlsById.set(comment.discussionId, baseUrl);
    }
  }

  return {
    discussionIds: new Set(discussionUrlsById.keys()),
    urlIsKnown(url, discussionId) {
      if (exactUrls.has(url)) return true;
      const baseUrl = discussionUrlsById.get(discussionId);
      return Boolean(baseUrl && String(url || "").startsWith(`${baseUrl}/`));
    },
  };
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
