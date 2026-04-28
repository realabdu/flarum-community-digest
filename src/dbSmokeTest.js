import {
  fetchCommunityActivity,
  previousCommunityDayWindow,
} from "./communityDigest.js";

function required(value, name) {
  if (!value) throw new Error(`Missing required env var: ${name}`);
  return value;
}

async function main() {
  const config = {
    db: {
      host: required(process.env.DB_HOST, "DB_HOST"),
      database: required(process.env.DB_NAME, "DB_NAME"),
      user: required(process.env.DB_USER, "DB_USER"),
      password: required(process.env.DB_PASSWORD, "DB_PASSWORD"),
      port: Number(process.env.DB_PORT || 3306),
    },
    forumBaseUrl: required(process.env.FORUM_BASE_URL, "FORUM_BASE_URL").replace(/\/+$/, ""),
    communityName: process.env.COMMUNITY_NAME || "Community",
    logoUrl: process.env.LOGO_URL || "",
    maxPosts: Math.min(Number.parseInt(process.env.MAX_POSTS_PER_RUN || "10", 10), 25),
  };

  const window = previousCommunityDayWindow(new Date(), process.env.COMMUNITY_TIME_ZONE || "UTC");
  const activity = await fetchCommunityActivity(config, window);

  console.log(JSON.stringify({
    ok: true,
    mode: "db-smoke-test-read-only",
    window: activity.window,
    metrics: activity.metrics,
    sampleDiscussions: activity.comments.slice(0, 3).map((comment) => ({
      discussionId: comment.discussionId,
      title: comment.discussionTitle,
      url: comment.discussionUrl,
      tags: comment.tags.map((tag) => tag.slug),
    })),
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
