import assert from "node:assert/strict";
import test from "node:test";

import {
  buildActivity,
  buildEmailHtml,
  buildEmailText,
  buildModelActivity,
  cleanPostContent,
  commentSql,
  generateDigest,
  getConfig,
  getSmokeTestConfig,
  previousCommunityDayWindow,
  validateDigestForActivity,
} from "../src/communityDigest.js";

function baseEnv(overrides = {}) {
  return {
    DB_HOST: "db.example",
    DB_NAME: "flarum",
    DB_USER: "readonly",
    DB_PASSWORD: "secret",
    OPENAI_API_KEY: "sk-test",
    RESEND_API_KEY: "re_test",
    EMAIL_TO: "admin@example.com",
    EMAIL_FROM: "Community Digest <digest@example.com>",
    FORUM_BASE_URL: "https://forum.example.com",
    ...overrides,
  };
}

test("previousCommunityDayWindow returns the previous community calendar day in UTC", () => {
  const window = previousCommunityDayWindow(new Date("2026-04-26T06:00:00.000Z"), "UTC");

  assert.equal(window.label, "2026-04-25");
  assert.equal(window.startUtc, "2026-04-25 00:00:00");
  assert.equal(window.endUtc, "2026-04-26 00:00:00");
});

test("comment query keeps indexed filters and a limit", () => {
  const sql = commentSql(11);

  assert.match(sql, /p\.type = 'comment'/);
  assert.match(sql, /p\.created_at >= \?/);
  assert.match(sql, /p\.created_at < \?/);
  assert.match(sql, /LIMIT 11/);
  assert.doesNotMatch(sql, /discussion_views/i);
  assert.doesNotMatch(sql, /COUNT\(\*\)/i);
});

test("config clamps max posts and requires secrets", () => {
  const config = getConfig(baseEnv({
    MAX_POSTS_PER_RUN: "50000",
  }));

  assert.equal(config.maxPosts, 1000);
  assert.equal(config.openaiModel, "gpt-5.4-mini");
  assert.equal(config.openaiTimeoutMs, 120000);
  assert.deepEqual(config.emailTo, ["admin@example.com"]);
  assert.equal(config.emailFrom, "Community Digest <digest@example.com>");
});

test("config allows overriding OpenAI model and timeout", () => {
  const config = getConfig(baseEnv({
    OPENAI_MODEL: "gpt-5.4-nano",
    OPENAI_TIMEOUT_MS: "15000",
  }));

  assert.equal(config.openaiModel, "gpt-5.4-nano");
  assert.equal(config.openaiTimeoutMs, 15000);
});

test("smoke test config reuses shared env parsing without OpenAI or email requirements", () => {
  const config = getSmokeTestConfig({
    DB_HOST: "db.example",
    DB_NAME: "flarum",
    DB_USER: "readonly",
    DB_PASSWORD: "secret",
    DB_PORT: "3307",
    FORUM_BASE_URL: "https://forum.example.com/",
    COMMUNITY_TIME_ZONE: "Asia/Riyadh",
    MAX_POSTS_PER_RUN: "500",
  });

  assert.equal(config.db.port, 3307);
  assert.equal(config.forumBaseUrl, "https://forum.example.com");
  assert.equal(config.communityTimeZone, "Asia/Riyadh");
  assert.equal(config.maxPosts, 25);
});

test("config parses comma-separated email recipients", () => {
  const config = getConfig(baseEnv({
    EMAIL_TO: "maintainer1@example.com, maintainer2@example.com",
  }));

  assert.deepEqual(config.emailTo, ["maintainer1@example.com", "maintainer2@example.com"]);
});

test("dry run does not require a Resend API key", () => {
  const config = getConfig(baseEnv({
    RESEND_API_KEY: "",
    DRY_RUN: "true",
  }));

  assert.equal(config.dryRun, true);
  assert.equal(config.resendApiKey, "");
});

test("post content is cleaned before being sent to OpenAI", () => {
  assert.equal(cleanPostContent("<p>Hello&nbsp;&amp; welcome</p>\n\n"), "Hello & welcome");
});

test("activity builder avoids sensitive user fields and creates forum links", () => {
  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    [{
      post_id: 10,
      discussion_id: 20,
      post_number: 3,
      created_at: new Date("2026-04-25T10:00:00Z"),
      username: "alice",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>New release</p>",
    }],
    false,
    [],
    [],
    new Map([[20, [{ name: "الإعلانات والتحديثات", slug: "announcements-updates" }]]]),
    "https://forum.example.com",
  );

  assert.equal(activity.metrics.comments, 1);
  assert.equal(activity.metrics.activeContributors, 1);
  assert.equal(activity.comments[0].discussionUrl, "https://forum.example.com/d/20-update/3");
  assert.deepEqual(Object.keys(activity.comments[0]).sort(), [
    "author",
    "content",
    "createdAt",
    "discussionId",
    "discussionTitle",
    "discussionUrl",
    "id",
    "postNumber",
    "tags",
  ].sort());
});

