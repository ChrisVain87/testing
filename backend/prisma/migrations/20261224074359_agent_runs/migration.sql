-- CreateTable
CREATE TABLE "AgentRun" (
    "id" TEXT NOT NULL,
    "plotId" TEXT NOT NULL,
    "request" TEXT NOT NULL,
    "title" TEXT,
    "ended" TEXT,
    "first" DOUBLE PRECISION,
    "score" DOUBLE PRECISION,
    "verdict" TEXT,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "tokensIn" INTEGER NOT NULL DEFAULT 0,
    "tokensOut" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "AgentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AgentStep" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "n" INTEGER NOT NULL,
    "agent" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "tool" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "ok" BOOLEAN NOT NULL,
    "score" DOUBLE PRECISION,
    "tokensIn" INTEGER NOT NULL,
    "tokensOut" INTEGER NOT NULL,
    "ms" INTEGER NOT NULL,
    "picture" BYTEA,

    CONSTRAINT "AgentStep_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AgentRun_plotId_createdAt_idx" ON "AgentRun"("plotId", "createdAt");

-- CreateIndex
CREATE INDEX "AgentStep_runId_n_idx" ON "AgentStep"("runId", "n");

-- AddForeignKey
ALTER TABLE "AgentRun" ADD CONSTRAINT "AgentRun_plotId_fkey" FOREIGN KEY ("plotId") REFERENCES "Plot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AgentStep" ADD CONSTRAINT "AgentStep_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AgentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
