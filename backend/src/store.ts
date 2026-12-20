export const collections = [
  "users", "identities", "profiles", "prompts", "profile_prompt_answers", "drops",
  "drop_candidates", "matches", "messages", "blocks", "reports", "consent_records",
  "audit_logs", "erasure_jobs", "subscriptions", "analytics_events", "ranking_decisions",
  "deletion_requests", "refresh_tokens", "mixer_rsvps",
] as const;

export type Collection = typeof collections[number];

export interface Store {
  get<T>(collection: Collection, id: string): Promise<T | undefined>;
  list<T>(collection: Collection): Promise<T[]>;
  set<T>(collection: Collection, id: string, value: T): Promise<void>;
  delete(collection: Collection, id: string): Promise<void>;
  take<T>(collection: Collection, id: string): Promise<T | undefined>;
}

export class MemoryStore implements Store {
  private data = new Map<Collection, Map<string, unknown>>();

  async get<T>(collection: Collection, id: string): Promise<T | undefined> {
    return this.data.get(collection)?.get(id) as T | undefined;
  }

  async list<T>(collection: Collection): Promise<T[]> {
    return [...(this.data.get(collection)?.values() ?? [])] as T[];
  }

  async set<T>(collection: Collection, id: string, value: T): Promise<void> {
    if (!this.data.has(collection)) this.data.set(collection, new Map());
    this.data.get(collection)!.set(id, value);
  }

  async delete(collection: Collection, id: string): Promise<void> {
    this.data.get(collection)?.delete(id);
  }

  async take<T>(collection: Collection, id: string): Promise<T | undefined> {
    const value = await this.get<T>(collection, id);
    await this.delete(collection, id);
    return value;
  }
}
