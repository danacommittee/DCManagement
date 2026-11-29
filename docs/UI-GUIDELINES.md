# DCMS UI guidelines

The rules every screen follows. When you add or change UI, follow these instead of re-deciding them.

## Who uses this, and where

| Role | Where they are | Main job |
|---|---|---|
| Member (volunteer) | On a phone, at the venue, often mid-shift | Check in, see which team and event they're on |
| Admin (team lead) | On a phone, at their station | Mark who showed up for *their* team, message their team |
| Super Admin | On a laptop, planning | Set up events and teams, send messages, pull reports |

Design for the phone first. If a screen is used during service (attendance, check-in, leftovers), it has to work one-handed on a 375px screen.

## Principles

1. **One job per screen.** Each screen opens on the thing that role does most often. Rare or risky actions (CSV import, delete all) go behind a menu, not at the top.
2. **Show today first.** Default to today's date, the event running now, and *my* teams. Don't default to "everything".
3. **Amber means "do this".** The amber accent is only for the single primary action on a screen and for "today" markers. Everything else is neutral stone.
4. **Status has its own colors.** Present = green, absent = red, not marked = neutral. Never use amber for status.
5. **Short pages.** If a page scrolls more than about three phone screens, split it (tabs, one team at a time, or "show more").

## Tokens

Use the CSS variables in `app/globals.css` (via Tailwind `bg-…`/`text-…` theme names) rather than raw `stone-*`/`amber-*` classes in new code.

| Token | Light | Dark | Use |
|---|---|---|---|
| `background` | stone-50 `#fafaf9` | stone-950 `#0c0a09` | page |
| `surface` | white | stone-900 `#1c1917` | panels |
| `border` | stone-200 `#e7e5e4` | stone-700 `#44403c` | dividers, inputs |
| `text` | stone-900 | stone-50 | body |
| `text-muted` | stone-600 `#57534e` | stone-400 `#a8a29e` | secondary text (not stone-500 on dark: too low contrast) |
| `primary` | amber-600 `#d97706` | amber-500 `#f59e0b` | primary button, today marker |
| `present` | green-700 | green-400 | attendance |
| `absent` | red-700 | red-400 | attendance, destructive |

**Type:** Geist only. Sizes 13 / 15 / 17 / 20 / 26 px (`text-[13px]`, `text-[15px]` base, …). Weights 400 and 600. Use `tabular-nums` for counts and times.
**Radius:** 8px for inputs and buttons, 12px for panels, full only for pills and avatars.
**Spacing:** 4px grid. Panels use 16px padding on phones, 24px on desktop.
**Touch targets:** at least 44px tall for anything tapped during service.

## Words

- Use the committee's words: **Team** (never "Sub-team"), **Event**, **Check in**, **Wrap-up**.
- "No event" instead of "ad-hoc".
- Sentence case everywhere. No ALL-CAPS table headers or labels.
- Dates read like people say them: "Sat, Nov 28" (add the year only when it isn't this year). Never show `2026-03-18` to users.
- A button says what happens ("Save attendance", "Send to 12 people"), and the confirmation repeats it ("Attendance saved").
- Errors say what went wrong and what to do next. Empty states say what to do first ("No events this month. Create event").

## Patterns

- **Lists on phones:** below `md`, tables become stacked rows (name on top, details underneath). Phone numbers are `tel:` links.
- **Primary action:** one amber button per screen. On phones, put the save/submit action in a sticky bottom bar with a short status ("12 of 15 marked").
- **Destructive actions:** red text button inside a "More" menu or a "Danger zone" section, with a confirmation that names what will be deleted and how many.
- **Loading:** skeleton rows in the shape of the content, not a lone "Loading…".
- **Forms:** label above field, helper text below, errors in `absent` color under the field.
- **Avoid:** identical stat cards with no time frame, gradient decoration, "→" on every link, meta strings joined by "·", and dumping every option on screen at once.
