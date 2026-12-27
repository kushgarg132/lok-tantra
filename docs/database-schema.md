# Database & Graph Schema

LokTantra uses a dual-database architecture: **PostgreSQL** as the absolute source of truth for all structured entity data, and **Neo4j** as a derived, read-optimized graph projection for complex relationship traversal.

---

## 1. PostgreSQL Schema (Prisma ORM)

The schema (`prisma/schema.prisma`) is divided into domain groups. All models use CUID primary keys.

### 1.1 Auth Domain

| Model | Purpose |
|-------|---------|
| `User` | Platform user (Google OAuth or email/password). Roles: `USER`, `RESEARCHER`, `MODERATOR`, `ADMIN`. |
| `Account` | OAuth provider account linked to a User. |
| `Session` | Unused since Story 6.3 (sessions are the backend's `lt_session` JWT); kept from the NextAuth schema. |
| `VerificationToken` | Email verification tokens. |

**Key indexes**: `User(email)` unique, `User(role)`, `Account(userId)`, `Session(userId)`, `Session(expires)`.

---

### 1.2 Moderation & Audit

| Model | Purpose |
|-------|---------|
| `ContentFlag` | User-reported issues with AI responses, articles, or search results. Statuses: `PENDING`, `REVIEWING`, `RESOLVED_VALID`, `RESOLVED_INVALID`, `ESCALATED`. |
| `AuditLog` | Immutable event log for all significant platform actions (sign-in, flag creation, admin changes). |

**Key indexes**: `ContentFlag(contentType, contentId)`, `ContentFlag(status, createdAt)`, `ContentFlag(userId)`, `ContentFlag(reviewedBy)`, `AuditLog(action, createdAt)`, `AuditLog(userId, createdAt)`, `AuditLog(resource, resourceId)`.

**Cascade rules**: `ContentFlag.userId` → `onDelete: SetNull` (flags survive user deletion). `AuditLog.userId` → `onDelete: SetNull`.

---

### 1.3 Media Assets

| Model | Purpose |
|-------|---------|
| `MediaAsset` | Stores profile photos, logos, and banners for entities. Variants (thumb, avatar, card, original) stored as JSON. |

**Unique**: `(entityType, entityId, mediaType)` — one active asset per type per entity.  
**Key indexes**: `(entityType, entityId)`, `checksum`, `(isActive, entityType)`.

---

### 1.4 Data Provenance

| Model | Purpose |
|-------|---------|
| `Source` (table `DataSource`) | Source register (Story 8.4, D11): one row per adapter id (`name`), with base `url`, `publisher`, `urlPattern`, `licence`, `attributionText`, `permissionStatus` (open / granted / pending / unknown), `fallback`, and `lastFetchedAt` / `fetchCount` written on every successful run. |
| `PersonAlias` | Other spellings of a Person's name with `lang` (BCP 47) and `script` (ISO 15924), unique per (person, name, lang); `Person.name` stays as the primary Source spells it (P8). |
| `Suppression` | A hidden Fact (Story 8.5, D14): `entityType` (Prisma model name), `entityId`, `field` (a field name or `*` for the whole row; `Person.name` counts as `*`), `reason`, `noticeRef`, `createdBy`, `createdAt`; unique per (entityType, entityId, field), no FK (polymorphic). Read only by `lib/data/suppression.ts`; every Fact reader applies it. Deleting the row is the undo. |
| `DataProvenance` | **Deprecated** (Story 8.4): entity-level legacy provenance, still written by the updater applier and summarised by `getProvenanceSummary()`, never shown. New code reads the row-level columns below. |
| `EntityEvent` | Append-only event log for entity mutations (event sourcing). |

Row-level provenance (Story 8.4): `Tenure.sourceId`, `sourceUpdatedAt` (the Source's own change date, null when it publishes none), `lastCheckedAt` (last completed fetch-and-compare that confirmed the row; null for seeded Tenures), `sourceUrl` (Story 9.2, also on `Vacancy`: the document the last write came from, linked instead of the Source's base URL); `Person.fieldProvenance` (JSON `FieldProvenance`, incl. `photo: { licence, author, url }`). Reads go through `backend/src/lib/data/provenance.ts`, which returns the P1 `Provenance` and `freshness()` from `shared/src/freshness.ts` (CV-PRD §6.3 thresholds).

**Key indexes**: `DataProvenance(entityType, entityId)`, `DataProvenance(sourceId)`, `Tenure(sourceId)`, `PersonAlias(personId)`, `PersonAlias(name)`, `Suppression(entityType)`, `EntityEvent(entityType, entityId)`, `EntityEvent(timestamp)`.

---

### 1.5 Constitutional Domain

| Model | Purpose |
|-------|---------|
| `ConstitutionPart` | Top-level parts of the Constitution (e.g., Part III: Fundamental Rights). |
| `ConstitutionArticle` | Individual articles with full text, explanations, category, and amendment/case relations. |
| `Amendment` | Constitutional amendments with their affected articles (M2M). |
| `Schedule` | The 12 schedules of the Constitution. |

**Key indexes**: `ConstitutionArticle(category)`, `ConstitutionArticle(partId)`.  
**Temporal fields**: `validFrom`, `validTo` on `ConstitutionArticle` (for tracking article validity through amendments).

---

### 1.6 Institutional Domain

| Model | Purpose |
|-------|---------|
| `Institution` | Any governmental body — branch, department, tribunal, or commission. Self-referential (parent/children) to build the hierarchy tree. |
| `Position` | An Office or a seat, with Layer, Tier and Jurisdiction. Offices come from `backend/prisma/data/office-catalogue.json` (Story 9.1, `catalogueKey`); seats from Story 8.3 (`seatNo`) and, for the 4,123 Assembly Constituencies (`AC-IN-xx-<no>`), from `npm run db:seed:assembly-seats` (Story 10.2, `prisma/data/eci/assembly-constituencies.json`). Multi-holder Offices (ministers by rank, judges, Secretaries) are one Position with several open Tenures. |
| `Portfolio` | A ministry or Department held during a Tenure, dated; a reshuffle closes the row (Story 9.1). |

**Key indexes**: `Institution(branch, level)`, `Institution(slug)`, `Institution(parentId)`.  
**Note**: holders are `Tenure` rows, not a column on `Position`; an Office can have several open Tenures (story 9.1 D-1).

---

### 1.7 People & Temporal Roles

| Model | Purpose |
|-------|---------|
| `Person` | Any politician, judge, or bureaucrat. Carries profile JSON; declared assets and cases are in `Affidavit`. |
| `PersonPartyHistory` | Temporal record of party memberships (supports tracking defections). |
| `PersonRole` | Temporal record of institutional roles a person has held. |

**Key indexes**:
- `Person(stateCode, chamber)`, `Person(partyId)`
- `PersonPartyHistory(personId)`, `PersonPartyHistory(partyId)`, `PersonPartyHistory(personId, validFrom, validTo)` ← composite temporal
- `PersonRole(personId)`, `PersonRole(validFrom, validTo)`, `PersonRole(personId, validFrom, validTo)` ← composite temporal, `PersonRole(institutionId)`, `PersonRole(committeeId)`

**Cascade rules**:
- `PersonPartyHistory.personId` → `onDelete: Cascade` (party history deleted with person)
- `PersonPartyHistory.partyId` → `onDelete: Restrict` (party cannot be deleted if members have history)
- `PersonRole.personId` → `onDelete: Cascade`
- `PersonRole.institutionId` → `onDelete: SetNull` (role survives institution deletion)
- `PersonRole.committeeId` → `onDelete: SetNull`

---

### 1.8 Political Parties

| Model | Purpose |
|-------|---------|
| `PoliticalParty` | Party profile with ideology, color, symbol, current seat data. |

**Unique**: `name`, `abbreviation`.  
**Temporal fields**: `foundedOn`, `disbandedOn`.

---

### 1.9 Elections & Geography

| Model | Purpose |
|-------|---------|
| `StateUT` | All 28 states and 8 Union Territories with seat allocations. |
| `District` | Legacy row of a district; `jurisdictionId` links its `LGD-<code>` Jurisdiction, which holds the facts (Story 11.1). |
| `Constituency` | Electoral boundaries (Lok Sabha, Vidhan Sabha, Rajya Sabha, Vidhan Parishad). |
| `DistrictConstituency` | The Districts an AC or PC lies in, many-to-many between two `Jurisdiction` rows, with Source and URL (Story 11.2). |
| `PinCode` | A PIN code; `districtId` is empty: no Source for it yet (Story 11.1). |
| `PinCodeConstituency` | The constituencies a PIN area lies in, with the percent of the area and the Source (Story 12.10). Loaded by `npm run db:seed:pin-codes` from `prisma/data/pin-constituencies.json`. |
| `ElectionResult` | Constituency-level election results (legacy model — winner, votes, turnout, margin). |
| `ElectionSummary` | Macro election statistics per election (total seats, winner, turnout). |
| `PartyElectionResult` | Party-level seat and vote-share data per election year. |
| `Election` | Comprehensive election event model (new). |
| `CandidateRecord` | One person's candidacy in one seat of one Election: party as the Source writes it, votes, vote share, result (`won`, `lost`, empty until declared) and row-level provenance (Story 10.3). `status` is `contested`, `withdrawn`, `rejected` or `nota` (Story 10.7): only `contested` rows are candidates, and the NOTA row, one per seat and Election, is the only one without a Person. Unique per Election, constituency (`Jurisdiction`) and Person, so a later election never replaces an earlier one. |
| `Affidavit` | What a candidate declared for one Election, 1:1 with `CandidateRecord` (Story 10.4): total assets and liabilities in rupees, education, declared case count, filing URL, row-level provenance. |
| `AffidavitCase` | One case as declared in an `Affidavit`, in its order. Read only in `lib/data/affidavit.ts` (P6). |
| `GroupCandidate` (view) | What group tables may read about members and their candidacies: no column about cases. Created by migration `20261227120000_affidavit`; Prisma does not manage it. |

**Key indexes**: `District(stateId)`, `Constituency(stateCode, type)`, `ElectionResult(year, type)`, `ElectionResult(constituencyId)`, `ElectionResult(winnerId)`, `CandidateRecord(electionId, jurisdictionId, personId)` (unique), `CandidateRecord(personId)`, `CandidateRecord(jurisdictionId)`, `CandidateRecord(sourceId)`.

**Cascade rules**: `CandidateRecord` uses `onDelete: Restrict` on Person, Election and Jurisdiction — historical election data must not be orphaned.

---

### 1.10 Judiciary

| Model | Purpose |
|-------|---------|
| `Court` | Judicial body (Supreme Court, High Courts, Tribunals). |
| `LandmarkCase` | Supreme Court and High Court landmark decisions with M2M links to interpreted articles. `benchSize` and `pdfUrl` (Story 5.11) are set for Constitution Bench judgments from the `sci-judgments` feed (`ExternalId` system `sci`). |
| `Writ` | Types of constitutional writs (Habeas Corpus, Mandamus, etc.). |

**Key indexes**: `LandmarkCase(courtId)`, `LandmarkCase(year)`.  
**Cascade rules**: `LandmarkCase.courtId` → `onDelete: Restrict` (cases cannot be orphaned if court record changes).

---

### 1.11 Legislation

| Model | Purpose |
|-------|---------|
| `Bill` | Tracks proposed legislation through Parliament. |
| `Act` | Enacted law derived from a Bill. |

**Key indexes**: `Bill(status, type)`.

---

### 1.12 Ministries & Bureaucracy

| Model | Purpose |
|-------|---------|
| `Ministry` | Union or State Ministry. |
| `Department` | Sub-division of a Ministry. |
| `Committee` | Parliamentary or executive committee. |
| `BureaucraticLevel` | IAS hierarchy levels (Secretary, Additional Secretary, etc.). |

**Key indexes**: `Department(ministryId)`.  
**Cascade rules**: `Department.ministryId` → `onDelete: Cascade`.

---

### 1.13 Governance Processes, Timeline, Learning, Citizen Action

| Model | Purpose |
|-------|---------|
| `GovernanceProcess` | Step-by-step civic process (e.g., "How a Bill becomes an Act"). |
| `ProcessStep` | Individual step within a process (cascades with process). |
| `TimelineEvent` | Historical political events with date, category, significance. |
| `LearningPath` | Structured learning tracks with modules (cascades). |
| `LearningModule` | Individual learning unit within a path. |
| `CitizenAction` | RTI, PIL, grievance guide entry. |

**Key indexes**: `TimelineEvent(category, date)`.

---

### 1.14 Observability

| Model | Purpose |
|-------|---------|
| `ScraperRun` | Tracks each ETL run per source (status, duration, records processed). |
| `ObservabilityLog` | Structured log entries (mirrored to Redis for real-time streaming). |

---

## 2. Indexing Strategy Summary

All foreign key columns are indexed (PostgreSQL does not auto-index FKs unlike MySQL). Key compound indexes:

| Purpose | Index |
|---------|-------|
| Temporal role queries | `PersonRole(personId, validFrom, validTo)` |
| Temporal party queries | `PersonPartyHistory(personId, validFrom, validTo)` |
| Election filtering | `ElectionResult(year, type)`, `PartyElectionResult` unique `(year, type, party)` |
| Institution tree traversal | `Institution(branch, level)`, `Institution(parentId)` |
| Content moderation | `ContentFlag(status, createdAt)`, `ContentFlag(contentType, contentId)` |
| Audit trail | `AuditLog(action, createdAt)`, `AuditLog(userId, createdAt)` |
| Timeline browsing | `TimelineEvent(category, date)` |

---

## 3. Cascade Rules Summary

| Relation | Rule | Reason |
|----------|------|--------|
| `Account → User` | Cascade | OAuth accounts exist only for their user |
| `Session → User` | Cascade | Sessions are user-owned |
| `ContentFlag.userId` | SetNull | Flags survive user deletion (moderation record kept) |
| `AuditLog.userId` | SetNull | Audit trail preserved after user deletion |
| `PersonRole → Person` | Cascade | Role history meaningless without the person |
| `PersonRole.institutionId` | SetNull | Roles survive institution reorganisation |
| `PersonPartyHistory → Person` | Cascade | Party history meaningless without the person |
| `PersonPartyHistory → Party` | Restrict | Party cannot be deleted while members have history |
| `CandidateRecord → Person, Election, Jurisdiction` | Restrict | Historical electoral records are immutable |
| `Affidavit → CandidateRecord` | Restrict | A candidacy with an affidavit cannot be deleted |
| `AffidavitCase → Affidavit` | Cascade | A declared case is part of its affidavit |
| `LandmarkCase → Court` | Restrict | Cases cannot be orphaned if court data changes |
| `Department → Ministry` | Cascade | Departments are sub-units of their ministry |
| `ProcessStep → GovernanceProcess` | Cascade | Steps are meaningless without the process |
| `LearningModule → LearningPath` | Cascade | Modules belong entirely to their path |

---

## 4. Soft Deletes (Planned)

Historical civic data should never be hard-deleted. The following models are candidates for a `deletedAt DateTime?` soft-delete pattern:

- `Person`, `Institution`, `PoliticalParty`
- `Amendment`, `LandmarkCase`, `Bill`, `Act`
- `ElectionResult`, `CandidateRecord`, `Election`

This will be implemented as part of the Phase 2 performance sprint (see [AUDIT.md](../AUDIT.md)).

---

## 5. Neo4j Graph Schema

See [graph-ontology.md](graph-ontology.md) for the full Neo4j node label definitions, edge types, Cypher query patterns, and required index creation statements.

**Synchronization**: Neo4j is currently seeded manually from PostgreSQL data. Automated real-time sync via Redis event bus is planned for Phase 3.
