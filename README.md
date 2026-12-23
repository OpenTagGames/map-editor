# Map editor

**[Draw a map in your browser](https://classic-map-editor.pages.dev)**. No account, and your maps stay on your computer.

![The editor with a map, its lanes and the panels](media/editor.webp)

An editor for maps of capture the flag with rolling balls, in the PNG and JSON format of the community. Draw, roll your own ball over what you draw, play the whole game against bots, and save the two files that map sites take.

- Paint, line, box, outline, fill, wires, stamps, symmetry while you draw in seven ways, tabs, history, earlier versions
- Press E and play from where you point. Press T and roll while you go on drawing
- A list of what is wrong with a map, with a button that mends it; lanes, chase lines, where a boost throws a ball, ten quick games between bots
- No size to set: draw past an edge and the map grows, and empty edges go when you save
- Opens and saves pairs without changing anything it does not know
- Works without the internet, with keyboard and mouse, and on a phone

| | |
|---|---|
| ![The test game on the map](media/test.webp) | ![The editor on a phone](media/phone.webp) |

## Run it

You need [Node.js](https://nodejs.org) 22 or newer. Download this folder, open a terminal in it and run:

    npm install
    npm run build
    npm start

Then open the address it prints. After the first line nothing asks the internet any more: the test game, the font and the pictures are all in the folder.

Two things are extra:

- **Opening a map by its number** asks [the community's map site](https://fortunatemaps.herokuapp.com) for it, when you do it. Without the internet, drop the PNG and JSON on the page.
- **Drawing together** needs a small service. `npm run together` starts the page with it on your computer; add `-- --friends` and people in your network can join.

`npm run maps` fetches [the map finder](https://github.com/OpenTagGames/map-finder), a page with more than 90,000 maps of the community (30 MB), and the next build puts it under File, Find a map.

## Find your way in the code

It is plain TypeScript without a framework. `npm run dev` shows changes at once. Start with `src/main.ts` and `src/window/state.ts`.

| Folder | What is in it |
|---|---|
| `src/map/` | what a map is: `map.ts` (tiles, wires, portals, one change), `pieces.ts` (all pieces), `symmetry.ts`, `auto-size.ts` (how much a map grows or loses at each side), `slots.ts` (a map as many small places, for drawing together) |
| `src/files/` | `pair.ts` (PNG and JSON), `maps-file.ts` (many maps in one zip), `store.ts` (what the browser keeps), `open.ts` (files, links, pasting), `older.ts` (maps of the editor's first versions) |
| `src/view/` | `draw.ts`: how each piece looks |
| `src/check/` | `checks.ts` (what is wrong with a map), `paths.ts` (lanes, chases, long boosts) |
| `src/window/` | the editor: `state.ts` (open maps, undo, the tool), `canvas.ts` (zoom and layers), `tools.ts`, `select.ts`, `palette.ts` (left), `panels.ts` (right), `bars.ts`, `menus.ts`, `keys.ts`, `windows.ts`, `guide.ts` |
| `src/play/` | `engine.ts` (the bridge to the game), `worker.ts` (the game off the page's thread), `ball.ts`, `tries.ts` (boost test, bots), `test.ts` |
| `src/share/` | `community.ts` (the map site), `together.ts` and `session.ts` (drawing together), `shelf.ts` and `devices.ts` (your maps on other devices) |
| `public/game/` | the test game: the page of [Rolling flags in Rust](https://github.com/OpenTagGames/rolling-flags-rs) as it is, with only that project's own six maps |
| `rooms/` | the service for drawing together |
| `site/` | the small function that asks the map site, and the settings of the page's host |
| `tools/` | build, local server, `check-sizes.mjs`, which lets several people change sizes at once over slow lines, and `check.mjs`, which uses the whole editor in a browser |

A map is never changed in place. An `Edit` makes the next one, `change()` in `state.ts` puts it on the screen as one step of undo, and everything that shows something listens with `onChange()`.

### Add a piece

1. `src/map/pieces.ts`: one line with its character, name, sentence and its exact color in the PNG.
2. `src/view/draw.ts`: a `case` in `drawPiece` that draws it in a square of 1 by 1.
3. `src/map/slots.ts`: its character in `TILE`, or a shared map refuses it.
4. `src/window/palette.ts`: its place in a quick row, if it should have one. The long list and the search find it by themselves.
5. `src/play/engine.ts`: `GAME_TILE`, if the test game knows it by another character or not at all.

Is it a team's piece? Then add the pair to `SWAP` in `pieces.ts`, so that symmetry changes the team.

### Add a check, a tool, a menu entry

A check is a `say(...)` in `check()` in `checks.ts`, with the tiles it is about. A tool is a line in `TOOLS` in `bars.ts` and what it does in `down`, `move` and `up` in `tools.ts`. A menu entry is a line in `menus.ts`.

## Drawing together

`rooms/room.ts` is one file with three small parts: a room (one shared map: it gives every change its place in the order and passes it on), a shelf (the maps of one person behind a private link) and a meter (how much all rooms were used today, so that the cost has an end). It knows no accounts and keeps no addresses. It is written for Cloudflare Workers with Durable Objects. On your own computer it runs without an account in Miniflare, which `npm install` brings along.

The page talks to it over `/room` and `/shelf` on its own address, so page and service belong to one site. `src/map/slots.ts` is used by both sides.

## Put it online

`dist/` is a folder of plain files. Any host for static pages will do, also in a subfolder, and everything works but the two extras.

For the extras too, with a Cloudflare account:

1. Copy `rooms/wrangler.example.toml` to `rooms/wrangler.toml` and `site/wrangler.example.toml` to `wrangler.toml`, and put your own names in.
2. `npm run build`
3. `npx wrangler deploy --config rooms/wrangler.toml`
4. `npx wrangler pages deploy`

Look at the limits in `rooms/wrangler.toml` first: they are what keeps the cost small.

## Test it

    npx playwright install chromium-headless-shell
    npm test

It draws, undoes, saves, opens, plays and shares maps in a browser without a window, with every address outside of your computer refused.

## What it does not do

The test game is close to the classic game but is not that game. It knows no marsballs, no gravity and no potato flags, a button lets go at once, and its bots are simple. The editor says so when your map has such a thing. Play your map in the real game before you call it done.

## Licence

MIT for the code, see [LICENSE](LICENSE). The texture packs of the test game are CC BY 4.0. [THIRD-PARTY.md](THIRD-PARTY.md) lists everything. This is an unofficial fan project, not made or approved by the makers of any game.
