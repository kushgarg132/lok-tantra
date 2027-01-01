-- Karnataka, Maharashtra and Telangana publish no current member list we can read: their Councils are typed from Wikipedia
-- (owner's decision, 2027-01-01), and the site must say so.
UPDATE "DataSource" SET
  "url" = v.url, "publisher" = 'Wikipedia', "licence" = 'CC BY-SA 4.0', "permissionStatus" = 'open',
  "attributionText" = 'Members of the ' || v.council || ', from Wikipedia. Not an official list.',
  "fallback" = 'Manual import of a member JSON typed from the official list, once the Council publishes one'
FROM (VALUES
  ('council-members-in-ka', 'https://en.wikipedia.org/wiki/Karnataka_Legislative_Council', 'Karnataka Legislative Council'),
  ('council-members-in-mh', 'https://en.wikipedia.org/wiki/Maharashtra_Legislative_Council', 'Maharashtra Legislative Council'),
  ('council-members-in-ts', 'https://en.wikipedia.org/wiki/Telangana_Legislative_Council', 'Telangana Legislative Council')
) AS v(name, url, council)
WHERE "DataSource"."name" = v.name;
