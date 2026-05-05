import mysql from "mysql2/promise";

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

function discussionUrl(forumBaseUrl, discussionId, slug, postNumber) {
  const safeSlug = slug || "discussion";
  const postPath = postNumber ? `/${postNumber}` : "";
  return `${forumBaseUrl}/d/${discussionId}-${safeSlug}${postPath}`;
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
