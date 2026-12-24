-- AlterTable
ALTER TABLE "Plot" ADD COLUMN     "credit" JSONB,
ADD COLUMN     "remixable" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "PlotVersion" ADD COLUMN     "credit" JSONB;

-- CreateTable
CREATE TABLE "PlotLike" (
    "userId" TEXT NOT NULL,
    "plotId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PlotLike_pkey" PRIMARY KEY ("userId","plotId")
);

-- CreateTable
CREATE TABLE "Remix" (
    "plotId" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Remix_pkey" PRIMARY KEY ("plotId","creatureId")
);

-- CreateTable
CREATE TABLE "Contest" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "theme" TEXT NOT NULL,
    "brief" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "buildUntil" TIMESTAMP(3) NOT NULL,
    "voteUntil" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "Contest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Entry" (
    "id" TEXT NOT NULL,
    "contestId" TEXT NOT NULL,
    "creatureId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "parts" JSON NOT NULL,
    "place" JSONB NOT NULL,
    "shape" BYTEA NOT NULL,
    "score" DOUBLE PRECISION,
    "votes" INTEGER NOT NULL DEFAULT 0,
    "rank" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Rating" (
    "entryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "stars" INTEGER NOT NULL,

    CONSTRAINT "Rating_pkey" PRIMARY KEY ("entryId","userId")
);

-- CreateIndex
CREATE INDEX "PlotLike_plotId_idx" ON "PlotLike"("plotId");

-- CreateIndex
CREATE UNIQUE INDEX "Contest_number_key" ON "Contest"("number");

-- CreateIndex
CREATE INDEX "Entry_creatureId_rank_idx" ON "Entry"("creatureId", "rank");

-- CreateIndex
CREATE UNIQUE INDEX "Entry_contestId_creatureId_key" ON "Entry"("contestId", "creatureId");

-- AddForeignKey
ALTER TABLE "PlotLike" ADD CONSTRAINT "PlotLike_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlotLike" ADD CONSTRAINT "PlotLike_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Remix" ADD CONSTRAINT "Remix_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Remix" ADD CONSTRAINT "Remix_creatureId_fkey" FOREIGN KEY ("creatureId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Entry" ADD CONSTRAINT "Entry_contestId_fkey" FOREIGN KEY ("contestId") REFERENCES "Contest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Entry" ADD CONSTRAINT "Entry_creatureId_fkey" FOREIGN KEY ("creatureId") REFERENCES "Creature"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rating" ADD CONSTRAINT "Rating_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "Entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Rating" ADD CONSTRAINT "Rating_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
