import type { CultureProfileInput, CultureTranslatedField } from "./cultureMap";

/**
 * Display-only localization of culture profiles. Stored content, versions and
 * Actor snapshots are never rewritten: built-in Korean text is matched exactly
 * and replaced at render time, so existing data needs no migration.
 * Korean UI reads the Korean display; every other language reads English.
 */
const COUNTRY_NAMES: Record<string, string> = {
  "대한민국": "South Korea",
  "일본": "Japan",
  "중국": "China",
  "대만": "Taiwan",
  "홍콩": "Hong Kong",
  "싱가포르": "Singapore",
  "말레이시아": "Malaysia",
  "인도네시아": "Indonesia",
  "태국": "Thailand",
  "베트남": "Vietnam",
  "필리핀": "Philippines",
  "인도": "India",
  "파키스탄": "Pakistan",
  "방글라데시": "Bangladesh",
  "미국": "United States",
  "캐나다": "Canada",
  "멕시코": "Mexico",
  "브라질": "Brazil",
  "아르헨티나": "Argentina",
  "칠레": "Chile",
  "콜롬비아": "Colombia",
  "페루": "Peru",
  "영국": "United Kingdom",
  "아일랜드": "Ireland",
  "독일": "Germany",
  "오스트리아": "Austria",
  "스위스": "Switzerland",
  "프랑스": "France",
  "네덜란드": "Netherlands",
  "벨기에": "Belgium",
  "스웨덴": "Sweden",
  "노르웨이": "Norway",
  "덴마크": "Denmark",
  "핀란드": "Finland",
  "스페인": "Spain",
  "이탈리아": "Italy",
  "포르투갈": "Portugal",
  "폴란드": "Poland",
  "체코": "Czechia",
  "튀르키예": "Türkiye",
  "아랍에미리트": "United Arab Emirates",
  "사우디아라비아": "Saudi Arabia",
  "이스라엘": "Israel",
  "남아프리카공화국": "South Africa",
  "나이지리아": "Nigeria",
  "호주": "Australia",
  "뉴질랜드": "New Zealand",
};

