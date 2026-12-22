import type { ContentLocale } from "./contentLocale";

export const RUBRIC_SCORES = [2, 4, 6, 8, 10] as const;

export const RUBRIC_LEVEL_LABELS: Record<ContentLocale, readonly string[]> = {"ko": ["매우 미흡", "미흡", "보통", "우수", "탁월"], "en": ["Very Poor", "Poor", "Average", "Good", "Excellent"], "ja": ["非常に不十分", "不十分", "普通", "優秀", "卓越"], "zh": ["很不足", "不足", "一般", "良好", "卓越"]};

export interface DefaultDimension {
  key: string;
  name: string;
  description: string;
  weight: number;
  scoringRubric: { score: number; label: string; description: string; behaviorAnchor: string }[];
}

const KOREAN_DIMENSIONS: DefaultDimension[] = [
  {
    key: 'clarityLogic', name: '명확성 & 논리성', description: '의사 표현의 명확성과 논리적 구성', weight: 20,
    scoringRubric: [
      { score: 2, label: '매우 미흡', description: '발화가 거의 없거나 주제와 무관한 단어 나열. 논리 구조 전혀 없음.', behaviorAnchor: '발화가 거의 없거나 "어..." "글쎄요" 같은 단편 소리만 내거나 주제와 무관한 말을 늘어놓음. 문장 단위의 의미 전달 불가.' },
      { score: 4, label: '미흡', description: '의도는 파악되나 근거 없이 주장만 하거나 문장이 단편적. 두서없는 구성.', behaviorAnchor: '"그냥 이게 맞아요"처럼 근거 없이 주장만 반복하거나 주제가 자주 바뀜. 상대가 무엇을 원하는지 파악하기 어려움.' },
      { score: 6, label: '보통', description: '기본적인 주장과 근거가 있으나 구조가 약하거나 핵심이 불분명한 경우가 있음.', behaviorAnchor: '주장과 이유를 모두 말하지만 핵심이 중간에 묻히거나 결론이 불분명. "여러 가지 이유가 있는데..."로 시작하지만 마무리가 흐릿함.' },
      { score: 8, label: '우수', description: '대체로 명확하고 논리적 근거 제시. 간혹 애매한 표현이나 논리 비약이 있음.', behaviorAnchor: '핵심 메시지를 먼저 제시하고 2~3가지 근거를 순서대로 설명. 간혹 "그러니까" 수준의 연결어가 부족하거나 세부 근거가 빠짐.' },
      { score: 10, label: '탁월', description: '명확한 핵심 메시지, 탄탄한 논리 구조, 구체적 사례/데이터 인용, 일관성 탁월.', behaviorAnchor: '"결론은 A입니다. 이유는 첫째…둘째…이며, 실제로 B팀에서 이 방식으로 30% 효율 개선을 달성했습니다"처럼 두괄식 구조에 구체적 근거와 사례를 결합.' },
    ],
  },
  {
    key: 'listeningEmpathy', name: '경청 & 공감', description: '상대방의 말을 듣고 공감하는 능력', weight: 20,
    scoringRubric: [
      { score: 2, label: '매우 미흡', description: '상대방 발화를 완전히 무시하거나 엉뚱한 응답. 공감 표현 전무.', behaviorAnchor: '상대가 불만을 표출하는데 "어쨌든 제 제안이..."처럼 상대 발화를 완전히 무시하고 자기 이야기만 함. 공감 표현이 단 한 번도 없음.' },
      { score: 4, label: '미흡', description: '상대방 말에 최소한 반응하나 내용 반영 없이 자기 이야기만 함.', behaviorAnchor: '"네, 알겠습니다" 한 마디 후 바로 자기 주장으로 넘어감. 상대 발화 내용을 재진술하거나 구체적으로 반영하지 않음.' },
      { score: 6, label: '보통', description: '상대방 말을 일부 참조하나 요약·재진술 부족. 공감이 형식적("네", "알겠습니다" 수준).', behaviorAnchor: '"말씀하신 것처럼 비용 문제가 있군요"처럼 상대 말을 한 번 언급하지만 감정·니즈 탐색 없이 바로 해결책 제시로 이동.' },
      { score: 8, label: '우수', description: '상대방 발화를 파악하고 관련 반응. 재진술·공감 표현. 감정 인식 시도.', behaviorAnchor: '"말씀하시는 우려가 일정 압박 때문이군요. 그 부분이 많이 부담되셨겠어요"처럼 상대 감정을 인식하고 재진술한 뒤 입장을 반영해 답변.' },
      { score: 10, label: '탁월', description: '상대방 핵심 우려를 정확히 짚어 재진술하고, 감정 인식, 적극적 공감, 니즈 탐색.', behaviorAnchor: '"지금 말씀하시는 걸 들어보면, 일정 문제보다 팀원 부담이 더 큰 걱정이신 것 같아요. 제가 제대로 이해한 건가요?"처럼 핵심 니즈를 짚고 확인 질문.' },
    ],
  },
  {
    key: 'appropriatenessAdaptability', name: '적절성 & 상황대응', description: '상황에 맞는 적절한 대응', weight: 20,
    scoringRubric: [
      { score: 2, label: '매우 미흡', description: '상황과 전혀 어울리지 않는 발언, 갈등 악화, 역할 혼동.', behaviorAnchor: '상사에게 반말 사용, 협상 자리에서 감정적 폭발, 상황과 무관한 주제 돌발 제기 등 맥락을 완전히 이탈한 발언.' },
      { score: 4, label: '미흡', description: '상황 인식이 부족하거나 부적절한 표현이 반복됨. 상황 변화에 둔감.', behaviorAnchor: '상대가 분위기를 전환하는데도 같은 어조 반복, 상황 변화(상대 감정 악화)를 인지하지 못하고 동일 전략 고수.' },
      { score: 6, label: '보통', description: '대체로 상황에 맞는 발언이나 간혹 어색하거나 타이밍 미스. 대응 유연성 부족.', behaviorAnchor: '일반적으로 적절하지만 상대가 흥분할 때 타이밍 없이 숫자/데이터를 나열하거나 유머가 어색하게 삽입되는 순간 발생.' },
      { score: 8, label: '우수', description: '상황 변화에 잘 대응하고 적절한 표현 선택. 소소한 실수는 있음.', behaviorAnchor: '상대 감정 변화를 감지해 어조를 낮추거나 화제를 전환. 간혹 한 박자 늦게 대응하는 경우 있지만 전반적으로 상황 파악 우수.' },
      { score: 10, label: '탁월', description: '상황별 최적 표현과 어조 선택. 갈등 발생 시 유연하게 전환. 분위기 조율 능숙.', behaviorAnchor: '분위기가 경색될 때 "잠깐, 우리가 같은 목표를 갖고 있다는 걸 먼저 확인하죠"처럼 갈등을 즉시 재프레이밍하며 분위기를 조율.' },
    ],
  },
  {
    key: 'persuasivenessImpact', name: '설득력 & 영향력', description: '상대방을 설득하고 영향을 미치는 능력', weight: 20,
    scoringRubric: [
      { score: 2, label: '매우 미흡', description: '설득 시도 없거나 근거 없이 요구·강요만 하여 역효과 발생.', behaviorAnchor: '"무조건 제 방식대로 해야 해요"처럼 근거 없이 강압적 요구만 하거나 설득 시도 자체가 없어 상대 반감 유발.' },
      { score: 4, label: '미흡', description: '일부 주장이 있으나 논리적 근거나 구체적 사례 거의 없음. 상대방 이익 미반영.', behaviorAnchor: '"이게 더 좋은 방법입니다"라고 주장하지만 왜 좋은지 구체적 근거 없음. 상대가 어떤 이익을 얻는지 전혀 언급 안 함.' },
      { score: 6, label: '보통', description: '부분적 논거 제시. 상대 입장 일부 반영하나 설득력 약함. 합의 도출 미흡.', behaviorAnchor: '한두 가지 근거는 제시하나 상대의 구체적 반론에 재반박하지 못하거나 "한번 생각해 보세요" 수준으로 마무리.' },
      { score: 8, label: '우수', description: '논리적 근거와 상대 이익 제시. 설득 흐름 구축. 타협 여지 제시.', behaviorAnchor: '"이 방안을 선택하시면 팀 일정 2주 단축과 비용 15% 절감이 가능합니다. 혹시 우려되는 부분이 있다면 조정 여지가 있습니다"처럼 이익 제시 + 타협 가능성 표현.' },
      { score: 10, label: '탁월', description: '체계적 논거, 상대 이익 부각, 감정적 공감과 논리 결합, 구체적 행동 변화 유도.', behaviorAnchor: '공감으로 시작해 상대 핵심 이익을 명확히 짚고, 데이터·사례로 뒷받침하며, 구체적 다음 단계("그럼 이번 주 안에 파일럿 일정을 잡아볼까요?")까지 이끌어냄.' },
    ],
  },
  {
    key: 'strategicCommunication', name: '전략적 커뮤니케이션', description: '목표 달성을 위한 전략적 소통', weight: 20,
    scoringRubric: [
      { score: 2, label: '매우 미흡', description: '목표 없이 반응형 대화. 주도권 전혀 없음. 대화 방향 조율 불가.', behaviorAnchor: '상대의 흐름에만 끌려다니며 어젠다 없이 응답만 반복. 대화를 어떤 방향으로도 이끌려는 시도 전혀 없음.' },
      { score: 4, label: '미흡', description: '목표 의식이 희미하거나 산만하게 대화. 전략적 흐름 없음.', behaviorAnchor: '대화 중 주제가 자주 흔들리거나 목표와 무관한 내용에 시간 소비. 핵심 합의에 이르지 못하고 대화가 표류.' },
      { score: 6, label: '보통', description: '어느 정도 목표 지향적이나 전략 일관성 부족. 기회 포착 미흡.', behaviorAnchor: '어느 정도 방향성은 있으나 상대가 양보 신호를 보낼 때 이를 포착하지 못하고 기회를 놓치거나 전략 전환이 늦음.' },
      { score: 8, label: '우수', description: '대화 흐름 주도, 목표 지향적 발언, 타협·조율 시도.', behaviorAnchor: '대화 시작 시 의도를 명확히 하고 흐름을 주도. 교착 상태에서 "다른 접근법을 시도해 보죠"처럼 전략적 전환 실행.' },
      { score: 10, label: '탁월', description: '전략적 순서로 대화 구성. 상대 반응에 따른 전술 조정. 합의 도출 주도.', behaviorAnchor: '처음부터 끝까지 단계적 전략(공감→공통목표 확인→이익 제시→합의 확인)을 유지하며 상대 반응에 따라 전술을 실시간 조정하고 명확한 합의로 마무리.' },
    ],
  },
];

