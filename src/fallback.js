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

export function fallbackDigest(activity) {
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
