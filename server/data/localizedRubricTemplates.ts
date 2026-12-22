import type { ContentLocale } from "../../shared/contentLocale";
import { RUBRIC_LEVEL_LABELS } from "../../shared/defaultEvaluationDimensions";
import { RUBRIC_TEMPLATES, type RubricTemplate } from "./rubricTemplates";
import { EN_RUBRIC_TEMPLATES } from "./rubricTemplateLocales/en";
import { JA_RUBRIC_TEMPLATES } from "./rubricTemplateLocales/ja";
import { ZH_RUBRIC_TEMPLATES } from "./rubricTemplateLocales/zh";

const TRANSLATIONS = { en: EN_RUBRIC_TEMPLATES, ja: JA_RUBRIC_TEMPLATES, zh: ZH_RUBRIC_TEMPLATES };

export function getRubricTemplates(locale: ContentLocale): RubricTemplate[] {
  if (locale === "ko") return RUBRIC_TEMPLATES;
  return RUBRIC_TEMPLATES.map((template) => {
    const text = TRANSLATIONS[locale][template.id];
    return {
      ...template,
      name: text.name,
      description: text.description,
      scenarioType: text.scenarioType,
      dimensions: template.dimensions.map((dimension) => {
        const translated = text.dimensions[dimension.key];
        return {
          ...dimension,
          name: translated.name,
          description: translated.description,
          evaluationPrompt: translated.evaluationPrompt,
          scoringRubric: dimension.scoringRubric.map((band, index) => ({
            score: band.score,
            label: RUBRIC_LEVEL_LABELS[locale][index],
            description: translated.bands[index][0],
            behaviorAnchor: translated.bands[index][1],
          })),
        };
      }),
    };
  });
}
