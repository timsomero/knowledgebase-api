# KnowledgeBase API

A small ASP.NET Core REST API, packaged as a Docker container, intended to run on Google Cloud Run.

- Google Cloud project: **KnowledgeBase API Project** (`modular-primer-511321-h2`)
- Architecture overview with diagrams: [docs/architecture.md](docs/architecture.md)

## Two sites

The same app runs as two Cloud Run services, sharing one Firestore database, picked by `APP_MODE`
(`src/KnowledgeBase.Api/SiteMode.cs`):

| Site | Service | `APP_MODE` | Has |
|------|---------|------------|-----|
| Personal app | `knowledgebase-api` | `personal` (the default) | Tasks, notes, ideas, workouts, Ask, TV guide, sports ticker, Settings |
| Projects site | `knowledgebase-projects` | `projects` | The projects board, the leadership report, saved reports, its own Settings |

Each site maps only its own endpoints, so the other site's answer **404** (`tests/` checks every one).
The projects site has no tab bar, no assistant and no photos, and its Settings show only its work
categories (its own list in `settings/projects`, which starts as a copy of the personal app's
`settings/default`), saved reports and the account. Each site is its own address, so signing in on
one doesn't sign you in on the other. The tables below list every endpoint; the projects ones exist
only on the projects site, the rest only on the personal app (`/settings`, `/config`, `/session`,
`/health` and `/info` are on both).

## Endpoints

| Method | Path          | Description          |
|--------|---------------|----------------------|
| GET    | `/`           | TFAssist web app     |
| GET    | `/info`       | Service info, including the running build (`version.build`, `version.commit`) |
| GET    | `/health`     | Health check         |
| GET    | `/config`     | Settings for the web app, including whether the session cookie is still good (`signedIn`) and who is signed in (`user`: email, name, photo) |
| POST/GET/DELETE | `/session` | Start, check or end a web-app session |
| GET    | `/notes`      | List notes (text, folder, pinned, photos) |
| GET    | `/notes/{id}` | Get one note         |
| POST   | `/notes`      | Create a note (`{"text": "...", "html": "...", "folder": "Home", "pinned": false}`; no folder = Unfiled) |
| PUT    | `/notes/{id}` | Replace a note's text and folder (and pin, when given) |
| DELETE | `/notes/{id}` | Delete a note and its photos |
| POST   | `/notes/tidy` | Claude cleans up a note and suggests a folder (`{"text", "folders"}`); saves nothing |
| POST   | `/notes/folders/rename` | Rename a folder on every note in it, or (`"to": null`) move them to Unfiled |
| POST/GET/DELETE | `/notes/{id}/photos[/{photoId}]` | A note's photos, as on tasks |
| GET    | `/tasks`      | List tasks (optional `?status=todo\|in_progress\|done`, `?tag=work`) |
| GET    | `/tasks/{id}` | Get one task         |
| POST   | `/tasks`      | Create a task (see below) |
| PATCH  | `/tasks/{id}` | Update some fields of a task |
| DELETE | `/tasks/{id}` | Delete a task        |
| POST   | `/tasks/{id}/tidy?today=yyyy-MM-dd` | Tidy up a task with the assistant (see below) |
| POST   | `/tasks/{id}/photos` | Attach a photo (see below) |
| GET    | `/tasks/{id}/photos/{photoId}` | The photo as JPEG; `?size=thumb` for the small one |
| DELETE | `/tasks/{id}/photos/{photoId}` | Remove a photo |
| POST   | `/tasks/{id}/log` | Add a line to the task's activity (`{"text": "..."}`) |
| DELETE | `/tasks/{id}/log/{entryId}` | Remove a line from the task's activity |
| GET    | `/workouts`   | List workouts, newest first (optional `?from=`, `?to=` dates, `?limit=`) |
| GET    | `/workouts/{id}` | Get one workout   |
| POST   | `/workouts`   | Log a workout (see below) |
| PUT    | `/workouts/{id}` | Replace a workout |
| DELETE | `/workouts/{id}` | Delete a workout  |
| GET    | `/workouts/streak?today=yyyy-MM-dd` | Days in a row with a workout, if one was logged yesterday (`days`, `since`, `loggedYesterday`, `loggedToday`) |
| GET/PUT | `/workout-config` | Get or replace the workout categories and their lists |
| GET/PUT | `/settings` | Get or replace the Settings screen (`{"workCategories": [...]}`) |
| GET    | `/projects`   | List the projects, archived ones too (`archivedAt` set) |
| POST   | `/projects`   | Add a project (see below) |
| PATCH  | `/projects/{id}` | Update some fields of a project |
| POST   | `/projects/{id}/archive` | Archive a project: off the board, the report and the assistant, nothing lost |
| POST   | `/projects/{id}/restore` | Bring an archived project back to the board |
| POST   | `/projects/{id}/log` | Add a line to the project's activity log (`{"text": "..."}`) |
| DELETE | `/projects/{id}/log/{entryId}` | Remove a line from the log |
| DELETE | `/projects/{id}` | Remove a project |
| POST   | `/projects/report` | Write the leadership report (see below) |
| GET    | `/reports`    | List saved reports, newest first |
| GET    | `/reports/{id}` | Get one saved report |
| POST   | `/reports`    | Save a report (as returned by `/projects/report`, with your edits) |
| POST   | `/reports/docx` | The report (same body) as a Word document: health counts (with each blocked project and its reason), summary, then each project's area, status (with the blocked reason), goal, executive update word for word (or else the summary from its notes) and next steps and risks as bullets. The CV Cloud Tech slide section is left out |
| DELETE | `/reports/{id}` | Delete a saved report |
| DELETE | `/reports`    | Delete every saved report (`{"deleted": n}`) |
| GET    | `/ideas`      | List ideas, most recently changed first |
| GET    | `/ideas/{id}` | Get one idea |
| POST   | `/ideas`      | Save a new idea (`{"title": "...", "text": "..."}`) |
| PUT    | `/ideas/{id}` | Replace an idea's title and text |
| DELETE | `/ideas/{id}` | Delete an idea |
| POST   | `/assistant/plan` | Ask: Claude plans changes for what you typed or said; saves nothing (see below) |
| GET    | `/assistant/plans/{id}` | Get a plan |
| POST   | `/assistant/plans/{id}/apply` | Carry out the plan's changes you left ticked (`{"changeIds": [...]}`), once |
| GET    | `/assistant/batches` | The last 10 submitted plans, newest first |
| POST   | `/assistant/batches/{id}/undo` | Undo a submitted plan |
| GET    | `/tv/now?hours=8` | TV guide: Detroit antenna channels and what's on from now for the next 8 hours (the most it allows) |
| GET    | `/tv/search?q=...` | TV guide: every showing over the next 2 days whose title or episode has all the words |

