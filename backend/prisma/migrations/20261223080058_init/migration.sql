-- CreateTable
CREATE TABLE "World" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "seed" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "World_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "isBanned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Creature" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "preset" TEXT NOT NULL,
    "colorVariant" INTEGER NOT NULL DEFAULT 0,
    "color" INTEGER NOT NULL,
    "isWild" BOOLEAN NOT NULL DEFAULT false,
    "ownerId" TEXT,
    "llmProvider" TEXT NOT NULL,
    "llmModel" TEXT,
    "encryptedApiKey" TEXT,
    "posX" INTEGER NOT NULL,
    "posY" INTEGER NOT NULL,
    "homeX" INTEGER NOT NULL,
    "homeY" INTEGER NOT NULL,
    "health" INTEGER NOT NULL DEFAULT 100,
    "energy" INTEGER NOT NULL DEFAULT 100,
    "food" INTEGER NOT NULL DEFAULT 80,
    "materials" INTEGER NOT NULL DEFAULT 40,
    "maxHealth" INTEGER NOT NULL DEFAULT 100,
    "maxEnergy" INTEGER NOT NULL DEFAULT 100,
    "maxFood" INTEGER NOT NULL DEFAULT 100,
    "maxMaterials" INTEGER NOT NULL DEFAULT 100,
    "speed" DOUBLE PRECISION NOT NULL DEFAULT 1,
    "level" INTEGER NOT NULL DEFAULT 1,
    "experience" INTEGER NOT NULL DEFAULT 0,
    "systemPrompt" TEXT NOT NULL,
    "plan" JSONB,
    "planError" TEXT,
    "promptCooldownEndsAt" TIMESTAMP(3),
    "recentActions" JSONB NOT NULL DEFAULT '[]',
    "tilesOwned" INTEGER NOT NULL DEFAULT 0,
    "structuresBuilt" INTEGER NOT NULL DEFAULT 0,
    "biomesInvented" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Creature_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alliance" (
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "formedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Alliance_pkey" PRIMARY KEY ("fromId","toId")
);

-- CreateTable
CREATE TABLE "Tile" (
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "chunkX" INTEGER NOT NULL,
    "chunkY" INTEGER NOT NULL,
    "type" TEXT,
    "biomeId" TEXT,
    "ownerId" TEXT,

    CONSTRAINT "Tile_pkey" PRIMARY KEY ("x","y")
);

-- CreateTable
CREATE TABLE "Structure" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "chunkX" INTEGER NOT NULL,
    "chunkY" INTEGER NOT NULL,
    "ownerId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Structure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Memory" (
    "id" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "importance" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Memory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Biome" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "base" TEXT NOT NULL,
    "color" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "tileCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Biome_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorldEvent" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "x" INTEGER NOT NULL,
    "y" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorldEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ModerationReport" (
    "id" TEXT NOT NULL,
    "reporterId" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ModerationReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Creature_ownerId_key" ON "Creature"("ownerId");

-- CreateIndex
CREATE INDEX "Creature_tilesOwned_idx" ON "Creature"("tilesOwned");

-- CreateIndex
CREATE INDEX "Tile_chunkX_chunkY_idx" ON "Tile"("chunkX", "chunkY");

-- CreateIndex
CREATE INDEX "Tile_ownerId_idx" ON "Tile"("ownerId");

-- CreateIndex
CREATE INDEX "Structure_chunkX_chunkY_idx" ON "Structure"("chunkX", "chunkY");

-- CreateIndex
CREATE INDEX "Structure_ownerId_idx" ON "Structure"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "Structure_x_y_key" ON "Structure"("x", "y");

-- CreateIndex
CREATE INDEX "Memory_creatureId_createdAt_idx" ON "Memory"("creatureId", "createdAt");

-- CreateIndex
CREATE INDEX "WorldEvent_createdAt_idx" ON "WorldEvent"("createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "ModerationReport_reporterId_creatureId_key" ON "ModerationReport"("reporterId", "creatureId");

-- AddForeignKey
ALTER TABLE "Creature" ADD CONSTRAINT "Creature_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alliance" ADD CONSTRAINT "Alliance_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alliance" ADD CONSTRAINT "Alliance_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tile" ADD CONSTRAINT "Tile_biomeId_fkey" FOREIGN KEY ("biomeId") REFERENCES "Biome"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tile" ADD CONSTRAINT "Tile_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Creature"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Structure" ADD CONSTRAINT "Structure_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Memory" ADD CONSTRAINT "Memory_creatureId_fkey" FOREIGN KEY ("creatureId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Biome" ADD CONSTRAINT "Biome_creatureId_fkey" FOREIGN KEY ("creatureId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ModerationReport" ADD CONSTRAINT "ModerationReport_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
