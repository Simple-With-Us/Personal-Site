# Fleet Operations, GitHub and Simple With Us in the menu

The site menu now reads Home, About, Work, Apps, Activity, Fleet Operations, then GitHub and Simple With Us after a divider.

- GitHub opens the Simple With Us organization.  The personal GitHub link in the social lists is now named "GitHub Profile".
- Simple With Us left the Social list and the phone menu's social links, because it has its own item.  The footer wordmark is unchanged.
- The full row needs a window at least 1152px wide.  Narrower windows show the menu button.
- The home page's "Recent activity" section links to Fleet Operations next to the full activity log.
- `/activity` and `/fleet-operations` are temporary redirects in `site/vercel.json`.

## Verification

- `npm run typecheck`, `npm run lint` (no errors) and `npm run build`
- `npm run test:unit` (17 passed)
- `npx playwright test` (11 passed, home page baseline regenerated for the new header)
- A local production build lists both redirects as 307 to the right addresses.