const dimension = (locale: ContentLocale, key: string, name: string, description: string, bands: [string, string][]): DefaultDimension => ({
  key, name, description, weight: 20,
  scoringRubric: bands.map(([bandDescription, behaviorAnchor], index) => ({
    score: RUBRIC_SCORES[index], label: RUBRIC_LEVEL_LABELS[locale][index], description: bandDescription, behaviorAnchor,
  })),
});

const EN_DIMENSIONS: DefaultDimension[] = [
  dimension("en", "clarityLogic", "Clarity & Logic", "Clear expression and logical structure", [["Barely speaks or lists words unrelated to the topic. No logical structure.", "Only utters fragments such as \"Um...\" or \"Well...\" or talks about unrelated things; no sentence-level meaning is conveyed."], ["Intent is visible, but claims lack support and sentences are fragmented or disorganized.", "Repeats a claim without support, e.g. \"This is just right,\" or keeps changing topics so the listener cannot tell what is wanted."], ["Basic claim and reasons, but the structure is weak or the main point is sometimes unclear.", "States both claim and reasons, but the main point gets buried or the conclusion is vague, e.g. \"There are several reasons...\" with no clear ending."], ["Mostly clear with logical support; occasional vague wording or logical leaps.", "Leads with the key message and explains two or three reasons in order; transitions or supporting detail are occasionally missing."], ["Clear key message, solid logic, concrete examples or data, and excellent consistency.", "Leads with the conclusion and supports it concretely: \"My conclusion is A, for two reasons... Team B improved efficiency by 30% this way.\""]]),
  dimension("en", "listeningEmpathy", "Listening & Empathy", "Ability to listen to the other person and empathize", [["Completely ignores what the other person says or replies off-target. No empathy.", "When the other person voices a complaint, ignores it (\"Anyway, my proposal is...\") and never shows empathy."], ["Responds minimally but talks only about their own points.", "Says \"Yes, I understand\" and moves straight to their own claim without restating or addressing what was said."], ["Refers to some of what was said, but rarely summarizes; empathy is formulaic.", "Mentions the point once (\"So there is a cost issue, as you said\") and jumps to a solution without exploring feelings or needs."], ["Understands and responds to what was said, restates, empathizes and tries to recognize emotions.", "Recognizes and restates the feeling before answering: \"So the concern is schedule pressure. That must have been a real burden.\""], ["Precisely restates the core concern, recognizes emotions, actively empathizes and explores needs.", "Names the underlying need and checks it: \"It sounds like the load on your team worries you more than the schedule. Did I get that right?\""]]),
  dimension("en", "appropriatenessAdaptability", "Appropriateness & Adaptability", "Responding appropriately to the situation", [["Remarks do not fit the situation at all, worsen conflict or confuse roles.", "Leaves the context entirely, e.g. talks down to a manager, has an emotional outburst in a negotiation, or raises an unrelated topic."], ["Poor situational awareness or repeated inappropriate wording; slow to notice changes.", "Keeps the same tone and strategy while the other person shifts the mood or grows upset."], ["Mostly appropriate, but sometimes awkward or badly timed; limited flexibility.", "Generally suitable, but lists figures when the other person is agitated or inserts humor awkwardly."], ["Adapts well to changes and chooses suitable wording, with minor slips.", "Notices an emotional shift and softens the tone or changes topic, occasionally a beat late."], ["Chooses the best wording and tone for each moment, redirects conflict smoothly and manages the mood.", "When things stall, reframes immediately: \"Before we go on, let us confirm we share the same goal.\""]]),
  dimension("en", "persuasivenessImpact", "Persuasiveness & Impact", "Ability to persuade and influence the other person", [["No attempt to persuade, or only unsupported demands that backfire.", "Makes coercive demands such as \"It has to be done my way,\" or never tries to persuade, provoking resistance."], ["Some claims, but little logic or examples and no regard for the other party's interests.", "Says \"This is the better way\" without explaining why or what the other person gains."], ["Partial arguments that somewhat reflect the other side but persuade weakly; limited agreement.", "Gives one or two reasons but cannot answer a specific objection, ending with \"Please think about it.\""], ["Presents logical reasons and the other party's benefits, builds a persuasive flow and leaves room to compromise.", "Offers benefit and flexibility: \"This saves two weeks and 15% in cost. If anything concerns you, we can adjust.\""], ["Systematic argument that highlights the other party's benefit, combines empathy with logic and drives concrete action.", "Opens with empathy, names the core interest, backs it with data, and secures a next step: \"Shall we schedule a pilot this week?\""]]),
  dimension("en", "strategicCommunication", "Strategic Communication", "Communicating strategically to reach a goal", [["Purely reactive with no goal, no initiative and no ability to steer.", "Follows the other person with no agenda and never tries to lead the conversation anywhere."], ["Weak sense of purpose or scattered conversation with no strategic flow.", "Topics drift, time goes to matters unrelated to the goal, and no key agreement is reached."], ["Somewhat goal-oriented but inconsistent; misses opportunities.", "Has a direction but misses the other person's signals of concession or changes strategy too late."], ["Leads the flow with goal-oriented remarks and attempts compromise.", "States intent at the start and, at a deadlock, shifts deliberately: \"Let us try a different approach.\""], ["Structures the conversation in a strategic sequence, adjusts tactics to reactions and leads to agreement.", "Keeps a staged strategy (empathy, shared goal, benefit, confirmation), adapting in real time and closing with a clear agreement."]]),
];

