export function digestSchema() {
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
