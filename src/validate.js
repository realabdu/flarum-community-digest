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

function stripPostNumber(url) {
  return String(url || "").replace(/\/\d+$/, "");
}
