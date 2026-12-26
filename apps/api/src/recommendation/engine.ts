import type { RatingSliders, BrewParameters, Suggestion } from '@kissa/shared';
import { interpretBalance, getExtractionAssessment } from '@kissa/shared';

export interface SuggestionInput {
  method: 'v60' | 'moka';
  sliders: RatingSliders;
  drawdownTime?: number;
  parameters: BrewParameters;
  previousBrews: Array<{
    ratingSliders: RatingSliders | null;
    parameters: BrewParameters | null;
  }>;
}

// Target drawdown times for V60 (in seconds)
const V60_DRAWDOWN_TARGETS = {
  short: 150, // 2:30
  ideal: 180, // 3:00
  long: 210, // 3:30
};

/**
 * Generate brewing suggestions based on rating sliders and brew parameters
 * This is V1 - rule-based heuristics
 */
export function generateSuggestion(input: SuggestionInput): Suggestion {
  const { method, sliders, drawdownTime, parameters } = input;

  const extraction = getExtractionAssessment(sliders);
  const balance = interpretBalance(sliders.balance);

  // V60-specific suggestions
  if (method === 'v60') {
    return generateV60Suggestion(sliders, balance, extraction, drawdownTime, parameters);
  }

  // Moka-specific suggestions
  if (method === 'moka') return generateMokaSuggestion(sliders, balance, extraction, parameters);

  return {
    primary: {
      variable: 'none',
      action: 'Review your brew settings',
      rationale: 'Kissa does not have method-specific suggestions for this brew method yet.',
    },
  };
}

function generateV60Suggestion(
  sliders: RatingSliders,
  balance: 'sour' | 'balanced' | 'bitter',
  extraction: { extraction: 'under' | 'good' | 'over'; confidence: number },
  drawdownTime: number | undefined,
  parameters: BrewParameters
): Suggestion {
  // Check drawdown time
  const hasShortDrawdown = drawdownTime && drawdownTime < V60_DRAWDOWN_TARGETS.short;
  const hasLongDrawdown = drawdownTime && drawdownTime > V60_DRAWDOWN_TARGETS.long;

  // Under-extraction: sour, low sweetness
  if (extraction.extraction === 'under') {
    if (hasShortDrawdown) {
      return {
        primary: {
          variable: 'grind',
          action: 'Grind 2 clicks finer',
          rationale: 'Short drawdown with sour notes suggests under-extraction. Finer grind will slow flow and increase extraction.',
          adjustment: { kind: 'grindClicks', delta: -2 },
        },
        secondary: {
          variable: 'temperature',
          action: `Increase water temp to ${Math.min(100, (parameters.waterTemp ?? 94) + 2)}°C`,
          rationale: 'Higher temperature can help extract more sweetness.',
          adjustment: { kind: 'waterTemp', targetC: Math.min(100, (parameters.waterTemp ?? 94) + 2) },
        },
      };
    }

    // Normal drawdown but still sour
    return {
      primary: {
        variable: 'temperature',
        action: `Increase water temp to ${Math.min(100, (parameters.waterTemp ?? 94) + 2)}°C`,
        rationale: 'Higher temperature extracts more sugars and reduces sourness.',
        adjustment: { kind: 'waterTemp', targetC: Math.min(100, (parameters.waterTemp ?? 94) + 2) },
      },
      secondary: {
        variable: 'grind',
        action: 'Try 1 click finer',
        rationale: 'Finer grind increases contact time and extraction.',
        adjustment: { kind: 'grindClicks', delta: -1 },
      },
    };
  }

  // Over-extraction: bitter, astringent
  if (extraction.extraction === 'over') {
    if (hasLongDrawdown) {
      return {
        primary: {
          variable: 'grind',
          action: 'Grind 2 clicks coarser',
          rationale: 'Long drawdown with bitter notes suggests over-extraction. Coarser grind will speed flow.',
          adjustment: { kind: 'grindClicks', delta: 2 },
        },
        secondary: {
          variable: 'agitation',
          action: 'Reduce agitation/stirring',
          rationale: 'Less agitation reduces extraction of bitter compounds.',
        },
      };
    }

    return {
      primary: {
        variable: 'temperature',
        action: `Decrease water temp to ${Math.max(80, (parameters.waterTemp ?? 96) - 2)}°C`,
        rationale: 'Lower temperature reduces extraction of bitter compounds.',
        adjustment: { kind: 'waterTemp', targetC: Math.max(80, (parameters.waterTemp ?? 96) - 2) },
      },
      secondary: {
        variable: 'grind',
        action: 'Try 1 click coarser',
        rationale: 'Coarser grind reduces surface area and extraction.',
        adjustment: { kind: 'grindClicks', delta: 1 },
      },
    };
  }

  // Good extraction but low clarity
  if (sliders.clarity < 5) {
    return {
      primary: {
        variable: 'grind',
        action: 'Grind 1 click coarser',
        rationale: 'Slightly coarser grind can improve cup clarity.',
        adjustment: { kind: 'grindClicks', delta: 1 },
      },
    };
  }

  // Good extraction but low body
  if (sliders.body < 5) {
    // Tighten by 1 against whatever ratio was actually brewed, rather than
    // hard-coding 16 -> 15, so the advice matches the recipe in front of the user.
    const currentRatio = parameters.ratio || 16;
    const tighterRatio = Math.max(8, currentRatio - 1);
    return {
      primary: {
        variable: 'ratio',
        action: `Try a tighter ratio (${tighterRatio}:1 instead of ${currentRatio}:1)`,
        rationale: 'Less water relative to coffee increases body.',
        adjustment: { kind: 'ratio', target: tighterRatio },
      },
    };
  }

  // Everything is good!
  return {
    primary: {
      variable: 'none',
      action: 'Keep current settings',
      rationale: 'Great extraction! Your current parameters are working well.',
    },
  };
}

