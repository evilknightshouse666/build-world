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
- **Screens (working TVs).** Place a screen, give it a video link, and it
  plays for every visitor. Two kinds of source:
  - a **direct video file** (`.mp4` / `.webm` link) — plays as a live
    video texture on the screen, in the scene;
  - a **YouTube link** — YouTube can't be a WebGL texture, so the screen
    shows the video's thumbnail in-scene and carries a **▶ Play overlay**
    that tracks the screen as you move; clicking it swaps in the real
    embedded YouTube player right on the screen.
  The owner can change the link or remove the screen; nobody else can.
- **Models (bring your own build).** "My model…" in the palette takes a
  `.glb` or `.gltf` file (up to **10 MB**), uploads it to the server, and
  the model then stands in the scene for everybody, normalised to about
  3 m and set on the ground. The owner can move, rotate, or remove it —
  removing the piece also removes the uploaded file, unless another
  piece still uses the same file.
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
| `DATA_DIR` | `./data` (local) | Directory holding the world state. Point this at a persistent disk when deployed. |

Storage layout under `DATA_DIR`:

```
pieces.json     every placed piece (palette, screens, models)
uploads/        uploaded model files, one per upload, named by UUID
```

**Disk note:** uploads eat the same disk as the world — on the deployed
1 GB disk, a hundred 10 MB models would fill it. That's why uploads are
capped at 10 MB and why removing a model piece deletes its file.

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
| POST     | `/api/pieces`     | `{owner, type, x, z, rotation}` → the piece. Screens add `source`; models add `file`. |
| PUT      | `/api/pieces/:id` | Same body; owner must match the piece's owner. |
| DELETE   | `/api/pieces/:id` | `{owner}`; owner must match.                   |
| POST     | `/api/uploads`    | Raw file bytes as the body, original filename in the `X-Filename` header. `.glb`/`.gltf` only, 10 MB max → `{file, url, size}`. |
| GET      | `/uploads/:file`  | Serves an uploaded model file.                 |

Piece types: `wall`, `floor`, `door`, `window`, `roof`, `pillar`,
`light`, `screen`, `model`.
Coordinates are metres from the centre, snapped to 0.5 m server-side and
bounded to ±500 m — the ground runs 1,000 m × 1,000 m.
A screen's `source` must be a direct `.mp4`/`.webm` link or a YouTube
link; the server stores `sourceKind` (`file`/`youtube`) and `youtubeId`.
A model's `file` must name a file already uploaded via `/api/uploads`.

## Limits (stated plainly)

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
- **YouTube is an overlay, not a texture.** A YouTube screen's picture
  sits in a page overlay tracked to the 3D screen each frame; it plays
  only after someone clicks ▶ Play (which is also what lets it play with
  sound). Direct file links are true in-scene video textures, muted and
  looping — but the file's host must allow cross-origin use (CORS), or
  the browser will refuse to draw it and the screen shows a fallback
  card instead.
- **Models: prefer a single self-contained `.glb`.** A `.gltf` that
  points at separate `.bin`/texture files will not find them — only the
  one uploaded file is stored. Models are scaled to ~3 m; there is no
  per-model size control yet.
- **Uploads are not virus-scanned or moderated.** Any visitor who can
  open the page can upload a model up to 10 MB. Family ground, family
  trust — same as the names rule.
- **Simultaneous builders:** nothing in the design stops ~20 people
  building at once — each placement is one small request — but this has
  only been verified with API-level tests, not 20 live browsers.
