# Calendar Sync

Google Apps Script project that mirrors personal Google Calendar(s) into a work calendar as private “busy” blocks. Personal commitments block time on the work calendar without exposing titles, descriptions, or attendees from the source calendars.

## How it works

- **`syncAll`** — Entry point for scheduled runs. Reads source calendars from Script Properties, mirrors each into the configured **target** (work) calendar, and logs a single `[CALSYNC_SUMMARY]` line per run.
- **`sync(calendarId, title, cfg)`** — Syncs one source calendar (used internally by `syncAll`; you can run it manually for debugging).
- **`smokeListSourceCalendar`** — Read-only check that the Advanced Calendar API and OAuth are wired correctly.

Mirrors use private extended properties (`CalSyncKey`, `CalSyncSource`) so updates stay idempotent across runs.

## Prerequisites

- Google account with **read** access to each source calendar and **write** access to the target (work) calendar.
- If personal and work calendars use **different logins**, each personal calendar must be [shared to your work account](docs/CALENDAR-SHARING.md) before sync can read it.
- Apps Script access to create or edit the project (web editor or [`clasp`](https://github.com/google/clasp)).
- Source and target **calendar IDs** (see [Find calendar IDs](#find-calendar-ids) below).

## Setup

### 1. Deploy the script

**With clasp (recommended for this repo)**

1. Install clasp and log in: [clasp setup](https://github.com/google/clasp#setup).
2. Create or open an Apps Script project bound to the Google account that owns the work calendar.
3. Point `.clasp.json` at that project’s `scriptId` (a wrong ID pushes code into the wrong project).
4. From the repo root:

   ```bash
   clasp push
   ```

**Without clasp**

Copy `*.js` and `appsscript.json` into the Apps Script editor (File → New → Project, then paste files).

### 2. Enable the Advanced Calendar API

The Advanced service must be enabled in **both** `appsscript.json` (already in this repo) **and** the Apps Script UI.

1. Open the project in the [Apps Script editor](https://script.google.com).
2. In the left sidebar, open **Services** (or **+** → **Advanced Google services**).
3. Click **Add a service** → **Google Calendar API** → **Add**.
4. Save the project.

Confirm `appsscript.json` contains:

```json
"enabledAdvancedServices": [
  { "userSymbol": "Calendar", "version": "v3", "serviceId": "calendar" }
]
```

If the manifest and editor disagree, the **editor** setting is what binds the `Calendar` symbol at runtime — both must match.

### 3. Authorize OAuth

The project requests:

- `https://www.googleapis.com/auth/calendar`

That scope covers read and write on calendars the signed-in user can access. After any scope or manifest change, run a function once from the editor and complete the consent screen.

### 4. Share personal calendars (separate accounts only)

If sources live on a **personal** Google account and the script runs on **work**, complete **[Sharing calendars](docs/CALENDAR-SHARING.md)** before continuing. Skip this step when all calendars are under one account.

### 5. Configure Script Properties

Open **Project settings** → **Script properties** and set the keys below. There is **no** source list in code — `syncAll` only reads properties (and defaults from `getMergedConfig_()`).

| Key | Meaning | Default when unset | Example |
|-----|---------|-------------------|---------|
| `CALSYNC_SOURCES_JSON` | JSON array of sources `{ "id", "title" }` (required for sync) | *none* — no writes until set | See example below |
| `CALSYNC_TARGET_CALENDAR_ID` | Work calendar that receives mirrors | `primary` | `work@group.calendar.google.com` |
| `CALSYNC_HORIZON_DAYS` | Rolling forward window (days, clamped 1–366) | `7` | `14` |
| `CALSYNC_SMOKE_SOURCE_CALENDAR_ID` | Calendar for `smokeListSourceCalendar` | Falls back to `SMOKE_SOURCE_CALENDAR_ID` in `Config.js` | `primary` |
| `CALSYNC_INCLUDE_ALL_DAY` | Mirror all-day source events | `false` | `true` |
| `CALSYNC_INCLUDE_WEEKENDS` | Mirror Saturday/Sunday events | `false` | `true` |
| `CALSYNC_BUSY_ONLY` | Skip source events with `transparency: transparent` | `false` | `true` |
| `CALSYNC_MIRROR_DESCRIPTION` | Mirror body: `none`, `summary`, or `full` | `full` | `none` |
| `CALSYNC_DELETE_UNMATCHED_LEGACY` | Delete target events that match source **title** but lack `CalSyncKey` | `false` | `true` |
| `CALSYNC_MIN_RUN_INTERVAL_MINUTES` | Minimum minutes between **successful** `syncAll` runs **per source** | `0` (off) | `30` |
| `CALSYNC_VERBOSE` | Extra `[CALSYNC_VERBOSE]` API context in logs (no titles/descriptions) | `false` | `true` |

**Example `CALSYNC_SOURCES_JSON`** (use IDs your account can read):

```json
[
  { "id": "personal@gmail.com", "title": "Busy (Personal)" },
  { "id": "family@group.calendar.google.com", "title": "Busy (Family)" }
]
```

**Booleans:** only the string `true` (case-insensitive, trimmed) enables a flag; anything else or unset → `false`.

**Programmatic setup (optional):**

```javascript
PropertiesService.getScriptProperties().setProperty(
  'CALSYNC_SOURCES_JSON',
  JSON.stringify([{ id: '…', title: 'Busy (Personal)' }])
);
```

Set `appsscript.json` → `timeZone` to your locale if weekend filtering should match your work week (weekend detection uses the script timezone).

### 6. Smoke test

1. Set `CALSYNC_SMOKE_SOURCE_CALENDAR_ID` (or `SMOKE_SOURCE_CALENDAR_ID` in `Config.js` for local-only testing — do not commit real IDs).
2. `clasp push` if you changed files locally.
3. In the editor, choose **`smokeListSourceCalendar`** → **Run** → authorize if prompted.
4. Open **Executions** / logs. Expect a line containing `smokeListSourceCalendar` and `eventCount=` (may be `0`).

`ReferenceError: Calendar is not defined` means the Advanced Calendar service is not enabled in the editor (step 2).

### 7. Run sync manually (first time)

1. Ensure `CALSYNC_SOURCES_JSON` and `CALSYNC_TARGET_CALENDAR_ID` are set.
2. Run **`syncAll`** once from the editor.
3. Confirm `[CALSYNC_SUMMARY]` in the log and check the target calendar for mirrored blocks.

Use calendars you are comfortable testing with; the first successful sync creates and updates real events on the target.

### 8. Schedule automatic sync (triggers)

To keep mirrors up to date without running the editor by hand, add a **time-driven trigger** for `syncAll`.

1. In the Apps Script editor, click **Triggers** (alarm clock icon in the left sidebar).  
   If you do not see it: open the project overview (house icon) → **Triggers** in the left menu.
2. Click **Add trigger** (bottom right).
3. Configure:
   - **Choose which function to run:** `syncAll`
   - **Choose which deployment should run:** `Head`
   - **Select event source:** `Time-driven`
   - **Select type of time based trigger:** e.g. **Minutes timer** → **Every 15 minutes**, or **Hour timer** → **Every hour**
   - **Failure notification settings:** optional email when a run fails (recommended while tuning)
4. Click **Save**. You may need to authorize again when adding the first trigger.

**Tips**

- Match trigger frequency with `CALSYNC_MIN_RUN_INTERVAL_MINUTES` if you use throttling (e.g. trigger every 15 minutes with interval `15` or lower).
- [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas) limit how often triggers can run; very aggressive schedules may hit execution time or trigger limits.
- To change or remove a trigger: **Triggers** → ⋮ on the row → Edit or Delete.
- Triggers run as the user who created them; use the account that has access to all source and target calendars.

There is no trigger configuration in the repo — triggers live only in the Apps Script project (UI or [Triggers API](https://developers.google.com/apps-script/api/reference/rest/v1/projects.triggers)).

## Find calendar IDs

In [Google Calendar](https://calendar.google.com):

1. **Settings** → select the calendar → **Integrate calendar**.
2. Copy **Calendar ID** (often an email address or `...@group.calendar.google.com`).

Use `primary` for the default calendar of the signed-in account.

## Sync behavior

### What appears on the work calendar

- Event **summary** on the target is the configured source **`title`** (e.g. `Busy (Personal)`).
- **Description** on the mirror follows `CALSYNC_MIRROR_DESCRIPTION` (`full` copies source summary + description; `summary` or `none` reduce detail).
- **Private** extended properties store the source event id and source calendar id for matching.

### Rolling window and recurring events

- Listing uses `singleEvents: true`: recurring series expand to instances inside the horizon (`CALSYNC_HORIZON_DAYS`, default 7 days).
- Edits to a series add, remove, or move instances; the next run reflects what the API returns in that window.

### Filters

Filters apply to **creates** and to **existing mirrors**: if a source instance no longer passes a filter, its mirror is **removed** (not left stale).

| Setting | Effect |
|---------|--------|
| `CALSYNC_HORIZON_DAYS` | Only instances starting within this many days ahead are considered. |
| `CALSYNC_INCLUDE_ALL_DAY` | When `false` (default), all-day sources are not mirrored; existing all-day mirrors are removed. |
| `CALSYNC_INCLUDE_WEEKENDS` | When `false` (default), Saturday/Sunday instances are skipped (uses script `timeZone` for timed and all-day `start.date`). |
| `CALSYNC_BUSY_ONLY` | When `true`, skips sources with `transparency === 'transparent'`. If `transparency` is **omitted**, the event is still mirrored (treated as busy). |

Cancelled source instances in the window do not get new mirrors; existing mirrors for removed/cancelled instances are deleted.

### Legacy title-only blocks

Target events with the same **summary** as a source `title` but **without** `CalSyncKey` are only deleted when `CALSYNC_DELETE_UNMATCHED_LEGACY=true`. Default `false` avoids removing manually created “busy” blocks on the work calendar.

## Reliability and logs

### Throttle (`CALSYNC_MIN_RUN_INTERVAL_MINUTES`)

- Applies to **`syncAll` only** — `sync(...)` and `smokeListSourceCalendar` are not gated.
- Per-source last-success time is stored under `CALSYNC_LAST_OK__` + web-safe base64(calendar id).
- When throttled, logs contain `skip:throttle` and `calendarId=`; no Calendar API calls for that source on that pass.

### Fingerprint skip-unchanged

- After listing source events in the window, the script stores a fingerprint (`maxUpdatedMs`, `nonCancelledCount`).
- If unchanged vs the previous successful run: `skip:unchanged` and no insert/patch/delete for that source.
- **Caveat:** if the target drifts while the source fingerprint stays the same, clear the matching `CALSYNC_FP__*` property or touch a source event to force a full reconcile.

### Partial reconcile

- Writes are sequential with **no** transaction. A mid-run error may leave partial updates; the fingerprint updates only after `sync()` completes successfully. The next successful run reconciles from API state.

### Retries

- Calendar calls retry up to **3** times with exponential backoff (base 1s, ×4, cap 8s, ±20% jitter).
- Retries on rate limits, many 5xx cases, and **404** on **list** only. Auth errors, quota exceeded, duplicates, and most write 404s are not retried.

### Log lines

| Token | Meaning |
|-------|---------|
| `[CALSYNC_SUMMARY]` | One line per `syncAll` with aggregate `ok`, `err`, `skip:throttle`, `skip:unchanged` |
| `[CALSYNC_DETAIL]` | Optional per-source breakdown |
| `[CALSYNC_VERBOSE]` | Only if `CALSYNC_VERBOSE=true`; API context only (no event titles or descriptions) |

## clasp notes

- Confirm `.clasp.json` `scriptId` before every `clasp push`.
- After `appsscript.json` changes, `clasp push` and re-check Advanced services in the editor.
- `clasp pull` helps if someone edited the project in the web UI.

## Limitations

- No built-in alerting (email, Chat, etc.) on repeated per-source failures — monitor **Executions** or trigger failure notifications.
- No push/webhook sync; updates depend on your time-driven trigger (or manual runs).

After code or property changes: re-authorize if scopes changed, `clasp push` when using clasp, then run `smokeListSourceCalendar` or `syncAll` and review execution logs.
