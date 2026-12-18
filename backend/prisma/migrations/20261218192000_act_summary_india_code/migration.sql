-- Story 5.9: an Act's plain-language summary (AI, reviewed), and the India Code Source.
ALTER TABLE "Act" ADD COLUMN     "summary" TEXT;

-- The `india-code` adapter's Source. DO NOTHING on an existing row: never overwrite a recorded status or licence.
-- Statutes may be reproduced (Copyright Act 1957, s. 52(1)(q)); no licence text is claimed until the owner records one.
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "permissionStatus")
VALUES ('src_india_code', 'india-code', 'https://indiacode.gov.in', 'India Code (Legislative Department, Ministry of Law and Justice)',
        'https://indiacode.gov.in/handle/{id}', 'open')
ON CONFLICT ("name") DO NOTHING;
