# Spec: Closing shows and rehearsals

> **Status:** Phases 1–2 implemented (PR 1.1, PR 2.1), manual validation pending · **Created:** 2026-11-30 · **Owner:** Renán Díaz
> **Origin:** "Marcar un ensayo o un show como completados no es intuitivo:
> me toca ir a Shows o Ensayos, al tab Past o All, y abrir el formulario de
> edición para cambiarlo ahí."
> **Scope:** make "this happened / this didn't happen" a one-tap action where
> the event is, and ask about it on the dashboard once its day has passed.
> Two phases, two PRs.

## 1. Problem (as of `main`, 2026-11-30)

The one-tap actions exist (`markShowCompleted`, `markRehearsalCompleted`),
but they are hidden exactly when they become useful:

| Surface | Shows "Mark completed" when | Effect |
|---------|-----------------------------|--------|
| `ShowList.tsx` card | status open (`canChangeStatus`) | OK, but the card says "Past", not "still open" |
| `ShowDetailView.tsx` header | status open | OK, but texts hard-coded in English |
| `RehearsalList.tsx` card | status `scheduled` **and date not past** | gone the day after |
| `RehearsalDetailView.tsx` header | status `scheduled` **and date not past** | gone the day after |

On the event's day it is too early to mark it (it hasn't happened); from the
next day the rehearsal buttons are gone. A show often ends after midnight,
so by the time it's over its date is already past. Then the event also
leaves the dashboard (`getUpcomingShows` / `getUpcomingRehearsals` filter
`date >= today`): nothing reminds anyone it is still open, and the only way
left is the edit form's status select.

Why it matters: `completed` drives "Played" in the setlist picker
(`songSignals.ts`: a **completed** show linked to a setlist) and the
completed counts in Reports. Today both are almost certainly undercounted.

## 2. Decisions

1. **"Closable" = open status and date ≤ today.** Open is `upcoming`
   (shows) / `scheduled` (rehearsals); today is `getLocalToday()` (floating
   dates, compared as strings, never through `new Date()`). One pure helper,
   `isClosable(status, date, today)` in `src/utils/eventStatus.ts`, used by
   all four surfaces. A future event can still be cancelled (unchanged); it
   can't be marked completed.
2. **Same rule, same buttons, everywhere.** Lists and details of shows and
   rehearsals show Mark completed (and Cancel) under the same condition,
   gated by `canManageEvents` as today (guests see nothing).
3. **An open past event says so.** Its status badge reads **"To confirm"**
   (amber) instead of "Past", in lists and details. "Past" stays for nothing:
   a past event is either completed, cancelled or to confirm.
4. **Completing needs no confirmation; it can be undone.** One tap, as
   today. A completed event's detail offers **Reopen** (back to `upcoming` /
   `scheduled`). Cancelling keeps its `ConfirmModal`, except from the
   dashboard prompt (decision 6). Reopening a cancelled event stays in the
   edit form: it is rare, and un-cancelling is something the band should
   hear about (a follow-up, §6).
5. **"It didn't happen" never notifies.** Cancelling an event dated
   **before today** goes through a new RPC, `cancel_past_event`, that tells
   the push trigger to stay quiet. Without it the Phase 2 push trigger
   sends "cancelled" for yesterday's event (it only skips dates older than
   `current_date - 1`, a one-day slack for time zones), and the band gets
   "Show X was cancelled" the morning after the show. Today's or a future
   event still notifies as now: that is a real cancellation. Completing never
   notified and still doesn't.
6. **One prompt, on the dashboard.** A "To confirm" card lists the selected
   band's open events of the last 30 days, each with **Yes, it happened** /
   **It didn't happen**. No confirmation on either (decision 4: both are
   reversible from the detail or the edit form, and neither notifies).
   Not in `/shows` or `/rehearsals`: after Phase 1 their cards already carry
   the buttons and the "To confirm" badge; a second banner there would
   repeat them.
