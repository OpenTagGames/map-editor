# What this project is made with

In the folder, and in the built page:

| Part | Licence | Where it is |
|---|---|---|
| [Rolling flags in Rust](https://github.com/OpenTagGames/rolling-flags-rs), the test game with its page and its six own maps | MIT | `public/game/`, unchanged, without the maps of other makers |
| [Box2D](https://github.com/erincatto/box2d) v3.2.0 by Erin Catto | MIT, [text](public/game/box2d-licence.txt) | inside `public/game/game.wasm` |
| [musl](https://musl.libc.org) and [wasi-libc](https://github.com/WebAssembly/wasi-libc) | MIT | a few math and memory functions inside `public/game/game.wasm` |
| [png](https://crates.io/crates/png), [serde](https://crates.io/crates/serde), [serde_json](https://crates.io/crates/serde_json) and what they need | MIT or Apache 2.0, at your choice (`zlib-rs`: Zlib) | inside `public/game/game.wasm` |
| [Flag texture packs](https://github.com/OpenTagGames/flag-texture-packs), ten of them | CC BY 4.0, [text](public/game/packs/LICENSE.txt); MIT for `public/game/page/walls.js` | `public/game/packs/` |

Fetched by `npm install`:

| Part | Licence | What for |
|---|---|---|
| [Inter](https://rsms.me/inter/) by The Inter Project Authors, through [Fontsource](https://fontsource.org) | SIL Open Font License 1.1 | the font, in the built page |
| [Vite](https://vite.dev) | MIT | builds the page |
| [TypeScript](https://www.typescriptlang.org) | Apache 2.0 | checks the code |
| [Miniflare](https://miniflare.dev) and its workerd | MIT, Apache 2.0 | runs the room service on your computer |
| [Workers types](https://www.npmjs.com/package/@cloudflare/workers-types) | MIT or Apache 2.0 | checks the room service's code |
| [Playwright](https://playwright.dev) | Apache 2.0 | the test in `tools/check.mjs` |

The pictures of the pieces in the editor and its icons are drawn by its own code. The sounds of the test game are tones made by `public/game/page/sound.js`. Nothing here is from another game.