### Tasks

```json
{
  "id": "…",
  "title": "Send weekly report",
  "notes": "Include the Q3 numbers",
  "status": "todo",
  "priority": "high",
  "dueDate": "2026-10-20",
  "tags": ["work"],
  "delegatedTo": "Sarah",
  "area": "personal",
  "category": null,
  "createdAt": "…",
  "updatedAt": "…",
  "completedAt": null
}
```

- `status` is `todo`, `in_progress` or `done`; `priority` is `low`, `normal` or `high`.
- `delegatedTo` is the person you handed the task to, or `null` when it's yours. The web app shows it as
  "→ Sarah" and can filter the list by person.
- `area` is `personal` or `work`: the web app's Personal and Work modes are two separate lists.
  A work task has a `category` from Settings (`workCategories`); a personal task never has one.
  Tasks saved before Work mode existed count as `work` when tagged `#work` (with no category yet).
- `POST /tasks` needs `title`; `notes`, `priority` (default `normal`), `dueDate`, `tags`,
  `delegatedTo` and `area` (default `personal`) are optional. A `work` task needs a `category`.
  New tasks start as `todo`.
- `PATCH /tasks/{id}` changes only the fields you send, e.g. `{"status":"done"}`.
  Send `null` to clear `notes`, `dueDate`, `delegatedTo` or `category`. Setting `area` to `personal`
  clears the category. `completedAt` is set when a task becomes `done`
  and cleared when it is reopened.
- `GET /tasks` lists unfinished tasks first, then by due date with the oldest (most overdue) first and
  no date last, then priority (high first) and age.

### Projects board

The projects site (above) opens on the board of long-running work projects,
as tiles; tapping one opens its page with notes and an activity log.