test("email html includes truncation notice when data was truncated", () => {
  const html = buildEmailHtml({
    title: "Daily Digest",
    overview: "Overview",
    metrics: ["التعليقات: 5"],
    topThemes: [{ theme: "Theme A", evidenceDiscussionIds: [20] }],
    importantDiscussions: [],
    openQuestions: [],
    notableContributors: [],
  }, {
    window: { label: "2026-04-25" },
    metrics: { truncated: true, comments: 5, newDiscussions: 2, newUsers: 1, activeCommentAuthors: 4 },
  });

  assert.match(html, /truncated|اختصار/);
  assert.match(html, /Daily Digest/);
  assert.match(html, /2026-04-25/);
  assert.match(html, /Theme A/);
});

test("email html renders structured sections with clickable discussion links", () => {
  const digest = {
    title: "Daily Digest",
    overview: "تقرير موجز باللغتين العربية والإنجليزية عن أهمّ المواضيع Source: discussions listed below.",
    metrics: [],
    topThemes: [{ theme: "Router work", evidenceDiscussionIds: [20] }],
    importantDiscussions: [{
      title: "Router proposal",
      summary: "Maintainers discussed a unified data layer.",
      discussionId: 20,
      url: "https://forum.example.com/d/20-update",
    }],
    openQuestions: [{
      question: "Who owns the fallback behavior?",
      discussionId: 20,
      url: "https://forum.example.com/d/20-update",
    }],
    notableContributors: [{
      name: "alice",
      contribution: "Proposed the initial implementation direction.",
      discussionIds: [20],
    }],
  };

  const activity = {
    window: { label: "2026-04-25" },
    metrics: { comments: 5, newDiscussions: 1, newUsers: 0, activeContributors: 2 },
    comments: [{
      discussionId: 20,
      discussionUrl: "https://forum.example.com/d/20-update/3",
    }],
    newDiscussions: [],
  };

  const html = buildEmailHtml(digest, activity);
  const text = buildEmailText(digest, activity);

  assert.match(html, /href="https:\/\/forum\.example\.com\/d\/20-update"/);
  assert.match(html, /href="https:\/\/forum\.example\.com\/d\/20-update"[^>]*>#20<\/a>/);
  assert.match(html, /أسئلة مفتوحة/);
  assert.doesNotMatch(html, /تنبيهات للمشرفين/);
  assert.doesNotMatch(html, /Footer/);
  assert.doesNotMatch(html, /تقرير موجز/);
  assert.doesNotMatch(html, /Source:/);
  assert.match(text, /Who owns the fallback behavior\?/);
  assert.match(text, /https:\/\/forum\.example\.com\/d\/20-update/);
  assert.doesNotMatch(text, /Maintainer actions/);
  assert.doesNotMatch(text, /تقرير موجز/);
  assert.doesNotMatch(text, /Source:/);
});

test("digest validation drops unknown links and discussion ids", () => {
  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    [{
      post_id: 10,
      discussion_id: 20,
      post_number: 3,
      created_at: new Date("2026-04-25T10:00:00Z"),
      username: "alice",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>New release</p>",
    }],
    false,
    [],
    [],
    new Map(),
    "https://forum.example.com",
  );

  const digest = validateDigestForActivity({
    title: "Digest",
    overview: "Overview",
    metrics: [],
    topThemes: [
      { theme: "Known theme", evidenceDiscussionIds: [20, 99] },
      { theme: "Unknown theme", evidenceDiscussionIds: [99] },
    ],
    importantDiscussions: [
      { title: "Known", summary: "Grounded", discussionId: 20, url: "https://forum.example.com/d/20-update" },
      { title: "Unknown", summary: "Bad", discussionId: 99, url: "https://example.com/nope" },
    ],
    openQuestions: [
      { question: "Known?", discussionId: 20, url: "https://forum.example.com/d/20-update/3" },
      { question: "Unknown?", discussionId: 99, url: "https://example.com/nope" },
    ],
    notableContributors: [
      { name: "alice", contribution: "Commented", discussionIds: [20, 99] },
      { name: "nobody", contribution: "Unknown", discussionIds: [99] },
    ],
  }, activity);

  assert.deepEqual(digest.topThemes, [{ theme: "Known theme", evidenceDiscussionIds: [20] }]);
  assert.equal(digest.importantDiscussions.length, 1);
  assert.equal(digest.openQuestions.length, 1);
  assert.deepEqual(digest.notableContributors[0].discussionIds, [20]);
  assert.equal(digest.notableContributors.length, 1);
});

test("digest validation enforces compact one-line limits", () => {
  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    [{
      post_id: 10,
      discussion_id: 20,
      post_number: 3,
      created_at: new Date("2026-04-25T10:00:00Z"),
      username: "alice",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>New release</p>",
    }],
    false,
    [],
    [],
    new Map(),
    "https://forum.example.com",
  );

  const digest = validateDigestForActivity({
    title: "A title\nwith line breaks",
    overview: "x ".repeat(200),
    metrics: ["a\nb", "c", "d", "e", "f"],
    topThemes: [
      { theme: "Theme 1", evidenceDiscussionIds: [20] },
      { theme: "Theme 2", evidenceDiscussionIds: [20] },
      { theme: "Theme 3", evidenceDiscussionIds: [20] },
      { theme: "Theme 4", evidenceDiscussionIds: [20] },
    ],
    importantDiscussions: [],
    openQuestions: [],
    notableContributors: [],
  }, activity);

  assert.equal(digest.title, "A title with line breaks");
  assert.ok(digest.overview.length <= 220);
  assert.deepEqual(digest.metrics, ["a b", "c", "d", "e"]);
  assert.equal(digest.topThemes.length, 3);
});

