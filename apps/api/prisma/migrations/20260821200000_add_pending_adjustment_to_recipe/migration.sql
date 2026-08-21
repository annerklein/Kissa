-- Adds a slot for a one-shot recipe adjustment accepted through
-- "Apply for next brew only". Nullable, so existing rows are unaffected.
ALTER TABLE "BeanMethodRecipe" ADD COLUMN "pendingAdjustment" TEXT;
