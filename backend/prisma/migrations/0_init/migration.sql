-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('USER', 'RESEARCHER', 'MODERATOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "FlagReason" AS ENUM ('INACCURATE', 'POLITICALLY_BIASED', 'MISLEADING', 'MISSING_SOURCE', 'OUTDATED', 'INAPPROPRIATE', 'OTHER');

-- CreateEnum
CREATE TYPE "FlagStatus" AS ENUM ('PENDING', 'REVIEWING', 'RESOLVED_VALID', 'RESOLVED_INVALID', 'ESCALATED');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT,
    "email" TEXT NOT NULL,
    "emailVerified" TIMESTAMP(3),
    "image" TEXT,
    "password" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'USER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Account" (
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "refresh_token" TEXT,
    "access_token" TEXT,
    "expires_at" INTEGER,
    "token_type" TEXT,
    "scope" TEXT,
    "id_token" TEXT,
    "session_state" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("provider","providerAccountId")
);

-- CreateTable
CREATE TABLE "Session" (
    "sessionToken" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL
);

-- CreateTable
CREATE TABLE "VerificationToken" (
    "identifier" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VerificationToken_pkey" PRIMARY KEY ("identifier","token")
);

-- CreateTable
CREATE TABLE "ContentFlag" (
    "id" TEXT NOT NULL,
    "contentType" TEXT NOT NULL,
    "contentId" TEXT NOT NULL,
    "reason" "FlagReason" NOT NULL,
    "details" TEXT,
    "status" "FlagStatus" NOT NULL DEFAULT 'PENDING',
    "userId" TEXT,
    "reviewedBy" TEXT,
    "reviewNote" TEXT,
    "ipAddress" TEXT,
    "contentSnippet" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentFlag_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "resource" TEXT,
    "resourceId" TEXT,
    "userId" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "payload" JSONB,
    "result" TEXT NOT NULL,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MediaAsset" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "publicUrl" TEXT,
    "localPath" TEXT,
    "width" INTEGER,
    "height" INTEGER,
    "format" TEXT,
    "fileSize" INTEGER,
    "checksum" TEXT,
    "variants" JSONB,
    "sourceUrl" TEXT,
    "sourceDomain" TEXT,
    "sourceTrust" TEXT,
    "isVerified" BOOLEAN NOT NULL DEFAULT false,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "fetchedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "lastCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MediaAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataSource" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "lastFetchedAt" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'active',
    "fetchCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DataSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DataProvenance" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL,
    "confidence" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "verificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 1,
    "rawData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DataProvenance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EntityEvent" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "source" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EntityEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConstitutionPart" (
    "id" TEXT NOT NULL,
    "number" DOUBLE PRECISION NOT NULL,
    "name" TEXT NOT NULL,
    "articles" TEXT NOT NULL,

    CONSTRAINT "ConstitutionPart_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConstitutionArticle" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "explanation" TEXT,
    "partId" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "isRepealed" BOOLEAN NOT NULL DEFAULT false,
    "insertedByAmend" INTEGER,
    "relatedArticles" TEXT[],
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConstitutionArticle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Amendment" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "year" INTEGER NOT NULL,
    "dateEnacted" TIMESTAMP(3),
    "description" TEXT NOT NULL,
    "fullText" TEXT,
    "significance" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Amendment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Schedule" (
    "id" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "content" TEXT NOT NULL,

    CONSTRAINT "Schedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Institution" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "branch" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "parentId" TEXT,
    "constitutionalBasis" TEXT,
    "description" TEXT NOT NULL,
    "powers" TEXT[],
    "powerStatements" JSONB NOT NULL DEFAULT '[]',
    "website" TEXT,
    "logoUrl" TEXT,
    "mediaUpdatedAt" TIMESTAMP(3),
    "established" TEXT,
    "establishedOn" TIMESTAMP(3),
    "abolishedOn" TIMESTAMP(3),
    "appointedBy" TEXT,
    "removableBy" TEXT,
    "reportsTo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Institution_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Position" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "institutionId" TEXT NOT NULL,
    "constitutionalBasis" TEXT,
    "appointedBy" TEXT,
    "removableBy" TEXT,
    "tenure" TEXT,
    "powers" TEXT[],
    "powerStatements" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Position_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Tenure" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "positionId" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "startDateApproximate" BOOLEAN NOT NULL DEFAULT false,
    "mechanism" TEXT,

    CONSTRAINT "Tenure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Person" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "designation" TEXT,
    "dateOfBirth" TIMESTAMP(3),
    "gender" TEXT,
    "education" TEXT,
    "photoUrl" TEXT,
    "thumbnailUrl" TEXT,
    "mediaVerified" BOOLEAN NOT NULL DEFAULT false,
    "mediaUpdatedAt" TIMESTAMP(3),
    "partyId" TEXT,
    "stateCode" TEXT,
    "state" TEXT,
    "constituency" TEXT,
    "chamber" TEXT,
    "level" TEXT,
    "contact" JSONB,
    "profile" JSONB,
    "socialLinks" JSONB,
    "assets" JSONB,
    "criminalCases" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Person_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonPartyHistory" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),

    CONSTRAINT "PersonPartyHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PersonRole" (
    "id" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "institutionId" TEXT,
    "committeeId" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "validTo" TIMESTAMP(3),

    CONSTRAINT "PersonRole_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PoliticalParty" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "abbreviation" TEXT NOT NULL,
    "founded" INTEGER,
    "foundedOn" TIMESTAMP(3),
    "disbandedOn" TIMESTAMP(3),
    "ideology" TEXT[],
    "president" TEXT,
    "headquarters" TEXT,
    "color" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "symbol" TEXT,
    "logoUrl" TEXT,
    "bannerUrl" TEXT,
    "mediaUpdatedAt" TIMESTAMP(3),
    "website" TEXT,
    "alliances" TEXT[],
    "currentSeats" JSONB,
    "history" TEXT,
    "states" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PoliticalParty_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateUT" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "capital" TEXT NOT NULL,
    "lsSeats" INTEGER NOT NULL,
    "rsSeats" INTEGER NOT NULL,
    "assemblySeats" INTEGER NOT NULL,
    "reservedSC" INTEGER NOT NULL DEFAULT 0,
    "reservedST" INTEGER NOT NULL DEFAULT 0,
    "formedOn" TIMESTAMP(3),
    "abolishedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StateUT_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "District" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "stateId" TEXT NOT NULL,
    "formedOn" TIMESTAMP(3),
    "abolishedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "District_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Constituency" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "number" INTEGER,
    "type" TEXT NOT NULL,
    "stateCode" TEXT NOT NULL,
    "reservedFor" TEXT,
    "totalVoters" INTEGER,
    "delimitation" INTEGER,
    "validFrom" TIMESTAMP(3),
    "validTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Constituency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionResult" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "constituencyId" TEXT NOT NULL,
    "winnerId" TEXT NOT NULL,
    "winnerParty" TEXT NOT NULL,
    "winnerVotes" INTEGER NOT NULL,
    "runnerUpName" TEXT,
    "runnerUpParty" TEXT,
    "runnerUpVotes" INTEGER,
    "totalVoters" INTEGER,
    "votesPolled" INTEGER,
    "turnout" DOUBLE PRECISION,
    "margin" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ElectionResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionSummary" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "totalSeats" INTEGER NOT NULL,
    "majorWinner" TEXT NOT NULL,
    "majorSeats" INTEGER NOT NULL,
    "turnout" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ElectionSummary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PartyElectionResult" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "party" TEXT NOT NULL,
    "color" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "voteShare" DOUBLE PRECISION,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PartyElectionResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateElectionResult" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "seats" INTEGER NOT NULL,
    "dominant" TEXT NOT NULL,
    "dominantColor" TEXT NOT NULL,
    "dominantSeats" INTEGER NOT NULL,
    "alliance" TEXT NOT NULL,
    "turnout" DOUBLE PRECISION NOT NULL,
    "ndaSeats" INTEGER NOT NULL DEFAULT 0,
    "indiaSeats" INTEGER NOT NULL DEFAULT 0,
    "otherSeats" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "StateElectionResult_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StateAssemblyElection" (
    "id" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "totalSeats" INTEGER NOT NULL,
    "winner" TEXT NOT NULL,
    "winnerColor" TEXT NOT NULL,
    "winnerSeats" INTEGER NOT NULL,
    "runnerUp" TEXT NOT NULL,
    "runnerUpSeats" INTEGER NOT NULL,
    "turnout" DOUBLE PRECISION NOT NULL,

    CONSTRAINT "StateAssemblyElection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PinCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "districtId" TEXT,
    "constituencyId" TEXT,

    CONSTRAINT "PinCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Election" (
    "id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "startDate" TIMESTAMP(3),
    "endDate" TIMESTAMP(3),
    "totalSeats" INTEGER NOT NULL,
    "turnout" DOUBLE PRECISION,

    CONSTRAINT "Election_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ElectionCandidate" (
    "id" TEXT NOT NULL,
    "electionId" TEXT NOT NULL,
    "constituencyId" TEXT NOT NULL,
    "personId" TEXT NOT NULL,
    "partyId" TEXT NOT NULL,
    "votes" INTEGER NOT NULL,
    "isWinner" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ElectionCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Court" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "jurisdiction" TEXT,
    "stateCode" TEXT,
    "established" INTEGER,
    "establishedOn" TIMESTAMP(3),
    "judges" TEXT,
    "basis" TEXT,
    "description" TEXT,
    "powers" TEXT[],
    "logoUrl" TEXT,
    "mediaUpdatedAt" TIMESTAMP(3),
    "courtCount" TEXT,
    "courtChildren" TEXT[],
    "city" TEXT,
    "states" TEXT[],
    "region" TEXT,
    "benches" TEXT[],
    "sanctioned" INTEGER,
    "notable" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Court_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LandmarkCase" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "citation" TEXT,
    "year" INTEGER NOT NULL,
    "dateDecided" TIMESTAMP(3),
    "courtId" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "significance" TEXT NOT NULL,
    "impact" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LandmarkCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Bill" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "introducedIn" TEXT NOT NULL,
    "introducedBy" TEXT,
    "introducedOn" TIMESTAMP(3),
    "status" TEXT NOT NULL,
    "summary" TEXT,
    "fullTextUrl" TEXT,
    "ministry" TEXT,
    "actId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Bill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Act" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "enactedOn" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Act_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ministry" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "logoUrl" TEXT,
    "mediaUpdatedAt" TIMESTAMP(3),
    "establishedOn" TIMESTAMP(3),
    "abolishedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Ministry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Department" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "ministryId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Department_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Committee" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "formedOn" TIMESTAMP(3) NOT NULL,
    "dissolvedOn" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Committee_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BureaucraticLevel" (
    "id" TEXT NOT NULL,
    "hierarchy" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BureaucraticLevel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GovernanceProcess" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL DEFAULT 'beginner',
    "estimatedTime" TEXT,
    "constitutionalBasis" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GovernanceProcess_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessStep" (
    "id" TEXT NOT NULL,
    "processId" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "actor" TEXT NOT NULL,
    "institution" TEXT NOT NULL DEFAULT '',
    "constitutionalArticle" TEXT,
    "duration" TEXT,
    "isOptional" BOOLEAN NOT NULL DEFAULT false,
    "outcomes" TEXT[],
    "fact" TEXT,
    "options" JSONB,

    CONSTRAINT "ProcessStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TimelineEvent" (
    "id" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "displayDate" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "significance" TEXT NOT NULL,
    "relatedData" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TimelineEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningPath" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "estimatedHours" DOUBLE PRECISION NOT NULL,
    "color" TEXT NOT NULL DEFAULT 'slate',
    "prerequisites" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LearningPath_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LearningModule" (
    "id" TEXT NOT NULL,
    "pathId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "type" TEXT NOT NULL DEFAULT 'explainer',
    "content" TEXT NOT NULL DEFAULT '',
    "estimatedMinutes" INTEGER NOT NULL DEFAULT 30,
    "order" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LearningModule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CitizenAction" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "icon" TEXT NOT NULL,
    "difficulty" TEXT NOT NULL,
    "cost" TEXT NOT NULL,
    "timeline" TEXT NOT NULL,
    "legalBasis" TEXT NOT NULL,
    "template" TEXT,
    "steps" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CitizenAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Writ" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "meaning" TEXT NOT NULL,
    "usage" TEXT NOT NULL,

    CONSTRAINT "Writ_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CivilService" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "exam" TEXT NOT NULL,
    "cadre" TEXT NOT NULL,

    CONSTRAINT "CivilService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IdeologyPosition" (
    "id" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "parties" TEXT[],
    "description" TEXT NOT NULL,
    "order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "IdeologyPosition_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScraperRun" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "jobId" TEXT,
    "status" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),
    "durationMs" INTEGER,
    "recordsProcessed" INTEGER NOT NULL DEFAULT 0,
    "recordsFailed" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "errorStack" TEXT,
    "httpStatus" INTEGER,
    "retryCount" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ScraperRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ObservabilityLog" (
    "id" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "context" JSONB,
    "traceId" TEXT,
    "jobId" TEXT,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ObservabilityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AlertEvent" (
    "id" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "severity" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "context" JSONB,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AlertEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "answer_cards" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "asOf" TEXT NOT NULL,
    "card" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "answer_cards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SourceSnapshot" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "itemCount" INTEGER,
    "fetchedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SourceSnapshot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExternalId" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "system" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "ExternalId_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UpdateRun" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "heldReason" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "UpdateRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeProposal" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "op" TEXT NOT NULL,
    "matchKey" TEXT NOT NULL,
    "entityId" TEXT,
    "before" JSONB,
    "after" JSONB NOT NULL,
    "status" TEXT NOT NULL,
    "failedChecks" TEXT[],
    "candidates" JSONB,
    "person" JSONB,
    "aiGenerated" BOOLEAN NOT NULL DEFAULT false,
    "aiPending" BOOLEAN NOT NULL DEFAULT false,
    "sourceUrl" TEXT NOT NULL,
    "reviewedBy" TEXT,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),

    CONSTRAINT "ChangeProposal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "_ArticleCases" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateTable
CREATE TABLE "_ArticleAmendments" (
    "A" TEXT NOT NULL,
    "B" TEXT NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_email_idx" ON "User"("email");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE INDEX "Account_userId_idx" ON "Account"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Session_sessionToken_key" ON "Session"("sessionToken");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expires_idx" ON "Session"("expires");

-- CreateIndex
CREATE INDEX "ContentFlag_contentType_contentId_idx" ON "ContentFlag"("contentType", "contentId");

-- CreateIndex
CREATE INDEX "ContentFlag_status_createdAt_idx" ON "ContentFlag"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ContentFlag_userId_idx" ON "ContentFlag"("userId");

-- CreateIndex
CREATE INDEX "ContentFlag_reviewedBy_idx" ON "ContentFlag"("reviewedBy");

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_userId_createdAt_idx" ON "AuditLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_resource_resourceId_idx" ON "AuditLog"("resource", "resourceId");

-- CreateIndex
CREATE INDEX "AuditLog_result_createdAt_idx" ON "AuditLog"("result", "createdAt");

-- CreateIndex
CREATE INDEX "MediaAsset_entityType_entityId_idx" ON "MediaAsset"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "MediaAsset_checksum_idx" ON "MediaAsset"("checksum");

-- CreateIndex
CREATE INDEX "MediaAsset_isActive_entityType_idx" ON "MediaAsset"("isActive", "entityType");

-- CreateIndex
CREATE UNIQUE INDEX "MediaAsset_entityType_entityId_mediaType_key" ON "MediaAsset"("entityType", "entityId", "mediaType");

-- CreateIndex
CREATE UNIQUE INDEX "DataSource_name_key" ON "DataSource"("name");

-- CreateIndex
CREATE INDEX "DataProvenance_entityType_entityId_idx" ON "DataProvenance"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "DataProvenance_sourceId_idx" ON "DataProvenance"("sourceId");

-- CreateIndex
CREATE INDEX "EntityEvent_entityType_entityId_idx" ON "EntityEvent"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "EntityEvent_timestamp_idx" ON "EntityEvent"("timestamp");

-- CreateIndex
CREATE UNIQUE INDEX "ConstitutionPart_number_key" ON "ConstitutionPart"("number");

-- CreateIndex
CREATE UNIQUE INDEX "ConstitutionArticle_number_key" ON "ConstitutionArticle"("number");

-- CreateIndex
CREATE INDEX "ConstitutionArticle_category_idx" ON "ConstitutionArticle"("category");

-- CreateIndex
CREATE INDEX "ConstitutionArticle_partId_idx" ON "ConstitutionArticle"("partId");

-- CreateIndex
CREATE UNIQUE INDEX "Amendment_number_key" ON "Amendment"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Schedule_number_key" ON "Schedule"("number");

-- CreateIndex
CREATE UNIQUE INDEX "Institution_slug_key" ON "Institution"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Institution_name_key" ON "Institution"("name");

-- CreateIndex
CREATE INDEX "Institution_branch_level_idx" ON "Institution"("branch", "level");

-- CreateIndex
CREATE INDEX "Institution_slug_idx" ON "Institution"("slug");

-- CreateIndex
CREATE INDEX "Institution_parentId_idx" ON "Institution"("parentId");

-- CreateIndex
CREATE INDEX "Position_institutionId_idx" ON "Position"("institutionId");

-- CreateIndex
CREATE INDEX "Tenure_personId_idx" ON "Tenure"("personId");

-- CreateIndex
CREATE INDEX "Tenure_positionId_idx" ON "Tenure"("positionId");

-- CreateIndex
CREATE INDEX "Tenure_positionId_startDate_endDate_idx" ON "Tenure"("positionId", "startDate", "endDate");

-- CreateIndex
CREATE INDEX "Tenure_personId_startDate_idx" ON "Tenure"("personId", "startDate");

-- CreateIndex
CREATE UNIQUE INDEX "Tenure_personId_positionId_startDate_key" ON "Tenure"("personId", "positionId", "startDate");

-- CreateIndex
CREATE INDEX "Person_stateCode_chamber_idx" ON "Person"("stateCode", "chamber");

-- CreateIndex
CREATE INDEX "Person_partyId_idx" ON "Person"("partyId");

-- CreateIndex
CREATE INDEX "PersonPartyHistory_personId_idx" ON "PersonPartyHistory"("personId");

-- CreateIndex
CREATE INDEX "PersonPartyHistory_partyId_idx" ON "PersonPartyHistory"("partyId");

-- CreateIndex
CREATE INDEX "PersonPartyHistory_personId_validFrom_validTo_idx" ON "PersonPartyHistory"("personId", "validFrom", "validTo");

-- CreateIndex
CREATE INDEX "PersonRole_personId_idx" ON "PersonRole"("personId");

-- CreateIndex
CREATE INDEX "PersonRole_validFrom_validTo_idx" ON "PersonRole"("validFrom", "validTo");

-- CreateIndex
CREATE INDEX "PersonRole_personId_validFrom_validTo_idx" ON "PersonRole"("personId", "validFrom", "validTo");

-- CreateIndex
CREATE INDEX "PersonRole_institutionId_idx" ON "PersonRole"("institutionId");

-- CreateIndex
CREATE INDEX "PersonRole_committeeId_idx" ON "PersonRole"("committeeId");

-- CreateIndex
CREATE UNIQUE INDEX "PoliticalParty_name_key" ON "PoliticalParty"("name");

-- CreateIndex
CREATE UNIQUE INDEX "PoliticalParty_abbreviation_key" ON "PoliticalParty"("abbreviation");

-- CreateIndex
CREATE UNIQUE INDEX "StateUT_name_key" ON "StateUT"("name");

-- CreateIndex
CREATE UNIQUE INDEX "StateUT_code_key" ON "StateUT"("code");

-- CreateIndex
CREATE INDEX "District_stateId_idx" ON "District"("stateId");

-- CreateIndex
CREATE INDEX "Constituency_stateCode_type_idx" ON "Constituency"("stateCode", "type");

-- CreateIndex
CREATE UNIQUE INDEX "Constituency_name_stateCode_type_key" ON "Constituency"("name", "stateCode", "type");

-- CreateIndex
CREATE INDEX "ElectionResult_year_type_idx" ON "ElectionResult"("year", "type");

-- CreateIndex
CREATE INDEX "ElectionResult_constituencyId_idx" ON "ElectionResult"("constituencyId");

-- CreateIndex
CREATE INDEX "ElectionResult_winnerId_idx" ON "ElectionResult"("winnerId");

-- CreateIndex
CREATE UNIQUE INDEX "ElectionSummary_year_type_key" ON "ElectionSummary"("year", "type");

-- CreateIndex
CREATE INDEX "PartyElectionResult_year_type_idx" ON "PartyElectionResult"("year", "type");

-- CreateIndex
CREATE UNIQUE INDEX "PartyElectionResult_year_type_party_key" ON "PartyElectionResult"("year", "type", "party");

-- CreateIndex
CREATE INDEX "StateElectionResult_year_type_idx" ON "StateElectionResult"("year", "type");

-- CreateIndex
CREATE UNIQUE INDEX "StateElectionResult_year_type_state_key" ON "StateElectionResult"("year", "type", "state");

-- CreateIndex
CREATE INDEX "StateAssemblyElection_year_idx" ON "StateAssemblyElection"("year");

-- CreateIndex
CREATE UNIQUE INDEX "StateAssemblyElection_state_year_key" ON "StateAssemblyElection"("state", "year");

-- CreateIndex
CREATE UNIQUE INDEX "PinCode_code_key" ON "PinCode"("code");

-- CreateIndex
CREATE INDEX "PinCode_code_idx" ON "PinCode"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Election_year_type_key" ON "Election"("year", "type");

-- CreateIndex
CREATE INDEX "ElectionCandidate_electionId_idx" ON "ElectionCandidate"("electionId");

-- CreateIndex
CREATE INDEX "ElectionCandidate_constituencyId_idx" ON "ElectionCandidate"("constituencyId");

-- CreateIndex
CREATE INDEX "ElectionCandidate_personId_idx" ON "ElectionCandidate"("personId");

-- CreateIndex
CREATE INDEX "ElectionCandidate_partyId_idx" ON "ElectionCandidate"("partyId");

-- CreateIndex
CREATE UNIQUE INDEX "Court_name_key" ON "Court"("name");

-- CreateIndex
CREATE INDEX "LandmarkCase_courtId_idx" ON "LandmarkCase"("courtId");

-- CreateIndex
CREATE INDEX "LandmarkCase_year_idx" ON "LandmarkCase"("year");

-- CreateIndex
CREATE UNIQUE INDEX "Bill_actId_key" ON "Bill"("actId");

-- CreateIndex
CREATE INDEX "Bill_status_type_idx" ON "Bill"("status", "type");

-- CreateIndex
CREATE UNIQUE INDEX "Ministry_name_key" ON "Ministry"("name");

-- CreateIndex
CREATE INDEX "Department_ministryId_idx" ON "Department"("ministryId");

-- CreateIndex
CREATE INDEX "BureaucraticLevel_hierarchy_idx" ON "BureaucraticLevel"("hierarchy");

-- CreateIndex
CREATE UNIQUE INDEX "BureaucraticLevel_hierarchy_level_key" ON "BureaucraticLevel"("hierarchy", "level");

-- CreateIndex
CREATE UNIQUE INDEX "GovernanceProcess_slug_key" ON "GovernanceProcess"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "GovernanceProcess_name_key" ON "GovernanceProcess"("name");

-- CreateIndex
CREATE INDEX "TimelineEvent_category_date_idx" ON "TimelineEvent"("category", "date");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPath_slug_key" ON "LearningPath"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "LearningPath_title_key" ON "LearningPath"("title");

-- CreateIndex
CREATE UNIQUE INDEX "CitizenAction_slug_key" ON "CitizenAction"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "Writ_name_key" ON "Writ"("name");

-- CreateIndex
CREATE UNIQUE INDEX "CivilService_name_key" ON "CivilService"("name");

-- CreateIndex
CREATE UNIQUE INDEX "IdeologyPosition_position_key" ON "IdeologyPosition"("position");

-- CreateIndex
CREATE INDEX "ScraperRun_source_startedAt_idx" ON "ScraperRun"("source", "startedAt");

-- CreateIndex
CREATE INDEX "ScraperRun_status_startedAt_idx" ON "ScraperRun"("status", "startedAt");

-- CreateIndex
CREATE INDEX "ObservabilityLog_level_createdAt_idx" ON "ObservabilityLog"("level", "createdAt");

-- CreateIndex
CREATE INDEX "ObservabilityLog_source_createdAt_idx" ON "ObservabilityLog"("source", "createdAt");

-- CreateIndex
CREATE INDEX "ObservabilityLog_traceId_idx" ON "ObservabilityLog"("traceId");

-- CreateIndex
CREATE INDEX "AlertEvent_rule_createdAt_idx" ON "AlertEvent"("rule", "createdAt");

-- CreateIndex
CREATE INDEX "AlertEvent_severity_resolvedAt_idx" ON "AlertEvent"("severity", "resolvedAt");

-- CreateIndex
CREATE UNIQUE INDEX "answer_cards_key_key" ON "answer_cards"("key");

-- CreateIndex
CREATE UNIQUE INDEX "answer_cards_slug_key" ON "answer_cards"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "SourceSnapshot_source_key_key" ON "SourceSnapshot"("source", "key");

-- CreateIndex
CREATE INDEX "ExternalId_entityType_entityId_idx" ON "ExternalId"("entityType", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalId_system_value_key" ON "ExternalId"("system", "value");

-- CreateIndex
CREATE INDEX "UpdateRun_source_startedAt_idx" ON "UpdateRun"("source", "startedAt");

-- CreateIndex
CREATE INDEX "ChangeProposal_status_createdAt_idx" ON "ChangeProposal"("status", "createdAt");

-- CreateIndex
CREATE INDEX "ChangeProposal_entityType_entityId_idx" ON "ChangeProposal"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "ChangeProposal_source_matchKey_idx" ON "ChangeProposal"("source", "matchKey");

-- CreateIndex
CREATE UNIQUE INDEX "_ArticleCases_AB_unique" ON "_ArticleCases"("A", "B");

-- CreateIndex
CREATE INDEX "_ArticleCases_B_index" ON "_ArticleCases"("B");

-- CreateIndex
CREATE UNIQUE INDEX "_ArticleAmendments_AB_unique" ON "_ArticleAmendments"("A", "B");

-- CreateIndex
CREATE INDEX "_ArticleAmendments_B_index" ON "_ArticleAmendments"("B");

-- AddForeignKey
ALTER TABLE "Account" ADD CONSTRAINT "Account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContentFlag" ADD CONSTRAINT "ContentFlag_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DataProvenance" ADD CONSTRAINT "DataProvenance_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConstitutionArticle" ADD CONSTRAINT "ConstitutionArticle_partId_fkey" FOREIGN KEY ("partId") REFERENCES "ConstitutionPart"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Institution" ADD CONSTRAINT "Institution_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "Institution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Position" ADD CONSTRAINT "Position_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenure" ADD CONSTRAINT "Tenure_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Tenure" ADD CONSTRAINT "Tenure_positionId_fkey" FOREIGN KEY ("positionId") REFERENCES "Position"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Person" ADD CONSTRAINT "Person_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "PoliticalParty"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonPartyHistory" ADD CONSTRAINT "PersonPartyHistory_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonPartyHistory" ADD CONSTRAINT "PersonPartyHistory_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "PoliticalParty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonRole" ADD CONSTRAINT "PersonRole_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonRole" ADD CONSTRAINT "PersonRole_institutionId_fkey" FOREIGN KEY ("institutionId") REFERENCES "Institution"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PersonRole" ADD CONSTRAINT "PersonRole_committeeId_fkey" FOREIGN KEY ("committeeId") REFERENCES "Committee"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "District" ADD CONSTRAINT "District_stateId_fkey" FOREIGN KEY ("stateId") REFERENCES "StateUT"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Constituency" ADD CONSTRAINT "Constituency_stateCode_fkey" FOREIGN KEY ("stateCode") REFERENCES "StateUT"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionResult" ADD CONSTRAINT "ElectionResult_constituencyId_fkey" FOREIGN KEY ("constituencyId") REFERENCES "Constituency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionResult" ADD CONSTRAINT "ElectionResult_winnerId_fkey" FOREIGN KEY ("winnerId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PinCode" ADD CONSTRAINT "PinCode_districtId_fkey" FOREIGN KEY ("districtId") REFERENCES "District"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PinCode" ADD CONSTRAINT "PinCode_constituencyId_fkey" FOREIGN KEY ("constituencyId") REFERENCES "Constituency"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionCandidate" ADD CONSTRAINT "ElectionCandidate_electionId_fkey" FOREIGN KEY ("electionId") REFERENCES "Election"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionCandidate" ADD CONSTRAINT "ElectionCandidate_constituencyId_fkey" FOREIGN KEY ("constituencyId") REFERENCES "Constituency"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionCandidate" ADD CONSTRAINT "ElectionCandidate_personId_fkey" FOREIGN KEY ("personId") REFERENCES "Person"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ElectionCandidate" ADD CONSTRAINT "ElectionCandidate_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "PoliticalParty"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LandmarkCase" ADD CONSTRAINT "LandmarkCase_courtId_fkey" FOREIGN KEY ("courtId") REFERENCES "Court"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Bill" ADD CONSTRAINT "Bill_actId_fkey" FOREIGN KEY ("actId") REFERENCES "Act"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Department" ADD CONSTRAINT "Department_ministryId_fkey" FOREIGN KEY ("ministryId") REFERENCES "Ministry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessStep" ADD CONSTRAINT "ProcessStep_processId_fkey" FOREIGN KEY ("processId") REFERENCES "GovernanceProcess"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LearningModule" ADD CONSTRAINT "LearningModule_pathId_fkey" FOREIGN KEY ("pathId") REFERENCES "LearningPath"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeProposal" ADD CONSTRAINT "ChangeProposal_runId_fkey" FOREIGN KEY ("runId") REFERENCES "UpdateRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleCases" ADD CONSTRAINT "_ArticleCases_A_fkey" FOREIGN KEY ("A") REFERENCES "ConstitutionArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleCases" ADD CONSTRAINT "_ArticleCases_B_fkey" FOREIGN KEY ("B") REFERENCES "LandmarkCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleAmendments" ADD CONSTRAINT "_ArticleAmendments_A_fkey" FOREIGN KEY ("A") REFERENCES "Amendment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "_ArticleAmendments" ADD CONSTRAINT "_ArticleAmendments_B_fkey" FOREIGN KEY ("B") REFERENCES "ConstitutionArticle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

