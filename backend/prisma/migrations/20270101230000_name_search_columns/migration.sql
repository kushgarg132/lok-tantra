-- Story 12.1: name search reads a stored fold and consonant skeleton instead of computing them for every name in every query.
-- The SQL twins of foldName() and skeleton() in lib/data/name-search.ts; the integration test compares them. Changing one
-- needs a new migration that rebuilds the columns. Additive: no stored value changes, the tables are rewritten once.
CREATE FUNCTION name_fold(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT btrim(regexp_replace(regexp_replace(lower(regexp_replace(normalize($1, NFD), '[\u0300-\u036f\u093c]', '', 'g')),
    '[.''\u2019\u2018`]+', '', 'g'), '[\s,;:"()\[\]/\\_%&\u2013-]+', ' ', 'g'))
$$;
CREATE FUNCTION name_skeleton(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE AS $$
  SELECT regexp_replace(regexp_replace(translate(replace($1, 'x', 'ks'), 'qzw', 'kjv'), '([^ ])[aeiouyhv]+', '\1', 'g'), '(.)\1+', '\1', 'g')
$$;

ALTER TABLE "Person"
  ADD COLUMN "nameFold" TEXT GENERATED ALWAYS AS (name_fold("name")) STORED,
  ADD COLUMN "nameSkeleton" TEXT GENERATED ALWAYS AS (name_skeleton(name_fold("name"))) STORED;
ALTER TABLE "PersonAlias"
  ADD COLUMN "nameFold" TEXT GENERATED ALWAYS AS (name_fold("name")) STORED,
  ADD COLUMN "nameSkeleton" TEXT GENERATED ALWAYS AS (name_skeleton(name_fold("name"))) STORED;
