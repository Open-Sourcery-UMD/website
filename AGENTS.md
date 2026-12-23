# AGENTS.md

## Production warning

There is no staging environment. `npm run dev` and local scripts use the **live** Firestore, GitHub
org, Discord server and email account.

- Never create test documents in `users` or `projects`.
- Only write to live data when that write is the task.
- Delete one-off scripts after running them.

## Comments

**Don't comment unless the code would be misread or broken without it.** Most code needs none.

- One line, two at most. Say why, never what.
- No history, rejected alternatives, file overviews or JSDoc tags.
- If a name or a simpler structure would explain it, do that instead.
- Keep docs, including this file, equally short.

## Commands

```bash
npm run dev
npm run typecheck
npm run lint      # ~32 known warnings; add none
npm run build
npx tsx --env-file=.env.local scripts/sync-discord.ts --dry-run
```

There are no tests or PR checks, so run typecheck, lint and build before every PR.
`scripts/update-project-status.ts` has no dry run and emails people.

## Layout

```
src/app/            Pages; page.tsx wraps PageName.tsx when it's a client component
src/app/api/        One route per domain, dispatching on `action`
src/lib/*Service.ts Client-side
src/lib/*Api.ts     Server-only
src/lib/server/     Server-only
src/data.ts         Shared constants, semester and time-zone helpers
scripts/            Scheduled jobs
```

## Rules

- **Server code:** never import `lib/server/`, `lib/*Api.ts` or `lib/emailService.ts` into a client
  component, except with `import type`.
- **API routes:** add a `case`, not a route. Authenticate with `requireUser`, throw `HttpError` for
  messages users should see, and call through `lib/apiClient.ts`.
- **Permissions:** enforce them on the server, mainly in `lib/server/memberActions.ts`.
- **Firestore:** the browser can't write profiles or projects. Deploy rule changes with
  `firebase deploy --only firestore:rules`, after the site when tightening them.
- **Shared values:** import from `src/data.ts`. The gem formula lives only in `lib/server/gems.ts`.
- **Dates:** use the helpers in `src/data.ts`; semesters and daily caps use Eastern time.
- **Rule changes:** update the wording in `src/app/guides/` and `src/app/gems/GemsPage.tsx`.
- **Discord:** roles, the `⚙️ Development` category and `#project-updates` are found by name.
- **Scheduled jobs:** must be safe to run twice; a failed run is retried the next hour.
- **Secrets:** never commit or print them, or put them in `NEXT_PUBLIC_*`.

## Style

- Match the file you're editing. Server code uses double quotes, components single.
- Use the theme tokens and the classes in `src/styles/globals.css` before writing new CSS.
- Tailwind utilities override component classes, so don't set the same property in both.
- Dialogs use `useBodyScrollLock` and `useEscapeKey`.

## Git

Branch from `main`, one change per PR. Commit subjects are lowercase and imperative, with no `feat:`
or `fix:` prefix.
