export interface User { id: string; adult: true; createdAt: string; deletedAt?: string; exitReason?: string; winbackSuppressed?: boolean; lastActiveAt?: string }
export interface Profile { userId: string; displayName: string; intent: string; prompts: Record<string, string>; locality: string; updatedAt: string }
export interface Consent { userId: string; purpose: string; noticeVersion: string; grantedAt?: string; withdrawnAt?: string }
export interface Candidate { userId: string; displayName: string; reasonCodes: string[]; formulaVersion: string }
export interface Drop { id: string; userId: string; localDate: string; cap: number; candidates: Candidate[] }
export interface Match { id: string; users: string[]; likes: string[]; matched: boolean; createdAt: string }
export interface Message { id: string; matchId: string; senderId: string; clientMessageId: string; text: string; createdAt: string }
export interface Block { id: string; blockerId: string; targetId: string; createdAt: string }
export interface Report { id: string; reporterId: string; targetId: string; reason: string; detail?: string; createdAt: string }
export interface DeletionRequest { id: string; email: string; status: "pending" | "completed"; createdAt: string }
export interface Rsvp { id: string; userId: string; eventId: string; attending: boolean; updatedAt: string }
export interface Subscription { id: string; userId: string; productId: string; state: "free" | "active" | "grace_period" | "account_hold"; expiresAt?: string; updatedAt: string }
export interface AnalyticsEvent { id: string; userId: string; name: string; cohortId: string; occurredAt: string; fields?: Record<string, string> }
export interface ErasureJob { id: string; userId: string; eraseAt: string; noticeAt: string; noticeSentAt?: string; completedAt?: string }

export const promptDefinitions = [
  { id: "weekend", label: "A weekend I would love", hint: "Board games, a cafe or a walk" },
  { id: "food", label: "My go-to food", hint: "Biryani, dosa or a favorite dish" },
  { id: "values", label: "What matters to me", hint: "Kindness, curiosity or honesty" },
];

export const communityEvents = [
  { id: "hyderabad-board-games", title: "Hyderabad board-game mixer", category: "Board games", locality: "Hyderabad", sample: true },
  { id: "hyderabad-coffee", title: "Coffee and conversation", category: "Coffee", locality: "Hyderabad", sample: true },
  { id: "hyderabad-walk", title: "Weekend walking circle", category: "Walking", locality: "Hyderabad", sample: true },
];

export function localDay(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const value = (key: string) => parts.find(part => part.type === key)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}
