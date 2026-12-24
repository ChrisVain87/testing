#!/usr/bin/env bash
# One command to run Creature World on your own machine:  ./start.sh
set -euo pipefail
cd "$(dirname "$0")"

say()  { printf '\n\033[1;36m%s\033[0m\n' "$1"; }
stop() { printf '\n\033[1;31m%s\033[0m\n' "$1" >&2; exit 1; }
have() { command -v "$1" >/dev/null 2>&1; }

# Homebrew keeps versioned formulas out of PATH
for dir in /opt/homebrew/bin /usr/local/bin /opt/homebrew/opt/node@*/bin /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin; do
  [ -d "$dir" ] && PATH="$PATH:$dir"
done
export PATH

have node || stop "Node.js is missing. On a Mac: brew install node"
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 20 ] || stop "Node.js 20 or newer is needed, this is $(node -v)."
have psql || stop "PostgreSQL is missing. On a Mac: brew install postgresql@17"
have redis-cli || stop "Redis is missing. On a Mac: brew install redis"

say "Checking Redis and PostgreSQL"
if ! redis-cli ping >/dev/null 2>&1; then
  have brew && brew services start redis >/dev/null || stop "Redis is not running."
fi
if ! pg_isready -q -h localhost; then
  if have brew; then
    formula="$(brew list --formula | grep '^postgresql@' | sort -V | tail -1)"
    [ -n "$formula" ] && brew services start "$formula" >/dev/null
  fi
  for _ in $(seq 20); do pg_isready -q -h localhost && break; sleep 0.5; done
  pg_isready -q -h localhost || stop "PostgreSQL is not running on port 5432."
fi

ENV=backend/.env
DB=creature_world_v2
if [ ! -f "$ENV" ] || grep -q 'change-this' "$ENV"; then
  say "Writing $ENV with fresh secrets"
  [ -f "$ENV" ] && cp "$ENV" "$ENV.backup"
  url=""
  for login in "$(whoami)" "postgres:postgres" "postgres"; do
    if psql "postgresql://$login@localhost:5432/postgres" -wc 'select 1' >/dev/null 2>&1; then
      url="postgresql://$login@localhost:5432"; break
    fi
  done
  [ -n "$url" ] || stop "Could not sign in to PostgreSQL. Copy .env.example to $ENV and fill in DATABASE_URL yourself."
  sed -e "s|^DATABASE_URL=.*|DATABASE_URL=$url/$DB|" \
      -e "s|^JWT_SECRET=.*|JWT_SECRET=$(openssl rand -hex 32)|" \
      -e "s|^JWT_REFRESH_SECRET=.*|JWT_REFRESH_SECRET=$(openssl rand -hex 32)|" \
      -e "s|^ENCRYPTION_KEY=.*|ENCRYPTION_KEY=$(openssl rand -hex 32)|" .env.example > "$ENV"
fi

say "Installing packages"
npm install --no-audit --no-fund --loglevel=error

say "Preparing the database"
# Creates the database when it does not exist yet
(cd backend && npx prisma generate >/dev/null && npx prisma migrate deploy)

say "Starting. Open http://localhost:3001 when both are ready, stop with Ctrl+C"
exec npm run dev
