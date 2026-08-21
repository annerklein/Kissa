-- Records whether a brew's dose came out of the freezer rather than the tube,
-- so brew history stays truthful about which coffee was used and how old it was.
-- Additive with a default: every existing brew was an ambient brew.
ALTER TABLE "BrewLog" ADD COLUMN "brewedFromFrozen" BOOLEAN NOT NULL DEFAULT 0;
