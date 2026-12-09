# TaskFlow frontend

Next.js (App Router) client for the TaskFlow API. Talks to the FastAPI backend
over REST + WebSockets; see the repo-root [`README.md`](../README.md),
[`API_CONTRACT.md`](../API_CONTRACT.md) and [`docs/`](../docs/) for the full
picture.

## Stack

- Next.js 16 (App Router, Turbopack, `output: "standalone"` for Docker)
- React 19 · TypeScript (strict) · Tailwind CSS 4
- TanStack Query (server cache) · Zustand (auth/settings/toast stores)
- @hello-pangea/dnd (Kanban) · Recharts (analytics) · vitest + Testing Library

## Commands

```bash
npm install        # deps
npm run dev        # dev server on http://localhost:3000
npm run build      # production build (standalone output in .next/)
npm run start      # serve the production build
npm run lint       # eslint (next/core-web-vitals + typescript)
npm run test       # vitest run (unit/component tests)
npm run test:watch # vitest watch mode
```

The memory-constrained variant used in CI/review: `npx vitest run --maxWorkers=2`.

## Backend URL

The bundle is built **without** baked `NEXT_PUBLIC_*` URLs: at runtime the app
calls `<hostname you are browsing>:8000` (`wss://` when the page is HTTPS), so
localhost/LAN/Tailscale access works with no rebuild. To pin a fixed origin,
set `NEXT_PUBLIC_API_URL` / `NEXT_PUBLIC_WS_URL` at build time (see
`infrastructure/docker/frontend.Dockerfile` and the root `.env.example`).

## Layout

```
src/app/          routes (App Router); (app)/ is the authenticated shell
src/components/   feature components (board, projects, tasks, teams, ui/…)
src/hooks/        TanStack Query hooks (useTasks, useProjects, useWebSocket, …)
src/services/     typed API client (api.ts) + query key registry
src/stores/       zustand stores (auth, settings, toast)
src/utils/        rbac mirror, kanban math, validation, formatting
src/types/api.ts  wire types mirroring API_CONTRACT.md
```