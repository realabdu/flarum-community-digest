export const SYSTEM_PROMPT =
  "You summarize a Flarum community for maintainers. Write Arabic first, with short English labels only where useful. " +
  "This is a compact digest, not an article or report: no introductions, no meta description, no source preamble, " +
  "no window explanation. Write compact item text only. Do not expose private data, raw dumps, emails, IPs, or secrets. " +
  "Source-ground every discussion and open question with the provided discussion ID and URL.";

export const USER_PROMPT_PREFIX =
  "Create a short daily bilingual email digest from this JSON activity. " +
  "Keep at most 3 themes, 3 discussions, 2 open questions, and 2 contributors. " +
  "Every field must be one line. Use only discussion IDs and URLs present in the JSON.\n\n";
