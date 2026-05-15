# Sharing calendars for Calendar Sync

Calendar Sync runs as **one Google account** (usually your **work** account). That account can only read calendars it owns or that another account has **explicitly shared** with it.

If your personal events live on a different login than your work calendar, the work account **cannot** see them until you share each personal calendar to your work email. Without sharing, `smokeListSourceCalendar` and `syncAll` will fail or return empty results for those sources.

## How the accounts connect

![Personal calendar shared to work account; Apps Script on work account mirrors busy blocks](images/sharing-overview.png)

| Role | Account | What it does |
|------|---------|----------------|
| **Source** | Personal (e.g. `you@gmail.com`) | Holds real appointments. You **share** this calendar **to** your work email. |
| **Runner** | Work (e.g. `you@company.com`) | Hosts the Apps Script project and OAuth. Must have **read** access to each source. |
| **Target** | Work (same as runner) | Receives mirrored “busy” events (`CALSYNC_TARGET_CALENDAR_ID`, often `primary`). |

The script never logs into your personal account. It uses the work account’s authorization plus calendar shares you grant on the personal side.

## Before you share

1. **Decide which account runs the script** — Create the Apps Script project while signed in as your **work** user (the account that should own mirrored events on the work calendar).
2. **List every personal calendar** you want mirrored (main Gmail calendar, family calendar, holidays, etc.). Each needs its own share and its own `{ "id", "title" }` entry in `CALSYNC_SOURCES_JSON`.
3. **Accept the share on the work side** — Sharing sends an invitation; the work account must accept (email or notification) before API access works reliably.

## Share a personal calendar with your work account

Do these steps while logged into **Google Calendar as your personal account**.

### 1. Open sharing settings

**Current UI (sidebar):**