const BUILTIN_TEXT: Record<string, string> = {
  "기업": "Company",
  "글로벌 기술": "Global technology",
  "속도, 직접적인 피드백, 높은 영향의 실행과 협업을 강조하는 공개 문화 소개를 바탕으로 한 추정입니다.": "Estimate based on public culture statements that emphasize speed, direct feedback, high-impact execution and collaboration.",
  "팀 효과성 연구와 협업·심리적 안전에 관한 공개 자료를 참고한 추정입니다. 연구 결과를 현재 모든 팀의 일하는 방식으로 일반화하지 않습니다.": "Estimate informed by public material on team effectiveness research, collaboration and psychological safety. Research findings are not generalized to how every current team works.",
  "전문성, 협업, 포용, 독창성과 informed risk를 강조하는 공개 소개 자료를 바탕으로 한 추정입니다.": "Estimate based on public material that emphasizes expertise, collaboration, inclusion, originality and informed risk.",
  "데이터 기반 의사결정, 건설적 토론, 팀 성공과 명확한 결과 실행을 강조하는 공개 가치 자료를 바탕으로 한 추정입니다.": "Estimate based on public values material that emphasizes data-driven decisions, constructive debate, team success and clear delivery of results.",
  "안전 연구, 과학적 접근, 학제 간 협력과 책임 있는 개발을 강조하는 공개 회사 소개를 바탕으로 한 추정입니다.": "Estimate based on public company material that emphasizes safety research, a scientific approach, interdisciplinary collaboration and responsible development.",
  "개인의 주도성, 빠른 업데이트, 창의적 해결과 강한 집중을 강조하는 공개 업무 원칙을 바탕으로 한 추정입니다.": "Estimate based on public operating principles that emphasize individual initiative, fast updates, creative problem solving and intense focus.",
  "Meta의 자체 채용·문화 소개 자료입니다. 아래 점수를 측정하거나 검증한 자료는 아닙니다.": "Meta's own careers and culture material. It does not measure or validate these scores.",
  "Google의 팀 효과성 연구 소개입니다. 기업 전체의 현재 문화 점수를 뜻하지 않습니다.": "Google's description of its team effectiveness research. It does not represent a current culture score for the whole company.",
  "Apple의 자체 구성원 이야기와 가치 소개입니다. 아래 점수를 측정하거나 검증한 자료는 아닙니다.": "Apple's own employee stories and values. It does not measure or validate these scores.",
  "전문가 주도 조직과 협업·토론에 관한 자체 소개입니다. 독립적인 직원 행동 측정 자료는 아닙니다.": "The company's own description of its expert-led organization, collaboration and debate. It is not an independent measurement of employee behavior.",
  "Intel의 자체 가치 소개입니다. 아래 점수를 측정하거나 검증한 자료는 아닙니다.": "Intel's own values statement. It does not measure or validate these scores.",
  "Anthropic의 자체 회사·가치 소개입니다. 아래 점수를 측정하거나 검증한 자료는 아닙니다.": "Anthropic's own company and values statement. It does not measure or validate these scores.",
  "Anthropic의 공개 채용·업무 원칙 소개입니다. 독립적인 직원 행동 측정 자료는 아닙니다.": "Anthropic's public careers and working principles. It is not an independent measurement of employee behavior.",
  "OpenAI의 자체 채용·업무 원칙 소개입니다. 아래 점수를 측정하거나 검증한 자료는 아닙니다.": "OpenAI's own careers and operating principles. It does not measure or validate these scores.",
  "기업이 공개한 가치·문화 소개를 Culture Map 8개 차원에 대응시킨 RoleplayX 자체 추정입니다. 기업의 공식 점수나 직원 행동 측정값이 아니며, 팀·직무·지역·시점에 따라 달라질 수 있습니다.": "A RoleplayX editorial estimate that maps a company's public values and culture material onto the eight Culture Map dimensions. It is not an official company score or a measurement of employee behavior, and may differ by team, role, region and time.",
  "Erin Meyer의 8개 문화 차원을 참고한 RoleplayX 자체 추정 프로필입니다. 국가별 개인의 성격이나 행동을 확정하지 않습니다.": "A RoleplayX editorial estimate profile informed by Erin Meyer's eight culture dimensions. It does not determine the personality or behavior of any individual from a country.",
  "공식 Erin Meyer 점수가 아니며 검증 전 초안입니다.": "These are not official Erin Meyer scores; this is an unvalidated draft.",
  // Country dataset notes
  "위계·맥락과 빠른 실행이 공존; 산업·세대에 따른 편차가 큼": "Hierarchy and context coexist with fast execution; wide variation by industry and generation",
  "사전 조율과 합의 형성, 높은 일정 예측성": "Prior alignment and consensus building, high schedule predictability",
  "관계와 위계, 의사결정의 중앙집중; 기술기업은 예외 가능": "Relationships, hierarchy and centralized decision-making; technology companies may be exceptions",
  "관계와 완곡한 피드백을 가정하되 산업 차이 유의": "Assumes relationship focus and indirect feedback; note differences between industries",
  "국제 금융 중심의 직접성과 중국권 맥락이 혼합": "A mix of international-finance directness and Chinese-context communication",
  "국제업무의 명료함과 조직 위계, 일정 엄수 혼합": "A mix of international-business clarity, organizational hierarchy and punctuality",
  "관계·체면·위계 가설; 다언어·다문화 편차 큼": "Hypothesis of relationships, face and hierarchy; large multilingual and multicultural variation",
  "관계 및 체면 기반 완곡한 소통 가설": "Hypothesis of indirect communication based on relationships and face",
  "갈등 회피·위계적 상호작용 가설": "Hypothesis of conflict avoidance and hierarchical interaction",
  "위계와 관계 중심, 국제업무에서 변동": "Hierarchy and relationship focus, varying in international business",
  "영어 사용과 관계·체면 중심 행동이 공존": "English use coexists with behavior centered on relationships and face",
  "위계·관계·유연한 시간, 대기업·스타트업 편차": "Hierarchy, relationships and flexible time; differences between large companies and startups",
  "고맥락과 위계 가설, 편차 큼": "Hypothesis of high context and hierarchy; large variation",
  "명료한 메시지, 빠른 결정, 업무 중심 신뢰; 지역 편차": "Clear messages, fast decisions and task-based trust; regional variation",
  "명료하되 미국 대비 피드백 완곡, 합의 성향": "Clear, but with softer feedback than the US and a tendency toward consensus",
  "체면·관계·유연한 일정 가설": "Hypothesis of face, relationships and flexible scheduling",
  "관계 신뢰와 시간 유연성, 공개적 토론도 존재": "Relationship trust and time flexibility; open debate also occurs",
  "논쟁적 토론과 관계 중심 신뢰가 혼합": "A mix of argumentative discussion and relationship-based trust",
  "위계·관계 중심, 일정 규범은 조직별 차이": "Hierarchy and relationship focus; scheduling norms differ by organization",
  "신뢰 구축에 개인 관계 비중 가설": "Hypothesis that personal relationships weigh heavily in building trust",
  "관계와 위계 가설, 도시·산업 간 이질성": "Hypothesis of relationships and hierarchy; diversity across cities and industries",
  "완곡한 비판과 실무 중심 신뢰, 일정 규범": "Understated criticism, task-based trust and schedule norms",
  "명시적 업무소통과 완곡함의 혼합 가설": "Hypothesis of a mix of explicit work communication and understatement",
  "원리 기반 논증, 합의 절차, 일정 준수": "Principle-based argument, consensus procedures and schedule adherence",
  "독일어권 원리 중심·계획성 가설": "Hypothesis of a German-speaking, principles-first and planning orientation",
  "합의·계획성 중시, 언어권 차이 큼": "Values consensus and planning; large differences between language regions",
  "원리 중심 논증과 공개 토론, 상대적 위계": "Principle-centered argument and open debate, relatively hierarchical",
  "직접 피드백·평등주의·합의": "Direct feedback, egalitarianism and consensus",
  "지역·언어권에 따른 차이 큼": "Large differences between regions and language communities",
  "평등한 발언·숙의형 합의·계획성": "Equal voice, deliberative consensus and planning",
  "평등주의와 협의형 결정": "Egalitarianism and consultative decisions",
  "상대적 평등주의와 직접적 대화": "Relatively egalitarian with direct conversation",
  "명료함·사실 중심·시간 엄수 가설": "Hypothesis of clarity, focus on facts and punctuality",
  "비판의 명시성과 관계·시간 유연성 혼합": "A mix of explicit criticism with relationship focus and time flexibility",
  "원리적 설명, 활발한 이견, 관계 중심": "Principled explanation, lively disagreement and relationship focus",
  "관계와 완곡한 소통 가설": "Hypothesis of relationship focus and indirect communication",
  "직접 소통·위계·일정 준수 가설": "Hypothesis of direct communication, hierarchy and schedule adherence",
  "명시적 업무소통과 절차 중시 가설": "Hypothesis of explicit work communication and emphasis on procedure",
  "고맥락·관계·위계 가설": "Hypothesis of high context, relationships and hierarchy",
  "글로벌 인력 구성에 따른 편차가 특히 큼": "Especially large variation due to the global workforce mix",
  "위계·관계 가설; 변화 중인 산업환경 고려": "Hypothesis of hierarchy and relationships; consider the changing industrial environment",
  "위계 낮고 반론이 활발한 토론 문화": "A low-hierarchy debate culture with active counter-argument",
  "다언어·다문화 특성상 국가평균 적용 위험": "Applying a national average is risky given multilingual and multicultural diversity",
  "관계·위계 가설, 지역/업종 차이 큼": "Hypothesis of relationships and hierarchy; large regional and industry differences",
  "낮은 위계와 직설적 업무 표현": "Low hierarchy and straightforward work communication",
  "낮은 위계, 실무적 소통, 비교적 협의적 결정": "Low hierarchy, practical communication and relatively consultative decisions",
};