```json
{
  "id": "…",
  "name": "DR failover program",
  "category": "Resiliency",
  "size": "large",
  "health": "needs_attention",
  "targetDate": "2027-06-30",
  "notes": "Scope: …",
  "goal": "Fail over the core systems to the second site within four hours",
  "log": [{ "id": "…", "at": "…", "text": "Project added", "auto": true }],
  "blockedReason": null,
  "createdAt": "…",
  "updatedAt": "…"
}
```

- `size` is `small`, `medium` or `large` and only sets the order on the board (bigger first). `health` is `on_track`,
  `needs_attention` or `blocked`. `category` is one of the work categories.
- `POST /projects` needs `name` and `category`. The board fades a project after 14 days without an update.
- Each tile shows when the project last had activity (the latest of `updatedAt` and its log entries, so
  edits and log lines both count): a check with "Updated today", otherwise a small square with the
  days since, which turns yellow after 7 days like a quiet task's.
- `log` is oldest first. Entries you add have `auto: false`; the app adds `auto: true` lines for
  "Project added", "Archived", "Restored", health changes and blocked-reason changes. `PATCH` never changes the log.
- `blockedReason` (up to 500 characters) says what a blocked project is waiting on. It shows on the tile, the
  page and the report only while the project is `blocked`, and is kept if the health changes.
- `archivedAt` is set while a project is archived. Archived projects leave the board for **Archived projects**
  (`#projects/archived`, linked under the tiles), where each opens with a **Restore** button. They are left out of
  the report picker (and of `POST /projects/report` when `projectIds` is empty) and the Ask assistant only finds
  them when asked to restore one. Archiving or restoring twice changes nothing.
- `links` (up to 10,000 characters) holds links and references, kept apart from the notes; web addresses in it
  are clickable on the project page.
- `goal` (up to 500 characters) is what the project is for, in a sentence; it heads the project in the report.
- `executiveUpdate` (up to 5,000 characters) is your own wording for the executives' slide. The report shows it
  word for word in its **Update for CV Cloud Tech Slide** section (with its own Copy button); it is never sent
  to Claude or rewritten.

The **Leadership report** button on the board opens `#report`: pick the period and the projects, and
`POST /projects/report` (`{"days": 14, "projectIds": [...], "today": "2026-10-31"}`, every project not
archived when `projectIds` is empty) puts the report together. Each project shows its health (with the
blocked reason when blocked), its goal, its executive update exactly as written or, when it has none, a
one-or-two-line `summary` Claude writes from its notes, and its next steps and risks (`next`), taken from
its notes. A project without notes has neither. The activity log isn't used. Claude also writes the overall
summary and suggests a goal when a project has none; it never invents facts. The app shows the report to read and edit, then copies it as plain text to paste
elsewhere, or saves it. Without `ANTHROPIC_API_KEY` the report is put together from the projects as typed
(`assisted: false`).

**Save** keeps the report, with your edits, in the `reports` collection, so reports can be compared over
time; each project keeps the health and dates it had that day. **Saved reports** (`#reports`, from Settings or the board) lists
them newest first to open (`#reports/<id>`), copy or delete, a few at a time or all at once.

### Ideas

The Ideas tab (or the glowing lightbulb next to Personal | Work) opens your ideas (`#ideas`), most recently changed first, with
search, to open (`#idea/<id>`), add to, or delete. **New idea** (`#idea/new`) is a title and a big box to
type or dictate into; saving goes straight back to the list, where an idea caught in the last hour is
highlighted and marked NEW. Ideas are kept exactly as written (only blank lines at the end are trimmed); with
no title, the first six words of the text become the title. `createdAt` is when the idea was caught and
`updatedAt` when it last changed. A new idea is kept on the device while you write it, until it is saved.

### Notes

The Notes tab (or the notebook button next to the Idea catcher) opens your notes (`#notes`), like Apple Notes: pinned first,
then the most recently changed, with search and a row of folder chips (All, each folder, Unfiled). A note
(`#note/<id>`) is one rich-text box whose first line is its title (toolbar: bold, italic, underline, heading,
bulleted and numbered lists, and a checklist you tick by tapping), a Folder drop-down, a Pin, its links and up
to 10 photos (as on tasks). A note keeps `text` (plain, for the list, search and title) and `html` (only a short
list of tags; the web app rebuilds anything pasted, loaded or tidied from those tags alone). Saving a **new** note opens the Save panel: Claude (`claude-haiku-5-5`) cleans up the
typos, punctuation and dictation slips and suggests a folder, and you pick the tidied version or keep yours,
then **Save to <folder>**, or **Save without a folder** to sort it later (Unfiled). Editing a note saves
straight away; **Tidy up** runs the panel again. Only the text goes to Claude, and only from the panel; without
`ANTHROPIC_API_KEY` the panel just files the note. Settings → Note folders renames or deletes a folder (its
notes move to Unfiled). Notes live in the `notes` collection (photos under `notes/<id>/` in the bucket); notes
made before folders existed are simply Unfiled.