const JA_DIMENSIONS: DefaultDimension[] = [
  dimension("ja", "clarityLogic", "明確性・論理性", "意思表示の明確さと論理的な構成", [["発言がほとんどないか、テーマと無関係な単語を並べる。論理構造がまったくない。", "「えーと」「そうですね」などの断片だけを発するか無関係な話をし、文単位で意味が伝わらない。"], ["意図は分かるが根拠のない主張のみで、文が断片的。まとまりがない。", "「とにかくこれが正しいです」と根拠なく繰り返すか話題が頻繁に変わり、何を求めているのか把握しにくい。"], ["基本的な主張と根拠はあるが、構造が弱いか要点が不明確なことがある。", "主張と理由は述べるが要点が埋もれたり結論が曖昧。「理由はいくつかあるのですが…」で締めくくりがぼやける。"], ["おおむね明確で論理的な根拠を示す。時に曖昧な表現や論理の飛躍がある。", "要点を先に示し2〜3の根拠を順に説明する。時折つなぎや細部の根拠が欠ける。"], ["明確な要点、堅固な論理、具体的な事例・データ、優れた一貫性。", "「結論はAです。理由は第一に…第二に…で、実際にBチームはこの方法で効率を30%改善しました」のように結論先行で裏付ける。"]]),
  dimension("ja", "listeningEmpathy", "傾聴・共感", "相手の話を聞き共感する力", [["相手の発言を完全に無視するか的外れな応答。共感表現がない。", "相手が不満を述べても「とにかく私の提案は…」と無視して自分の話だけをする。"], ["最低限は反応するが、内容を反映せず自分の話だけをする。", "「はい、分かりました」の一言ですぐ自分の主張に移り、相手の内容を言い換えない。"], ["相手の話を一部参照するが要約・言い換えが不足。共感が形式的。", "「おっしゃるとおり費用の問題がありますね」と一度触れるだけで、感情やニーズを探らず解決策に移る。"], ["発言を理解して関連する反応を返し、言い換えと共感を示して感情を認識しようとする。", "「ご懸念は納期の圧力なのですね。ご負担が大きかったと思います」と感情を受け止めてから答える。"], ["核心の懸念を正確に言い換え、感情を認識し、積極的に共感してニーズを探る。", "「納期よりもチームの負担がより心配なのだと受け取りました。合っていますか」と核心を確認する。"]]),
  dimension("ja", "appropriatenessAdaptability", "適切性・状況対応", "状況に合った適切な対応", [["状況にまったく合わない発言で対立を悪化させ、役割を混同する。", "上司にくだけた言葉を使う、交渉で感情を爆発させる、無関係な話題を持ち出すなど文脈を逸脱する。"], ["状況認識が不足し不適切な表現を繰り返す。変化に鈍感。", "相手が雰囲気を変えても同じ口調を続け、感情の悪化に気づかず同じ戦略に固執する。"], ["おおむね状況に合うが、時にぎこちないかタイミングを逃す。柔軟性が不足。", "基本は適切だが、相手が興奮しているときに数字を並べたりユーモアを不自然に挟んだりする。"], ["状況の変化にうまく対応し適切な表現を選ぶ。小さなミスはある。", "感情の変化に気づいて口調を和らげるか話題を変える。時に一拍遅れる。"], ["状況ごとに最適な表現と口調を選び、対立を柔軟に転換し雰囲気を整える。", "膠着時に「まず同じ目標を持っていることを確認しましょう」とすぐ捉え直す。"]]),
  dimension("ja", "persuasivenessImpact", "説得力・影響力", "相手を説得し影響を与える力", [["説得を試みないか、根拠なく要求・強要して逆効果になる。", "「必ず私のやり方でやってください」と根拠なく迫り、反感を招く。"], ["主張はあるが論理的根拠や事例がほとんどなく、相手の利益を反映しない。", "「こちらの方が良いです」と言うだけで、理由も相手の利益も示さない。"], ["部分的な論拠を示し相手の立場を一部反映するが、説得力が弱い。", "根拠は1〜2個示すが具体的な反論に答えられず「ご検討ください」で終わる。"], ["論理的根拠と相手の利益を示し、説得の流れを作り妥協の余地を示す。", "「この案なら期間を2週間、費用を15%削減できます。ご懸念があれば調整も可能です」と利益と柔軟性を示す。"], ["体系的な論拠、相手の利益の強調、共感と論理の結合で具体的な行動を引き出す。", "共感から始めて核心の利益を示し、データで裏付け、「今週中に試行の日程を決めませんか」まで導く。"]]),
  dimension("ja", "strategicCommunication", "戦略的コミュニケーション", "目標達成のための戦略的な対話", [["目標がなく受け身の対話。主導権がまったくない。", "議題を持たず相手の流れに引きずられ、会話を導こうとしない。"], ["目標意識が薄く散漫で、戦略的な流れがない。", "話題が揺れ、目標と無関係な内容に時間を使い、合意に至らない。"], ["ある程度目標志向だが一貫性が不足し、機会を逃す。", "方向性はあるが相手の譲歩の兆しを捉えられず、戦略転換が遅い。"], ["会話の流れを主導し、目標志向の発言と妥協の調整を試みる。", "冒頭で意図を明確にし、膠着時には「別の方法を試しましょう」と転換する。"], ["戦略的な順序で会話を組み立て、反応に応じて戦術を調整し合意を主導する。", "共感→共通目標→利益提示→合意確認の段階を保ち、リアルタイムで調整して明確な合意で締める。"]]),
];

