-- Story 12.10: a PIN area can lie in several constituencies. Any pair the old one-constituency column held (none on 2026-12-26)
-- is moved when its Constituency is linked to a Jurisdiction; the migration stops rather than drop one that is not.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "licence", "attributionText", "permissionStatus", "status", "fallback")
VALUES ('src_pin_areas', 'pin-areas', 'https://www.data.gov.in/catalog/all-india-pincode-boundary-geo-json', 'Department of Posts (data.gov.in), with constituency maps by DataMeet and Shijith P. K.', NULL,
        'Government Open Data License - India; maps CC0 1.0 and Unlicense',
        'PIN code areas: All India Pincode Boundary, Department of Posts, data.gov.in, Government Open Data License - India. Constituency outlines: Arun Ganesh / DataMeet (CC0 1.0); Assam, Jammu & Kashmir and Ladakh by Shijith P. K. (Unlicense).',
        'open', 'static', 'Pick the constituency by State on /me')
ON CONFLICT ("name") DO UPDATE SET
  "url" = EXCLUDED."url", "publisher" = EXCLUDED."publisher", "licence" = EXCLUDED."licence",
  "attributionText" = EXCLUDED."attributionText", "permissionStatus" = EXCLUDED."permissionStatus", "status" = EXCLUDED."status", "fallback" = EXCLUDED."fallback";

-- CreateTable
CREATE TABLE "PinCodeConstituency" (
    "pinCodeId" TEXT NOT NULL,
    "jurisdictionId" TEXT NOT NULL,
    "share" INTEGER NOT NULL,
    "sourceId" TEXT NOT NULL,
    "lastCheckedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PinCodeConstituency_pkey" PRIMARY KEY ("pinCodeId","jurisdictionId")
);

-- CreateIndex
CREATE INDEX "PinCodeConstituency_jurisdictionId_idx" ON "PinCodeConstituency"("jurisdictionId");

-- AddForeignKey
ALTER TABLE "PinCodeConstituency" ADD CONSTRAINT "PinCodeConstituency_pinCodeId_fkey" FOREIGN KEY ("pinCodeId") REFERENCES "PinCode"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PinCodeConstituency" ADD CONSTRAINT "PinCodeConstituency_jurisdictionId_fkey" FOREIGN KEY ("jurisdictionId") REFERENCES "Jurisdiction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PinCodeConstituency" ADD CONSTRAINT "PinCodeConstituency_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "DataSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

INSERT INTO "PinCodeConstituency" ("pinCodeId", "jurisdictionId", "share", "sourceId", "lastCheckedAt")
SELECT p."id", c."jurisdictionId", 100, 'src_pin_areas', CURRENT_TIMESTAMP
FROM "PinCode" p JOIN "Constituency" c ON c."id" = p."constituencyId" WHERE c."jurisdictionId" IS NOT NULL;

DO $$ BEGIN
  IF (SELECT count(*) FROM "PinCode" WHERE "constituencyId" IS NOT NULL) <> (SELECT count(*) FROM "PinCodeConstituency") THEN
    RAISE EXCEPTION 'PinCode rows whose Constituency has no Jurisdiction: link them first';
  END IF;
END $$;

-- AlterTable
ALTER TABLE "PinCode" DROP CONSTRAINT "PinCode_constituencyId_fkey";
ALTER TABLE "PinCode" DROP COLUMN "constituencyId";
