import { Resend } from "resend";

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

  <tr><td style="padding:20px 32px 0;">
    <p dir="auto" style="margin:0;font-size:17px;font-weight:700;color:#22433d;line-height:1.4;">${escHtml(digest.title)}</p>
  </td></tr>

  <tr><td style="padding:20px 32px;">
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f9f7;border-radius:8px;padding:16px 0;">
      <tr>${stats}</tr>
    </table>
  </td></tr>

  <tr><td style="padding:0 32px;"><hr style="border:none;border-top:1px solid #e8f0ed;margin:0;"></td></tr>

  ${block("أبرز المحاور · Top themes", digest.topThemes, (item) => `${escHtml(item.theme)} <span style="color:#8b8b8b;">(${ids(item.evidenceDiscussionIds)})</span>`)}
  ${block("نقاشات مهمة · Key discussions", digest.importantDiscussions, (item) => `<strong>${escHtml(item.title)}</strong> - ${escHtml(item.summary)} ${discussionLink(item)}`, 3)}
  ${block("أسئلة مفتوحة · Open questions", digest.openQuestions, (item) => `${escHtml(item.question)} ${discussionLink(item)}`)}
  ${block("مساهمون · Contributors", digest.notableContributors, (item) => `<strong>${escHtml(item.name)}</strong> - ${escHtml(item.contribution)} <span style="color:#8b8b8b;">(${ids(item.discussionIds)})</span>`)}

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

function stripPostNumber(url) {
  return String(url || "").replace(/\/\d+$/, "");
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
