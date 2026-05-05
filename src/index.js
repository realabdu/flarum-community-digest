import {
  getConfig,
} from "./config.js";
import {
  previousCommunityDayWindow,
} from "./timeWindow.js";
import {
  fetchCommunityActivity,
} from "./flarumActivity.js";
import {
  generateDigest,
} from "./llmDigest.js";
import {
  buildEmailHtml,
  buildEmailText,
  sendEmail,
} from "./emailDigest.js";

async function main() {
  const config = getConfig();
  const window = previousCommunityDayWindow(new Date(), config.communityTimeZone);
  const activity = await fetchCommunityActivity(config, window);
  const digest = await generateDigest(config, activity);

  if (config.dryRun) {
    console.log(JSON.stringify({
      window,
      metrics: activity.metrics,
      digest,
      emailHtmlLength: buildEmailHtml(digest, activity).length,
      emailTextLength: buildEmailText(digest, activity).length,
      emailTo: config.emailTo,
      emailSubject: digest.title,
    }, null, 2));
    return;
  }

  await sendEmail(config, digest, activity);
  console.log(`Sent community digest for ${window.label} to ${config.emailTo.join(", ")}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