test("model activity groups comments by discussion before sending to OpenAI", () => {
  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    [{
      post_id: 10,
      discussion_id: 20,
      post_number: 3,
      created_at: new Date("2026-04-25T10:00:00Z"),
      username: "alice",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>New release</p>",
    }, {
      post_id: 11,
      discussion_id: 20,
      post_number: 4,
      created_at: new Date("2026-04-25T11:00:00Z"),
      username: "sara",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>Follow up</p>",
    }],
    false,
    [],
    [],
    new Map(),
    "https://forum.example.com",
  );

  const modelActivity = buildModelActivity(activity);

  assert.equal(modelActivity.discussions.length, 1);
  assert.equal(modelActivity.discussions[0].id, 20);
  assert.equal(modelActivity.discussions[0].comments.length, 2);
  assert.equal(modelActivity.discussions[0].url, "https://forum.example.com/d/20-update");
});

test("model activity caps discussions and comments before sending to OpenAI", () => {
  const comments = Array.from({ length: 120 }, (_, index) => ({
    post_id: index + 1,
    discussion_id: index + 1,
    post_number: 1,
    created_at: new Date("2026-04-25T10:00:00Z"),
    username: `user${index}`,
    nickname: null,
    discussion_title: `Discussion ${index}`,
    discussion_slug: `discussion-${index}`,
    content_preview: "<p>New release</p>",
  }));

  comments.push(...Array.from({ length: 12 }, (_, index) => ({
    post_id: 1000 + index,
    discussion_id: 1,
    post_number: index + 2,
    created_at: new Date("2026-04-25T11:00:00Z"),
    username: `user-extra-${index}`,
    nickname: null,
    discussion_title: "Discussion 1",
    discussion_slug: "discussion-1",
    content_preview: "<p>Follow up</p>",
  })));

  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    comments,
    false,
    [],
    [],
    new Map(),
    "https://forum.example.com",
  );

  const modelActivity = buildModelActivity(activity);
  const discussionOne = modelActivity.discussions.find((discussion) => discussion.id === 1);

  assert.equal(modelActivity.discussions.length, 100);
  assert.equal(discussionOne.comments.length, 8);
});

test("generateDigest returns metric fallback when provider output is invalid JSON", async () => {
  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    [{
      post_id: 10,
      discussion_id: 20,
      post_number: 3,
      created_at: new Date("2026-04-25T10:00:00Z"),
      username: "alice",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>New release</p>",
    }],
    false,
    [],
    [],
    new Map(),
    "https://forum.example.com",
  );

  const digest = await generateDigest(
    { llmBackend: "openai" },
    activity,
    {
      provider: {
        generate: async () => "not json",
      },
    },
  );

  assert.match(digest.overview, /could not be parsed/);
  assert.deepEqual(digest.importantDiscussions, []);
});

test("generateDigest retries on provider failure", async () => {
  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    [{
      post_id: 10,
      discussion_id: 20,
      post_number: 3,
      created_at: new Date("2026-04-25T10:00:00Z"),
      username: "alice",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>New release</p>",
    }],
    false,
    [],
    [],
    new Map(),
    "https://forum.example.com",
  );

  let callCount = 0;
  const provider = {
    generate: async () => {
      callCount += 1;
      if (callCount <= 1) throw new Error("transient error");
      return JSON.stringify({
        title: "Digest",
        overview: "OK",
        metrics: [],
        topThemes: [],
        importantDiscussions: [],
        openQuestions: [],
        notableContributors: [],
      });
    },
  };

  const digest = await generateDigest(
    { llmBackend: "openai" },
    activity,
    { provider, retryDelayMs: 0 },
  );

  assert.equal(callCount, 2);
  assert.equal(digest.overview, "OK");
});

test("generateDigest aborts when provider consistently fails", async () => {
  const activity = buildActivity(
    { label: "2026-04-25", startUtc: "2026-04-24 21:00:00", endUtc: "2026-04-25 21:00:00" },
    [{
      post_id: 10,
      discussion_id: 20,
      post_number: 3,
      created_at: new Date("2026-04-25T10:00:00Z"),
      username: "alice",
      nickname: null,
      discussion_title: "Update",
      discussion_slug: "update",
      content_preview: "<p>New release</p>",
    }],
    false,
    [],
    [],
    new Map(),
    "https://forum.example.com",
  );

  await assert.rejects(
    generateDigest(
      { llmBackend: "openai" },
      activity,
      {
        provider: {
          generate: async () => { throw new Error("always fails"); },
        },
        retryDelayMs: 0,
      },
    ),
    /always fails/,
  );
});
