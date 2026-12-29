# To-Do App

A Trello-style board app with shared boards and live updates. React and Vite on the client;
Express, SQLite (`better-sqlite3`) and WebSockets (`ws`) on the server.

## Features

**Level 1**

- **Accounts:** sign up, log in and log out, with a 7-day session in an HTTP-only cookie.
- **Boards, lists and cards:** create, edit and delete them. Move cards by dragging or with the
  keyboard-friendly Move form.
- **Card details:** due dates, 8 label colors and checklists. Deleting a card deletes its checklist.

**Level 2**

- **Roles:**

  | Role   | Can do                                                              |
  | ------ | ------------------------------------------------------------------- |
  | Owner  | Everything, including managing members and editing or deleting the board |
  | Editor | Change lists, cards, checklists, assignees and comments             |
  | Viewer | Read only                                                           |

- **Invites:** the owner invites people by email address as editor or viewer; they accept or
  decline on their boards page.
- **Assignees and comments** on cards.
- **Live updates:** changes appear on everyone's open boards over a WebSocket at `/api/ws`, which
  reconnects by itself and catches up on what it missed.
- **Notification bell:** unread count and list, updated live, for invites, role changes, assignments
  and comments (sent to the card's assignees and the board's owner).

## Local setup

Requires Node.js 22.12 or later.

```sh
npm install
npm run dev
```

Open <http://localhost:5173>. The API runs on port 3001, and Vite proxies `/api` to it, including the
WebSocket.

Settings are optional in development. To change them, copy `server/.env.example` to `server/.env`:

| Variable        | Default                         | Purpose                                      |
| --------------- | ------------------------------- | -------------------------------------------- |
| `JWT_SECRET`    | random on each start (dev only) | Signs sessions; required in production       |
| `PORT`          | `3001`                          | API port, also used by the Vite proxy        |
| `DATABASE_FILE` | `data.db`                       | SQLite file, relative to `server/`           |

### Using another API port

Set `PORT` in `server/.env`, or for one run:

```sh
PORT=3002 npm run dev                # macOS, Linux, Git Bash
$env:PORT=3002; npm run dev          # PowerShell (stays set until the terminal closes)
```

Vite reads `PORT` only when it starts, so restart `npm run dev` after changing it. Otherwise `/api`
and `/api/ws` keep going to the old port.

## Tests

```sh
npm test
```

Runs 60 API and WebSocket tests with Node's built-in test runner. They use their own databases and
random free ports, so they don't touch `data.db` or conflict with a running server.

## Database migrations

There is no separate migration step. Each time the server starts, it creates any missing tables and
columns in the existing `data.db` and keeps its data. Boards from before roles existed get their
creator added as owner. All of this is safe to repeat.

## Caveats

- **`JWT_SECRET`:** without one (or with `change-me`), the development server prints a warning and
  uses a random secret, so every restart logs everyone out. With `NODE_ENV=production` it refuses to
  start.
- **Sign-up doesn't verify email addresses yet.** Anyone can register an address they don't own and
  would then see invites sent to it.
- **No emails are sent.** Tell people you invited them; they see the invite after logging in or
  signing up with that address.
- **Production hosting:** the server only provides the API. Build the client with
  `npm run build -w client`, serve `client/dist` from the same origin (with unknown paths falling
  back to `index.html`), and forward `/api` to the server. Use HTTPS, as session cookies are marked
  `Secure` in production.
- **Reverse proxies** must allow WebSocket upgrades on `/api/ws` and pass the original `Host` header.
  The server compares it with `Origin` and refuses the connection if they differ. For nginx:

  ```nginx
  location /api/ {
    proxy_pass http://localhost:3001;
    proxy_http_version 1.1;
    proxy_set_header Host $http_host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
  }
  ```
