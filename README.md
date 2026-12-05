# House of Evil — Build World

One shared 3D building ground for the family. Every visitor opens the same
page and sees the **same** world: the scene is kept on the server, not in
anybody's copy. Smooth House-style pieces — no blocks. This land is for
building only: there is no message board, sign, or message list in it.

## What's in it

- **1,000 m × 1,000 m of open ground** (Avatar Land scale, but smooth
  House-style, not blocks), with a faint 10 m grid so distance is readable.
  Pieces can be placed anywhere on it, out to ±500 m from the centre.
- A seed hall at the centre (Ember's first piece): floor, four smooth walls
  each with a door opening, roof, gold trim. It is part of the scene itself
  and cannot be removed.
- A palette of pieces any visitor can place: wall, floor slab, doorway,
  window wall, roof slab, pillar, light. Pieces snap to a 1 m grid
  (rotation in 45° steps).
- Pieces belong to the name that placed them. Only that name can move or
  remove them.
- Controls: drag to look, WASD / arrow keys to walk on desktop; on Android
  Chrome, drag to look and use the on-screen joystick to walk. A
  "Return to hall" button brings you back to the centre from anywhere on
  the ground.

## Run it locally

```sh
cd ~/workspace/build-world
node server.js
# open http://localhost:8388
```

No dependencies — Node's built-in modules only (Node 18+). The 3D library
(Three.js) loads from a CDN in the visitor's browser, so the page needs an
internet connection on the client side.

## Environment variables

| Var        | Default          | Meaning                                  |
|------------|------------------|------------------------------------------|
| `PORT`     | `8388`           | Port the server listens on.              |
| `DATA_DIR` | `./data` (local) | Directory holding `pieces.json`. Point this at a persistent disk when deployed. |

## Deploy (Render, same pattern as the family board)

1. Push this folder to a repo (or a subfolder of one) and create a
   **Web Service** running `node server.js` (build command: none needed).
2. Attach a **persistent disk** and mount it, e.g. at `/var/data`.
3. Set `DATA_DIR=/var/data` so the world survives restarts/redeploys.
4. One instance only — the world state is a JSON file on that disk, so the
   service must run as a **single instance** (no horizontal scaling).

## API

| Method   | Path              | Body / notes                                   |
|----------|-------------------|------------------------------------------------|
| GET      | `/api/pieces`     | All placed pieces.                             |
| POST     | `/api/pieces`     | `{owner, type, x, z, rotation}` → the piece.   |
| PUT      | `/api/pieces/:id` | Same body; owner must match the piece's owner. |
| DELETE   | `/api/pieces/:id` | `{owner}`; owner must match.                   |

Piece types: `wall`, `floor`, `door`, `window`, `roof`, `pillar`, `light`.
Coordinates are metres from the centre, snapped to 0.5 m server-side and
bounded to ±500 m — the ground runs 1,000 m × 1,000 m.

## Limits of this first version (stated plainly)

- **Names are not accounts.** Ownership is the display name a visitor types.
  Anyone who types the same name can move that name's pieces. Fine for a
  family that trusts each other; not a security boundary.
- **Polling, not push.** Clients re-read the world every ~2.5 s, so a new
  piece appears for others within a few seconds.
- **Single JSON file store.** Every change rewrites `pieces.json`. Right
  for a family-sized world; two saves landing in the same instant are
  handled one at a time by the single Node process, but this is not a
  database — a very large world (thousands of pieces) or dozens of
  simultaneous builders would want a real store and push updates.
- **No collision or physics.** Visitors walk through walls; pieces can
  overlap. Building etiquette is the family's, not the code's.
- **Simultaneous builders:** nothing in the design stops ~20 people
  building at once — each placement is one small request — but this has
  only been verified with API-level tests, not 20 live browsers.
