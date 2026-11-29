---
project_name: 'Forward Bot'
user_name: 'Hitesh - HP'
date: '2026-11-27'
sections_completed:
  - technology_stack
  - architecture
  - backend_patterns
  - api_patterns
  - frontend_patterns
  - testing_patterns
  - error_handling
  - infrastructure_patterns
  - deployment
existing_patterns_found: 42
---

# Project Context for AI Agents — Forward Bot

_Critical rules and patterns that AI agents MUST follow when implementing code in this project. Focus on unobvious details that agents would otherwise miss._

---

## Technology Stack & Versions

### Backend (Python)
| Dependency | Version Constraint | Notes |
|---|---|---|
| Python | ≥ 3.12 | Use `X \| Y` union syntax, `match`, `zoneinfo`, `dataclasses` |
| FastAPI | ≥ 0.104.0 | Async endpoints only |
| Uvicorn | ≥ 0.24.0 (standard) | Served via `uv run uvicorn` |
| Telethon | ≥ 1.29.0 | MTProto client for Telegram |
| Motor | ≥ 3.3.0 | Async MongoDB driver |
| Pydantic-Settings | ≥ 2.1.0 | Config from env/`.env` |
| structlog | ≥ 23.2.0 | All application logging |
| itsdangerous | ≥ 2.1.0 | Session signing |
| uv | runtime | Python package manager & runner |
| Hatchling | build | Build backend; packages in `src/forward_bot` |

### Frontend (TypeScript)
| Dependency | Version Constraint | Notes |
|---|---|---|
| React | ^19.2.6 | React 19 — no legacy APIs |
| TypeScript | ^5.4.5 | Strict mode via tsconfig |
| Vite | ^8.0.12 | Dev server & bundler |
| TailwindCSS | ^4.3.0 | Via `@tailwindcss/vite` plugin |
| TanStack React Query | ^5.100.14 | All async server state |
| React Router DOM | ^7.16.0 | Client-side routing |
| Axios | ^1.18.1 | HTTP client wrapper in `src/api/client.ts` |
| Vitest | ^4.1.9 | Test runner |
| Testing Library | ^16.3.2 | Component tests |

### Infrastructure
- **Database:** MongoDB 7.0 (Docker image `mongo:7.0`)
- **Container:** Multi-stage Dockerfile — Node 22-slim (frontend build) → python:3.12-slim (runtime)
- **Frontend build output:** `/app/static` inside container; `web/dist` locally
- **Package manager:** `npm ci` for frontend; `uv sync --frozen --no-dev` for backend

---

## Project Architecture

### Clean Architecture Layering (backend)
```
forward_bot/
├── domain/          # Entities + exceptions — NO imports from other layers
│   ├── entities/    # Pure Python dataclasses (no Pydantic, no DB)
│   └── exceptions.py
├── application/     # Use cases + pipeline — depends on domain only
│   ├── pipeline/    # PipelineEngine, PipelineStep protocol, 18 steps
│   ├── folders/     # One file per use-case verb (create_folder.py, etc.)
│   ├── rules/
│   ├── replacements/
│   └── sources/
├── infrastructure/  # DB, Telegram, cache, logging — depends on domain + application
│   ├── mongo/       # Motor client + repositories
│   ├── telegram/    # TelegramClientHolder, TelegramWorker, delivery
│   ├── cache/       # CacheHolder, CacheRefresher
│   └── logging/     # structlog setup, ring buffer, SSE broadcaster
└── api/             # FastAPI routers, schemas, middleware, dependencies
    ├── routers/
    ├── schemas/     # Pydantic response models (MongoBaseModel subclasses)
    ├── dependencies/
    └── middleware/
```

**Rule:** Never import from `api` inside `application` or `domain`. Never import from `application` inside `domain`.

### Frontend Structure
```
web/src/
├── api/        # One file per backend resource (sources.ts, rules.ts, …)
├── components/ # Shared UI + layout (no page logic)
├── pages/      # Route-level components
├── hooks/      # Custom React hooks
├── contexts/   # React context providers
├── lib/        # queryClient.ts, queryKeys.ts, utils.ts
├── routes/     # React Router config
└── types/      # Shared TypeScript types
```

---

## Critical Backend Implementation Rules

### 1. MongoDB: `MongoBaseModel` Subclassing

> [!CAUTION]
> This is the most common source of bugs. Read the full docstring in `api/schemas/base.py`.

- **Always** pass `"_id"` (not `"id"`) as the key to `model_validate()`.
- **Always** declare `id: str = Field(validation_alias="_id", serialization_alias="id")` in every subclass.
- **Never** add `@field_validator("id")` in a subclass — `MongoBaseModel.coerce_object_id` already handles it; Pydantic v2 will throw a duplicate-validator error at import time.
- **Never** use `Field(alias="_id")` alone — `alias` controls only parsing; you also need `serialization_alias="id"` to get `"id"` in JSON output.
- For foreign ObjectId fields (e.g., `source_id` stored as ObjectId in Mongo), add `@field_validator("source_id", mode="before")` in the subclass only, with `str(v)`.

