# CodeRank — Full-Stack Community Coding Assessment Platform

Complete Next.js 15 + Supabase + OnlineCompiler.io (+ optional Gemini AI review) implementation of CodeRank. Runs completely on **$0/month free tiers**.

## What's Included

- **Google Sign-In & Server-Side Access Control**: New users log in with Gmail and land on `/pending` until an admin approves them. Hidden test cases and admin endpoints are strictly protected server-side and via Supabase Row Level Security (RLS).
- **Admin Console (`/admin`)**:
  - Live overview stats synced with PostgreSQL
  - Candidate approval queue, rejection, and admin promotion
  - Question Bank with manual authoring, sample + hidden test cases, Supabase Storage uploads (PDF/DOCX), and automatic CSV bulk import
  - Assessment builder & independent per-candidate time windows
  - Submissions inspector with code viewer & AI feedback
  - Live auto-ranked leaderboard & persistent ranking policy settings
- **Candidate Portal (`/portal`) & Timed Coding IDE (`/portal/assessment/[windowId]`)**:
  - Server-synced countdown timer (prevents client clock spoofing)
  - C, C++, Python, and Java starter templates with Tab indent & `Ctrl+Enter` execution
  - Debounced autosave to PostgreSQL + automatic draft grading when the timer expires
  - Isolated gVisor sandbox execution via OnlineCompiler.io (100,000 free runs/month)
  - Optional Gemini AI code quality review

---

## $0/Month Deployment Guide (15 Minutes)

### Step 1 — Set up Supabase (Free Database, Auth & Storage)
1. Create a free account and project at [supabase.com](https://supabase.com).
2. Open **SQL Editor → New Query**, paste the entire contents of `supabase/schema.sql`, and click **Run**.
   - This creates all 8 tables, RLS policies, the `question-files` storage bucket, and 3 starter DSA problems (`Two Sum`, `Reverse a Sequence`, `Longest Substring Without Repeating Characters`).
3. Go to **Project Settings → API** and copy:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY`

### Step 2 — Enable Google Sign-In (Free)
1. In [Google Cloud Console](https://console.cloud.google.com/apis/credentials), create an **OAuth 2.0 Client ID** (Web application).
2. Under **Authorized redirect URIs**, add your Supabase callback URL:
   `https://YOUR_PROJECT_ID.supabase.co/auth/v1/callback`
3. Copy the Google Client ID and Client Secret into **Supabase → Authentication → Providers → Google** and toggle it **Enabled**.
4. In **Supabase → Authentication → URL Configuration**:
   - Set **Site URL** to your Vercel domain (e.g., `https://coderank.vercel.app`, or `http://localhost:3000` for local testing).
   - Add `http://localhost:3000/api/auth/callback` and `https://YOUR_VERCEL_DOMAIN/api/auth/callback` to **Redirect URLs**.

### Step 3 — Get Free Code Execution API Key (OnlineCompiler.io)
1. Sign up free (no credit card required) at [api.onlinecompiler.io](https://api.onlinecompiler.io).
2. Copy your REST API key from the dashboard → `ONLINECOMPILER_API_KEY`.
   - Includes **100,000 runs/month** across C (`gcc-15`), C++ (`g++-15`), Python (`python-3.14`), and Java (`openjdk-25`).

### Step 4 — (Optional) Enable Gemini AI Code Quality Reviews
1. Get an API key from [Google AI Studio](https://aistudio.google.com).
2. Set `GEMINI_API_KEY` in your environment variables. Leave it empty if you want 100% test-case-only grading.

### Step 5 — Run Locally or Deploy to Vercel
**Local Development:**
```bash
cp .env.example .env.local
# Fill in your keys and set ADMIN_EMAILS=your-gmail@gmail.com
npm install
npm run dev
```
Open `http://localhost:3000` and sign in with the Gmail address listed in `ADMIN_EMAILS` — you will be automatically promoted to **Admin** and redirected to `/admin`.

**Production Deployment on Vercel (Free Hobby Plan):**
1. Push this folder to a GitHub repository.
2. Go to [vercel.com/new](https://vercel.com/new) and import your repo.
3. Add all environment variables from `.env.example` in Vercel's **Environment Variables** section (set `NEXT_PUBLIC_SITE_URL` to your `.vercel.app` URL and `ADMIN_EMAILS` to your Gmail).
4. Click **Deploy**.
5. Copy your new Vercel URL into **Supabase → Authentication → URL Configuration** (`Site URL` + `Redirect URLs`).

---

## CSV Bulk Import Format (Question Bank)
Upload any `.csv` file with these headers to bulk-import questions:
```csv
title,difficulty,statement,points,sample_input,sample_output
"Sum of Array","Easy","Given n and n integers, print their sum.",10,"3
1 2 3","6"
```
