# vendor/razzia

Vendored build of the upstream server. Nothing here is written by hand except this note.

- Upstream: <https://github.com/Ralex91/Razzia>, tag `v4.1.1`, MIT (see `LICENSE`).
- `server.mjs`: `packages/socket` (Hono app + Socket.IO + game engine) bundled
  into one ES module, with `socket.io`, `hono`, `zod`, `file-type`, `nanoid`,
  `uuid`, `dayjs` and `http-status-codes` inside it. It opens no port; `server.ts`
  creates the only HTTP server and calls `createSocketServer(server)`.

## Rebuilding it

```powershell
git clone --depth 1 --branch v4.1.1 https://github.com/Ralex91/Razzia.git vendor/razzia-src
cd vendor/razzia-src
corepack pnpm install
Copy-Item ..\..\tools\dopame-entry.ts packages\socket\src\dopame.ts
bun build packages\socket\src\dopame.ts --target node --format esm --outfile ..\razzia\server.mjs
```

`tools/dopame-entry.ts` is the entry: `app.ts` and the services the host server
needs, and nothing that calls `listen()`.

## Frontend patches (before `pnpm --filter @razzia/web build`)

The built pages in `public/` come from `packages/web`, with six small edits, all
about running in a Dopame window rather than a browser tab:

| File | Change |
| --- | --- |
| `src/lib/session.ts` | session token in `sessionStorage` instead of `localStorage`, so every window is its own player |
| `src/features/game/components/join/Username.tsx` | `game_id` / `game_pin` in `sessionStorage` |
| `src/features/game/components/join/Reconnect.tsx` | reads and clears them from `sessionStorage` |
| `src/pages/party/$gameId.tsx` | clears them from `sessionStorage` on reset |
| `src/pages/(auth)/layout.tsx` | a "Host a game" link to `/manager`: Dopame windows have no address bar |
| `src/locales/en/manager.json` | the label for that link (`manager:host`) |

Nothing else in the front end was touched: it already connects with `io("/", { path: "/ws" })`
and calls `/api/...` relative to the page, which is exactly what the merged server serves.