### 2. MongoDB Collection Names — Use Constants

Always import from `forward_bot.api.schemas.base`:
```python
from forward_bot.api.schemas.base import (
    SOURCES, SOURCE_FOLDERS, FORWARDING_RULES,
    REPLACEMENT_RULES, MESSAGE_MAPPINGS, SAMPLING_COUNTERS,
)
```
Never hardcode collection name strings anywhere.

### 3. Settings / Configuration

- `Settings` is loaded from env vars and `.env` via `pydantic_settings.BaseSettings`.
- Use `get_settings()` (cached with `lru_cache`) everywhere — never instantiate `Settings()` directly in route code.
- Settings are injected into `app.state.settings` at app creation; prefer reading from `request.app.state.settings` in routers, not via `get_settings()`.
- Required vars with no defaults: `API_KEY`, `SECRET_KEY`, `MONGO_URI`, `TELEGRAM_API_ID`, `TELEGRAM_API_HASH`.

### 4. Telegram Client — Global Singleton

- `telegram_client` (instance of `TelegramClientHolder`) is a **module-level singleton** in `infrastructure/telegram/__init__.py`.
- Always check `telegram_client.is_connected` before using; it handles all session states gracefully.
- **Session errors** (revoked, expired): the client sets `status = "disconnected"` and deletes the stale session file — it **does NOT raise**. The app continues running; operator re-authenticates via UI.
- Never call `TelegramClient(...)` directly outside of `TelegramClientHolder` and `telegram_auth.py`'s auth flow.
- Use `telegram_client.reconnect(settings)` after successful OTP verification, not a fresh `connect()`.

### 5. Pipeline Architecture

The pipeline is a fixed 18-step sequential chain. Steps are instances of classes implementing `PipelineStep` protocol:
```python
async def apply(self, ctx: PipelineContext) -> PipelineContext | BlockedOutcome
```

**Step order (must not be reordered):**
1. TimeWindowStep → 2. SamplingStep → 3. MediaTypeFilterStep → 4. BlockKeywordStep → 5. AllowKeywordStep → 6. MediaDecisionStep → 7. ReplyLookupStep → 8. SourceRefReplaceStep → 9. TextReplacementStep → 10. LinkRemovalStep → 11. HashtagRemovalStep → 12. MentionRemovalStep → 13. MediaReplacementStep → 14. WhitespaceStep → 15. AttributionStep → 16. EmptyCheckStep → 17. DeliverStep → 18. PersistMappingStep

**Rules for new pipeline steps:**
- Return `BlockedOutcome` to halt pipeline (message is dropped); return mutated `PipelineContext` to continue.
- `BlockedOutcome.reason` MUST be one of the values in `BLOCK_REASONS` set in `pipeline_context.py` — add new reasons there.
- Text-transform-only steps (steps 8–15 excluding 13) are also registered in `PipelineEngine._text_transform_steps` for edit propagation — add new text transforms there too.
- `PipelineContext` is **deep-copied on init** (`copy.deepcopy(rule)`, `copy.deepcopy(source)`); do not mutate the original rule or source objects.
- Shared mutable state passed via `ctx.metadata`: `sampling_counters` (by reference, guarded by `sampling_lock`).

### 6. Rule Cache (`CacheHolder`)

- `CacheHolder.current` is a snapshot refreshed every `hot_reload_interval` seconds (default 30s).
- In the worker, always capture `cache = CacheHolder.current` once per event dispatch — do not call it multiple times in one handler.
- `cache.sources` is a `dict[str, Source]` keyed by `source.id` (MongoDB ObjectId string).
- `cache.rules` is a `list[ForwardingRule]`; `cache.rules_by_id` is `dict[str, ForwardingRule]`.

### 7. Structlog — Logging Conventions

- **Always** use keyword-based structured logging: `logger.info("event_name", key=value, ...)`.
- Event names use `snake_case` and describe what happened (past tense): `telegram_client_connected`, `forward_succeeded`, `pipeline_blocked`.
- **Never** use f-strings as the first arg — always a string literal event name; put dynamic data as kwargs.
- Use `structlog.contextvars.bind_contextvars(correlation_id=..., source_id=..., message_id=...)` at the start of a dispatch, `clear_contextvars()` in the `finally` block.
- Log levels: `logger.info` for successful operations, `logger.warning` for recoverable issues (session expired, join failure), `logger.error` for unexpected failures, `logger.critical` for startup failures that should abort.

### 8. Async Patterns

