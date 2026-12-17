/**
 * Turns a presentation-join failure into words an audience member can act on.
 * Browser network failures surface as raw TypeErrors ("Failed to fetch",
 * "Load failed", "NetworkError ...") and must never be shown verbatim.
 */
export function presentationJoinErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : "";
  const msg = raw.toLowerCase();
  if (msg.includes("not found") || msg.includes("not live")) {
    return "That code doesn't match an active presentation. Double-check the code and try again.";
  }
  if (
    err instanceof TypeError ||
    msg.includes("failed to fetch") ||
    msg.includes("load failed") ||
    msg.includes("networkerror") ||
    msg.includes("network request failed")
  ) {
    return "We couldn't reach QuizWorld. Check your connection and try again.";
  }
  if (!raw || msg.includes("incomplete") || msg.includes("unexpected token") || msg.includes("json")) {
    return "Could not join the presentation. Please try again.";
  }
  return raw;
}