7. **No automatic completion.** A cron that completes past events would
   mark a setlist as played when the band changed it on stage or the gig
   fell through, and "Played" would lie silently. Revisit only if the
   prompt keeps piling up (§6).

## 3. Acceptance criteria

Phase 1:

- **AC1** A show or rehearsal with an open status dated today or earlier
  shows Mark completed and Cancel on its list card and in its detail
  (owner, admin, member).
- **AC2** An open event dated after today shows Cancel but not Mark
  completed.
- **AC3** An open event dated before today shows a "To confirm" badge
  (amber) instead of "Past", in the list and the detail.
- **AC4** A completed event's detail shows Reopen; tapping it brings back
  the open status and the Mark completed / Cancel buttons. No push is sent.
- **AC5** Cancelling an event dated before today (list, detail or the Phase 2
  prompt) sends no push notification. Cancelling one dated today or later
  still sends `show.cancelled` / `rehearsal.cancelled` as before.
- **AC6** A guest sees none of these buttons (unchanged).
- **AC7** The show detail's status badge, Mark completed and Cancel texts
  are localised (en/es).

Phase 2:

- **AC8** On the dashboard, a member who can manage events sees a "To
  confirm" card when the selected band has open shows or rehearsals dated in
  the last 30 days (before today): date block, name, type, place, and the
  two buttons. Most recent first.
- **AC9** "Yes, it happened" marks it completed; "It didn't happen" cancels
  it (no push, AC5). The row leaves the card at once, with a success toast;
  the card disappears with its last row.
- **AC10** More than 5 open events: the card shows 5 and "Show all (N)",
  which expands it in place (same pattern as `MyUpcomingEvents`; a link
  would need two pages, shows and rehearsals, and neither takes its tab
  from the URL).
- **AC11** No card for a guest, with nothing to confirm, offline, or when
  its load fails (no toast; the dashboard's own load reports network
  errors).
- **AC12** After a show with a linked setlist is confirmed from the card,
  its songs count as Played in the setlist editor's picker.

## 4. Design

| Piece | Where |
|-------|-------|
| `isClosable`, `isToConfirm(status, date, today)` (pure, tested) | `src/utils/eventStatus.ts` |
| Buttons + badge on the four surfaces | `ShowList`, `ShowDetailView`, `RehearsalList`, `RehearsalDetailView` |
| `reopenShow` / `reopenRehearsal` (`updateX(id, { status: open })`) | `showsService`, `rehearsalsService` |
| `markShowCancelled(show)` / `markRehearsalCancelled(rehearsal)` take the row and pick the path by date: before today → `cancel_past_event` RPC, else the plain update | same services |
| `getShowsToConfirm(bandId)` / `getRehearsalsToConfirm(bandId)`: open status, date in `[today − 30, today)`, newest first | same services |
| `EventsToConfirm` card (+ presentational body with a static render test) | `src/components/home/` |
| Wiring above the upcoming events widget | `Home.tsx` |

### Migration (Phase 1): `cancel_past_event`

`supabase/migrations/20261201120000_cancel_past_event.sql`:

- `cancel_past_event(p_kind text, p_id uuid) RETURNS jsonb` (the updated row), **`SECURITY
  INVOKER`** (RLS decides who may update, same as the plain update), granted
  to `authenticated`. `p_kind` ∈ `show`, `rehearsal`, else `22023`.
- Refuses when the event's date is after `current_date` (`22023`,
  `event-not-past`). The client only calls it for dates before *local*
  today, which is never after UTC's `current_date`; the guard stops it from
  being used to cancel a future event silently.
- `set_config('bandmate.suppress_push', 'on', true)` (transaction-local),
  then `UPDATE … SET status = 'cancelled' WHERE id = p_id`. Zero rows →
  `42501`, which the service maps to `PermissionError`.
  The flag is set back to `off` right after the UPDATE, so later statements
  in the same transaction notify as usual.
