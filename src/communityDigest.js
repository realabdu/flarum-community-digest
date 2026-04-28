import mysql from "mysql2/promise";
import { Resend } from "resend";

const OPENAI_RESPONSES_URL = "https://api.openai.com/v1/responses";

export function getConfig(env = process.env) {
  const dryRun = String(env.DRY_RUN || "false").toLowerCase() === "true";

  return {
    db: {
      host: required(env.DB_HOST, "DB_HOST"),
      database: required(env.DB_NAME, "DB_NAME"),
      user: required(env.DB_USER, "DB_USER"),
      password: required(env.DB_PASSWORD, "DB_PASSWORD"),
      port: Number(env.DB_PORT || 3306),
    },
    openaiApiKey: required(env.OPENAI_API_KEY, "OPENAI_API_KEY"),
    openaiModel: env.OPENAI_MODEL || "gpt-5-mini",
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

function required(value, name) {
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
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

export function previousCommunityDayWindow(now = new Date(), timeZone = "UTC") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const localToday = {
    year: Number(parts.find((part) => part.type === "year").value),
    month: Number(parts.find((part) => part.type === "month").value),
    day: Number(parts.find((part) => part.type === "day").value),
  };

  const end = zonedTimeToUtc(localToday.year, localToday.month, localToday.day, 0, 0, 0, timeZone);
  const previousLocalDay = addDays(localToday, -1);
  const start = zonedTimeToUtc(previousLocalDay.year, previousLocalDay.month, previousLocalDay.day, 0, 0, 0, timeZone);
  const label = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(start);

  return {
    label,
    startUtc: toMysqlDateTime(start),
    endUtc: toMysqlDateTime(end),
  };
}

function addDays(dateParts, days) {
  const date = new Date(Date.UTC(dateParts.year, dateParts.month - 1, dateParts.day + days));
  return {
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function zonedTimeToUtc(year, month, day, hour, minute, second, timeZone) {
  let utcMs = Date.UTC(year, month - 1, day, hour, minute, second);
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = zonedParts(new Date(utcMs), timeZone);
    const actualMs = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    const targetMs = Date.UTC(year, month - 1, day, hour, minute, second);
    const diff = actualMs - targetMs;
    if (diff === 0) break;
    utcMs -= diff;
  }
  return new Date(utcMs);
}

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type).value);
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

function toMysqlDateTime(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export async function fetchCommunityActivity(config, window) {
  const connection = await mysql.createConnection({
    ...config.db,
    charset: "utf8mb4",
    connectTimeout: 5000,
    maxPreparedStatements: 20,
    timezone: "Z",
  });

  try {
    await connection.query("SET SESSION MAX_EXECUTION_TIME=5000");

    const [comments] = await connection.execute(commentSql(config.maxPosts + 1), [
      window.startUtc,
      window.endUtc,
    ]);
    const [newDiscussions] = await connection.execute(newDiscussionsSql(200), [
      window.startUtc,
      window.endUtc,
    ]);
    const [newUsers] = await connection.execute(newUsersSql(100), [
      window.startUtc,
      window.endUtc,
    ]);

    const limitedComments = comments.slice(0, config.maxPosts);
    const discussionIds = [...new Set([
      ...limitedComments.map((row) => row.discussion_id),
      ...newDiscussions.map((row) => row.discussion_id),
    ])];
    const tagsByDiscussionId = await fetchTagsForDiscussions(connection, discussionIds);

    return buildActivity(window, limitedComments, comments.length > config.maxPosts, newDiscussions, newUsers, tagsByDiscussionId, config.forumBaseUrl, {
      communityName: config.communityName,
      logoUrl: config.logoUrl,
    });
  } finally {
    await connection.end();
  }
}

export function commentSql(limit = 500) {
  return `
    SELECT
      p.id AS post_id,
      p.discussion_id,
      p.number AS post_number,
      p.created_at,
      p.user_id,
      LEFT(p.content, 1200) AS content_preview,
      d.title AS discussion_title,
      d.slug AS discussion_slug,
      d.comment_count,
      d.participant_count,
      d.view_count,
      u.username,
      u.nickname
    FROM posts p
    JOIN discussions d ON d.id = p.discussion_id
    LEFT JOIN users u ON u.id = p.user_id
    WHERE p.type = 'comment'
      AND p.created_at >= ?
      AND p.created_at < ?
      AND p.hidden_at IS NULL
      AND p.is_private = 0
      AND p.is_approved = 1
      AND d.hidden_at IS NULL
      AND d.is_private = 0
      AND d.is_approved = 1
    ORDER BY p.created_at ASC
    LIMIT ${safeLimit(limit)}
  `;
}

export function newDiscussionsSql(limit = 200) {
  return `
    SELECT
      d.id AS discussion_id,
      d.title AS discussion_title,
      d.slug AS discussion_slug,
      d.created_at,
      d.comment_count,
      d.participant_count,
      u.username,
      u.nickname
    FROM discussions d
    LEFT JOIN users u ON u.id = d.user_id
    WHERE d.created_at >= ?
      AND d.created_at < ?
      AND d.hidden_at IS NULL
      AND d.is_private = 0
      AND d.is_approved = 1
    ORDER BY d.created_at ASC
    LIMIT ${safeLimit(limit)}
  `;
}

export function newUsersSql(limit = 100) {
  return `
    SELECT id AS user_id, username, nickname, joined_at
    FROM users
    WHERE joined_at >= ?
      AND joined_at < ?
    ORDER BY joined_at ASC
    LIMIT ${safeLimit(limit)}
  `;
}

function safeLimit(value) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) return 100;
  return Math.min(1000, Math.max(1, parsed));
}

