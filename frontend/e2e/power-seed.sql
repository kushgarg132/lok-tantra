-- Holders for e2e/power.spec.ts. Throwaway databases only, after `npm run db:seed:all -w backend`:
--   psql "$DATABASE_URL" -f frontend/e2e/power-seed.sql
INSERT INTO "Person" (id, name, "updatedAt")
SELECT 'e2e-' || n, name, now() FROM (VALUES
  (1, 'Pranab Mukherjee'), (2, 'Ram Nath Kovind'), (3, 'Droupadi Murmu'), (4, 'Narendra Modi'), (5, 'C. P. Radhakrishnan'),
  (6, 'Om Birla'), (7, 'Surya Kant'), (8, 'Gyanesh Kumar'), (9, 'K Sanjay Murthy'), (10, 'T. V. Somanathan')) AS p(n, name)
ON CONFLICT (id) DO NOTHING;
INSERT INTO "Tenure" (id, "personId", "positionId", "startDate", "endDate")
SELECT 'e2e-t' || n, 'e2e-' || n, o.id, s::date, e::date FROM (VALUES
  (1, 'President of India', '2012-07-25', '2017-07-25'), (2, 'President of India', '2017-07-25', '2022-07-25'), (3, 'President of India', '2022-07-25', NULL),
  (4, 'Prime Minister of India', '2014-05-26', NULL), (5, 'Vice President of India', '2025-09-12', NULL), (6, 'Speaker of the Lok Sabha', '2019-06-19', NULL),
  (7, 'Chief Justice of India', '2025-11-24', NULL), (8, 'Chief Election Commissioner of India', '2025-02-19', NULL),
  (9, 'Comptroller and Auditor General of India', '2024-11-21', NULL), (10, 'Cabinet Secretary of India', '2024-08-30', NULL)) AS t(n, title, s, e)
JOIN "Position" o ON o.title = t.title AND o."seatNo" IS NULL
ON CONFLICT (id) DO NOTHING;
