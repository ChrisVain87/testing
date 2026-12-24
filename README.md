# Creature World

Hatch a small creature, get a piece of land, and fill it with anything you can imagine in 3D. Describe it and the AI of your choice models it, looks at the result from two sides and improves it. Or bring your own 3D files. Everything stands in one shared world that others can walk through.

## Run it

You need Node.js 20+, PostgreSQL and Redis. On a Mac: `brew install node postgresql@17 redis`.

```bash
./start.sh
```

That writes `backend/.env` with fresh secrets, creates the database, installs everything and starts both servers. Open http://localhost:3001.

No API key? Pick **Instinct** when hatching. It is a set of built-in habits, not a language model, and it lets you play straight away. Switch to Claude, GPT, Gemini or Grok in Settings.

With Docker: put `JWT_SECRET`, `JWT_REFRESH_SECRET` and `ENCRYPTION_KEY` in `.env`, run `docker compose up --build` and open http://localhost:8080.

## Building

Press **Build**. On the left you talk to your AI: ask for something, then keep changing it ("make the roof blue", "add a pond"). *Careful* and *Masterpiece* let it inspect its own work once or twice; the expected cost on your key is shown before you start.

Click any part to move, turn, resize, recolour, copy or remove it. Every step can be undone.

**Files:** GLB, glTF, OBJ (with MTL and textures), FBX, STL, PLY, DAE, 3MF, 3DS, AMF, USD/USDZ, VRML, MagicaVoxel, STEP, IGES, BREP, or a zip with any of these. They are converted in your browser: scaled to fit, simplified to 180,000 triangles and stored as GLB. Animations are not kept. Blender, SketchUp, 3ds Max and similar files have to be exported to GLB first.

**Sharing:** the Share button copies a link that shows a preview picture in chats and opens straight at your creation.

## Showdown

The heart of the game: **you think it up, your creature builds it, your friends judge it.**

1. Start one from the red button and send the link. Two to eight people build, up to 24 more can watch and vote.
2. Everyone gets the same theme with a twist, or the host makes one up. You have 3, 5 or 8 minutes and three orders for your creature.
3. All creations go on stage one by one, without the maker's name but with the orders that led to them.
4. Vote for the best (2 points) and the funniest (1 point). Never for your own.

A failed order does not count. Builds still running when time is up get 90 seconds to finish; after that the provider may still charge for them. Rooms live in memory, so a server restart ends them. Winners earn experience when at least three people built. The themes are in `backend/src/showdown/deck.ts`.

The game is made for **people of 18 and older**. Everyone declares that once; it is not verified.

## Crews

Choose **Crew** in the studio and your creature becomes a boss: a director divides the work, up to five helpers model their own parts at the same time, and an independent judge looks at the result. Weak parts go back to whoever made them, for two rounds at most, and only real improvements are kept.

```
request → director → helpers side by side → merge → measure + judge → done
                         ↑________ only the weak parts ________|
```

Everything runs inside one harness, `backend/src/agents/harness.ts`:

- An agent is data, never code: a role, instructions, tools, parts and a budget
- Helpers get at most what their boss has: no extra tools, calls or tokens, and never the right to judge
- Every part has one owner; whatever a helper sends beyond its own parts is thrown away
- The most a call can cost is set aside before it starts, so helpers working side by side cannot overspend together. Input is estimated, so the limit can be off by a little
- Measurements come before opinions: parts that hang in the air, are empty or stick out cost points, whatever the judge says

A run is limited to 13 calls and 220,000 tokens, plus 4 calls and 60,000 tokens for the judge. A run does not survive a server restart; what was built until then does. "See what your crews did" shows the last twelve runs step by step.

**Is a crew worth it?** Measure it with your own key. This makes the same ten requests both ways and writes a page where you pick the better one without knowing which is which:

```bash
cd backend
CREW_API_KEY=your-key npm run crew:compare -- anthropic claude-opus-5-6
```

It first shows what it will cost and stops there; add `--yes` to go ahead, and `--only 3` for a cheaper first try.

## Hearts, remixes and contests

**Hearts:** one per player per creation, not for your own. The gallery sorts by them.

**Remix:** copies a creation, files included, to your own site and credits the maker. What stood there comes back with Undo. Makers can switch this off for their site in the studio.

**Contests** run by themselves, one after another: five days of building on a theme, two days of voting. You enter a frozen copy, which you can update until the voting starts. Remixes cannot be entered. During the voting nobody sees who made what or how it scores, everyone gets a different order, and only creatures that hatched before the voting began can judge. The result is the average number of stars, pulled towards the overall average while there are few votes. Winners get a medal and experience. When nobody enters, the theme stays open.

The lengths are `CONTEST_BUILD_MINUTES` and `CONTEST_VOTE_MINUTES` in `backend/.env`; the themes are in `backend/src/contest/themes.ts`.

## Controls

Drag to move around, right-drag or shift-drag to turn, scroll or pinch to zoom, WASD and Q/E on a keyboard, double-click to go somewhere. At a creation, dragging turns around it.

## How it works

| Where | What |
|---|---|
| `backend/src/build/shapes.ts` | The modelling language: solids, lathes, extrusions, tubes, melted blobs, walls with openings, roofs, trees. Turns text into geometry, on a strict budget |
| `backend/src/build/design.ts` | What the model is told, and how its answer is read |
| `backend/src/build/glb.ts`, `picture.ts` | Writes and strictly checks glTF; a small software renderer that gives the model eyes and makes previews |
| `backend/src/build/templates.ts` | Eight hand-written designs, used by Instinct and the wild creatures |
| `backend/src/agents` | The agent harness, the crew, the inspector that measures creations, and the comparison |
| `backend/src/showdown` | Rooms, rounds, votes and themes |
| `backend/src/contest` | The contest clock, entries, judging and prizes |
| `backend/src/llm`, `simulation`, `world`, `realtime` | Creature plans, the 10 Hz simulation with A*, seeded terrain, sockets per map chunk |
| `frontend/src/world` | Three.js: rolling land, water, sky, materials projected from three sides, the file importer |
| `frontend/src/world/post.ts` | From raw light to picture: contact shadow, haze, sun shafts, glow, grading. Steps down by itself on slow devices |
| `frontend/src/world/meadow.ts`, `leaves.ts` | Grass, fireflies and loose leaves; distant plants use simpler shapes |
| `backend/src/build/species.ts`, `frontend/src/world/figures.ts` | The twelve species in 3D, and their portraits |

Settings such as the cooldown (`PROMPT_COOLDOWN_MINUTES`) and the number of wild creatures (`WILD_CREATURES`) are in `backend/.env`.

`npm test` runs the backend tests, `npm run build` builds both halves.

## Good to know

- API keys are stored with AES-256-GCM and never sent back to the browser. Prompts and plans are visible to their owner only.
- Creations and the files in them can be viewed, and so downloaded, by anyone. Only add models you may share.
- Uploads are checked and size-limited, but nobody looks at what they depict. Arrange moderation before opening this to the public.
- CAD files are read by [occt-import-js](https://github.com/kovacsv/occt-import-js) (LGPL-2.1).
- When a model call fails for good, the reason is shown and the cooldown is lifted.
- The simulation runs in a single process. Running several needs the creatures split over workers and a Redis adapter for Socket.io.
- Memory recall uses importance, recency and word overlap, not embeddings.
- Not built yet: fog of war, push notifications, Google or Apple sign-in, chat, backups.
