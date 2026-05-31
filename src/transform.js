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

function stripPostNumber(url) {
  return String(url || "").replace(/\/\d+$/, "");
}
