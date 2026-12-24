const DEV_SECRET = 'dev-only-secret-do-not-use-in-production';

/** Secrets may fall back to a dev value locally, never in production. */
function secret(name: string): string {
  const value = process.env[name];
  if (value) return value;
  if (process.env.NODE_ENV === 'production') throw new Error(`${name} must be set in production`);
  return `${DEV_SECRET}:${name}`;
}

const int = (name: string, fallback: number) => {
  const n = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(n) ? n : fallback;
};

export default () => ({
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:3001',
  redis: {
    host: process.env.REDIS_HOST ?? 'localhost',
    port: int('REDIS_PORT', 6379),
    password: process.env.REDIS_PASSWORD || undefined,
  },
  jwt: {
    secret: secret('JWT_SECRET'),
    expiresIn: process.env.JWT_EXPIRES_IN ?? '1h',
    refreshSecret: secret('JWT_REFRESH_SECRET'),
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '30d',
  },
  encryptionKey: secret('ENCRYPTION_KEY'),
  promptCooldownMinutes: int('PROMPT_COOLDOWN_MINUTES', 240),
  tickHz: int('SIMULATION_TICK_HZ', 10),
  wildCreatures: int('WILD_CREATURES', 14),
  /** Seconds per creation on stage, for voting, and to let running builds finish */
  showdown: { reveal: int('SHOWDOWN_REVEAL_SECONDS', 12), vote: int('SHOWDOWN_VOTE_SECONDS', 60), finish: int('SHOWDOWN_FINISH_SECONDS', 90) },
  contest: { buildMinutes: int('CONTEST_BUILD_MINUTES', 5 * 1440), voteMinutes: int('CONTEST_VOTE_MINUTES', 2 * 1440) },
});