- All DB operations use Motor (async). All Telegram operations use Telethon (async). All use-case functions are `async def`.
- Use `asyncio.gather(*tasks, return_exceptions=True)` for concurrent rule processing — always check each result for `Exception` instances.
- Background tasks are `asyncio.create_task(...)` registered on `app.state`; they are cancelled with `.cancel()` and awaited with `gather(..., return_exceptions=True)` on shutdown.
- `asyncio.Lock()` guards in-memory read-modify-write (e.g., `self._sampling_lock`).

### 9. Use Case Convention

Each use case lives in a **single file** in `application/{domain}/verb_noun.py` (e.g., `create_rule.py`). The main function is `async def create_rule(repo, ...) -> Entity`. Use cases:
- Raise domain exceptions (`DomainException` subclasses) on validation/business-logic failures.
- Never import FastAPI, Pydantic response models, or anything from `api/` layer.
- Receive repository instances as arguments (dependency injected from FastAPI via `Depends`).

### 10. Error Response Envelope

All API error responses must follow this exact shape:
```json
{"error": {"code": "snake_case_error_code", "message": "Human readable message."}}
```
- Always return this via `JSONResponse(status_code=NNN, content={"error": {...}})`.
- HTTP 409 for conflicts (already_connected, source_in_use), 422 for business validation, 404 for not found, 503 for Telegram unavailable.
- **Never** return plain `{"detail": "..."}` — that is FastAPI's default and is overridden in `app.py`'s exception handlers.
- Domain exceptions are automatically mapped to the correct HTTP status in `app.py`'s `domain_exception_handler`.

### 11. FastAPI Router Convention

- All routers use prefix `/api/v1/{resource}` and are registered in `app.py`.
- Use `Depends(get_current_operator)` on all protected endpoints (operator auth).
- Use `Depends(get_telegram_client)` to inject `TelegramClientHolder`.
- All endpoints are `async def`.

---

## Critical Frontend Implementation Rules

### 12. API Layer

- All API calls go through `src/api/client.ts` (the Axios instance with base URL and auth headers).
- Each resource has its own file: `sources.ts`, `rules.ts`, etc. Add new API calls there.
- Never call `axios` directly in a component — always use the typed API functions.

### 13. Server State Management

- **All** server state is managed via **TanStack React Query v5**.
- Use `queryKeys.ts` for all query key definitions — never inline query key arrays in components.
- Use `queryClient.ts` for the shared `QueryClient` instance.
- Invalidate related queries after mutations (e.g., invalidate sources list after creating a source).

### 14. TypeScript Conventions

- Strict TypeScript — no `any` types unless absolutely unavoidable (and document why).
- API response types live in `types/ui.ts` or colocated type files; keep them in sync with backend schemas.
- Component props use `interface`, not `type`, for object shapes.

### 15. Component Conventions

- Shared/reusable components go in `components/shared/` or `components/ui/`.
- Route-level page components go in `pages/`.
- Custom hooks go in `hooks/`; contexts in `contexts/`.
- TailwindCSS for all styling — no inline `style={{}}` props or separate CSS files except `styles/tokens.css`.
- Use `lucide-react` for icons; `sonner` for toast notifications.
- Use `clsx` + `tailwind-merge` (via `lib/utils.ts`) for conditional class composition.

### 16. Routing

- Routes are defined in `routes/index.tsx`.
- Protected routes wrap with `components/auth/RequireAuth.tsx`.

---

## Testing Conventions

### Backend
- Test runner: **pytest** with `asyncio_mode = "auto"` (all tests are async-capable without decorator).
- Tests in `forward-bot/tests/`; `pythonpath = ["src"]` is set so `forward_bot` is importable directly.
- Use `httpx.AsyncClient` for FastAPI endpoint tests (passed via `app`).
- Dev dependencies: `pytest ≥9.0.3`, `pytest-asyncio ≥1.4.0`, `mypy ≥2.1.0`, `ruff ≥0.15.15`, `httpx ≥0.25.0`.

### Frontend
- Test runner: **Vitest** with jsdom environment.
- Use `@testing-library/react` for component tests; `@testing-library/user-event` for interactions.
- Test files colocated with source files (`*.test.tsx`) or in `src/test/`.
- Run: `npm test` → `vitest run`.

---

## Infrastructure Patterns

### MongoDB Indexing

Indexes are **created at startup** in `app.py`'s lifespan using `create_index(..., background=True)`. When adding a new collection or query pattern, add its index in the lifespan block. Existing indexes:
- `sources`: unique on `telegram_id`; sparse-unique on `telegram_username`
- `source_folders`: unique on `name`
- `forwarding_rules`: compound `(source_id, is_active)` and `(is_active,)`
- `replacement_rules`: compound `(forwarding_rule_id, is_active, created_at)`
- `message_mappings`: compound `(forwarding_rule_id, source_channel_id, source_message_id)`

### Message Mapping (Edit/Delete propagation)