async function fetchTagsForDiscussions(connection, discussionIds) {
  if (discussionIds.length === 0) return new Map();

  const placeholders = discussionIds.map(() => "?").join(",");
  const [rows] = await connection.execute(
    `
      SELECT dt.discussion_id, t.name, t.slug
      FROM discussion_tag dt
      JOIN tags t ON t.id = dt.tag_id
      WHERE dt.discussion_id IN (${placeholders})
        AND t.is_hidden = 0
      ORDER BY t.position, t.id
    `,
    discussionIds,
  );

  const tagsByDiscussionId = new Map();
  for (const row of rows) {
    const existing = tagsByDiscussionId.get(row.discussion_id) || [];
    existing.push({ name: row.name, slug: row.slug });
    tagsByDiscussionId.set(row.discussion_id, existing);
  }
  return tagsByDiscussionId;
}

export function buildActivity(window, comments, truncated, newDiscussions, newUsers, tagsByDiscussionId, forumBaseUrl, presentation = {}) {
  const cleanedComments = comments.map((row) => ({
    id: row.post_id,
    discussionId: row.discussion_id,
    postNumber: row.post_number,
    createdAt: formatIso(row.created_at),
    author: publicName(row),
    discussionTitle: row.discussion_title,
    discussionUrl: discussionUrl(forumBaseUrl, row.discussion_id, row.discussion_slug, row.post_number),
    tags: tagsByDiscussionId.get(row.discussion_id) || [],
    content: cleanPostContent(row.content_preview),
  }));

  const cleanedDiscussions = newDiscussions.map((row) => ({
    id: row.discussion_id,
    title: row.discussion_title,
    createdAt: formatIso(row.created_at),
    author: publicName(row),
    url: discussionUrl(forumBaseUrl, row.discussion_id, row.discussion_slug),
    tags: tagsByDiscussionId.get(row.discussion_id) || [],
    commentCount: row.comment_count,
    participantCount: row.participant_count,
  }));

  return {
    presentation: {
      communityName: presentation.communityName || "Community",
      logoUrl: presentation.logoUrl || "",
    },
    window,
    metrics: {
      comments: cleanedComments.length,
      newDiscussions: cleanedDiscussions.length,
      newUsers: newUsers.length,
      activeCommentAuthors: new Set(cleanedComments.map((row) => row.author).filter(Boolean)).size,
      activeContributors: new Set([
        ...cleanedComments.map((row) => row.author).filter(Boolean),
        ...cleanedDiscussions.map((row) => row.author).filter(Boolean),
      ]).size,
      activeDiscussions: new Set(cleanedComments.map((row) => row.discussionId)).size,
      truncated,
    },
    comments: cleanedComments,
    newDiscussions: cleanedDiscussions,
    newUsers: newUsers.map((row) => ({
      username: row.username,
      nickname: row.nickname || null,
      joinedAt: formatIso(row.joined_at),
    })),
  };
}

function publicName(row) {
  return row.nickname || row.username || null;
}

function formatIso(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString();
  return new Date(value).toISOString();
}

function discussionUrl(baseUrl, discussionId, slug, postNumber) {
  const safeSlug = slug || "discussion";
  const postPath = postNumber ? `/${postNumber}` : "";
  return `${baseUrl}/d/${discussionId}-${safeSlug}${postPath}`;
}

