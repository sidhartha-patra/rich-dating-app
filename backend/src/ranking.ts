import type { Candidate, Match, Message, Profile } from "./domain.js";

export const formulaVersion = "intent-v1";

export function rankCandidates(user: Profile, candidates: Profile[], cap = 8): Candidate[] {
  const overlap = (candidate: Profile) => Object.entries(user.prompts).filter(([key, value]) => candidate.prompts[key]?.toLowerCase() === value.toLowerCase()).length;
  return candidates
    .filter(candidate => candidate.userId !== user.userId)
    .map(candidate => ({ candidate, count: overlap(candidate) }))
    .sort((a, b) => b.count - a.count || a.candidate.userId.localeCompare(b.candidate.userId))
    .slice(0, cap)
    .map(({ candidate, count }) => ({
      userId: candidate.userId, displayName: candidate.displayName, formulaVersion,
      reasonCodes: count ? ["prompt_overlap", "profile_complete"] : ["profile_complete"],
    }));
}

export function rankMatches(userId: string, matches: Match[], messages: Message[], profiles: Map<string, Profile>) {
  function score(match: Match) {
    const other = match.users.find(id => id !== userId)!;
    const own = profiles.get(userId);
    const target = profiles.get(other);
    const completeness = own && target ? 1 : 0;
    const overlap = own && target ? Object.entries(own.prompts).filter(([key, value]) => target.prompts[key]?.toLowerCase() === value.toLowerCase()).length / Math.max(Object.keys(own.prompts).length, 1) : 0;
    const conversation = messages.filter(message => message.matchId === match.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    const opener = conversation[0];
    const specificity = opener ? Math.min(opener.text.trim().split(/\s+/).length / 8, 1) : 0;
    let streak = 0;
    let previous: string | undefined;
    for (const message of conversation.slice(-6)) {
      if (previous && previous !== message.senderId) streak++;
      previous = message.senderId;
    }
    const reciprocal = Math.min(streak / 3, 1);
    return 0.30 * completeness + 0.25 * specificity + 0.25 * overlap + 0.20 * reciprocal;
  }
  return matches.map(match => ({ match, score: score(match) })).sort((a, b) => b.score - a.score || a.match.createdAt.localeCompare(b.match.createdAt) || a.match.id.localeCompare(b.match.id)).map(({ match }) => ({
    ...match, reasonCodes: ["intent_ranking"], formulaVersion,
  }));
}