- The two UPDATE trigger functions (`notify_show_changed`,
  `notify_rehearsal_changed`) are replaced with the same body plus, first
  thing: when `current_setting('bandmate.suppress_push', true) = 'on'`, call
  `clear_pending_change_event(kind, id)` (deletes any pending, undispatched
  row for that entity) and return without enqueueing. Deleting matters: a
  "moved" edit made in the last 2 minutes would otherwise still go out.
  `enqueue_change_event` itself is unchanged.

Checked against a scratch Postgres with stub tables, RLS by role and a stub
`enqueue_change_event`: a past cancel returns the row and enqueues nothing
(show and rehearsal); a future one is `22023`; another band's or a guest's
is `42501` and leaves the row as it was; a pending "moved" row is deleted;
a plain cancel of yesterday's show still enqueues `show.cancelled`; `anon`
can't execute it. Not yet run with `supabase db reset` (no Docker here).

Policies to check (CLAUDE.md DoD 6): the UPDATE policies on `shows` and
`rehearsals` from `20260927120000_align_content_rls_with_roles.sql` (role
only, guests refused) apply to the RPC because it runs as the invoker.

## 5. Phases and PRs

### Phase 1 — Close an event where it is

**Goal:** from the event's day on, completing or cancelling a show or a
rehearsal is one tap on its card or detail, an open past event is visibly
open, and "it didn't happen" doesn't notify the band.
**Closes:** AC1–AC7.
**Validate (manual):** in the dev server, as member: a rehearsal dated
yesterday and still scheduled (card + detail: buttons and "To confirm"),
one dated today, one next week (AC1–AC3); complete then Reopen (AC4); as
guest (AC6); Spanish (AC7). AC5 against a project with push set up
(docs/setup/push-notifications.md): cancel yesterday's event → no
notification on the other member's device; cancel tomorrow's → one.

#### PR 1.1 — Closable rule, buttons, badge, silent past cancel (implemented)

`eventStatus.ts` + tests, the four surfaces, Reopen, the migration and the
service changes (with tests for the date → path choice and the `42501`
mapping), i18n keys. Checked with `supabase db reset`.

### Phase 2 — Ask on the dashboard

**Goal:** an event nobody closed is asked about the next time someone
opens the app, and answered in one tap.
**Closes:** AC8–AC12.
**Validate (manual):** dev server with two open past events (a show with a
setlist, a rehearsal), one cancelled, one older than 30 days: only the two
show (AC8); answer both (AC9); seed 6 (AC10); as guest and offline (AC11);
open the setlist editor's picker after confirming the show (AC12).

#### PR 2.1 — "To confirm" card (implemented)

The two service reads, `EventsToConfirm` and its body, `Home` wiring,
i18n, render test.

As built: `getShowsToConfirm` / `getRehearsalsToConfirm` (window from
`toConfirmWindowStart`, `src/utils/eventStatus.ts`), `EventsToConfirm`
(load, answers, toasts) and the presentational `EventsToConfirmBody` in
`src/components/home/`, rendered by `Home` under the band's heading when
`canManageEvents`. "It didn't happen" passes the whole row to
`markShowCancelled` / `markRehearsalCancelled`, so it takes the silent
`cancel_past_event` path (every row is dated before today). A failed answer
keeps the row and toasts; a failed load renders nothing.

## 6. Out of scope / follow-ups

- **Across bands.** The card covers the selected band only. With two or
  more bands, `MyUpcomingEvents` could carry the same prompt (same
  `useOpenInBand` rule); wait to see whether people miss it.
- **From performance mode.** "Mark the show completed?" when the setlist
  ends or the show clock stops. Not on stage; maybe on exit.
- **Un-cancel notification.** Reopening a cancelled future event sends
  nothing today (edit form). If bands rely on push, a `*.restored` event.
- **Auto-complete** after N days if the card keeps piling up (decision 7).

## 7. Resolved questions

1. **Window of 30 days** for the card (2026-11-30, owner: yes).
2. **Today's show** is closable on its card from the morning (AC1) and only
   asked about on the dashboard from the next day (AC8); the app stores no
   end time (2026-11-30, owner: accepted).