- `MessageMapping` stored in `message_mappings` collection.
- Swept by `mapping_sweeper` background task; retention controlled by `mapping_retention_days` (default 30).
- Edit propagation: `TelegramWorker.propagate_edit_for_mapping` runs text transforms (not filter steps) on the edited content before calling `delivery.propagate_edit()`.
- Delete propagation: batched by destination channel using `get_by_source_messages()`.

### Album (Media Group) Handling

- Grouped media messages share a `grouped_id` on `event.message`.
- Worker buffers album messages in `self._album_buffers[grouped_id]` and schedules a `_ALBUM_COLLECT_DELAY = 1.0s` flush via `asyncio.Task`.
- Each new album message resets the flush timer (cancel + reschedule).
- On flush, media is sent in a single `client.send_file(file=[...])` call.
- Protected channels (ChatForwardsRestrictedError): downloads all media to RAM (BytesIO) as fallback; reuses uploaded file_ids for subsequent rule sends.

### Telegram Auth OTP Flow

State machine for in-progress auth in `telegram_auth.py`:
1. `POST /api/v1/telegram/auth/start` → sends OTP, stores `{phone, phone_code_hash, expires_at}` in `AUTH_STATE["current"]` (10 min TTL).
2. `POST /api/v1/telegram/auth/verify` → `body.otp` → `sign_in()`; if 2FA needed → `SessionPasswordNeededError` → 202 response with `{"requires_2fa": true}`; then caller POSTs `body.password`.
3. After success: clears `AUTH_STATE`, calls `telegram_client.reconnect(settings)`.
4. Phone must be E.164 format (regex `^\+[1-9]\d{6,14}$`).
5. `AUTH_STATE` is a module-level `dict` — only one auth in progress at a time.

---

## Deployment Notes

### Environment Variables (required at runtime)
```
API_KEY=<operator-api-key>
SECRET_KEY=<signing-secret>
MONGO_URI=mongodb://...
TELEGRAM_API_ID=<int>
TELEGRAM_API_HASH=<string>
```

### Volume Mounts (Docker)
- `/app/data` → Telegram session file (`telegram.session`) and media
- `/app/data/replacement-images` → replacement media files

### Build Process
```bash
# Backend only
cd forward-bot && uv sync && uv run uvicorn forward_bot.main:app --reload

# Full Docker build (frontend + backend)
docker build -t forward-bot:latest .
docker compose up
```

### Code Quality Tools
- **Ruff**: `line-length = 100`, `target-version = "py312"`, rules: `E,F,W,I,N,UP,ASYNC,BLE,C4,ISC,RUF` (E501 ignored).
- **mypy**: `check_untyped_defs = true`, `disallow_untyped_defs = true`, `disallow_incomplete_defs = true`.
- All new Python code must be fully typed and pass mypy.

---

## Naming Conventions

### Python
- **Files/modules:** `snake_case` (e.g., `create_rule.py`, `rule_cache.py`)
- **Classes:** `PascalCase` (e.g., `TelegramClientHolder`, `PipelineEngine`)
- **Functions/methods:** `snake_case`
- **Constants:** `UPPER_SNAKE_CASE` (e.g., `FORWARDING_RULES`, `BLOCK_REASONS`)
- **Domain entities:** `PascalCase` dataclasses (not Pydantic)
- **API schemas:** `PascalCase` Pydantic models with `Response`/`Create`/`Update` suffixes

### TypeScript/React
- **Component files:** `PascalCase.tsx` (e.g., `SourceEdit.tsx`, `Dashboard.tsx`)
- **Hook files:** `camelCase.ts` with `use` prefix (e.g., `useAuth.ts`)
- **API files:** `camelCase.ts` matching resource (e.g., `sources.ts`, `telegramAuth.ts`)
- **Types:** `PascalCase` interfaces/types

---

## Common Pitfalls to Avoid

1. **Never pass `"id"` to `model_validate()`** — always `"_id"`. See MongoBaseModel rules.
2. **Never add `@field_validator("id")` to a MongoBaseModel subclass** — duplicate validator breaks at import time.
3. **Never raise in Telegram session error handlers** — degrade gracefully so the app stays up.
4. **Never call `CacheHolder.current` multiple times in one event dispatch** — capture once to a local `cache` variable.
5. **Never use hardcoded MongoDB collection strings** — always use the constants from `base.py`.
6. **Never reorder pipeline steps** — the 18-step order is load-bearing.
7. **Never use f-string as structlog event name** — always a string literal; dynamic data as kwargs.
8. **Never return `{"detail": "..."}` as an error** — always `{"error": {"code": "...", "message": "..."}}`.
9. **Never import from `api/` layer inside `application/` or `domain/` layers.**
10. **Album `grouped_id` is an `int`** — use as dict key directly; don't stringify it.
