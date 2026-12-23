-- CreateTable
CREATE TABLE "Plot" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "chunkX" INTEGER NOT NULL,
    "chunkY" INTEGER NOT NULL,
    "ground" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "parts" JSON NOT NULL DEFAULT '{}',
    "place" JSONB NOT NULL DEFAULT '{}',
    "shape" BYTEA NOT NULL,
    "shapeVersion" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 1,
    "triangles" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Plot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Asset" (
    "id" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "bytes" INTEGER NOT NULL,
    "triangles" INTEGER NOT NULL,
    "size" DOUBLE PRECISION[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlotVersion" (
    "id" TEXT NOT NULL,
    "plotId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "parts" JSON NOT NULL,
    "place" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlotVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BuildMessage" (
    "id" TEXT NOT NULL,
    "plotId" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BuildMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Plot_slug_key" ON "Plot"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Plot_creatureId_key" ON "Plot"("creatureId");

-- CreateIndex
CREATE UNIQUE INDEX "Plot_chunkX_chunkY_key" ON "Plot"("chunkX", "chunkY");

-- CreateIndex
CREATE INDEX "Asset_creatureId_idx" ON "Asset"("creatureId");

-- CreateIndex
CREATE INDEX "PlotVersion_plotId_createdAt_idx" ON "PlotVersion"("plotId", "createdAt");

-- CreateIndex
CREATE INDEX "BuildMessage_plotId_createdAt_idx" ON "BuildMessage"("plotId", "createdAt");

-- AddForeignKey
ALTER TABLE "Plot" ADD CONSTRAINT "Plot_creatureId_fkey" FOREIGN KEY ("creatureId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_creatureId_fkey" FOREIGN KEY ("creatureId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlotVersion" ADD CONSTRAINT "PlotVersion_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BuildMessage" ADD CONSTRAINT "BuildMessage_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