1. Go to [Google Calendar](https://calendar.google.com).
2. In the left **My calendars** list, hover the calendar you want to share.
3. Click the **⋮** (three dots) → **Settings and sharing**.

**Alternative (Settings page):**

1. Click the **gear** → **Settings**.
2. Under **Settings for my calendars**, click the calendar name.
3. Scroll to **Share with specific people or groups**.

### 2. Add your work email

1. Under **Share with specific people or groups**, click **+ Add people and groups** (or **Add people**).
2. Enter your **work email address** (the same account that will run Apps Script).
3. Set permissions (see table below).
4. Click **Send** (or **Save**).

![Example share panel: work email with See all event details, and calendar ID for Script Properties](images/share-permissions-panel.png)

### 3. Choose the right permission

| Permission in Google Calendar UI | Enough for Calendar Sync? | Notes |
|----------------------------------|---------------------------|--------|
| **See only free/busy (hide details)** | **No** (not recommended) | Script needs event times and fields like `transparency`; free/busy-only access is insufficient for full mirroring. |
| **See all event details** | **Yes** (recommended) | Required if `CALSYNC_MIRROR_DESCRIPTION` is `full` (default) or `summary`. |
| **Make changes to events** | Yes, but unnecessary | Works, but grants more than you need; prefer read-only share. |
| **Make changes and manage sharing** | Yes, but unnecessary | Avoid unless you have another reason. |

**Privacy:** “See all event details” lets the **work account** read titles and descriptions on the **source** calendar via the API. Mirrored events on the **work** calendar still only show what you configure (`title` in `CALSYNC_SOURCES_JSON` and `CALSYNC_MIRROR_DESCRIPTION`). Coworkers only see what’s on the **target** calendar’s sharing settings—not your personal calendar directly.

### 4. Confirm the calendar appears on the work account

1. Sign in to Calendar as your **work** user.
2. Under **Other calendars**, you should see the shared calendar (you can hide it from the view but it must remain shared).
3. If prompted, **accept** the sharing invitation.

### 5. Copy the calendar ID

Still on the personal account (or on work, with the shared calendar selected):

1. **Settings** → select the **personal** calendar under **Settings for my calendars** (or use **Settings and sharing** from the sidebar).
2. Scroll to **Integrate calendar** (older UI: **Calendar details** → **Calendar address**).
3. Copy **Calendar ID**:
   - Primary calendar of a Gmail account → usually `your.name@gmail.com`
   - Secondary calendar → often ends with `@group.calendar.google.com`

Use that value as `"id"` in `CALSYNC_SOURCES_JSON`. See the main [README](../README.md#find-calendar-ids).

**Example** (after sharing `personal@gmail.com` to `you@company.com`):

```json
[
  { "id": "personal@gmail.com", "title": "Busy (Personal)" }
]
```

## Multiple personal calendars

Repeat the share steps for **each** source calendar (family, side project, etc.). One share per calendar; one object per calendar in `CALSYNC_SOURCES_JSON`:

```json
[
  { "id": "you@gmail.com", "title": "Busy (Personal)" },
  { "id": "family@group.calendar.google.com", "title": "Busy (Family)" }
]
```

Each `title` becomes the **summary** of mirrored blocks on the work calendar so you can tell which source a block came from.

## Single Google account (personal + work calendars on one login)

If both calendars are under **one** Google account, you usually **do not** need to share between accounts. You still need:

- Correct **calendar IDs** in `CALSYNC_SOURCES_JSON` for each personal calendar.
- Apps Script running as that same user.
- **Write** access to the target calendar (typically your default/work calendar in that account).

Subscribed or “added” calendars you do not own may still require the owner to share them with you.

## What you do **not** need to share

| Item | Share to work? |
|------|----------------|
| Personal calendar → work email | **Yes** (read access) |
| Work calendar → personal email | **No** (for this project) |
| Work calendar → coworkers | Only if you want them to see busy blocks; separate from personal sharing |

## Verify sharing before running sync

On the **work** account:

1. Set `CALSYNC_SMOKE_SOURCE_CALENDAR_ID` to the personal calendar ID.
2. Run `smokeListSourceCalendar` in Apps Script.
3. Check the execution log for `eventCount=` (zero is OK for an empty window; errors are not).

If you see permission errors or empty lists when events definitely exist in range, re-check sharing and that the ID matches the shared calendar.

## Troubleshooting

| Symptom | Likely cause | What to do |
|---------|----------------|------------|
| `403` / “Forbidden” / “Not Found” on source | Calendar not shared, wrong ID, or share not accepted | Re-share with **See all event details** to the work email; accept invite; verify ID |
| `eventCount=0` but personal calendar has events | Wrong calendar ID, horizon too short, or filters | Confirm ID; increase `CALSYNC_HORIZON_DAYS`; check weekend/all-day filters |
| Mirrors never created | `CALSYNC_SOURCES_JSON` empty/invalid | Fix JSON in Script Properties |
| Mirrors on wrong calendar | Target misconfigured | Set `CALSYNC_TARGET_CALENDAR_ID` to the work calendar ID |
| Coworkers see personal titles | Target calendar visibility / mirror description | Use generic `title` in sources; set `CALSYNC_MIRROR_DESCRIPTION` to `none` or `summary`; set mirror visibility in Google Calendar if needed |

Sharing is configured in the Google Calendar UI; it is **not** stored in this repository. If you rotate work emails or leave an organization, update shares and Script Properties.

## Further reading

- [Will Roman — Auto block time on work calendar for personal events](https://medium.com/@willroman/auto-block-time-on-your-work-google-calendar-for-your-personal-events-2a752ae91dab) — original share + Apps Script + trigger walkthrough (2017 UI; steps still apply with sidebar “Settings and sharing”).
- [Google Calendar API — Sharing concepts](https://developers.google.com/calendar/api/concepts/sharing) — ACL roles (`reader`, `writer`, etc.) behind the UI labels.
- [Calendar Sync README](../README.md) — deploy script, Script Properties, triggers, and sync behavior.
