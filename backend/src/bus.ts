import { createClient } from "redis";

export interface Envelope { origin: string; userId: string; payload: unknown }
export interface EventBus {
  subscribe(handler: (envelope: Envelope) => void): void;
  publish(envelope: Envelope): Promise<void>;
}

export class RedisBus implements EventBus {
  private publisher;
  private subscriber;
  private handlers: Array<(envelope: Envelope) => void> = [];
  private channel = "rich-dating:events";

  constructor(url: string) {
    this.publisher = createClient({ url });
    this.subscriber = this.publisher.duplicate();
    this.publisher.on("error", error => console.error("redis_publisher_error", error.message));
    this.subscriber.on("error", error => console.error("redis_subscriber_error", error.message));
  }

  async connect() {
    await this.publisher.connect();
    await this.subscriber.connect();
    await this.subscriber.subscribe(this.channel, message => {
      try {
        const envelope = JSON.parse(message) as Envelope;
        if (typeof envelope.origin === "string" && typeof envelope.userId === "string") this.handlers.forEach(handler => handler(envelope));
      } catch { console.error("redis_invalid_event"); }
    });
  }

  subscribe(handler: (envelope: Envelope) => void) { this.handlers.push(handler); }
  async publish(envelope: Envelope) { await this.publisher.publish(this.channel, JSON.stringify(envelope)); }
  async close() { await Promise.all([this.subscriber.quit(), this.publisher.quit()]); }
}
