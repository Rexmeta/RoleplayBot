import { describe, it, expect } from 'vitest';
import { EXTERNAL_SCENARIO_DEFINITIONS } from '../../server/data/externalScenarioDefinitions';
import { buildExternalScenarioRow } from '../../server/scripts/seedExternalScenarios';

describe('external connection scenarios', () => {
  it('defines nine scenarios with unique ids', () => {
    expect(EXTERNAL_SCENARIO_DEFINITIONS).toHaveLength(9);
    expect(new Set(EXTERNAL_SCENARIO_DEFINITIONS.map((d) => d.id)).size).toBe(9);
  });

  it('assigns exactly one persona, hides from the in-app library and flags external use', () => {
    for (const def of EXTERNAL_SCENARIO_DEFINITIONS) {
      const row = buildExternalScenarioRow(def);
      expect(row.personas).toHaveLength(1);
      expect(row.recommendedFlow).toEqual([row.personas[0].personaRef]);
      expect(row.isExternalPublic).toBe(true);
      expect(row.isPublic).toBe(false);
      expect(row.objectives.length).toBeGreaterThanOrEqual(3);
      expect(Object.values(row.successCriteria).every(Boolean)).toBe(true);
    }
  });

  it('progresses from junior to executive difficulty', () => {
    const levels = EXTERNAL_SCENARIO_DEFINITIONS.map((d) => d.difficulty);
    expect([...levels].sort()).toEqual(levels);
  });
});