### Photos on tasks

Each task can have up to 10 photos. The task lists them in `photos` (`[{id, size, createdAt}]`); the
images are kept in a private Cloud Storage bucket and served by the app after its sign-in check.

- `POST /tasks/{id}/photos` takes `multipart/form-data` with two JPEG files: `photo` (up to 8 MB) and
  `thumb` (up to 1 MB). The web app shrinks the picked photo to 2000 px and a 400 px thumbnail first,
  which also turns iPhone HEIC photos into JPEG. It answers with the updated task.
- Photos never change once added, so `GET` lets the browser cache them for good.
- Deleting a task deletes its photos. Editing a task never touches its photo list.

The bucket comes from `PHOTO_BUCKET` (one-time setup: `bash setup-photos.sh` in Cloud Shell). Without
it, photos are off on Cloud Run and the web app hides them; local in-memory runs keep photos in memory.

### Tidying up new tasks (assistant)

A task is always saved exactly as typed. The web app then calls `POST /tasks/{id}/tidy` in the
background, and the assistant (Claude) rewrites the title and fills in notes, due date, priority,
tags and who it's delegated to from what you typed or dictated:

- Only empty fields are filled. Priority counts as empty while it is `normal`; a due date or tags you
  set yourself are kept.
- Tags come only from tags already on your tasks (done ones included); it never makes up a new one.
  To give it a new tag, add that tag to a task by hand.
- People work the same way: "ask Sarah to…" fills in Sarah only if a task is already delegated to
  Sarah. Add a new person by hand once.
- `today` is your local date, used for words like "tomorrow", "Friday" or "this week". A period means
  its deadline: "this week" is Friday (today once Friday has passed), "next week" is next Friday, and
  "this month" is its last day.
- The answer is `{"task": …, "status": …}` with status `tidied`, `unavailable` (the assistant
  couldn't be reached or gave no usable answer; the task stays as typed) or `skipped` (the task was
  changed or finished meanwhile, so it was left alone).

The assistant needs `ANTHROPIC_API_KEY`; on Cloud Run it comes from Secret Manager (one-time setup:
`bash setup-assistant.sh` in Cloud Shell). Without it, tasks are simply saved as typed and the web app
skips the tidy-up. Local runs with in-memory storage use a simple stand-in that understands a few words
("tomorrow", weekdays, "urgent", tag names); text containing `[offline]` acts as if Claude were unreachable.

### Ask (the assistant)

