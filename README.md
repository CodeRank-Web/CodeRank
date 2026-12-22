# CodeRank

**CodeRank** is a full-stack, multi-program community coding assessment platform built with **Next.js 15**, **Supabase**, **LiveKit Cloud**, and **OnlineCompiler.io**. It combines a strict test-case-based multi-language coding judge, collaborative task management, real-time program chat, persistent Picture-in-Picture live video rooms, and unified cross-program leaderboards inside a cohesive **Emerald Terminal** dark UI.

🔗 **Live Deployment:** [code-rank-nine.vercel.app](https://code-rank-nine.vercel.app)

---

## Key Features

### Assessment & Coding Judge
- **100% Test-Case Judging (`tests_only`):** Deterministic visible and hidden input/output verification executed inside isolated gVisor sandboxes via OnlineCompiler.io.
- **Multi-Language Question Bank:** Supports popular languages (JavaScript, TypeScript, Python, C++, Java, Go, Rust, and more) with per-question, per-language debounced `localStorage` draft auto-saving.
- **0-Pt Practice Re-Solve:** Candidates can re-solve already-accepted questions in any other language for practice without awarding duplicate points or overwriting their accepted solution.
- **Task Manager:** Admins can schedule cohort-wide or targeted coding tasks with optional ZIP submission requirements, live overdue penalty tracking, and file storage.

### Unified Points & 5-Tier Rank Ladder
Points are automatically aggregated across **Completed Tasks** and **Solved Questions** (`Easy = 5 pts`, `Medium = 10 pts`, `Hard = 15 pts`) via a single-query Postgres RPC (`get_unified_leaderboard`):

| Rank Tier | Minimum Points | Minimum Completed Items |
| :--- | :---: | :---: |
| **Beginner** | `0+ pts` | `0+` |
| **Apprentice** | `40+ pts` | `2+` |
| **Specialist** | `100+ pts` | `5+` |
| **Expert** | `200+ pts` | `10+` |
| **Grandmaster** | `300+ pts` | `15+` |

### Community & Real-Time Collaboration
- **Live Video Rooms (LiveKit Cloud):** Program-scoped and review rooms with connection pre-warming, a **draggable floating Picture-in-Picture (PiP)** mode that stays active across tab switches, a `● LIVE` sidebar badge, and an accidental tab-close guard.
- **Program Chat:** Real-time messaging powered by Supabase Realtime with optimistic sends/deletes, incremental polling fallback, and a floating `↓ new messages` jump pill when scrolled up.
- **Worldview:** Cross-program directory and live standings searchable and filterable by all approved members.

### Administration & Moderation
- **Role-Based Access Control:** Multi-program hierarchy supporting **Superadmin**, **Admin**, and **Candidate** roles with approval workflows.
- **Submitted Code Inspector:** Lazy-loaded code, `stdout`, and `stderr` inspection with paginated history and **Export CSV** support.
- **Ban & Moderation Suite:** Temporary or permanent bans, ban history audit logs, permanent account removal, and custom dark confirmation modals for all high-impact actions.

---

## Tech Stack & Performance

- **Framework:** Next.js `15.5` (App Router), React `19`, TypeScript
- **Backend & Database:** Supabase (Auth, Postgres, Storage, Realtime)
- **Video & Audio:** LiveKit Cloud
- **Code Execution:** OnlineCompiler.io (gVisor sandboxes)
- **Hosting & Telemetry:** Vercel (`dub1` region aligned with Supabase `eu-west-1` for low-latency DB round-trips), Vercel Web Analytics, and Speed Insights
- **UI & Typography:** Emerald Terminal theme (`#070b09` background, `#10b981` primary accent, `#f59e0b` secondary accent) with **Space Grotesk** and **IBM Plex Mono** via `next/font/google`
- **Client Performance:** Custom SWR `clientCache` with hover/focus tab prefetching, skeleton shimmer loaders, and parallelized submission DB pipelines.

---

## Project Structure

```text
coderank-fullstack/
├── src/
│   ├── app/
│   │   ├── admin/           # Admin console route, loading & error boundaries
│   │   ├── api/             # Route handlers (admin, candidate, rooms, worldview, leaderboard)
│   │   ├── banned/          # Banned user notice page
│   │   ├── live-popup/      # Pop-out LiveKit room window
│   │   ├── login/           # Google OAuth & email sign-in
│   │   ├── pending/         # Pending approval gate
│   │   ├── portal/          # Candidate portal route, loading & error boundaries
│   │   ├── globals.css      # Emerald Terminal theme & component styles
│   │   └── layout.tsx       # Root layout, fonts, BanEnforcer, Analytics & Speed Insights
│   ├── components/          # Modular UI panels (AdminConsole, CandidatePortal, LiveRoomPanel, etc.)
│   ├── lib/                 # Auth, points/RPC, clientCache, codeRunner, languages, CSV export, Supabase clients
│   └── middleware.ts        # Session & route access middleware
├── supabase/                # Database schema, RLS audit, and Realtime/speed SQL migrations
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
- `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `NEXT_PUBLIC_LIVEKIT_URL` — LiveKit Cloud credentials

### 3. Database Setup (Supabase)
Run the SQL scripts in `supabase/` inside your **Supabase SQL Editor** in order:
1. `supabase/schema.sql` — Core tables, triggers, and base policies
2. `supabase/supabase_p0_rls_audit.sql` — Row-Level Security hardening
3. `supabase/supabase_realtime_and_speed.sql` — Realtime publications and performance indexes
4. `supabase/supabase_realtime_submissions.sql` — Submission log realtime & indexing

### 4. Run Locally
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Deployment

CodeRank is configured for one-click deployment on **Vercel**:
1. Connect the GitHub repository to Vercel.
2. Add all environment variables from `.env.local` in **Vercel → Settings → Environment Variables**.
3. `vercel.json` automatically deploys Serverless Functions to `dub1` (Dublin) to co-locate with Supabase `eu-west-1`.
4. Enable **Web Analytics** and **Speed Insights** in the Vercel dashboard.

---

## License

This project is maintained by the **CodeRank** team. All rights reserved unless otherwise specified.