const ZH_DIMENSIONS: DefaultDimension[] = [
  dimension("zh", "clarityLogic", "清晰性与逻辑性", "表达清晰、结构合乎逻辑", [["几乎不发言，或罗列与主题无关的词语，毫无逻辑结构。", "只发出“嗯……”“这个嘛”之类的片段，或谈论无关内容，无法以句子传达意思。"], ["能看出意图，但只有主张没有依据，语句零散、缺乏条理。", "反复说“反正这样就对了”却无依据，或频繁换话题，让人难以理解其诉求。"], ["有基本主张和依据，但结构较弱，重点有时不明确。", "说出了主张和理由，但重点被淹没或结论含糊，如以“原因有很多……”开头却收不住。"], ["大体清晰并给出合理依据，偶有含糊表达或逻辑跳跃。", "先提出核心信息，再依次说明两三条依据，偶尔缺少衔接或细节。"], ["核心信息明确、逻辑严密、引用具体案例或数据、前后一致。", "“结论是A。理由一是……二是……，B团队用这种方法实际提升了30%的效率。”"]]),
  dimension("zh", "listeningEmpathy", "倾听与共情", "倾听对方并产生共情的能力", [["完全无视对方发言或答非所问，没有任何共情表达。", "对方表达不满时只说“总之我的方案是……”，完全无视对方。"], ["仅作最低限度回应，不回应内容，只谈自己。", "说一句“好的，知道了”就转向自己的主张，不复述也不回应对方内容。"], ["部分引用对方的话，但缺少总结复述，共情流于形式。", "提到一次“您说的确实有成本问题”，未了解感受和需求就直接给方案。"], ["理解对方发言并作出相关回应，能复述、共情并尝试识别情绪。", "“原来您担心的是进度压力，这一定让您很有负担。”先回应感受再作答。"], ["准确复述核心顾虑，识别情绪，积极共情并挖掘需求。", "“听起来比起进度，您更担心团队的负担，我理解得对吗？”点出核心并确认。"]]),
  dimension("zh", "appropriatenessAdaptability", "得体性与应变", "根据情境作出恰当回应", [["言语与情境完全不符，激化冲突或混淆角色。", "对上级使用不敬语气、在谈判中情绪爆发、突然提出无关话题等。"], ["情境认知不足或反复使用不当表达，对变化迟钝。", "对方已转变气氛或情绪恶化时，仍用同样语气和策略。"], ["大体得体，但偶尔生硬或时机不当，灵活性不足。", "总体合适，但在对方激动时罗列数字，或生硬地插入玩笑。"], ["能较好应对变化并选择合适表达，有小失误。", "察觉情绪变化后放缓语气或转换话题，偶尔慢半拍。"], ["针对各种情境选择最佳表达和语气，灵活化解冲突，善于调节气氛。", "气氛僵持时立即重塑框架：“我们先确认一下，大家的目标是一致的。”"]]),
  dimension("zh", "persuasivenessImpact", "说服力与影响力", "说服并影响对方的能力", [["没有尝试说服，或只无依据地要求、强迫，适得其反。", "“必须按我的方式做”，强硬要求引发对方反感。"], ["有一些主张，但几乎没有依据或案例，未考虑对方利益。", "只说“这个办法更好”，不说明原因和对方能得到什么。"], ["提出部分论据并部分考虑对方立场，但说服力较弱。", "给出一两条理由，却无法回应具体反驳，以“您考虑一下”收尾。"], ["给出合理依据和对方收益，形成说服脉络并留有妥协空间。", "“这个方案可缩短两周、节省15%成本，如有顾虑我们可以调整。”"], ["论证系统，突出对方收益，结合共情与逻辑，促成具体行动。", "从共情切入，点明核心利益，用数据支撑，并推进到“本周定一下试点时间好吗？”"]]),
  dimension("zh", "strategicCommunication", "战略沟通", "为达成目标进行有策略的沟通", [["没有目标、被动应答，毫无主导权。", "没有议程，只被对方牵着走，从不尝试引导对话。"], ["目标意识模糊、对话散漫，缺乏策略脉络。", "话题摇摆，时间花在无关内容上，未能达成关键共识。"], ["有一定目标导向，但策略不够一致，错失机会。", "有方向，但没抓住对方的让步信号，策略调整过慢。"], ["主导对话节奏，发言围绕目标，尝试协调妥协。", "开场明确意图，陷入僵局时说“换个思路试试”。"], ["按战略顺序组织对话，依据反应调整战术，主导达成共识。", "保持“共情→确认共同目标→说明收益→确认共识”的步骤，实时调整并以明确共识收尾。"]]),
];

export const DEFAULT_EVALUATION_DIMENSIONS: Record<ContentLocale, DefaultDimension[]> = {
  ko: KOREAN_DIMENSIONS, en: EN_DIMENSIONS, ja: JA_DIMENSIONS, zh: ZH_DIMENSIONS,
};