The purple **Ask** button above the tab bar opens a sheet where you type, or tap the mic and say, what to change:
"push all my personal tasks due today to next Monday", "did 45 minutes on the bike, about 12 miles, then back and
biceps", "on DR failover we met with the vendor today, the test moves to December 3". Claude (`claude-opus-5-5`)
works it out with tools that mirror the app: it looks up tasks, projects and recent workouts, and drafts changes
(update a task's due date, status, priority, title or notes; add a task; add a line to a task's or project's
activity; change a project's health; log a workout). Nothing is written while it plans.

- `POST /assistant/plan` (`{"message": "...", "today": "2026-11-19"}`) answers with the plan: a one-line `summary`
  and `changes`, each with what it is (`kind`, `title`) and its `fields` before and after. The server keeps the
  plan (`assistantPlans` collection). Send another `message` with its `planId` to refine it ("leave the dentist
  one alone"); the draft is changed, not started again.
- When a name could mean more than one task or project, or a detail is missing (how long a ride was), the plan has
  a `question` and `choices` instead; the answer is sent the same way, with the `planId`.
- `POST /assistant/plans/{id}/apply` carries out exactly the previewed changes you left ticked, once. A task or
  project changed since the preview is skipped rather than overwritten (`results` say which).
- Each submitted plan is kept as a batch (`assistantBatches`) with what it changed, and **Undo** (on the bar after
  Submit, or Settings → Assistant history) puts it back: moved tasks go back, added tasks, workouts and activity
  lines are removed, a project's health is restored, and an archived project comes back (or a restored one goes
  back to the archive). Anything you've edited by hand since is left alone.
- Talking uses the browser's own speech recognition (Chrome, Edge, Safari); where it's missing the mic button is
  hidden and the keyboard's dictation works as usual.

It uses the same `ANTHROPIC_API_KEY` as the tidy-up, so nothing new needs setting up; without it the Ask button is
hidden. Local runs with in-memory storage use a stand-in that understands a few phrasings (see
`Assistant/LocalAssistantPlanner.cs`), and `[offline]` acts as if Claude were unreachable.

### TV guide

The **TV** tab in the bottom tab bar opens the TV guide (`#tv`): a grid of what's on Detroit's antenna channels
(2.1 WJBK, 4.1 WDIV, 7.1 WXYZ, 20.1 WMYD, 50.1 WKBD and 62.1 WWJ; `TV_GUIDE_CHANNELS` changes the list) for the next five
hours, and a search for a show over the next two days. Times are Detroit time.

The listings come from tvlistings.gracenote.com, the free listings site Gracenote runs, for the over-the-air
lineup at `TV_GUIDE_ZIP` (default 48226, downtown Detroit). It's not an official API and needs no account,
so it can change or start refusing requests; the app then says the listings aren't available. Each 3-hour
block is kept in memory for six hours, so the site is asked a few times a day at most. Schedules Direct
(paid, needs an account) is the official alternative if it stops working. Local in-memory runs use made-up
listings (`Tv/SampleGuideSource.cs`); `TV_GUIDE_SOURCE=gracenote` or `sample` picks one explicitly.

### Workouts

Workout categories live in `/workout-config`. Each category has a `kind`:

- `activity`: pick one activity from its `items`, plus a duration (Cardio, Flexibility, Sports, Other).
- `checklist`: tick any of its `items`, no duration (Weight Training's muscle groups).

```json
{ "date": "2026-10-17", "categoryId": "cardio", "activity": "Cycling", "durationMinutes": 45, "distanceMiles": 12.5, "notes": null }
{ "date": "2026-10-17", "categoryId": "weights", "items": ["Back", "Biceps"], "notes": "Pull-ups 4x8" }
```

- `POST`/`PUT /workouts` need `date` and `categoryId`. An `activity` category needs `activity` and
  `durationMinutes` (1–1440), and may have `distanceMiles` (over 0, up to 1000; the web app offers it on
  Cardio); a `checklist` category needs at least one of `items`. Fields that don't
  belong to the category's kind are dropped.
- A workout keeps a copy of its category's name and kind, so renaming or deleting a category or item
  in Config never changes workouts already logged.
- `PUT /workout-config` replaces the whole list: `{"categories":[{"id","name","kind","items"}]}`.
  New categories are sent with `id: null` and get an id from the server. Names must be unique, and
  at least one category must remain. Until it is first saved, the defaults are Cardio, Weight
  Training, Flexibility, Sports and Other.

## Web app

`/` serves TFAssist (`src/KnowledgeBase.Api/wwwroot`), which works on a phone or a desktop browser:
a tab bar at the bottom opens **Tasks** (with photos), **Projects** (`#projects`), **Notes** (`#notes`), **Ideas** (`#ideas`), **Workouts** (`#workout`, with its
**Config** page at `#workout/config` and editing a logged workout at `#workout/<id>`), **Ask** (the assistant, on every screen) and **Settings** (`#settings`,
which also has Sign out and the build number).
On a phone, open the service URL and use "Add to Home Screen" to get an app icon.

**Appearance.** Settings → Appearance (on both sites) picks Auto, Light or Dark and one of nine themes: Classic (the
default white-and-outlines look), Motor City, Hockeytown, Honolulu Blue, Singletrack, Treestand, Timber Wolf, Up North
and Golden Hour. Each theme only swaps CSS color variables (`wwwroot/themes.css`; `wwwroot/theme.js` sets
`data-theme` and `data-mode` on `<html>` before the page draws), so a change applies at once with no reload. The
choice is kept on the device (localStorage), so a phone and a laptop can differ.

**On the device and offline.** A service worker (`wwwroot/sw.js`) keeps the app's own files on the phone or
browser, so it opens at once, even while Cloud Run is still starting the server after a quiet spell. Every
answer the app reads (tasks, notes, projects, ideas, settings...) is also kept, and with no connection the last
one is shown, under an "Offline" bar. Changes made offline wait in an outbox on the device (`wwwroot/outbox.js`)
and sync in order when the server answers again: tasks (add, edit, tick done, delete, activity; a task added
offline is tidied up once it syncs), notes and ideas (write, edit, pin, file, delete) and projects (details,
health, notes, activity). Task and project edits send only the fields you changed (last change wins,
field by field). Photos, adding a project, the leadership report, the note tidy-up and Settings need a connection. Each deploy stamps its build into
`sw.js` (Dockerfile), so the device picks up the new build in the background and shows it on the next open.
Signing out deletes what was kept.

## Sign-in

`/notes` and `/tasks` require a signed-in Google account whose verified email is listed in
`ALLOWED_EMAILS` (comma-separated). `/`, `/info`, `/health` and `/config` are open.

- **Web app:** signs in with Google once and posts the Google ID token to `POST /session`, which
  sets a `kb_session` cookie (HttpOnly, Secure, SameSite=Strict). It lasts 30 days and is renewed
  while you use the app, so you stay signed in. `GET /session` checks it; `DELETE /session` signs out.
- **Command line:** send a Google ID token on each request (see below).

The cookie is signed with ASP.NET Core data-protection keys stored in the Firestore collection
`dataProtectionKeys`, so sessions survive restarts and deploys. Deleting that collection signs out
every device.

| Setting | Meaning |
|---------|---------|
| `APP_MODE` | `personal` (default) or `projects`: which site this service is (see [Two sites](#two-sites)). |
| `ALLOWED_EMAILS`   | Google accounts allowed to use the API. Required when Firestore is used; the app refuses to start without it. |
| `GOOGLE_CLIENT_ID` | OAuth client ID the web app signs in with. |
| `PHOTO_BUCKET` | Optional. The Cloud Storage bucket for task photos (see `setup-photos.sh`); without it photos are off. |
| `ANTHROPIC_API_KEY` | Optional. Turns on the task tidy-up, note tidy-up, report writing and Ask; a Secret Manager secret on Cloud Run (see `setup-assistant.sh`). |
| `TV_GUIDE_CHANNELS` | Optional. The TV guide's channels, comma-separated (default `2.1,4.1,7.1,20.1,50.1,62.1`; `all` shows every one). |
| `TV_GUIDE_ZIP` | Optional. The ZIP code whose antenna lineup the TV guide shows (default 48226, Detroit). |

Tokens from `gcloud auth print-identity-token` are accepted too, so command-line access keeps working.
If `ALLOWED_EMAILS` is not set (local Docker, in-memory storage) there is no sign-in.

### One-time setup: OAuth client for the web app

In the Google Cloud console for project `modular-primer-511321-h2`:

1. **Google Auth Platform → Branding / Audience**: create the consent screen, user type **External**,
   leave it in **Testing**, and add your Google account as a **test user**.
2. **Google Auth Platform → Clients → Create client**: type **Web application**, with
   **Authorized JavaScript origins**:
   - `https://knowledgebase-api-831913024648.us-central1.run.app`
   - `https://knowledgebase-projects-831913024648.us-central1.run.app` (the projects site)
   - `http://localhost:8081` (for local testing with sign-in)
3. Copy the client ID (`….apps.googleusercontent.com`); it is not a secret.

## Storage

- **Cloud Run:** data is stored in Firestore (`(default)` database, `us-central1`): collections
  `notes`, `tasks`, `workouts`, and `workoutConfig` (one document, `default`, holding the categories), and
  `assistantPlans` and `assistantBatches` for Ask.
  Task photos are in the private Cloud Storage bucket `modular-primer-511321-h2-task-photos`, as
  `tasks/<task id>/<photo id>.jpg` and `…-thumb.jpg`; deleted photos stay recoverable for 7 days.
  The service runs as `knowledgebase-api@modular-primer-511321-h2.iam.gserviceaccount.com`,
  which only has the `roles/datastore.user` role (plus read access to the `anthropic-api-key` secret, and `roles/storage.objectUser` on the photo bucket only).
- **Local Docker:** if `FIRESTORE_PROJECT_ID` is not set, data is kept in memory and lost on restart.

`GET /info` reports which storage is active and whether sign-in is enabled.

## Run locally with Docker

```bash
docker build -t knowledgebase-api .
docker run --rm -p 8081:8080 knowledgebase-api
```

Then open http://localhost:8081/health

(Host port 8081 is used because 8080 is often taken by other local containers.)

## Deploy to Cloud Run

### Automatically from GitHub

Every push to `main` (including merging a pull request) builds, tests and deploys both services with
GitHub Actions (`.github/workflows/deploy.yml`): the projects site first, then the personal app. The
projects site copies `ALLOWED_EMAILS`, `GOOGLE_CLIENT_ID` and the Anthropic key from the personal
app's service on each deploy, so it needs no setup of its own beyond its origin on the OAuth client
(see [Sign-in](#sign-in)). Pull requests are only built and tested, as a check.
To redeploy by hand, use **Actions → Build and deploy → Run workflow** (works from the GitHub app).

GitHub signs in to Google with Workload Identity Federation, so no keys are stored anywhere.
Only pushes to `main` of this repository are trusted. One-time setup, in
[Cloud Shell](https://shell.cloud.google.com) (needs the OAuth client ID from [Sign-in](#sign-in)):

```bash
git clone https://github.com/timsomero/knowledgebase-api && cd knowledgebase-api
bash setup-github-deploy.sh you@gmail.com 1234-abc.apps.googleusercontent.com
```

This creates the `github-deployer` service account, lets this repository use it, and stores
`ALLOWED_EMAILS` and `GOOGLE_CLIENT_ID` on the Cloud Run service. To change those later, re-run it.

### By hand

Requires Docker and the Google Cloud CLI (`gcloud init` with project `modular-primer-511321-h2`).

First deploy with sign-in (see [Sign-in](#sign-in) for the client ID):

```powershell
.\deploy.ps1 -AllowedEmails you@gmail.com -GoogleClientId 1234-abc.apps.googleusercontent.com
```

The settings are kept on the Cloud Run service, so after that `.\deploy.ps1` is enough.
Pass the parameters again only to change them.

- Service URL: https://knowledgebase-api-831913024648.us-central1.run.app
- Images: Artifact Registry repo `knowledgebase` in `us-central1`
- The service is **public** at the Cloud Run level (`allUsers` has `roles/run.invoker`);
  the app itself requires sign-in for `/notes` and `/tasks`. The script only opens it up
  after a successful deploy, and the app won't start without `ALLOWED_EMAILS`.

## Call the deployed API

```powershell
$t = gcloud.cmd auth print-identity-token
Invoke-RestMethod https://knowledgebase-api-831913024648.us-central1.run.app/health -Headers @{ Authorization = "Bearer $t" }
```

### curl examples (PowerShell)

Use `curl.exe` (plain `curl` is an alias for `Invoke-WebRequest` in Windows PowerShell).
JSON bodies are piped in, because Windows PowerShell mangles quotes in native-command arguments.

```powershell
$URL   = "https://knowledgebase-api-831913024648.us-central1.run.app"
$TOKEN = gcloud auth print-identity-token   # expires after ~1 hour; re-run to refresh
$AUTH  = "Authorization: Bearer $TOKEN"

curl.exe -H $AUTH "$URL/info"                 # service info
curl.exe -H $AUTH "$URL/health"               # health check
curl.exe -H $AUTH "$URL/notes"                # list notes
'{"text":"My first note"}' | curl.exe -X POST -H $AUTH -H "Content-Type: application/json" --data-binary "@-" "$URL/notes"
$ID = "<id from the POST response>"
curl.exe -H $AUTH "$URL/notes/$ID"            # get one note
curl.exe -i -X DELETE -H $AUTH "$URL/notes/$ID"   # delete (204 = deleted)

curl.exe -H $AUTH "$URL/tasks?status=todo"    # list open tasks
'{"title":"Send weekly report","priority":"high","dueDate":"2026-10-20","tags":["work"]}' | curl.exe -X POST -H $AUTH -H "Content-Type: application/json" --data-binary "@-" "$URL/tasks"
$TID = "<id from the POST response>"
'{"status":"done"}' | curl.exe -X PATCH -H $AUTH -H "Content-Type: application/json" --data-binary "@-" "$URL/tasks/$TID"
curl.exe -i -X DELETE -H $AUTH "$URL/tasks/$TID"  # delete (204 = deleted)
```

> **Windows note:** if PowerShell says scripts are disabled, use `gcloud.cmd` instead of `gcloud`,
> or allow local scripts once with `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`
> (also needed to run `deploy.ps1`).
