/**
 * 인더스트리 카테고리별 대표 시나리오 (출처: secondnature.ai 인더스트리 페이지의 훈련 과제·역할극 유형·평가 지표).
 * 웹 페이지 내용은 참고 자료이며, 아래 시나리오는 한국어로 새로 작성한 가상의 상황입니다.
 */
export interface IndustryDimensionDef {
  key: string;
  name: string;
  description: string;
  icon: string;
  weight: number;
  levels: [string, string, string, string, string]; // 5점 → 1점 설명
}

export interface IndustryScenarioDefinition {
  id: string;
  criteriaSetId: string;
  categoryName: string; // 인더스트리 하위 카테고리 이름 (대소문자 무시)
  sourceUrl: string;
  title: string;
  description: string;
  difficulty: 1 | 2 | 3 | 4;
  estimatedTime: string;
  skills: string[];
  objectiveType: string;
  context: {
    situation: string;
    timeline: string;
    stakes: string;
    playerRole: { position: string; department: string; experience: string; responsibility: string };
  };
  objectives: string[];
  successCriteria: { optimal: string; good: string; acceptable: string; failure: string };
  persona: {
    personaRef: string;
    mbti: string;
    gender: "male" | "female";
    name: string;
    department: string;
    position: string;
    experience: string;
    stance: string;
    goal: string;
    tradeoff: string;
    entryLine: string;
    triggerHints: string[];
  };
  rubric: { name: string; description: string; dimensions: IndustryDimensionDef[] };
}

const LEVEL_LABELS = ["탁월", "우수", "보통", "개선필요", "미흡"] as const;

export function buildScoringRubric(levels: IndustryDimensionDef["levels"]) {
  return levels.map((description, i) => ({ label: LEVEL_LABELS[i], score: 5 - i, description }));
}