function generateMokaSuggestion(
  sliders: RatingSliders,
  balance: 'sour' | 'balanced' | 'bitter',
  extraction: { extraction: 'under' | 'good' | 'over'; confidence: number },
  parameters: BrewParameters
): Suggestion {
  // Under-extraction in Moka is less common but can happen
  if (extraction.extraction === 'under') {
    return {
      primary: {
        variable: 'grind',
        action: 'Grind 2 clicks finer',
        rationale: 'Finer grind will increase extraction and reduce sourness.',
        adjustment: { kind: 'grindClicks', delta: -2 },
      },
      secondary: {
        variable: 'heat',
        action: 'Ensure using pre-heated water in bottom chamber',
        rationale: 'Pre-heated water reduces time on heat and prevents channeling.',
      },
    };
  }

  // Over-extraction: very common in Moka
  if (extraction.extraction === 'over') {
    return {
      primary: {
        variable: 'heat',
        action: 'Remove from heat earlier (when first sputtering)',
        rationale: 'Stopping earlier prevents over-extraction from the last drops.',
      },
      secondary: {
        variable: 'cooling',
        action: 'Run cold water on base immediately after removal',
        rationale: 'Rapid cooling stops extraction and prevents bitter notes.',
      },
    };
  }

  // Bitter but not over-extracted (strong/intense)
  if (balance === 'bitter' && sliders.finish < 6) {
    return {
      primary: {
        variable: 'grind',
        action: 'Grind 1 click coarser',
        rationale: 'Slightly coarser grind reduces intensity and bitterness.',
        adjustment: { kind: 'grindClicks', delta: 1 },
      },
    };
  }

  // Low body in Moka (unusual)
  if (sliders.body < 5) {
    return {
      primary: {
        variable: 'dose',
        action: 'Fill the basket completely without tamping',
        rationale: 'Full basket ensures proper extraction in Moka pot.',
      },
    };
  }

  // Good extraction
  return {
    primary: {
      variable: 'none',
      action: 'Keep current technique',
      rationale: 'Your Moka pot technique is working well!',
    },
  };
}
