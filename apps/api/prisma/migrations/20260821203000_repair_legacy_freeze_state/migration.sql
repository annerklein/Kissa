-- Repair freeze bookkeeping that the two-pool migration could not infer from a
-- column default.

-- 1. Bags that were already frozen when frozenBankedDays was introduced took
--    the column default of 0, discarding the freeze time their frozen coffee
--    had already banked in totalFrozenDays across earlier cycles. That makes
--    the frozen pool report an age older than it is: a bag roasted 94 days
--    before it was frozen, with 61 days already banked, read as 94 days off
--    roast instead of 33.
--
--    Only rows still frozen need this. freezeBag() floors the credit at the
--    ambient pool's own credit for every freeze from here on, and a thawed bag
--    carries its credit in totalFrozenDays.
UPDATE "Bag"
SET "frozenBankedDays" = "totalFrozenDays"
WHERE "frozenAt" IS NOT NULL
  AND "frozenBankedDays" < "totalFrozenDays";

-- 2. Under the previous model a partial freeze was recorded as a bare
--    frozenGrams marker with no frozenAt, and that marker could outlive the
--    bag being marked finished. A finished bag holds no coffee, frozen or
--    otherwise, so clear the leftover so it cannot be read as a frozen pool.
UPDATE "Bag"
SET "frozenGrams" = NULL,
    "frozenAt" = NULL,
    "frozenBankedDays" = 0
WHERE "status" = 'FINISHED'
  AND ("frozenGrams" IS NOT NULL OR "frozenAt" IS NOT NULL);
