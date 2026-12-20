# Rich Dating repository guardrails

- Native Android (Kotlin, Compose) and TypeScript/Node backend. Adults 18+ only; no anonymous/random chat.
- Keep dating drops separate from community RSVPs. Do not infer romantic interest from a community event.
- v1 matching is deterministic and explainable. Never call GitHub Models or an external LLM at runtime.
- Target Android API 36; inspect native dependencies for 16 KB alignment. Keep deletion in-app and on a public web URL.
- Do not commit tokens, passwords, private user data, Firebase service credentials or production signing keys.
- Write focused tests at public HTTP/WebSocket and Android UI seams. Do not claim a build, deployment or review that was not run.
- Use explicitly configured GPT/MAI models for any agent invocation. Default to `gpt-5.6-sol`.
