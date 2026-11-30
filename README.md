# Interview Prep Platform

A personal interview-preparation coach for **275 questions** (JavaScript 100 · TypeScript 55 · Angular 120):
automatic study plan, Day Planner, question-wise progress, spaced revision, practice history and analytics.

Live: https://manikandarajarajsamy.github.io/interview-prep/

- **Frontend:** plain HTML/CSS/JavaScript (no build step), hosted on GitHub Pages and deployed by GitHub Actions.
- **Data:** Supabase (Postgres + Auth + Row Level Security). Until Supabase is configured, the app runs in
  **local mode** and stores everything in the browser, so the site always works.

## Project layout

| Path | Purpose |
|---|---|
| `index.html` | App shell (sidebar, main area, modal) |
| `css/app.css` | Original approved design (unchanged look) |
| `css/platform.css` | Styles for the new screens, using the same tokens |
| `js/questions.js` | The original 275 questions and content (unchanged) |
| `js/planner.js` | **StudyPlanGeneratorService**: pure allocation, timetable, projection, revision priority |
| `js/store.js` | Data backends: `SupabaseBackend` and `LocalBackend` (same interface) |
| `js/services.js` | Authentication, Questions, Topics, Progress, PracticeHistory, Revision, StudySettings, DayPlanner, DashboardAnalytics services |
| `js/app.js` | Screens and hash router (`#/planner`, `#/q/js-1`, ...) |
| `js/config.js` | Runtime config, written by GitHub Actions from secrets |
| `supabase/migrations/001_schema.sql` | Tables, indexes, RLS policies, `record_practice` function |
| `supabase/seed.sql` | Idempotent seed of topics + 275 questions (generated) |
| `scripts/gen-seed.js` | Regenerates `seed.sql` from `js/questions.js` |
| `tests/` | Planner unit tests + end-to-end scenario test |
| `.github/workflows/deploy.yml` | Test, then deploy to GitHub Pages |

## How the plan works

- **Default plan:** Mon–Sat, 07:00–09:00: JavaScript 5 (07:00–07:30), TypeScript 3 (07:30–08:00),
  Angular 6 (08:00–08:30), Revision (08:30–09:00). Sunday is the weekly review (no new questions).
  From an empty start this covers all 275 questions in 20 study days: 14 a day for days 1–18, 12 on day 19, 11 on day 20
  (weeks: 84 / 84 / 84 / 23).
- **Allocation is computed, never hard-coded:** each topic takes the next questions in original order that are not
  Practised/Confident and not already allocated that day. A topic's slots move to other topics only when that topic has
  nothing left.
- **Today is saved, the future is projected.** When you open the app, today's sessions and their questions are saved.
  Future days are projected from your real progress, so they always reflect what you have actually done.
- **Missed sessions:** at day rollover, unfinished sessions become *Missed* and their pending questions are marked
  *carried forward*. Because allocation always starts from the earliest unpractised question, carried-forward questions
  come first the next day, inside the normal daily target, so a day is never overloaded. A rescheduled session uses up its
  topic's slots on the target day.
- **Settings changes** never touch progress or history. Past days are kept. Today is rebuilt only if not started yet.
  Future days follow the new settings automatically.
- **Revisions:** recording a practice attempt with confidence *c* schedules the next revision after 1/2/3/7/15 days
  (configurable). Lowering confidence moves it earlier. Due revisions are added to the daily Revision session (overdue
  first, then lowest confidence) and only complete when you record them. Revision attempts never change coverage.
- **Statuses:** Not started (grey) · Learning (blue) · Practised (green) · Confident (gold). Confident counts as
  practised. Marking Practised never makes a question Confident. Opening a question is not practice.

Analytics formulas: coverage = (Practised + Confident) / 275; mastery = Confident / 275; remaining = Not started +
Learning; daily achievement = planned new questions completed / daily target; revision compliance = completed / due;
weekly consistency = days that hit the target / scheduled study days so far.

Difficulty is not in the original data, so it is derived: coding tasks ("Write/Implement/Build…") are *Hard*, the first
30% of each topic *Easy*, the rest *Medium*. You can edit `questions.difficulty` in Supabase.

## Supabase setup (free tier)

1. Create a project at https://supabase.com (free plan).
2. **SQL Editor → New query:** paste and run `supabase/migrations/001_schema.sql`, then `supabase/seed.sql`.
   Both are safe to re-run.
3. **Authentication → URL Configuration:**
   - Site URL: `https://manikandarajarajsamy.github.io/interview-prep/`
   - Redirect URLs: add `https://manikandarajarajsamy.github.io/interview-prep/` and `http://localhost:8080/`
4. **Sign-in method:** mobile number + password (no SMS, so it stays free). The number is mapped to an internal
   login id, so keep **Email** provider enabled and **Confirm email** turned off (the setup script does this).
5. **Project Settings → API:** copy the *Project URL* and the *anon / publishable* key.
   Do **not** use the `service_role` / secret key anywhere in this project.

## GitHub Pages deployment

1. Repository **Settings → Secrets and variables → Actions → New repository secret**:
   - `SUPABASE_URL` = your Project URL
   - `SUPABASE_ANON_KEY` = your anon/publishable key
2. Repository **Settings → Pages → Source: GitHub Actions** (already set for this repo).
3. Push to `main` (or run the workflow manually). The workflow installs dependencies, runs the tests, writes
   `js/config.js` from the secrets (it refuses a service_role key), and deploys.

Routing uses the URL hash (`#/planner`, `#/q/js-12`), so refreshing any screen works on GitHub Pages.

After you create an account with your mobile number, **Study Plan Settings → Import progress from this browser** copies any local-mode
progress into your account.

## Local development

```bash
npm install          # only needed for the tests (jsdom)
npm test             # planner unit tests + end-to-end scenario
npm start            # http://localhost:8080 (local mode unless js/config.js has keys)
npm run seed         # regenerate supabase/seed.sql from js/questions.js
```

## Security

- RLS is enabled on every table. Users can read and write only their own progress, history, revisions, plans,
  sessions, settings and profile. Topics and questions are read-only for signed-in users.
- Practice history is append-only (insert and select policies only).
- `record_practice` runs as the calling user (security invoker) and updates progress, history, revisions and session
  questions in one transaction.
- Unique indexes prevent duplicate questions in a session, a question in two active sessions on the same day, and more
  than one pending revision per question.
