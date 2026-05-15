# Calendar Sync

Google Apps Script project that mirrors personal Google Calendar(s) into a work calendar as private "busy" blocks, so personal commitments occupy time on the work calendar without sharing details.

This README covers enabling the **Advanced Calendar API** and how **sync** / **syncAll** mirror source calendars into the primary (work) calendar using that API.

## Prerequisites

- A Google account with read access to the source calendar you want to use for the smoke test.
- Apps Script editor access to the project (so you can enable Advanced services and re-authorize after scope changes).
- [`clasp`](https://github.com/google/clasp) (optional but recommended). You can also paste files directly into the Apps Script editor.

## Enable Advanced Calendar API

The Advanced Calendar service must be enabled in **both** the manifest (already committed in `appsscript.json`) **and** the Apps Script project UI.

1. Open the Apps Script project for this script (Apps Script editor → your project).
2. In the left sidebar, click **Services** (or **Services → Advanced Google services** in older UIs).
3. Click **Add a service**, find **Google Calendar API**, and click **Add**.
4. Save the project.
5. Verify that `appsscript.json` in this repo contains the matching entry (already present):

   ```json
   "enabledAdvancedServices": [
     { "userSymbol": "Calendar", "version": "v3", "serviceId": "calendar" }
   ]
   ```

If the manifest and editor disagree, the editor view is what authorizes Apps Script to bind the `Calendar` symbol at runtime — both must match.

## OAuth scopes

This project requests the following scope in `appsscript.json`:

- `https://www.googleapis.com/auth/calendar`

This single scope covers both **read** and **future write** flows on user calendars. Note: **the first run after any scope change requires re-authorization** in the Apps Script editor — you will see an OAuth consent dialog before the function runs.

## Hybrid configuration

`syncAll` reads **only** from Script Properties (plus code defaults). There is **no** embedded source list in code: set `CALSYNC_SOURCES_JSON` to a JSON array of `{ "id", "title" }` objects. If the property is missing, empty `[]`, invalid JSON, or non-array, `syncAll` logs `no sources configured` and performs **no** Calendar API writes.

| Key | Meaning | Default when unset | Example |
|-----|---------|-------------------|---------|
| `CALSYNC_SOURCES_JSON` | JSON array of sources `{ "id", "title" }` (required for sync work) | *none* — must be set for writes | See JSON below |
| `CALSYNC_SMOKE_SOURCE_CALENDAR_ID` | Calendar ID for `smokeListSourceCalendar` | Falls back to `SMOKE_SOURCE_CALENDAR_ID` in `Config.js` | `primary` |
| `CALSYNC_DELETE_UNMATCHED_LEGACY` | When `true`, remove target events that match a source **title** but lack `CalSyncKey` and were not adopted this run | `false` (no automatic title-only cleanup) | `true` |
| `CALSYNC_TARGET_CALENDAR_ID` | Work calendar that receives mirrored blocks | `primary` | `your-work-calendar@group.calendar.google.com` |
| `CALSYNC_HORIZON_DAYS` | Rolling forward window in days (1–366, clamped) | `7` | `14` |
| `CALSYNC_INCLUDE_ALL_DAY` | When `true`, allow **create** for all-day source events | `false` (skip all-day on create) | `true` |
| `CALSYNC_INCLUDE_WEEKENDS` | When `true`, allow **create** on Sat/Sun | `false` (weekday creates only) | `true` |
| `CALSYNC_BUSY_ONLY` | When `true`, skip **create** for `transparency === 'transparent'` | `false` | `true` |
| `CALSYNC_MIRROR_DESCRIPTION` | What to copy into the mirrored event **description**: `none` (empty), `summary` (source title only), or `full` (source summary + description) | `full` | `none` |
| `CALSYNC_MIN_RUN_INTERVAL_MINUTES` | Minimum minutes between **successful** `syncAll` passes **per source**; `sync(...)` and smoke are **not** throttled | `0` or unset = off | `30` |
| `CALSYNC_VERBOSE` | When `true`, emits `[CALSYNC_VERBOSE]` lines for API-oriented context (lists, retries, sync boundaries) — not event titles or descriptions | `false` | `true` |

**Example `CALSYNC_SOURCES_JSON`** (placeholder IDs — use calendars your account can read):

```json
[
  { "id": "source-a@group.calendar.google.com", "title": "Busy (Personal A)" },
  { "id": "source-b@group.calendar.google.com", "title": "Busy (Personal B)" }
]
```

**Boolean properties:** only the string `true` (case-insensitive, after trim) enables the flag; any other value or unset → `false`. Applies to `CALSYNC_VERBOSE` and the other boolean keys in this table.

**Setting properties**

- Apps Script editor → **Project Settings** → **Script properties** → add each key/value, **Save**.
- Or programmatically: `PropertiesService.getScriptProperties().setProperty('CALSYNC_SOURCES_JSON', '...')`.

## Smoke test

The smoke test proves the Advanced Calendar API is wired correctly using a read-only list call. Sync (`sync` / `syncAll`) uses the same Advanced service for writes on the **target** calendar (`primary` by default, or `CALSYNC_TARGET_CALENDAR_ID`); test sync on calendars you trust.

1. In **Script properties**, set `CALSYNC_SMOKE_SOURCE_CALENDAR_ID` to a calendar you can read (for example `primary` or `your-calendar-id@group.calendar.google.com`). If that property is unset, open `Config.js` and set `SMOKE_SOURCE_CALENDAR_ID` instead.

   Use a value relevant to your account; do **not** commit a real personal ID into version control.

2. Deploy / push the change (if you edited `Config.js` or properties from the repo):

   ```bash
   clasp push
   ```

   (Or paste the change directly in the editor.)

3. In the Apps Script editor, select the function `smokeListSourceCalendar` from the function picker and click **Run**. Authorize the project when prompted (this is expected the first time after enabling scopes).

4. Open the editor **Execution log** (View → Logs / Executions). Look for a single line that contains both substrings:

   - `smokeListSourceCalendar`
   - `eventCount=` (followed by the number of events, which may be `0` for an empty window)

   Example expected log line:

   ```
   smokeListSourceCalendar: eventCount=3 calendarId=primary timeMin=... timeMax=...
   ```

   A `ReferenceError: Calendar is not defined` indicates the Advanced service is not enabled in the editor for this project (see the section above). Re-authorization prompts are normal after scope or manifest changes.

## Sync behavior

Mirrored blocks on the **target** calendar (default **`primary`**, override with **`CALSYNC_TARGET_CALENDAR_ID`**) use the configured source **`title`** as the event **summary** (e.g. `Busy (Personal A)`). By default **`CALSYNC_MIRROR_DESCRIPTION`** is **`full`**, so the mirror **description** includes the source event summary and description (joined when both are present). Set **`none`** or **`summary`** if you want minimal detail on the work calendar.

Each mirror stores **`CalSyncKey`** (the source event’s API `id`) and **`CalSyncSource`** (the source calendar id) as **private** extended properties, so each source instance maps to at most one work block and updates stay idempotent across runs. The executing account must have **write** access to the target calendar ID you configure.

**`smokeListSourceCalendar`** uses the same rolling window as sync (`CALSYNC_HORIZON_DAYS`, default 7 days).

Listing uses **`singleEvents: true`**: recurring series are expanded into concrete instances. Edits to a series can add, remove, or move instances; the next sync run reflects what the API returns in the rolling window.

### Filters

Filters apply to **creates** and to **existing mirrors**: when a source instance no longer passes a filter, its mirror is **removed** instead of patched. Mirrors keyed by `CalSyncKey` are still removed when the source instance leaves the window or is cancelled.

- **FIL-01 (horizon):** `CALSYNC_HORIZON_DAYS=1` limits the rolling window to about one day ahead; `14` widens it. Default `7` matches the former hard-coded window.
- **FIL-02 (all-day):** `CALSYNC_INCLUDE_ALL_DAY=true` allows mirroring all-day personal events; default `false` skips all-day events (no create; existing mirrors removed).
- **FIL-03 (weekends):** `CALSYNC_INCLUDE_WEEKENDS=true` allows Sat/Sun events. Weekend detection uses the script timezone (`appsscript.json` `timeZone`) for both timed and all-day `start.date` values. Default `false` keeps weekday-only mirrors.
- **FIL-04 (busy-only):** `CALSYNC_BUSY_ONLY=true` skips events when the source has `transparency === 'transparent'` (free). If `transparency` is **omitted** on the source event, the script **still allows** mirroring (treated as busy for this filter). Google’s API defaults omitted transparency to opaque/busy; this avoids dropping events that omit the field.

**Legacy title-only blocks:** Unmatched target events with the same **summary** as a source `title` but no `CalSyncKey` are only deleted when `CALSYNC_DELETE_UNMATCHED_LEGACY=true`. Default `false` avoids removing manually created busy blocks on the work calendar.

## Reliability & observability

### Throttle (`CALSYNC_MIN_RUN_INTERVAL_MINUTES`)

- Applies to **`syncAll` only** — standalone `sync(...)` and `smokeListSourceCalendar` are not gated.
- Per-source last-success time is stored under **`CALSYNC_LAST_OK__` + web-safe base64(calendar id)**. Non-numeric or negative interval values are treated as **off** (same as `0`); negative inputs are clamped and logged.
- When throttled, the execution log contains **`skip:throttle`** and **`calendarId=`** for that source, and **no** `Calendar.Events.*` calls run for that source on that pass.

### Fingerprint skip-unchanged

- After listing source and target in the rolling window, the script computes a small JSON fingerprint: **`maxUpdatedMs`** (max `updated` timestamp on source instances) and **`nonCancelledCount`** (instances where `status !== 'cancelled'`).
- **Cold start** (no stored fingerprint): full reconcile; fingerprint is written **only after** a successful reconcile for that source.
- When stored fingerprint equals the computed value: log contains **`skip:unchanged`**; **no** insert/patch/delete runs for that source on that pass. **Accepted risk:** the target calendar could drift while the source fingerprint stays the same (same counts/timestamps, different payloads) — run a no-op-touch on the source or clear the `CALSYNC_FP__*` property if you need a forced rewrite.

### Partial reconcile (no transaction)

- Inserts, patches, and deletes run sequentially. There is **no** Calendar API transaction: if a call throws mid-run, earlier writes for that source may already be applied and the fingerprint is **not** updated until the full `sync()` completes successfully.
- The next successful run reconciles again from API state. **Accepted risk:** brief inconsistency on the target calendar until the next successful pass.

### Retries

- Each wrapped Calendar call uses up to **`MAX_ATTEMPTS = 3`** with exponential backoff: base **1000 ms**, multiplier **4**, cap **8000 ms**, **±20% jitter** on the delay.
- **Retryable** (non-exhaustive): HTTP **429**; **403** with `rateLimitExceeded` / `userRateLimitExceeded` (including the same signals in the error **message** when `reason` is missing, but not **quotaExceeded** / Calendar **usage limits** text); **500** with `backendError` or **500** with no `reason` (empty); **502/503/504**; **404** on **`events.list`** only; messages containing **Service invoked too many times: Calendar**.
- **Not retryable** (examples): **400**, **401**, **403** `quotaExceeded`, **403** `forbiddenForNonOrganizer`, **409** `duplicate`, **412** `conditionNotMet`. **404** on writes is not treated as retryable here.

### Logging

- End of each `syncAll` run that processed configured sources emits exactly one line containing **`[CALSYNC_SUMMARY]`** with aggregate counters and status counts using tokens **`ok`**, **`err`**, **`skip:throttle`**, **`skip:unchanged`**.
- Optional per-source breakdown lines use **`[CALSYNC_DETAIL]`**.
- **`[CALSYNC_VERBOSE]`** lines appear only when `CALSYNC_VERBOSE=true`; they are limited to API context (calendar ids, time windows, op names, counts) — not event titles, descriptions, or attendees. **`smokeListSourceCalendar`** does not emit verbose lines.

## clasp

If you use `clasp`:

- Verify `.clasp.json` points at the **correct** Apps Script project (`scriptId`). A wrong `scriptId` will silently push these files into someone else's project.
- After any manifest change, run `clasp push` from the repo root and confirm no push errors (e.g. invalid JSON).
- `clasp pull` is useful for reconciling drift if the project was edited in the web UI.

## What is not covered yet

- **Alerting / notifications** on repeated per-source failures (e.g. email, Chat) remain out of scope.

After changing code or Script Properties, **re-authorize** if scopes change, then **`clasp push`** (when using clasp) and run `sync` / `syncAll` from the Apps Script editor on calendars you are comfortable testing with.