export const INDUSTRY_SCENARIO_DEFINITIONS: IndustryScenarioDefinition[] = [
  {
    id: "industry-insurance-01-quote-objection",
    criteriaSetId: "industry-insurance-rubric",
    categoryName: "Insurance",
    sourceUrl: "https://secondnature.ai/insurance/",
    title: "보험료 인상 안내와 가입 이의 제기 대응",
    description: "갱신 보험료가 오른 것에 불만을 가진 고객에게 보장 내용을 정확히 설명하고, 설명 의무와 규정을 지키면서 상담을 이어가는 상담 연습입니다.",
    difficulty: 3,
    estimatedTime: "8분",
    skills: ["견적 설명", "이의 처리", "규정 준수", "니즈 파악"],
    objectiveType: "이의처리",
    context: {
      situation: "자동차보험 갱신을 앞둔 고객이 갱신 보험료가 18% 올랐다며 전화로 항의합니다. 경쟁사 견적이 더 저렴하다고 말하며 해지를 언급합니다. 상담사는 인상 사유와 보장 내용을 설명하고 고객에게 맞는 대안을 안내해야 합니다.",
      timeline: "갱신 만기까지 5일 남았고, 오늘 상담 안에서 방향을 정해야 합니다.",
      stakes: "설명이 부족하거나 과장하면 불완전판매와 민원 위험이 있고, 대응이 서툴면 고객이 해지합니다.",
      playerRole: { position: "보험 상담사", department: "고객상담팀", experience: "입사 6개월", responsibility: "갱신·가입 상담 및 견적 안내" },
    },
    objectives: [
      "고객의 불만을 먼저 인정하고 인상 사유를 쉬운 말로 설명한다",
      "고객 상황을 질문으로 파악해 맞는 보장·특약 대안을 제시한다",
      "보장 제외 사항과 유의점을 빠짐없이 고지하고 확인을 받는다",
    ],
    successCriteria: {
      optimal: "불만을 공감하며 인상 사유를 명확히 설명하고, 고객 상황에 맞는 대안을 제시하며 필수 고지 사항을 모두 확인받아 갱신 의사를 얻습니다.",
      good: "인상 사유와 대안을 설명하고 주요 고지 사항을 안내하며, 고객이 비교할 시간을 갖기로 합니다.",
      acceptable: "인상 사유는 설명하지만 대안 제시나 고지가 일부 빠지고, 고객의 불만이 남습니다.",
      failure: "과장·단정으로 안내하거나 고지를 누락하고, 고객이 해지를 확정합니다.",
    },
    persona: {
      personaRef: "estj", mbti: "ESTJ", gender: "male", name: "박정호", department: "개인 고객", position: "자영업자",
      experience: "동일 보험사 8년 가입", stance: "가격과 근거를 따지며, 모호한 설명에는 바로 반박합니다.",
      goal: "보험료를 낮추거나 인상이 타당하다는 납득할 만한 근거를 얻고 싶습니다.",
      tradeoff: "보장을 줄이면 사고 시 불안하지만, 보험료 부담도 크게 느낍니다.",
      entryLine: "갱신 안내문 받았는데 보험료가 왜 이렇게 올랐습니까? 옆 회사는 훨씬 싸던데요.",
      triggerHints: ["무사고 할인 반영 여부", "다른 회사 견적과의 비교", "보장 제외 사항", "약관 근거"],
    },
    rubric: {
      name: "보험 상담 평가 기준",
      description: "견적 설명, 이의 처리, 규정 준수 중심의 보험 상담 평가 기준",
      dimensions: [
        { key: "needsDiscovery", name: "니즈 파악", description: "질문으로 고객의 상황과 우선순위를 파악하는 정도", icon: "🔍", weight: 20,
          levels: ["핵심 상황을 열린 질문으로 파악하고 요약해 확인함", "필요한 정보를 대부분 질문으로 확인함", "기본 질문만 하고 상황 확인이 얕음", "일방적으로 설명하며 질문이 거의 없음", "고객 상황을 전혀 파악하지 않음"] },
        { key: "quoteExplanation", name: "견적·보장 설명", description: "보험료 변동 사유와 보장 내용을 쉽고 정확히 설명", icon: "📋", weight: 25,
          levels: ["사유와 보장을 쉬운 말로 정확히 비교 설명함", "대체로 정확하고 이해 가능한 설명", "설명은 있으나 전문용어가 많거나 일부 불명확", "설명이 모호하거나 일부 부정확", "설명을 회피하거나 틀린 정보를 안내함"] },
        { key: "objectionHandling", name: "이의 처리", description: "가격·경쟁사 비교 불만을 공감하고 근거로 대응", icon: "🛡️", weight: 20,
          levels: ["공감 후 근거와 대안으로 불만을 해소함", "불만을 인정하고 근거를 제시함", "대응은 하나 근거나 공감이 부족함", "방어적이거나 반복적으로 같은 말만 함", "불만을 무시하거나 논쟁함"] },
        { key: "complianceAdherence", name: "규정·고지 준수", description: "설명 의무, 보장 제외 사항 고지, 과장 표현 금지", icon: "⚖️", weight: 25,
          levels: ["모든 필수 고지를 하고 이해 여부를 확인함", "주요 고지를 모두 안내함", "고지가 일부 누락되거나 확인이 없음", "중요한 고지를 누락하거나 과장 표현을 사용함", "허위·단정 안내로 규정을 위반함"] },
        { key: "closingNextStep", name: "마무리·다음 단계", description: "고객 결정을 돕고 구체적인 다음 행동을 합의", icon: "✅", weight: 10,
          levels: ["요약 후 구체적 일정·행동을 합의함", "다음 단계를 분명히 안내함", "다음 단계가 모호함", "마무리 없이 대화가 끝남", "고객이 이탈하도록 방치함"] },
      ],
    },
  },
  {
    id: "industry-financial-01-investment-advice",
    criteriaSetId: "industry-financial-rubric",
    categoryName: "Fiancial Services",
    sourceUrl: "https://secondnature.ai/financial-services/",
    title: "은퇴 준비 고객에게 펀드 상품 권유하기",
    description: "은퇴를 앞둔 고객에게 투자 성향과 목표를 파악한 뒤, 위험과 수수료를 투명하게 설명하며 적합한 상품을 권유하는 규제 산업 상담 연습입니다.",
    difficulty: 3,
    estimatedTime: "9분",
    skills: ["투자 성향 파악", "위험 고지", "신뢰 구축", "규제 준수"],
    objectiveType: "설득",
    context: {
      situation: "은퇴를 7년 앞둔 고객이 퇴직연금과 예금 일부를 굴릴 방법을 상담하러 방문했습니다. 지인이 고수익 펀드로 손실을 본 경험이 있어 투자에 조심스럽습니다. 상담 직원은 적합성 원칙에 따라 성향을 확인하고 상품을 안내해야 합니다.",
      timeline: "오늘 상담 후 일주일 안에 가입 여부를 정하려 합니다.",
      stakes: "위험 설명이 부족하면 적합성 원칙 위반과 분쟁이 생기고, 지나치게 소극적이면 고객의 노후 목표를 돕지 못합니다.",
      playerRole: { position: "자산관리 상담역", department: "WM 영업점", experience: "경력 1년", responsibility: "고객 투자 상담 및 상품 안내" },
    },
    objectives: [
      "투자 목표, 기간, 손실 감내 수준을 질문으로 확인한다",
      "기대 수익과 손실 가능성, 수수료를 균형 있게 설명한다",
      "고객이 스스로 결정하도록 돕고 다음 절차를 안내한다",
    ],
    successCriteria: {
      optimal: "성향과 목표를 충분히 확인하고 위험·수수료를 투명하게 설명해, 고객이 이해한 상태로 다음 상담 일정까지 정합니다.",
      good: "성향을 확인하고 주요 위험과 수수료를 안내하며 고객이 추가 검토를 원합니다.",
      acceptable: "상품 설명은 하지만 성향 확인이나 위험 고지가 일부 부족합니다.",
      failure: "수익을 과장하거나 위험을 숨기고 가입을 압박해 고객이 신뢰를 잃습니다.",
    },
    persona: {
      personaRef: "isfj", mbti: "ISFJ", gender: "female", name: "이미경", department: "개인 고객", position: "초등학교 교사",
      experience: "근속 28년, 투자 경험 적음", stance: "안정이 최우선이며, 손실이라는 말에 민감하게 반응합니다.",
      goal: "원금을 크게 잃지 않으면서 물가 상승을 이기는 노후 자금을 만들고 싶습니다.",
      tradeoff: "안전한 예금은 수익이 낮고, 수익을 높이면 손실 가능성이 커집니다.",
      entryLine: "퇴직이 7년 남았는데, 예금만 두기엔 불안해서요. 그런데 투자는 무서워요. 어떻게 해야 할까요?",
      triggerHints: ["원금 손실 가능성", "수수료와 보수", "지인의 손실 경험", "수익률 보장 여부"],
    },
    rubric: {
      name: "금융 상담 평가 기준",
      description: "적합성 확인, 위험 고지, 신뢰 구축 중심의 금융 상담 평가 기준",
      dimensions: [
        { key: "suitabilityDiscovery", name: "투자 성향·목표 파악", description: "목표, 기간, 위험 감내도를 질문으로 확인", icon: "🎯", weight: 25,
          levels: ["목표·기간·손실 감내도를 모두 확인하고 요약함", "핵심 항목을 대부분 확인함", "일부만 확인하고 가정이 섞임", "확인 없이 상품부터 소개함", "성향 확인을 전혀 하지 않음"] },
        { key: "riskDisclosure", name: "위험·수수료 고지", description: "손실 가능성, 비용, 보장 여부를 투명하게 설명", icon: "⚠️", weight: 25,
          levels: ["위험과 수수료를 구체적 예시로 투명하게 설명함", "주요 위험과 비용을 정확히 안내함", "위험 설명이 있으나 구체성이 부족함", "수익 위주로 설명하고 위험은 간략히 언급함", "위험을 숨기거나 수익을 보장하듯 안내함"] },
        { key: "trustBuilding", name: "신뢰 구축·공감", description: "고객의 불안을 이해하고 존중하며 대화", icon: "🤝", weight: 20,
          levels: ["불안을 구체적으로 인정하고 안심할 근거를 제공함", "공감 표현과 존중하는 태도가 있음", "정중하나 감정에 대한 반응이 약함", "고객의 우려를 가볍게 넘김", "고객을 압박하거나 무시함"] },
        { key: "productFit", name: "상품 적합성 제안", description: "고객 상황에 맞는 상품과 근거를 제시", icon: "🧩", weight: 20,
          levels: ["성향에 맞는 선택지를 비교하고 근거를 설명함", "적합한 상품을 근거와 함께 제안함", "제안은 있으나 근거가 약함", "고객 상황과 맞지 않는 상품을 권함", "근거 없이 특정 상품만 밀어붙임"] },
        { key: "nextStepClosing", name: "결정 지원·마무리", description: "고객이 스스로 결정하도록 돕고 절차를 안내", icon: "📌", weight: 10,
          levels: ["고객 주도의 결정과 다음 절차·일정을 명확히 합의함", "다음 단계를 안내하고 검토 시간을 줌", "다음 단계가 모호함", "가입을 서두르게 함", "마무리 없이 종료하거나 가입을 강요함"] },
      ],
    },
  },
  {
    id: "industry-education-01-career-mock-interview",
    criteriaSetId: "industry-education-rubric",
    categoryName: "Education",
    sourceUrl: "https://secondnature.ai/education/",
    title: "취업 모의 면접: 자기소개와 영업 직무 지원 동기",
    description: "영업·마케팅 직무에 지원하는 학생이 면접관에게 자신의 경험을 구체적으로 설명하고 직무 적합성을 설득하는 모의 면접 연습입니다.",
    difficulty: 2,
    estimatedTime: "8분",
    skills: ["자기 표현", "경험 구조화", "질문 대응", "커리어 준비"],
    objectiveType: "설득",
    context: {
      situation: "졸업을 앞둔 학생이 B2B 영업 직무 신입 공채 1차 면접에 참여합니다. 면접관은 자기소개, 지원 동기, 팀 프로젝트 경험, 압박 질문을 차례로 던집니다.",
      timeline: "면접은 10분 이내이며, 오늘 연습을 마친 뒤 다음 주 실제 면접이 예정되어 있습니다.",
      stakes: "경험을 구체적으로 설명하지 못하면 직무 적합성을 보여주지 못해 1차 탈락할 수 있습니다.",
      playerRole: { position: "취업 준비생", department: "경영학과", experience: "인턴 2개월, 동아리 활동", responsibility: "면접에서 지원 동기와 역량 설명" },
    },
    objectives: [
      "1분 안에 핵심이 드러나는 자기소개를 한다",
      "경험을 상황·행동·결과 순서로 구체적으로 설명한다",
      "압박 질문에도 차분하게 근거를 들어 답한다",
    ],
    successCriteria: {
      optimal: "구조적인 자기소개와 수치가 있는 경험 사례로 직무 적합성을 설득하고, 압박 질문에도 침착하게 근거를 제시합니다.",
      good: "경험을 구체적으로 설명하고 지원 동기가 분명하며 대부분의 질문에 답합니다.",
      acceptable: "답변은 하지만 추상적이고 근거가 약해 인상이 흐릿합니다.",
      failure: "답변이 모호하거나 질문을 회피하고 직무 연결성을 보여주지 못합니다.",
    },
    persona: {
      personaRef: "entj", mbti: "ENTJ", gender: "male", name: "김도현", department: "영업본부", position: "채용 면접관(팀장)",
      experience: "영업 경력 12년", stance: "결과와 근거를 중시하며, 추상적인 답변에는 되묻습니다.",
      goal: "입사 후 바로 성과를 낼 가능성이 있는 지원자를 가려내고 싶습니다.",
      tradeoff: "열정은 높이 평가하지만, 근거 없는 자신감은 감점합니다.",
      entryLine: "반갑습니다. 먼저 1분 정도로 자기소개와 우리 회사 영업직에 지원한 이유를 말씀해 주시겠어요?",
      triggerHints: ["구체적인 수치와 결과", "팀 프로젝트에서의 본인 역할", "실패 경험", "왜 영업인가"],
    },
    rubric: {
      name: "취업·커리어 역량 평가 기준",
      description: "자기 표현, 경험 구조화, 질문 대응 중심의 학생 모의 면접 평가 기준",
      dimensions: [
        { key: "selfIntroduction", name: "자기소개 구조", description: "핵심이 드러나는 간결한 소개", icon: "🙋", weight: 20,
          levels: ["1분 안에 강점·경험·지원 이유가 일관되게 드러남", "구조가 있고 핵심이 대체로 전달됨", "내용은 있으나 산만하거나 길이가 맞지 않음", "나열식이거나 핵심이 불분명함", "자기소개를 거의 하지 못함"] },
        { key: "experienceStorytelling", name: "경험의 구체성", description: "상황·행동·결과로 경험을 설명", icon: "📖", weight: 30,
          levels: ["수치와 본인 역할이 명확한 사례를 구조적으로 설명함", "구체적 사례와 결과를 제시함", "사례는 있으나 역할이나 결과가 모호함", "추상적 표현 위주로 답함", "사례 없이 일반론으로만 답함"] },
        { key: "jobFitMotivation", name: "직무 적합성·동기", description: "지원 직무와 본인 역량의 연결", icon: "🎯", weight: 20,
          levels: ["직무 요구와 본인 역량을 근거로 설득력 있게 연결함", "동기와 적합성이 분명함", "동기는 있으나 직무 연결이 약함", "일반적인 동기만 말함", "동기를 설명하지 못함"] },
        { key: "pressureQuestionHandling", name: "압박 질문 대응", description: "예상 밖 질문에도 침착하게 근거로 답변", icon: "💪", weight: 20,
          levels: ["침착하게 인정할 부분은 인정하고 근거로 답함", "당황하지 않고 답변을 이어감", "답변이 흔들리나 마무리함", "방어적이거나 회피함", "답하지 못하고 대화가 끊김"] },
        { key: "communicationDelivery", name: "전달력·태도", description: "말의 속도, 명확성, 태도", icon: "🗣️", weight: 10,
          levels: ["명확하고 자신감 있는 어조와 예의 바른 태도", "전달이 명확하고 태도가 좋음", "전달은 되나 군말이나 속도 문제가 있음", "목소리가 작거나 자주 끊김", "의미 전달이 어려움"] },
      ],
    },
  },
  {
    id: "industry-technology-01-discovery-call",
    criteriaSetId: "industry-technology-rubric",
    categoryName: "Technology",
    sourceUrl: "https://secondnature.ai/technology/",
    title: "SaaS 도입 검토 고객과의 디스커버리 콜",
    description: "복잡한 제품을 판매하는 기술 영업 담당자가 고객의 업무 문제와 의사결정 구조를 파악하고, 제품 가치를 고객 언어로 연결하는 첫 통화 연습입니다.",
    difficulty: 3,
    estimatedTime: "9분",
    skills: ["디스커버리 질문", "가치 제안", "의사결정자 파악", "다음 단계 합의"],
    objectiveType: "설득",
    context: {
      situation: "중견 물류기업의 운영 책임자가 재고·배송 현황을 통합하는 클라우드 플랫폼에 관심을 보여 첫 통화를 합니다. 고객은 기존 시스템의 문제를 아직 구체적으로 말하지 않았고, 도입 예산과 의사결정자도 불분명합니다.",
      timeline: "통화는 30분이며, 이번 분기 안에 도입 검토 여부를 정하려 합니다.",
      stakes: "문제를 충분히 파악하지 않고 기능만 나열하면 가치가 전달되지 않아 이후 단계로 진행되지 못합니다.",
      playerRole: { position: "어카운트 익스큐티브", department: "엔터프라이즈 영업팀", experience: "경력 2년", responsibility: "신규 고객 발굴 및 디스커버리 진행" },
    },
    objectives: [
      "고객의 현재 업무 방식과 구체적인 문제를 질문으로 파악한다",
      "문제의 비즈니스 영향과 의사결정 과정·예산을 확인한다",
      "제품 가치를 고객 상황에 맞게 연결하고 다음 단계를 합의한다",
    ],
    successCriteria: {
      optimal: "문제와 영향, 의사결정자, 일정을 파악하고 가치를 고객 언어로 연결해 데모와 이해관계자 미팅 일정을 확정합니다.",
      good: "핵심 문제와 의사결정 구조를 파악하고 다음 미팅을 합의합니다.",
      acceptable: "일부 문제를 파악했으나 기능 설명이 많고 다음 단계가 모호합니다.",
      failure: "질문 없이 제품 소개만 하고 고객의 관심이 사라집니다.",
    },
    persona: {
      personaRef: "intj", mbti: "INTJ", gender: "male", name: "최승우", department: "물류운영본부", position: "운영 총괄 이사",
      experience: "물류 업계 15년", stance: "시간을 아끼며, 준비 없이 기능만 설명하는 영업 담당자에게는 금방 흥미를 잃습니다.",
      goal: "배송 지연과 재고 불일치로 인한 비용을 줄일 현실적인 방법을 찾고 싶습니다.",
      tradeoff: "새 시스템은 효율을 높이지만 도입 중 현업 혼란과 이관 위험이 있습니다.",
      entryLine: "시간이 30분뿐입니다. 그쪽 제품이 우리한테 뭘 해줄 수 있는지 먼저 짧게 말씀해 보시죠.",
      triggerHints: ["현재 사용하는 시스템", "문제로 인한 비용", "결정에 관여하는 사람", "도입 일정과 이관 부담"],
    },
    rubric: {
      name: "기술 영업 평가 기준",
      description: "디스커버리 질문, 가치 연결, 다음 단계 합의 중심의 기술 영업 평가 기준",
      dimensions: [
        { key: "discoveryQuestioning", name: "디스커버리 질문", description: "문제와 현황을 깊이 파악하는 질문", icon: "🔍", weight: 25,
          levels: ["열린 질문으로 문제·원인·영향을 단계적으로 파악함", "핵심 문제를 질문으로 확인함", "질문은 있으나 표면적임", "폐쇄형 질문 위주이거나 질문이 적음", "질문 없이 제품 설명만 함"] },
        { key: "businessImpact", name: "비즈니스 영향 확인", description: "문제의 비용·성과 영향을 정량적으로 확인", icon: "📊", weight: 20,
          levels: ["문제의 비용과 성과 영향을 수치로 확인함", "영향을 구체적으로 확인함", "영향을 언급하나 구체성 부족", "기능 중심으로 영향 확인이 없음", "영향을 전혀 다루지 않음"] },
        { key: "valueAlignment", name: "가치 제안 연결", description: "제품 기능을 고객 문제와 연결해 설명", icon: "💡", weight: 20,
          levels: ["고객이 말한 문제에 맞춰 기능을 가치로 번역함", "문제와 연결된 가치를 설명함", "일부만 연결되고 나머지는 기능 나열", "일반적인 장점만 나열함", "고객 상황과 무관한 설명"] },
        { key: "stakeholderQualification", name: "의사결정 구조 확인", description: "의사결정자, 예산, 일정 확인", icon: "🧭", weight: 20,
          levels: ["의사결정자·예산·일정을 자연스럽게 모두 확인함", "주요 항목을 확인함", "일부만 확인함", "확인 시도가 어색하거나 불충분함", "전혀 확인하지 않음"] },
        { key: "nextStepCommitment", name: "다음 단계 합의", description: "구체적 일정과 행동을 합의", icon: "📅", weight: 15,
          levels: ["일정·참석자·준비물까지 구체적으로 합의함", "다음 미팅 일정을 확정함", "다음 단계는 있으나 일정이 모호함", "나중에 연락하겠다고만 함", "다음 단계 없이 종료"] },
      ],
    },
  },
  {
    id: "industry-telco-01-bundle-upsell",
    criteriaSetId: "industry-telco-rubric",
    categoryName: "Teleco",
    sourceUrl: "https://secondnature.ai/telco/",
    title: "요금제 해지 문의 고객에게 결합상품 제안하기",
    description: "통신 요금이 부담된다며 해지를 문의한 고객에게 이용 패턴을 확인하고 결합 상품과 정확한 조건을 안내해 유지와 업셀을 이끄는 상담 연습입니다.",
    difficulty: 3,
    estimatedTime: "8분",
    skills: ["이의 처리", "상품 조건 설명", "업셀링", "일관된 메시지"],
    objectiveType: "이의처리",
    context: {
      situation: "인터넷·모바일을 따로 쓰는 고객이 요금이 부담된다며 인터넷 해지를 문의합니다. 지금 사용하는 요금제 대비 결합 할인과 약정 조건이 복잡해 고객이 혼란스러워합니다.",
      timeline: "고객은 이번 달 말까지 해지 여부를 결정하려 합니다.",
      stakes: "조건을 잘못 설명하면 요금 분쟁과 민원이 생기고, 대응이 미흡하면 고객이 해지하며 CSAT도 떨어집니다.",
      playerRole: { position: "고객센터 상담원", department: "리텐션팀", experience: "경력 8개월", responsibility: "해지 방어 및 결합상품 안내" },
    },
    objectives: [
      "해지 이유와 실제 이용 패턴을 질문으로 확인한다",
      "결합 할인, 약정, 위약금 조건을 정확하고 쉽게 설명한다",
      "고객 부담을 줄이는 선택지를 제시하고 합의한다",
    ],
    successCriteria: {
      optimal: "이용 패턴에 맞는 결합 상품을 조건과 함께 정확히 안내해 고객이 요금 부담을 이해하고 유지에 동의합니다.",
      good: "해지 이유를 파악하고 조건을 설명하며 고객이 검토 후 결정하기로 합니다.",
      acceptable: "상품은 안내하지만 조건 설명이 불완전해 고객이 의심을 풀지 못합니다.",
      failure: "조건을 틀리게 안내하거나 압박해 고객이 해지를 확정합니다.",
    },
    persona: {
      personaRef: "estp", mbti: "ESTP", gender: "female", name: "한지은", department: "개인 고객", position: "프리랜서 디자이너",
      experience: "가입 3년차", stance: "실리를 따지며, 불필요한 서비스를 끼워 팔려 한다고 느끼면 바로 해지를 말합니다.",
      goal: "통신비를 월 2만 원 이상 줄이고 싶습니다.",
      tradeoff: "결합 할인은 요금을 줄여주지만 약정 기간이 생깁니다.",
      entryLine: "요금이 너무 비싸서 인터넷 해지하려고요. 위약금은 얼마나 나오죠?",
      triggerHints: ["약정과 위약금", "숨은 비용", "다른 통신사 혜택", "실제 이용량"],
    },
    rubric: {
      name: "통신 상담 평가 기준",
      description: "이의 처리, 상품 조건 설명, 업셀링 중심의 통신 상담 평가 기준",
      dimensions: [
        { key: "reasonDiscovery", name: "해지 사유·이용 패턴 파악", description: "고객의 불만 원인과 이용 현황 확인", icon: "🔍", weight: 20,
          levels: ["원인과 이용량을 질문으로 정확히 파악하고 요약함", "핵심 원인과 이용 현황을 확인함", "원인만 확인하고 이용 패턴은 놓침", "확인 없이 상품부터 안내함", "고객 말을 듣지 않고 설득만 함"] },
        { key: "conditionAccuracy", name: "조건 설명의 정확성", description: "요금·약정·위약금을 정확하고 쉽게 설명", icon: "📋", weight: 30,
          levels: ["요금·약정·위약금을 정확하고 쉽게 비교해 설명함", "조건을 정확히 안내함", "설명은 맞으나 일부 누락되거나 복잡함", "일부 부정확하거나 모호하게 안내함", "틀린 정보나 숨은 조건 누락"] },
        { key: "objectionHandling", name: "이의 처리·공감", description: "가격 불만을 공감하고 해결책으로 연결", icon: "🛡️", weight: 20,
          levels: ["공감하고 근거 있는 대안으로 불만을 해소함", "불만을 인정하고 대안을 제시함", "대응은 하나 공감이 부족함", "방어적이거나 같은 말을 반복함", "불만을 무시하거나 압박함"] },
        { key: "tailoredUpsell", name: "맞춤 제안·업셀", description: "고객 상황에 맞는 결합 상품 제안", icon: "🎁", weight: 20,
          levels: ["이용 패턴에 맞춰 가치를 수치로 보여주는 제안", "상황에 맞는 제안을 근거와 함께 함", "제안은 있으나 일반적임", "고객 필요와 무관한 상품을 권함", "끼워 팔기로 느껴지게 함"] },
        { key: "closingConfirmation", name: "합의·확인", description: "선택 내용과 조건을 재확인하고 마무리", icon: "✅", weight: 10,
          levels: ["선택과 조건을 요약해 재확인하고 후속 안내까지 함", "결정 내용을 확인함", "확인이 간략함", "결정이 모호한 채 종료", "확인 없이 종료"] },
      ],
    },
  },
];
