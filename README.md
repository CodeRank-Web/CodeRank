# CodeRank

**CodeRank** is a full-stack, multi-program community coding assessment platform built with **Next.js 15**, **Supabase**, **LiveKit Cloud**, and **OnlineCompiler.io**. It combines a strict test-case-based multi-language coding judge, collaborative task management, real-time program chat, invite-only private review rooms with persistent Picture-in-Picture live video, and unified cross-program leaderboards inside an **Emerald Terminal** dark UI.

🔗 **Live Deployment:** [code-rank-nine.vercel.app](https://code-rank-nine.vercel.app)

---

## Key Features

### Assessment & Coding Judge
- **100% Test-Case Judging (`tests_only`):** Deterministic visible and hidden input/output verification executed inside isolated gVisor sandboxes via OnlineCompiler.io.
- **Hidden Test-Case Protection:** Hidden test-case `stdout`/`stderr` is masked from candidates, and the "Run Code" preview path never falls back to hidden test cases.
- **Multi-Language Question Bank:** Supports C, C++, Python, Java, JavaScript, TypeScript, Go, Rust, and more, with per-question, per-language debounced `localStorage` draft auto-saving.
- **0-Pt Practice Re-Solve:** Candidates can re-solve already-accepted questions in another language for practice without awarding duplicate points or overwriting their accepted solution.
- **Task Manager:** Admins can schedule cohort-wide or targeted coding tasks with optional ZIP submission requirements (stored in private Supabase Storage), live overdue penalty tracking, and review workflows.

### Unified Points & 5-Tier Rank Ladder
Points are aggregated across **Completed Tasks** and **Solved Questions** (`Easy = 5 pts`, `Medium = 10 pts`, `Hard = 15 pts`) via a single-query Postgres RPC (`get_unified_leaderboard`):

| Rank Tier | Minimum Points | Minimum Completed Items |
| :--- | :---: | :---: |
| **Beginner** | `0+ pts` | `0+` |
| **Apprentice** | `40+ pts` | `2+` |
| **Specialist** | `100+ pts` | `5+` |
| **Expert** | `200+ pts` | `10+` |
| **Grandmaster** | `300+ pts` | `15+` |

### Community & Real-Time Collaboration
- **Live Video Rooms (LiveKit Cloud):** Program-scoped rooms with connection pre-warming, a **draggable floating Picture-in-Picture (PiP)** mode that stays active across tab switches, pop-out window support, a `● LIVE` sidebar badge, and an accidental tab-close guard.
- **Invite-Only Private Review Rooms:** DB-backed (`review_rooms` & `review_room_participants`) 1-on-1 and pod screen-review rooms with cryptographic slugs, RLS, `5m` join token TTLs, and immediate server-side kick/room-teardown via LiveKit `RoomServiceClient` (`removeParticipant` / `deleteRoom`).
- **Program Chat:** Real-time messaging powered by Supabase Realtime with optimistic sends/deletes, incremental polling fallback, and a floating `↓ new messages` jump pill.
- **Worldview:** Cross-program directory and live standings searchable and filterable by all approved members.

### Administration & Security
- **Role-Based Access Control:** Multi-program hierarchy supporting **Superadmin**, **Admin**, and **Candidate** roles with approval workflows and Postgres-level `on_auth_user_created` profile provisioning.
- **Submitted Code Inspector:** Lazy-loaded code, `stdout`, and `stderr` inspection with paginated history and **Export CSV** support.
- **Ban & Moderation Suite:** Temporary or permanent bans, ban history audit logs, permanent account removal, and confirmation modals for high-impact actions.

---

## Tech Stack

- **Framework:** Next.js `15.5` (App Router), React `19`, TypeScript
- **Backend & Database:** Supabase (Auth, Postgres with RLS, Storage, Realtime)
- **Video & Audio:** LiveKit Cloud (`livekit-client`, `livekit-server-sdk`)
- **Code Execution:** OnlineCompiler.io (gVisor sandboxes)
- **Testing:** Vitest (unit/security regression suite + optional live judge integration test)
- **Hosting & Telemetry:** Vercel (`dub1` region aligned with Supabase `eu-west-1`), Vercel Web Analytics, and Speed Insights
- **UI & Typography:** Emerald Terminal theme (`#070b09` background, `#10b981` primary accent, `#f59e0b` secondary accent) with **Space Grotesk** and **IBM Plex Mono** via `next/font/google`

---

## Project Structure

```text
coderank-fullstack/
├── src/
│   ├── app/
│   │   ├── admin/           # Admin console route, loading & error boundaries
│   │   ├── api/             # Route handlers (admin, candidate, rooms/token, rooms/review, worldview, leaderboard)
│   │   ├── banned/          # Banned user notice page
│   │   ├── live-popup/      # Pop-out LiveKit room window
│   │   ├── login/           # Google OAuth & email sign-in
│   │   ├── pending/         # Pending approval gate
│   │   ├── portal/          # Candidate portal route, loading & error boundaries
│   │   ├── globals.css      # Emerald Terminal theme & component styles
│   │   └── layout.tsx       # Root layout, fonts, BanEnforcer, Analytics & Speed Insights
│   ├── components/          # Modular UI panels (AdminConsole, CandidatePortal, LiveRoomPanel, live/ReviewRoomManager, etc.)
│   ├── lib/                 # Auth, Zod validation, points/RPC, clientCache, codeRunner, languages, CSV export, Supabase clients
│   └── middleware.ts        # Session & route access middleware
├── supabase/
│   ├── config.jsonc         # Local Supabase CLI configuration
│   └── migrations/          # Single source of truth for DB schema, RLS, auth triggers, storage, realtime & review rooms
├── tests/
│   ├── judge-and-security.test.ts  # Unit & security regression tests
│   └── judge-live.test.ts          # Opt-in live OnlineCompiler.io integration tests
├── vercel.json              # Vercel Function region alignment (dub1)
└── .env.example             # Required environment variables template
```

---

## Getting Started

### 1. Clone & Install
```bash
git clone https://github.com/CodeRank-Web/CodeRank.git
cd CodeRank
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
```

Required variables:
- `NEXT_PUBLIC_SUPABASE_URL` — Your Supabase project URL
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Your Supabase anon/public key
- `SUPABASE_SERVICE_ROLE_KEY` — Server-only Supabase service role key
- `ONLINECOMPILER_API_KEY` — API key for OnlineCompiler.io gVisor execution
- `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_URL` — Server-side LiveKit Cloud credentials

### 3. Database Setup (Supabase Migrations)
All schema definitions, RLS policies, auth triggers (`on_auth_user_created`), private storage buckets (`question-files`, `task-submissions`), Realtime publications, review-room tables, and default `platform_settings` live in `supabase/migrations/`.

**Local development (Docker + Supabase CLI):**
```bash
npx supabase start
npx supabase db reset
```

**Hosted Supabase project:**
```bash
npx supabase login
npx supabase db push --remote=<PROJECT-REF>
```
*(Or pass a direct/pooler Postgres connection string with `--remote="postgresql://..."`.)*

### 4. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Testing & Verification

Run typechecking, unit/security tests, and a production build:

```bash
npm run typecheck
npm test
npm run build
```

To run the opt-in live judge test against OnlineCompiler.io:

```bash
RUN_LIVE_JUDGE=1 ONLINECOMPILER_API_KEY="<YOUR_API_KEY>" npx vitest run tests/judge-live.test.ts
```

---

## Deployment

CodeRank is configured for deployment on **Vercel**:
1. Connect the GitHub repository to Vercel.
2. Add all environment variables from `.env.local` in **Vercel → Settings → Environment Variables**.
3. Push all database migrations to your production Supabase project via `npx supabase db push --remote=<PROJECT-REF>`.
4. `vercel.json` automatically deploys Serverless Functions to `dub1` (Dublin) to co-locate with Supabase `eu-west-1`.
5. Enable **Web Analytics** and **Speed Insights** in the Vercel dashboard.

---

## License

This project is maintained by the **CodeRank** team. All rights reserved unless otherwise specified.