export function cleanPostContent(value) {
  return String(value || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1000);
}

export async function generateDigest(config, activity) {
  if (activity.metrics.comments === 0 && activity.metrics.newDiscussions === 0 && activity.metrics.newUsers === 0) {
    return emptyDigest(activity);
  }

  const modelActivity = buildModelActivity(activity);
  const response = await retry(() => fetch(OPENAI_RESPONSES_URL, {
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
  }), 1);

  if (!response.ok) {
    throw new Error(`OpenAI request failed: ${response.status} ${await response.text()}`);
  }

  const payload = await response.json();
  return validateDigestForActivity(JSON.parse(extractResponseText(payload)), activity);
}

function emptyDigest(activity) {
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

export function validateDigestForActivity(digest, activity) {
  const refs = digestRefs(activity);
  const communityName = activity.presentation?.communityName || "Community";
  const safeDiscussionIds = (ids = []) => ids
    .filter((id) => refs.discussionIds.has(id))
    .slice(0, 5);
  const validLinkedItem = (item) => refs.discussionIds.has(item.discussionId) && refs.urlIsKnown(item.url, item.discussionId);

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
  return `${text.slice(0, Math.max(0, maxLength - 1)).trim()}…`;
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

export function buildEmailHtml(digest, activity) {
  const m = activity.metrics;
  const discussionUrlsById = discussionUrlsForActivity(activity);
  const communityName = activity.presentation?.communityName || "Community";
  const logoUrl = activity.presentation?.logoUrl || "";

  const statItems = [
    { label: "تعليق", en: "comments", value: m.comments ?? 0 },
    { label: "نقاش جديد", en: "discussions", value: m.newDiscussions ?? 0 },
    { label: "عضو جديد", en: "new members", value: m.newUsers ?? 0 },
    { label: "مشارك", en: "contributors", value: m.activeContributors ?? m.activeCommentAuthors ?? 0 },
  ];

  const stats = statItems.map(({ label, en, value }) => `
    <td style="text-align:center;padding:0 12px;">
      <div style="font-size:26px;font-weight:700;color:#22433d;line-height:1;">${value}</div>
      <div style="font-size:11px;color:#669b80;margin-top:5px;">${label}</div>
      <div style="font-size:10px;color:#aaa;">${en}</div>
    </td>`).join(`<td style="width:1px;background:#e8f0ed;padding:0;"></td>`);

  const block = (label, items = [], renderItem, max = 4) => {
    const rows = items.filter(Boolean).slice(0, max);
    if (rows.length === 0) return "";
    return `
    <tr><td style="padding:18px 32px 0;">
      <p style="margin:0 0 12px;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.1em;color:#669b80;">${label}</p>
      ${rows.map((item) => `<p dir="auto" style="margin:0 0 10px;font-size:13.5px;color:#2d2d2d;line-height:1.55;padding:10px 12px;background:#f8faf9;border-radius:7px;">${renderItem(item)}</p>`).join("")}
    </td></tr>`;
  };

  const discussionLink = (item) => `<a href="${escHtml(item.url)}" style="color:#22433d;font-weight:600;text-decoration:underline;">#${escHtml(item.discussionId)}</a>`;
  const ids = (items = []) => items.map((id) => {
    const url = discussionUrlsById.get(id);
    if (!url) return `#${escHtml(id)}`;
    return `<a href="${escHtml(url)}" style="color:#22433d;font-weight:600;text-decoration:underline;">#${escHtml(id)}</a>`;
  }).join("، ");

  return `<!DOCTYPE html>
<html lang="und">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
</head>
<body style="margin:0;padding:0;background:#eef2f0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f0;padding:28px 16px;">
<tr><td>
<table width="100%" cellpadding="0" cellspacing="0" style="max-width:540px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 2px 12px rgba(34,67,61,.12);">

  <!-- header -->
  <tr><td style="background:#22433d;padding:24px 32px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td>
        ${logoUrl ? `<img src="${escHtml(logoUrl)}" width="36" height="36" alt="${escHtml(communityName)}" style="display:block;">` : `<div style="width:36px;height:36px;border-radius:8px;background:#669b80;color:#fff;text-align:center;line-height:36px;font-weight:700;">${escHtml(communityName.slice(0, 1).toUpperCase())}</div>`}
      </td>
      <td style="padding-right:12px;">
        <p style="margin:0;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.1em;color:#669b80;">${escHtml(communityName)} · Community Digest</p>
        <p style="margin:3px 0 0;font-size:12px;color:#8ab5a5;">${activity.window.label}</p>
      </td>
    </tr></table>
  </td></tr>

  <!-- title -->
  <tr><td style="padding:20px 32px 0;">
    <p dir="auto" style="margin:0;font-size:17px;font-weight:700;color:#22433d;line-height:1.4;">${escHtml(digest.title)}</p>
  </td></tr>

  <!-- stats row -->
  <tr><td style="padding:20px 32px;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f9f7;border-radius:8px;padding:16px 0;">
      <tr>${stats}</tr>
    </table>
  </td></tr>

  <!-- divider -->
  <tr><td style="padding:0 32px;"><hr style="border:none;border-top:1px solid #e8f0ed;margin:0;"></td></tr>

  ${block("أبرز المحاور · Top themes", digest.topThemes, (item) => `${escHtml(item.theme)} <span style="color:#8b8b8b;">(${ids(item.evidenceDiscussionIds)})</span>`)}
  ${block("نقاشات مهمة · Key discussions", digest.importantDiscussions, (item) => `<strong>${escHtml(item.title)}</strong> — ${escHtml(item.summary)} ${discussionLink(item)}`, 3)}
  ${block("أسئلة مفتوحة · Open questions", digest.openQuestions, (item) => `${escHtml(item.question)} ${discussionLink(item)}`)}
  ${block("مساهمون · Contributors", digest.notableContributors, (item) => `<strong>${escHtml(item.name)}</strong> — ${escHtml(item.contribution)} <span style="color:#8b8b8b;">(${ids(item.discussionIds)})</span>`)}

  <tr><td style="padding:10px 32px 24px;">
    ${m.truncated ? `<p style="margin:0;font-size:11px;color:#e9a23b;text-align:center;">البيانات مختصرة · data truncated</p>` : ""}
  </td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

export function buildEmailText(digest, activity) {
  const communityName = activity.presentation?.communityName || "Community";
  const lines = [
    `${communityName} · Community Digest`,
    "",
    activity.window.label,
    "",
    digest.title,
    "",
    `${activity.metrics.comments ?? 0} comments · ${activity.metrics.newDiscussions ?? 0} discussions · ${activity.metrics.newUsers ?? 0} new members · ${activity.metrics.activeContributors ?? activity.metrics.activeCommentAuthors ?? 0} contributors`,
  ];

  appendTextSection(lines, "أبرز المحاور · Top themes", digest.topThemes, (item) => `${item.theme} (${item.evidenceDiscussionIds.map((id) => `#${id}`).join(", ")})`);
  appendTextSection(lines, "نقاشات مهمة · Key discussions", digest.importantDiscussions, (item) => `${item.title} - ${item.summary}\n${item.url}`);
  appendTextSection(lines, "أسئلة مفتوحة · Open questions", digest.openQuestions, (item) => `${item.question}\n${item.url}`);
  appendTextSection(lines, "مساهمون · Contributors", digest.notableContributors, (item) => `${item.name} - ${item.contribution} (${item.discussionIds.map((id) => `#${id}`).join(", ")})`);

  if (activity.metrics.truncated) {
    lines.push("", "البيانات مختصرة · data truncated");
  }

  return lines.join("\n");
}

function appendTextSection(lines, label, items, renderItem) {
  const rows = (items || []).filter(Boolean);
  if (rows.length === 0) return;

  lines.push("", label, "");
  for (const item of rows) {
    lines.push(`- ${renderItem(item)}`);
  }
}

function escHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function discussionUrlsForActivity(activity) {
  const urlsById = new Map();
  for (const discussion of activity.newDiscussions || []) {
    urlsById.set(discussion.id, stripPostNumber(discussion.url));
  }
  for (const comment of activity.comments || []) {
    if (!urlsById.has(comment.discussionId)) {
      urlsById.set(comment.discussionId, stripPostNumber(comment.discussionUrl));
    }
  }
  return urlsById;
}

export async function sendEmail(config, digest, activity) {
  const resend = new Resend(config.resendApiKey);
  const html = buildEmailHtml(digest, activity);
  const text = buildEmailText(digest, activity);

  const { error } = await resend.emails.send({
    from: config.emailFrom,
    to: config.emailTo,
    subject: digest.title,
    html,
    text,
  });

  if (error) {
    throw new Error(`Resend failed: ${error.message}`);
  }
}

async function retry(operation, retries) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt < retries) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw lastError;
}
