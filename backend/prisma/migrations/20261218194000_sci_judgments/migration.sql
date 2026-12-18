-- Story 5.11: Constitution Bench judgments feed (`sci-judgments`). Additive only.
-- AlterTable
ALTER TABLE "LandmarkCase" ADD COLUMN     "benchSize" INTEGER,
ADD COLUMN     "pdfUrl" TEXT;

-- Register the Source. Judgments are public documents (Copyright Act 1957, s.52(1)(q)(iv)). DO NOTHING on an existing
-- row: never overwrite a recorded status, URL or attribution.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "licence", "attributionText", "permissionStatus", "fallback")
VALUES ('src_sci_judgments', 'sci-judgments', 'https://www.sci.gov.in', 'Supreme Court of India',
        'Court judgment, public document (Copyright Act 1957, s.52(1)(q)(iv))', 'Source: Supreme Court of India (sci.gov.in).',
        'open', 'Manual import of the judgments-by-date results page (/admin/imports)')
ON CONFLICT ("name") DO NOTHING;
