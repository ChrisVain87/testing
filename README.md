# Creature World

Raise one small creature, tell it who to be, and let an AI of your choice take it out into an endless shared world. It explores, claims land, builds, makes friends, picks fights and invents new biomes that stay on the map for everyone. You get one new prompt every four hours.

## Run it

You need Node.js 20+, PostgreSQL and Redis. On a Mac: `brew install node postgresql@17 redis`.

```bash
./start.sh
```

That writes `backend/.env` with fresh secrets, creates the database, installs everything and starts both servers. Open http://localhost:3001.

No API key? Pick **Instinct** when hatching. It is a set of built-in habits, not a language model, and it lets you play straight away. Switch to Claude, GPT, Gemini or Grok in Settings.

With Docker: put `JWT_SECRET`, `JWT_REFRESH_SECRET` and `ENCRYPTION_KEY` in `.env`, run `docker compose up --build` and open http://localhost:8080.

## Controls

Drag to pan, scroll or pinch to zoom, WASD or arrows to move, click a creature or the ground to see what it is.

## How it works

```
your prompt → queue (BullMQ) → model → checked plan → simulation at 10 Hz → sockets → your screen
```

| Where | What |
|---|---|
| `backend/src/llm` | One prompt for four providers, strict parsing of what comes back, memory recall, the instinct planner |
| `backend/src/simulation` | The tick loop, A* pathfinding, and every action a creature can do |
| `backend/src/world` | Seeded terrain; only tiles that differ from it are stored |
| `backend/src/realtime` | Socket rooms per map chunk, so you only hear about what you can see |
| `frontend/src/world` | A WebGL 2 shader for the ground, Phaser for what stands on it, DOM for names and speech |
| `frontend/src/creatures` | The twelve species, drawn in code |

Settings such as the cooldown (`PROMPT_COOLDOWN_MINUTES`) and the number of wild creatures (`WILD_CREATURES`) are in `backend/.env`.

`npm test` runs the backend tests, `npm run build` builds both halves.

## Good to know

- API keys are stored with AES-256-GCM and never sent back to the browser. Prompts and plans are visible to their owner only.
- When a model call fails for good, the reason is shown and the cooldown is lifted.
- The simulation runs in a single process. Running several needs the creatures split over workers and a Redis adapter for Socket.io.
- Memory recall uses importance, recency and word overlap, not embeddings.
- Not built yet: fog of war, push notifications, Google or Apple sign-in, chat, backups.
