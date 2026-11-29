# DCMS

Next.js (App Router) + TypeScript + Tailwind v4 + Firebase (Firestore via the Admin SDK in API routes). Deployed on Vercel.

- API routes live in `app/api/**/route.ts` and authenticate with `requireMember(req, roles?)` from `lib/auth-server.ts`. Don't hand-roll token checks.
- Dates are `YYYY-MM-DD` strings. Use `lib/dates.ts`: `today()` in the browser, `todayInAppTz()` on the server. Never use `new Date().toISOString().slice(0, 10)`.
- Firestore client rules deny everything; all data access goes through API routes.

## UI work

Follow `docs/UI-GUIDELINES.md` for every UI change (audience, tokens, words, patterns). Design for a 375px phone first. Check the result in the browser at phone and desktop widths before calling it done.
