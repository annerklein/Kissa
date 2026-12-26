import { z } from 'zod';

// ============================================
// SETTINGS & GRINDER STATE
// ============================================

export const SettingsSchema = z.object({
  id: z.string().uuid(),
  defaultServings: z.number().int().min(1).max(10).default(2),
  gramsPerServing: z.number().int().min(5).max(30).default(15),
  displayPreferences: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type Settings = z.infer<typeof SettingsSchema>;

export const SettingsUpdateSchema = SettingsSchema.partial().omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type SettingsUpdate = z.infer<typeof SettingsUpdateSchema>;

export const GrinderStateSchema = z.object({
  id: z.string().uuid(),
  grinderModel: z.string().default('Comandante C40'),
  currentSetting: z.number().min(0).max(99).default(20),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type GrinderState = z.infer<typeof GrinderStateSchema>;

export const GrinderApplySchema = z.object({
  newSetting: z.number().min(0).max(99),
});

export type GrinderApply = z.infer<typeof GrinderApplySchema>;

// ============================================
// ROASTER
// ============================================

export const RoasterSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(100),
  country: z.string().nullable().optional(),
  website: z.string().url().nullable().optional(),
  logoUrl: z.string().nullable().optional(),
  notes: z.string().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type Roaster = z.infer<typeof RoasterSchema>;

export const RoasterCreateSchema = RoasterSchema.omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type RoasterCreate = z.infer<typeof RoasterCreateSchema>;

// ============================================
// BEAN
// ============================================

export const RoastLevelSchema = z.enum([
  'LIGHT',
  'MEDIUM_LIGHT',
  'MEDIUM',
  'MEDIUM_DARK',
  'DARK',
]);

export const BeanSchema = z.object({
  id: z.string().uuid(),
  roasterId: z.string().uuid(),
  name: z.string().min(1).max(100),
  originCountry: z.string().nullable().optional(),
  originRegion: z.string().nullable().optional(),
  varietal: z.string().nullable().optional(),
  process: z.string().nullable().optional(),
  roastLevel: RoastLevelSchema.default('MEDIUM'),
  tastingNotesExpected: z.array(z.string()).nullable().optional(),
  metadata: z.record(z.unknown()).nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type Bean = z.infer<typeof BeanSchema>;

export const BeanCreateSchema = z.object({
  roasterId: z.string().uuid(),
  name: z.string().min(1).max(100),
  originCountry: z.string().optional(),
  originRegion: z.string().optional(),
  varietal: z.string().optional(),
  process: z.string().optional(),
  roastLevel: RoastLevelSchema.default('MEDIUM'),
  tastingNotesExpected: z.array(z.string()).optional(),
});

export type BeanCreate = z.infer<typeof BeanCreateSchema>;

/**
 * Bean update payload.
 *
 * Deliberately NOT `BeanCreateSchema.partial()`. The edit form on the bean
 * detail page submits every field on every save and sends `null` for the ones
 * the user left blank, so a plain `.partial()` (whose optional string fields
 * only accept `string | undefined`) rejected the whole request with a 400 and
 * the rename silently failed.
 *
 * Semantics here:
 *   - key absent  -> leave the column untouched
 *   - key null    -> clear the column
 *   - key present -> set the column
 */
export const BeanUpdateSchema = z.object({
  roasterId: z.string().uuid().optional(),
  name: z.string().min(1).max(100).optional(),
  originCountry: z.string().nullish(),
  originRegion: z.string().nullish(),
  varietal: z.string().nullish(),
  process: z.string().nullish(),
  roastLevel: RoastLevelSchema.optional(),
  tastingNotesExpected: z.array(z.string()).nullish(),
});

export type BeanUpdate = z.infer<typeof BeanUpdateSchema>;

export const BeanWithRoasterSchema = BeanSchema.extend({
  roaster: RoasterSchema,
});

export type BeanWithRoaster = z.infer<typeof BeanWithRoasterSchema>;

// ============================================
// BAG
// ============================================

export const BagStatusSchema = z.enum(['OPEN', 'FINISHED', 'FROZEN']);

export const TubePositionSchema = z.enum(['LEFT', 'MIDDLE', 'RIGHT']);

export const BagSchema = z.object({
  id: z.string().uuid(),
  beanId: z.string().uuid(),
  roastDate: z.coerce.date(),
  openedDate: z.coerce.date().nullable().optional(),
  bagSizeGrams: z.number().int().positive().nullable().optional(),
  remainingGrams: z.number().int().min(0).nullable().optional(),
  status: BagStatusSchema.default('OPEN'),
  isAvailable: z.boolean().default(true),
  tubePosition: TubePositionSchema.nullable().optional(),
  notes: z.string().nullable().optional(),
  frozenAt: z.coerce.date().nullable().optional(),
  totalFrozenDays: z.number().int().min(0).default(0),
  isFrozenBag: z.boolean().default(false),
  frozenGrams: z.number().int().positive().nullable().optional(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type Bag = z.infer<typeof BagSchema>;

export const BagCreateSchema = z.object({
  beanId: z.string().uuid(),
  roastDate: z.coerce.date(),
  openedDate: z.coerce.date().optional(),
  bagSizeGrams: z.number().int().positive().optional(),
  remainingGrams: z.number().int().min(0).nullable().optional(),
  status: BagStatusSchema.default('OPEN'),
  isAvailable: z.boolean().default(true),
  tubePosition: TubePositionSchema.nullable().optional(),
  notes: z.string().optional(),
  frozenAt: z.coerce.date().optional(),
  totalFrozenDays: z.number().int().min(0).optional(),
  isFrozenBag: z.boolean().optional(),
  frozenGrams: z.number().int().positive().nullable().optional(),
});

export type BagCreate = z.infer<typeof BagCreateSchema>;

export const BagUpdateSchema = BagCreateSchema.partial().omit({ beanId: true });

export type BagUpdate = z.infer<typeof BagUpdateSchema>;

// ============================================
// METHOD
// ============================================

export const MethodSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  displayName: z.string(),
  scalingRules: z.record(z.unknown()).nullable().optional(),
  defaultParams: z.record(z.unknown()).nullable().optional(),
  steps: z.array(z.record(z.unknown())).nullable().optional(),
  isActive: z.boolean().default(true),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type Method = z.infer<typeof MethodSchema>;

// ============================================
// BAG METHOD TARGET
// ============================================

export const DialStatusSchema = z.enum(['DIALING_IN', 'STABLE']);

export const BagMethodTargetSchema = z.object({
  id: z.string().uuid(),
  bagId: z.string().uuid(),
  methodId: z.string().uuid(),
  grinderTarget: z.number().nullable().optional(),
  recipeOverrides: z.record(z.unknown()).nullable().optional(),
  dialStatus: DialStatusSchema.default('DIALING_IN'),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type BagMethodTarget = z.infer<typeof BagMethodTargetSchema>;

export const BagMethodTargetUpdateSchema = z.object({
  grinderTarget: z.number().optional(),
  recipeOverrides: z.record(z.unknown()).optional(),
  dialStatus: DialStatusSchema.optional(),
});

export type BagMethodTargetUpdate = z.infer<typeof BagMethodTargetUpdateSchema>;

// ============================================
// BREW LOG
// ============================================

export const RatingSlidersSchema = z.object({
  balance: z.number().min(1).max(10), // 1=sour, 5=balanced, 10=bitter
  sweetness: z.number().min(1).max(10),
  clarity: z.number().min(1).max(10),
  body: z.number().min(1).max(10),
  finish: z.number().min(1).max(10),
});

export type RatingSliders = z.infer<typeof RatingSlidersSchema>;

export const BrewParametersSchema = z.object({
  dose: z.number().positive().optional(),
  water: z.number().positive().optional(),
  ratio: z.number().positive().optional(),
  waterTemp: z.number().min(80).max(100).optional(),
  grindSize: z.number().positive().optional(),
  bloomTime: z.number().positive().optional(),
  bloomRatio: z.number().positive().optional(),
});

export type BrewParameters = z.infer<typeof BrewParametersSchema>;

export const BrewLogSchema = z.object({
  id: z.string().uuid(),
  bagId: z.string().uuid(),
  methodId: z.string().uuid(),
  parameters: BrewParametersSchema.nullable().optional(),
  ratingSliders: RatingSlidersSchema.nullable().optional(),
  drawdownTime: z.number().positive().nullable().optional(),
  computedScore: z.number().min(0).max(10).nullable().optional(),
  tastingNotesActual: z.array(z.string()).nullable().optional(),
  notes: z.string().nullable().optional(),
  suggestionShown: z.record(z.unknown()).nullable().optional(),
  suggestionAccepted: z.boolean().nullable().optional(),
  brewedAt: z.coerce.date(),
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});

export type BrewLog = z.infer<typeof BrewLogSchema>;

export const BrewLogCreateSchema = z.object({
  clientBrewId: z.string().uuid().optional(),
  bagId: z.string().uuid(),
  methodId: z.string().uuid(),
  parameters: BrewParametersSchema.optional(),
  notes: z.string().optional(),
  daysOffRoast: z.number().int().min(0).nullable().optional(),
  /**
   * Take the dose out of the bag's frozen pool instead of the tube. The rest of
   * the freezer keeps its paused clock, and the brew records the frozen pool's
   * age rather than the tube's.
   */
  fromFrozen: z.boolean().optional(),
});

export type BrewLogCreate = z.infer<typeof BrewLogCreateSchema>;

export const BrewLogRatingSchema = z.object({
  ratingSliders: RatingSlidersSchema,
  drawdownTime: z.number().positive().optional(),
  tastingNotesActual: z.array(z.string()).optional(),
  notes: z.string().optional(),
});

export type BrewLogRating = z.infer<typeof BrewLogRatingSchema>;
