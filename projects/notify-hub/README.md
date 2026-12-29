# Notify Hub v0.1.0

Private-use notification relay for Server酱 Turbo on Cloudflare Workers. No AI or always-on computer required. Not a scheduled monitor itself.

## API

- GET /health: static liveness only.
- POST /notify: requires Authorization: Bearer <NOTIFY_API_TOKEN>, Content-Type: application/json.
- Body example: {"source":"test","event_id":"initial-test-1","title":"通知中心测试","desp":"测试消息"}
- Sources: campus-connect, 12306, studyflow, github, cloudflare, ticktick, test.
- Use a stable, unique event_id per source/event. Repeating an event ID never sends another message.
- Responses: accepted (upstream code 0, not device delivery receipt), duplicate (includes previous state), 429 daily_limit, 502 uncertain, 503 not_configured or storage_unavailable.

## Deployment

Use a dedicated D1 database and bind it as DB. Initialize:
```sql
CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY, day TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('reserved','accepted','uncertain')), created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS deliveries_day ON deliveries(day);
```

In Worker Settings > Variables and Secrets, add two encrypted secrets:
- SERVERCHAN_SENDKEY: your Turbo key beginning SCT.
- NOTIFY_API_TOKEN: independent random password/token of at least 32 characters (generate using a password manager).

Do not commit either secret or private URLs. Enable workers.dev only when needed; /notify fails closed without both secrets. Configure callers with their own secure secret storage; the first version shares one relay credential, so only trusted callers may use it. Never include cookies, passwords, private homework or other sensitive content in messages.

## Limits and tradeoffs

Maximum five attempted sends per Asia/Shanghai calendar day across this relay, using an atomic SQL reservation. This does not track sends made outside this relay. Duplicate IDs persist across days; only hashed IDs, timestamps, dates and states are stored. No message content is persisted. Failures, timeouts and crashes after reservation consume the quota; no automatic retry to avoid duplicate notifications. There is no queue, message merging, scheduled polling, source-specific key or data cleanup in v0.1.0.

## Validation

Cloudflare D1 isolated synthetic-day check: repeated ID ignored, first five distinct IDs reserved, sixth rejected; temporary rows removed. Worker upload accepted. Real authentication and Server酱 delivery remain unverified pending secret configuration. No existing MCPs are modified.
