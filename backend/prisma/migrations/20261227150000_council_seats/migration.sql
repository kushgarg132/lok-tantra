-- Story 10.12: register the Sources of the six Legislative Councils (data only, idempotent; no schema change).
INSERT INTO "DataSource" ("id", "name", "url", "publisher", "urlPattern", "attributionText", "permissionStatus", "fallback")
VALUES
  ('src_council_members_in_ap', 'council-members-in-ap', 'https://apc.neva.gov.in', 'Andhra Pradesh Legislative Council', NULL,
   'Members of the Andhra Pradesh Legislative Council.', 'unknown', 'Manual import of a member JSON typed from the official list (council-members-in-ap takes json)'),
  ('src_council_members_in_br', 'council-members-in-br', 'https://blc.neva.gov.in', 'Bihar Legislative Council', NULL,
   'Members of the Bihar Legislative Council.', 'unknown', 'Manual import of a member JSON typed from the official list (council-members-in-br takes json)'),
  ('src_council_members_in_ka', 'council-members-in-ka', 'https://kla.kar.nic.in', 'Karnataka Legislative Council', NULL,
   'Members of the Karnataka Legislative Council.', 'unknown', 'Manual import of a member JSON typed from the official list (council-members-in-ka takes json)'),
  ('src_council_members_in_mh', 'council-members-in-mh', 'https://mls.org.in', 'Maharashtra Legislative Council', NULL,
   'Members of the Maharashtra Legislative Council.', 'unknown', 'Manual import of a member JSON typed from the official list (council-members-in-mh takes json)'),
  ('src_council_members_in_ts', 'council-members-in-ts', 'https://legislature.telangana.gov.in', 'Telangana Legislative Council', NULL,
   'Members of the Telangana Legislative Council.', 'unknown', 'Manual import of a member JSON typed from the official list (council-members-in-ts takes json)'),
  ('src_council_members_in_up', 'council-members-in-up', 'https://uplc.neva.gov.in', 'Uttar Pradesh Legislative Council', NULL,
   'Members of the Uttar Pradesh Legislative Council.', 'unknown', 'Manual import of a member JSON typed from the official list (council-members-in-up takes json)')
ON CONFLICT ("name") DO NOTHING;
