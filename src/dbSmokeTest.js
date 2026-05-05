import {
  getSmokeTestConfig,
} from "./config.js";
import {
  previousCommunityDayWindow,
} from "./timeWindow.js";
import {
  fetchCommunityActivity,
} from "./flarumActivity.js";

async function main() {
  const config = getSmokeTestConfig();
  const window = previousCommunityDayWindow(new Date(), config.communityTimeZone);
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
