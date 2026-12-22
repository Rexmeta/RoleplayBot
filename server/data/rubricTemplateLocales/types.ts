/** Translated text for one built-in rubric template; scores, weights and icons come from the Korean source. */
export interface RubricTemplateText {
  name: string;
  description: string;
  scenarioType: string;
  dimensions: Record<string, {
    name: string;
    description: string;
    evaluationPrompt: string;
    /** [description, behaviorAnchor] for scores 2, 4, 6, 8, 10. */
    bands: [string, string][];
  }>;
}
