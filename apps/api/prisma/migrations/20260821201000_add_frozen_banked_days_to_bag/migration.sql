-- Frozen-day credit carried by a bag's frozen pool, so that refreezing keeps
-- the freeze time the coffee had already banked instead of restarting it.
-- Additive with a default, so existing rows are untouched: a bag that has
-- never been refrozen has no banked credit.
ALTER TABLE "Bag" ADD COLUMN "frozenBankedDays" REAL NOT NULL DEFAULT 0;