const COPY_SUFFIX = / \(복제\)$/;
const SOURCE_NOTE_SUFFIX = " — 첨부 자료의 참고문헌이며, 해당 기관이 이 점수를 측정하거나 검증했다는 의미가 아닙니다.";
const SOURCE_LOCATOR_PREFIX = "첨부 JSON ";

export const usesKoreanCultureDisplay = (language: string) => language.toLowerCase().startsWith("ko");

/** Exact-match translation of one built-in line; unknown (user-written) text is returned unchanged. */
function translateBuiltinLine(line: string): string {
  if (Object.hasOwn(COUNTRY_NAMES, line)) return COUNTRY_NAMES[line];
  if (Object.hasOwn(BUILTIN_TEXT, line)) return BUILTIN_TEXT[line];
  if (line.endsWith(SOURCE_NOTE_SUFFIX))
    return `${line.slice(0, -SOURCE_NOTE_SUFFIX.length)} — Reference from the attached material; it does not mean the institution measured or validated these scores.`;
  if (line.startsWith(SOURCE_LOCATOR_PREFIX)) return `Attached JSON ${line.slice(SOURCE_LOCATOR_PREFIX.length)}`;
  return line;
}

export function translateBuiltinCultureText(value: string, language: string): string {
  if (usesKoreanCultureDisplay(language)) return value;
  return value.split("\n").map(translateBuiltinLine).join("\n");
}

/** Server-side duplication appends a Korean suffix to the stored name. */
function localizeName(name: string, builtin: boolean, language: string): string {
  if (usesKoreanCultureDisplay(language)) return name;
  let stem = name;
  let copies = "";
  while (COPY_SUFFIX.test(stem)) {
    stem = stem.replace(COPY_SUFFIX, "");
    copies += " (copy)";
  }
  return (builtin ? translateBuiltinLine(stem) : stem) + copies;
}

type Localizable = Partial<Pick<CultureProfileInput, "name" | "country" | "region" | "description" | "sources" | "origin" | "assessment" | "translations">> & { ownerId?: string };

/** Returns a copy for display. Never save the result back to the server. */
export function localizeCultureProfile<T extends Localizable>(profile: T, language: string): T {
  const custom = profile.translations?.[usesKoreanCultureDisplay(language) ? "ko" : "en"];
  // Only text that came from the built-in datasets (or copies of it) is looked up.
  const builtin = Boolean(profile.origin || profile.assessment || profile.ownerId?.startsWith("system:"));
  const text = (value: string) => builtin ? translateBuiltinCultureText(value, language) : value;
  const field = (key: CultureTranslatedField, fallback: (value: string) => string) => {
    const override = custom?.[key]?.trim();
    const base = profile[key];
    return override || (base === undefined ? undefined : fallback(base));
  };
  const result: Localizable = {
    ...profile,
    name: field("name", value => localizeName(value, builtin, language)),
    country: field("country", text),
    region: field("region", text),
    description: field("description", text),
  };
  if (builtin && profile.sources) {
    result.sources = profile.sources.map(source => ({ ...source, locator: text(source.locator), note: text(source.note) }));
  }
  if (builtin && profile.assessment) {
    result.assessment = { ...profile.assessment, notice: text(profile.assessment.notice) };
  }
  return result as T;
}
