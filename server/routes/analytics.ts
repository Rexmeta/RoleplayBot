import { Router } from "express";
import { storage, db } from "../storage";
import { fileManager } from "../services/fileManager";
import { getOperatorAccessibleCategoryIds, asyncHandler, createHttpError } from "./routerHelpers";
import type { EvaluationScore, DetailedFeedback } from "@shared/schema";
import { isPersonaXScenarioId } from "@shared/personaX";
import { aiUsageLogs, users } from "@shared/schema";
import { gte, lte, and, sql, inArray, asc, desc, eq } from "drizzle-orm";

export default function createAnalyticsRouter(isAuthenticated: any) {
  const router = Router();

  router.get("/api/users/me/feedback-history", isAuthenticated, asyncHandler(async (req, res) => {
    // @ts-ignore
    const userId = req.user?.id;
    const { scenarioId, personaId } = req.query;

    if (!scenarioId || !personaId) {
      throw createHttpError(400, "scenarioId and personaId are required");
    }

    const userScenarioRuns = await storage.getUserScenarioRuns(userId);
    const matchingScenarioRuns = userScenarioRuns.filter(sr => sr.scenarioId === scenarioId);

    if (matchingScenarioRuns.length === 0) {
      return res.json([]);
    }

    const scenarioRunIds = matchingScenarioRuns.map(sr => sr.id);

    const allPersonaRuns: any[] = [];
    for (const srId of scenarioRunIds) {
      const pRuns = await storage.getPersonaRunsByScenarioRun(srId);
      allPersonaRuns.push(...pRuns);
    }

    const matchingPersonaRuns = allPersonaRuns
      .filter(pr => pr.personaId === personaId && pr.status === 'completed')
      .sort((a, b) => new Date(b.completedAt || b.startedAt).getTime() - new Date(a.completedAt || a.startedAt).getTime())
      .slice(0, 5);

    if (matchingPersonaRuns.length === 0) {
      return res.json([]);
    }

    const historyItems = [];
    for (const pr of matchingPersonaRuns) {
      const fb = await storage.getFeedbackByConversationId(pr.id);
      if (fb) {
        historyItems.push({
          personaRunId: pr.id,
          completedAt: pr.completedAt || pr.startedAt,
          overallScore: fb.overallScore,
          scores: fb.scores,
        });
      }
    }

    res.json(historyItems);
  }));

  router.get("/api/analytics/summary", isAuthenticated, asyncHandler(async (req, res) => {
    // @ts-ignore - req.user는 auth 미들웨어에서 설정됨
    const userId = req.user?.id;

    const userScenarioRuns = await storage.getUserScenarioRuns(userId);

    // 롤플레이X 전용 분석: __free_chat__ 및 __user_persona__:* 등 특수 ID 제외
    const roleplayScenarioRuns = userScenarioRuns.filter(sr => !isPersonaXScenarioId(sr.scenarioId));
    const completedScenarioRuns = roleplayScenarioRuns.filter(sr => sr.status === 'completed');

    // 롤플레이X 페르소나 런 ID 세트 구성 (feedbacks 필터링용)
    const allRoleplayPersonaRuns = (await Promise.all(
      roleplayScenarioRuns.map(sr => storage.getPersonaRunsByScenarioRun(sr.id))
    )).flat();

    const roleplayPersonaRunIds = new Set(allRoleplayPersonaRuns.map(pr => pr.id));

    const terminationOutcomes = { success: 0, failure: 0, timeout: 0 };
    allRoleplayPersonaRuns.forEach(pr => {
      const simState = pr.simulationState as { terminationReason?: string } | null;
      const reason = simState?.terminationReason;
      if (reason === 'success') terminationOutcomes.success++;
      else if (reason === 'failure') terminationOutcomes.failure++;
      else if (reason === 'timeout') terminationOutcomes.timeout++;
    });

    const allUserFeedbacks = await storage.getUserFeedbacks(userId);
    // 롤플레이X 피드백만 사용 (자유 대화 제외)
    // insufficient_data 상태 피드백은 점수 통계에서 제외
    const userFeedbacks = allUserFeedbacks.filter(f => {
      if (f.personaRunId == null || !roleplayPersonaRunIds.has(f.personaRunId)) return false;
      if (f.reportStatus === 'insufficient_data') return false;
      if (f.reportStatus == null && (f.detailedFeedback as any)?.reportStatus === 'insufficient_data') return false;
      return true;
    });

    if (userFeedbacks.length === 0) {
      return res.json({
        totalSessions: roleplayScenarioRuns.length,
        completedSessions: completedScenarioRuns.length,
        totalFeedbacks: 0,
        averageScore: 0,
        categoryAverages: {},
        scoreHistory: [],
        topStrengths: [],
        topImprovements: [],
        overallGrade: 'N/A',
        progressTrend: 'neutral',
        terminationOutcomes,
      });
    }

    const scorableFeedbacks = userFeedbacks.filter(f => f.overallScore != null);
    const averageScore = scorableFeedbacks.length > 0
      ? Math.round(scorableFeedbacks.reduce((acc, f) => acc + (f.overallScore ?? 0), 0) / scorableFeedbacks.length)
      : 0;

    const criteriaSetStats: Record<string, {
      setId: string;
      setName: string;
      feedbackCount: number;
      criteria: Record<string, { total: number; count: number; name: string; icon: string; color: string; }>;
    }> = {};

    userFeedbacks.forEach(feedback => {
      const detailedFb = feedback.detailedFeedback as any;
      const setId = detailedFb?.evaluationCriteriaSetId || 'default-criteria-set';
      const setName = detailedFb?.evaluationCriteriaSetName || '기본 평가 기준';

      if (!criteriaSetStats[setId]) {
        criteriaSetStats[setId] = {
          setId,
          setName,
          feedbackCount: 0,
          criteria: {}
        };
      }
      criteriaSetStats[setId].feedbackCount += 1;

      const scoresArray = feedback.scores as any[];
      if (Array.isArray(scoresArray)) {
        scoresArray.forEach(scoreItem => {
          const key = scoreItem.category;
          if (!criteriaSetStats[setId].criteria[key]) {
            criteriaSetStats[setId].criteria[key] = {
              total: 0,
              count: 0,
              name: scoreItem.name || key,
              icon: scoreItem.icon || '📊',
              color: scoreItem.color || 'blue'
            };
          }
          criteriaSetStats[setId].criteria[key].total += scoreItem.score || 0;
          criteriaSetStats[setId].criteria[key].count += 1;
        });
      }
    });

    const usedCriteriaSets = Object.entries(criteriaSetStats).map(([setId, stats]) => ({
      id: setId,
      name: stats.setName,
      feedbackCount: stats.feedbackCount
    })).sort((a, b) => b.feedbackCount - a.feedbackCount);

    const criteriaStats: Record<string, {
      total: number;
      count: number;
      name: string;
      icon: string;
      color: string;
    }> = {};

    Object.values(criteriaSetStats).forEach(setStats => {
      Object.entries(setStats.criteria).forEach(([key, stats]) => {
        if (!criteriaStats[key]) {
          criteriaStats[key] = { total: 0, count: 0, name: stats.name, icon: stats.icon, color: stats.color };
        }
        criteriaStats[key].total += stats.total;
        criteriaStats[key].count += stats.count;
      });
    });

    const categoryAverages: Record<string, number> = {};
    Object.entries(criteriaStats).forEach(([key, stats]) => {
      if (stats.count > 0) {
        categoryAverages[key] = Number((stats.total / stats.count).toFixed(2));
      }
    });

    const criteriaDetails = Object.entries(criteriaStats).map(([key, stats]) => ({
      key,
      name: stats.name,
      icon: stats.icon,
      color: stats.color,
      averageScore: stats.count > 0 ? Number((stats.total / stats.count).toFixed(2)) : 0,
      evaluationCount: stats.count
    })).sort((a, b) => b.evaluationCount - a.evaluationCount);

    const scoreHistory = userFeedbacks
      .filter(f => f.overallScore != null)
      .map(f => {
        const createdDate = new Date(f.createdAt);
        const year = createdDate.getFullYear();
        const month = String(createdDate.getMonth() + 1).padStart(2, '0');
        const day = String(createdDate.getDate()).padStart(2, '0');
        const dateStr = `${year}-${month}-${day}`;
        const scoresArr = f.scores as EvaluationScore[];
        const detailedFb = f.detailedFeedback as DetailedFeedback;
        const cappedInScores = Array.isArray(scoresArr) && scoresArr.some(s => s.evidenceCapped === true);
        const cappedInAdjustments = !!(detailedFb?.scoreAdjustments?.evidenceCappedDimensions?.length);
        const hasEvidenceCap = cappedInScores || cappedInAdjustments;
        return {
          date: dateStr,
          time: createdDate.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
          score: f.overallScore as number,
          conversationId: f.personaRunId || f.conversationId,
          hasEvidenceCap
        };
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const allStrengths = userFeedbacks.flatMap(f => {
      const strengths = (f.detailedFeedback as any)?.strengths || [];
      return Array.isArray(strengths) ? strengths : [];
    });
    const allImprovements = userFeedbacks.flatMap(f => {
      const improvements = (f.detailedFeedback as any)?.improvements || [];
      return Array.isArray(improvements) ? improvements : [];
    });

    const categorizeItem = (text: string, type: 'strength' | 'improvement'): string => {
      const lower = text.toLowerCase();

      if (type === 'strength') {
        if (lower.includes('명확') || lower.includes('핵심') || lower.includes('제시')) return '명확한 문제 제시';
        if (lower.includes('일관') || lower.includes('주장') || lower.includes('설득')) return '일관된 주장 유지';
        if (lower.includes('논리') || lower.includes('대응') || lower.includes('반박')) return '논리적 대응';
        if (lower.includes('대안') || lower.includes('해결')) return '적극적 태도와 대안 제시';
        if (lower.includes('태도') || lower.includes('적극')) return '적극적 태도와 대안 제시';
        if (lower.includes('인지') || lower.includes('전환')) return '상황 인식과 전환';
        if (lower.includes('공감') || lower.includes('상대') || lower.includes('이해')) return '상대방 고려';
        return '의사소통 능력';
      } else {
        if (lower.includes('비언어') || lower.includes('침묵') || lower.includes('망설')) return '명확한 표현과 자신감';
        if (lower.includes('공감') || lower.includes('이해') || lower.includes('감정')) return '공감 표현 강화';
        if (lower.includes('구체') || lower.includes('대안') || lower.includes('실행')) return '구체적 대안 제시';
        if (lower.includes('비난') || lower.includes('표현') || lower.includes('용어')) return '협력적 표현';
        if (lower.includes('현실') || lower.includes('실현') || lower.includes('가능')) return '현실성 검토';
        if (lower.includes('데이터') || lower.includes('근거') || lower.includes('논거')) return '데이터 기반 설득';
        return '의사소통 개선';
      }
    };

    const categorizedStrengths = allStrengths.map(s => categorizeItem(s, 'strength'));
    const categorizedImprovements = allImprovements.map(i => categorizeItem(i, 'improvement'));

    const getTopItemsWithDetails = (originalItems: string[], categorizedItems: string[], limit: number = 5) => {
      if (originalItems.length === 0) return [];

      const categoryMap: Record<string, string[]> = {};
      originalItems.forEach((original, index) => {
        const category = categorizedItems[index];
        if (!categoryMap[category]) {
          categoryMap[category] = [];
        }
        categoryMap[category].push(original);
      });

      const frequency = categorizedItems.reduce((acc, category) => {
        acc[category] = (acc[category] || 0) + 1;
        return acc;
      }, {} as Record<string, number>);

      return Object.entries(frequency)
        .sort((a, b) => b[1] - a[1])
        .slice(0, limit)
        .map(([category, count]) => ({
          category,
          count,
          items: categoryMap[category] || []
        }));
    };

    const topStrengths = getTopItemsWithDetails(allStrengths, categorizedStrengths, 5);
    const topImprovements = getTopItemsWithDetails(allImprovements, categorizedImprovements, 5);

    let progressTrend: 'improving' | 'stable' | 'declining' | 'neutral' = 'neutral';
    if (scoreHistory.length >= 2) {
      if (scoreHistory.length >= 6) {
        const recentScores = scoreHistory.slice(-5).map(s => s.score);
        const olderScores = scoreHistory.slice(0, -5).map(s => s.score);
        const recentAvg = recentScores.reduce((a, b) => a + b, 0) / recentScores.length;
        const olderAvg = olderScores.reduce((a, b) => a + b, 0) / olderScores.length;

        if (recentAvg > olderAvg + 2) progressTrend = 'improving';
        else if (recentAvg < olderAvg - 2) progressTrend = 'declining';
        else progressTrend = 'stable';
      } else {
        const midpoint = Math.ceil(scoreHistory.length / 2);
        const recentScores = scoreHistory.slice(midpoint).map(s => s.score);
        const olderScores = scoreHistory.slice(0, midpoint).map(s => s.score);
        const recentAvg = recentScores.reduce((a, b) => a + b, 0) / recentScores.length;
        const olderAvg = olderScores.reduce((a, b) => a + b, 0) / olderScores.length;

        if (recentAvg > olderAvg + 1) progressTrend = 'improving';
        else if (recentAvg < olderAvg - 1) progressTrend = 'declining';
        else progressTrend = 'stable';
      }
    }

    const getOverallGrade = (score: number) => {
      if (score >= 90) return 'A+';
      if (score >= 80) return 'A';
      if (score >= 70) return 'B';
      if (score >= 60) return 'C';
      return 'D';
    };

    const lastCompletedScenario = completedScenarioRuns.length > 0
      ? completedScenarioRuns.sort((a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime())[0]
      : null;

    const criteriaDetailsBySet: Record<string, typeof criteriaDetails> = {};
    Object.entries(criteriaSetStats).forEach(([setId, setStats]) => {
      criteriaDetailsBySet[setId] = Object.entries(setStats.criteria).map(([key, stats]) => ({
        key,
        name: stats.name,
        icon: stats.icon,
        color: stats.color,
        averageScore: stats.count > 0 ? Number((stats.total / stats.count).toFixed(2)) : 0,
        evaluationCount: stats.count
      })).sort((a, b) => b.evaluationCount - a.evaluationCount);
    });

    res.json({
      totalSessions: userScenarioRuns.length,
      completedSessions: completedScenarioRuns.length,
      totalFeedbacks: userFeedbacks.length,
      averageScore,
      categoryAverages,
      criteriaDetails,
      criteriaDetailsBySet,
      usedCriteriaSets,
      scoreHistory,
      topStrengths,
      topImprovements,
      overallGrade: getOverallGrade(averageScore),
      progressTrend,
      lastSessionDate: lastCompletedScenario?.startedAt.toISOString(),
      terminationOutcomes,
    });
  }));

  router.get("/api/admin/analytics/overview", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const categoryIdParam = req.query.categoryId as string | undefined;

    // PersonaX 실행은 롤플레이 개요 지표에서 제외한다.
    const allScenarioRuns = (await storage.getAllScenarioRuns()).filter(sr => !isPersonaXScenarioId(sr.scenarioId));
    const allPersonaRuns = await storage.getAllPersonaRuns();
    const allFeedbacks = await storage.getAllFeedbacks();
    const allScenarios = await fileManager.getAllScenarios();
    const allUsers = await storage.getAllUsers();

    let accessibleCategoryIds: string[] = [];
    let restrictToEmpty = false;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        accessibleCategoryIds = [categoryIdParam];
      } else {
        accessibleCategoryIds = [];
      }
    } else if (user.role === 'operator') {
      accessibleCategoryIds = await getOperatorAccessibleCategoryIds(user);
      if (accessibleCategoryIds.length === 0) {
        restrictToEmpty = true;
      }
    } else if (user.assignedCategoryId) {
      accessibleCategoryIds = [user.assignedCategoryId];
    }

    const scenarios = restrictToEmpty
      ? []
      : accessibleCategoryIds.length > 0
        ? allScenarios.filter((s: any) => accessibleCategoryIds.includes(String(s.categoryId)))
        : allScenarios;
    const scenarioIds = new Set(scenarios.map((s: any) => s.id));

    const allFilteredScenarioRuns = restrictToEmpty
      ? []
      : accessibleCategoryIds.length > 0
        ? allScenarioRuns.filter(sr => scenarioIds.has(sr.scenarioId))
        : allScenarioRuns;

    const abandonedSessions = allFilteredScenarioRuns.filter(sr => sr.status === 'abandoned').length;

    const scenarioRuns = allFilteredScenarioRuns.filter(sr => sr.status !== 'abandoned');
    const scenarioRunIds = new Set(scenarioRuns.map(sr => sr.id));

    const personaRuns = restrictToEmpty
      ? []
      : accessibleCategoryIds.length > 0
        ? allPersonaRuns.filter(pr => scenarioRunIds.has(pr.scenarioRunId))
        : allPersonaRuns.filter(pr => {
            const sr = allScenarioRuns.find(s => s.id === pr.scenarioRunId);
            return sr && sr.status !== 'abandoned';
          });
    const personaRunIds = new Set(personaRuns.map(pr => pr.id));

    const feedbacks = restrictToEmpty
      ? []
      : accessibleCategoryIds.length > 0
        ? allFeedbacks.filter(f => f.personaRunId && personaRunIds.has(f.personaRunId))
        : allFeedbacks;

    const completedPersonaRuns = personaRuns.filter(pr => {
      const scenarioRun = scenarioRuns.find(sr => sr.id === pr.scenarioRunId);
      return scenarioRun?.status === "completed";
    });

    const totalSessions = personaRuns.length;
    const completedSessions = completedPersonaRuns.length;

    const completedFeedbacks = feedbacks.filter(f =>
      completedPersonaRuns.some(pr => pr.id === f.personaRunId) &&
      f.reportStatus !== 'insufficient_data'
    );

    const averageScore = completedFeedbacks.length > 0
      ? parseFloat((completedFeedbacks.reduce((acc, f) => acc + (f.overallScore ?? 0), 0) / completedFeedbacks.length).toFixed(1))
      : 0;

    const personaRunUserIds = new Set(personaRuns.map(pr => {
      const scenarioRun = scenarioRuns.find(sr => sr.id === pr.scenarioRunId);
      return scenarioRun?.userId;
    }).filter(Boolean));
    const activeUsers = personaRunUserIds.size;

    const totalUsers = restrictToEmpty
      ? 0
      : accessibleCategoryIds.length > 0
        ? allUsers.filter(u => u.assignedCategoryId && accessibleCategoryIds.includes(String(u.assignedCategoryId))).length
        : allUsers.length;

    const participationRate = totalUsers > 0 ? Math.round((activeUsers / totalUsers) * 100) : 0;

    const scenarioStatsRaw = personaRuns.reduce((acc, pr) => {
      const scenarioRun = scenarioRuns.find(sr => sr.id === pr.scenarioRunId);
      if (!scenarioRun) return acc;

      const scenario = scenarios.find(s => s.id === scenarioRun.scenarioId);
      const scenarioName = scenario?.title || scenarioRun.scenarioId;
      const userDifficulty = scenarioRun.difficulty || 4;

      if (!acc[scenarioRun.scenarioId]) {
        acc[scenarioRun.scenarioId] = {
          count: 0,
          name: scenarioName,
          difficulties: [] as number[]
        };
      }
      acc[scenarioRun.scenarioId].count += 1;
      acc[scenarioRun.scenarioId].difficulties.push(userDifficulty);

      return acc;
    }, {} as Record<string, { count: number; name: string; difficulties: number[] }>);

    const scenarioStats = Object.entries(scenarioStatsRaw).reduce((acc, [id, data]) => {
      const avgDifficulty = data.difficulties.length > 0
        ? Math.round(data.difficulties.reduce((sum, d) => sum + d, 0) / data.difficulties.length)
        : 2;
      acc[id] = {
        count: data.count,
        name: data.name,
        difficulty: avgDifficulty
      };
      return acc;
    }, {} as Record<string, { count: number; name: string; difficulty: number }>);

    const mbtiUsage = personaRuns.reduce((acc, pr) => {
      const mbti = pr.personaId;
      acc[mbti] = (acc[mbti] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const scenarioScoreMap = completedFeedbacks.reduce((acc, f) => {
      const personaRun = completedPersonaRuns.find(pr => pr.id === f.personaRunId);
      if (!personaRun) return acc;
      const scenarioRun = scenarioRuns.find(sr => sr.id === personaRun.scenarioRunId);
      if (!scenarioRun) return acc;
      const scenarioId = scenarioRun.scenarioId;
      if (!acc[scenarioId]) acc[scenarioId] = { scores: [], name: '' };
      const scenario = scenarios.find((s: any) => s.id === scenarioId);
      acc[scenarioId].name = scenario?.title || scenarioId;
      acc[scenarioId].scores.push(f.overallScore ?? 0);
      return acc;
    }, {} as Record<string, { scores: number[]; name: string }>);

    const scenarioAverages = Object.entries(scenarioScoreMap).map(([id, data]) => ({
      id,
      name: data.name,
      averageScore: data.scores.length > 0
        ? data.scores.reduce((sum, s) => sum + s, 0) / data.scores.length
        : 0,
      sessionCount: data.scores.length
    }));

    const mbtiScoreMap = completedFeedbacks.reduce((acc, f) => {
      const personaRun = completedPersonaRuns.find(pr => pr.id === f.personaRunId);
      if (!personaRun) return acc;
      const mbti = personaRun.personaId;
      if (!acc[mbti]) acc[mbti] = [];
      acc[mbti].push(f.overallScore ?? 0);
      return acc;
    }, {} as Record<string, number[]>);

    const mbtiAverages = Object.entries(mbtiScoreMap).map(([mbti, scores]) => ({
      mbti,
      averageScore: scores.length > 0
        ? scores.reduce((sum, s) => sum + s, 0) / scores.length
        : 0,
      sessionCount: scores.length
    }));

    // completionRate
    const completionRate = totalSessions > 0
      ? Math.round((completedSessions / totalSessions) * 100)
      : 0;

    // sessionsPerUser
    const sessionsPerUser = activeUsers > 0
      ? Math.round((totalSessions / activeUsers) * 10) / 10
      : 0;

    // DAU / WAU / MAU based on scenarioRuns.startedAt
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

    const dauUserIds = new Set<string>();
    const wauUserIds = new Set<string>();
    const mauUserIds = new Set<string>();

    for (const sr of scenarioRuns) {
      if (!sr.userId || !sr.startedAt) continue;
      const startedAt = new Date(sr.startedAt);
      if (startedAt >= startOfToday) dauUserIds.add(String(sr.userId));
      if (startedAt >= sevenDaysAgo) wauUserIds.add(String(sr.userId));
      if (startedAt >= thirtyDaysAgo) mauUserIds.add(String(sr.userId));
    }

    const dau = dauUserIds.size;
    const wau = wauUserIds.size;
    const mau = mauUserIds.size;

    // newUsers / returningUsers based on completed personaRuns per userId
    const completedSessionsPerUser = new Map<string, number>();
    for (const pr of completedPersonaRuns) {
      const scenarioRun = scenarioRuns.find(sr => sr.id === pr.scenarioRunId);
      if (!scenarioRun?.userId) continue;
      const uid = String(scenarioRun.userId);
      completedSessionsPerUser.set(uid, (completedSessionsPerUser.get(uid) || 0) + 1);
    }

    let newUsers = 0;
    let returningUsers = 0;
    for (const count of Array.from(completedSessionsPerUser.values())) {
      if (count === 1) newUsers++;
      else returningUsers++;
    }

    const returningRate = activeUsers > 0
      ? Math.round((returningUsers / activeUsers) * 100)
      : 0;

    // topActiveUsers: top 5 by session count (using all personaRuns)
    const sessionCountPerUser = new Map<string, number>();
    for (const pr of personaRuns) {
      const scenarioRun = scenarioRuns.find(sr => sr.id === pr.scenarioRunId);
      if (!scenarioRun?.userId) continue;
      const uid = String(scenarioRun.userId);
      sessionCountPerUser.set(uid, (sessionCountPerUser.get(uid) || 0) + 1);
    }

    const topActiveUsers = Array.from(sessionCountPerUser.entries())
      .map(([userId, sessionCount]) => ({ userId, sessionCount }))
      .sort((a, b) => b.sessionCount - a.sessionCount)
      .slice(0, 5);

    // topScenarios: top 5 by session count from scenarioStats
    const topScenarios = Object.entries(scenarioStats)
      .map(([id, data]) => ({ id, name: data.name, count: data.count, difficulty: data.difficulty }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // hardestScenarios: top 5 by lowest averageScore (min sessions >= 1)
    const hardestScenarios = scenarioAverages
      .filter(s => s.sessionCount > 0)
      .sort((a, b) => a.averageScore - b.averageScore)
      .slice(0, 5);

    // difficultyUsage: count personaRuns by difficulty level
    const difficultyMap = new Map<number, number>();
    for (const pr of personaRuns) {
      const scenarioRun = scenarioRuns.find(sr => sr.id === pr.scenarioRunId);
      const level = scenarioRun?.difficulty ?? 4;
      difficultyMap.set(level, (difficultyMap.get(level) || 0) + 1);
    }
    const difficultyUsage = Array.from(difficultyMap.entries())
      .map(([level, count]) => ({ level, count }))
      .sort((a, b) => a.level - b.level);

    // totalScenarios and lastContentUpdate
    const totalScenarios = scenarios.length;
    const lastContentUpdate: string | null = scenarios.reduce((latest: Date | null, s: any) => {
      const ts = s.updatedAt ? new Date(s.updatedAt) : null;
      if (!ts) return latest;
      return !latest || ts > latest ? ts : latest;
    }, null as Date | null)?.toISOString() ?? null;

    res.json({
      totalUsers,
      activeUsers,
      totalSessions,
      completedSessions,
      abandonedSessions,
      completionRate,
      participationRate,
      averageScore,
      sessionsPerUser,
      dau,
      wau,
      mau,
      newUsers,
      returningUsers,
      returningRate,
      scenarioStats,
      mbtiUsage,
      scenarioAverages,
      mbtiAverages,
      topActiveUsers,
      topScenarios,
      hardestScenarios,
      difficultyUsage,
      totalScenarios,
      lastContentUpdate
    });
  }));

  router.get("/api/admin/analytics/trends", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const categoryIdParam = req.query.categoryId as string | undefined;

    const allScenarioRuns = (await storage.getAllScenarioRuns()).filter(sr => !isPersonaXScenarioId(sr.scenarioId));
    const allPersonaRuns = await storage.getAllPersonaRuns();
    const allFeedbacks = await storage.getAllFeedbacks();
    const allScenarios = await fileManager.getAllScenarios();

    let accessibleCategoryIds: string[] = [];
    let restrictToEmpty = false;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        accessibleCategoryIds = [categoryIdParam];
      } else {
        accessibleCategoryIds = [];
      }
    } else if (user.role === 'operator') {
      accessibleCategoryIds = await getOperatorAccessibleCategoryIds(user);
      if (accessibleCategoryIds.length === 0) {
        restrictToEmpty = true;
      }
    } else if (user.assignedCategoryId) {
      accessibleCategoryIds = [user.assignedCategoryId];
    }

    const scenarios = restrictToEmpty
      ? []
      : accessibleCategoryIds.length > 0
        ? allScenarios.filter((s: any) => accessibleCategoryIds.includes(String(s.categoryId)))
        : allScenarios;
    const scenarioIds = new Set(scenarios.map((s: any) => s.id));

    const scenarioRuns = restrictToEmpty
      ? []
      : accessibleCategoryIds.length > 0
        ? allScenarioRuns.filter(sr => scenarioIds.has(sr.scenarioId) && sr.status !== 'abandoned')
        : allScenarioRuns.filter(sr => sr.status !== 'abandoned');
    const scenarioRunIds = new Set(scenarioRuns.map(sr => sr.id));

    const personaRuns = restrictToEmpty
      ? []
      : allPersonaRuns.filter(pr => scenarioRunIds.has(pr.scenarioRunId));
    const personaRunIds = new Set(personaRuns.map(pr => pr.id));

    const feedbacks = restrictToEmpty
      ? []
      : allFeedbacks.filter(f => f.personaRunId && personaRunIds.has(f.personaRunId));

    const last30Days = Array.from({ length: 30 }, (_, i) => {
      const date = new Date();
      date.setDate(date.getDate() - (29 - i));
      return date.toISOString().split('T')[0];
    });

    const dailyUsage = last30Days.map(date => {
      const sessionsCount = scenarioRuns.filter(sr =>
        sr.startedAt && sr.startedAt.toISOString().split('T')[0] === date
      ).length;

      const completedCount = scenarioRuns.filter(sr =>
        sr.status === "completed" && sr.startedAt && sr.startedAt.toISOString().split('T')[0] === date
      ).length;

      return {
        date,
        sessions: sessionsCount,
        completed: completedCount
      };
    });

    const performanceTrends = feedbacks
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime())
      .slice(-20)
      .map((feedback, index) => ({
        session: index + 1,
        score: feedback.overallScore,
        date: feedback.createdAt
      }));

    res.json({
      dailyUsage,
      performanceTrends
    });
  }));

  router.get("/api/admin/analytics/emotions", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;

    if (user.role !== 'admin' && user.role !== 'operator') {
      throw createHttpError(403, "관리자 또는 운영자만 접근할 수 있습니다");
    }

    const categoryIdParam = req.query.categoryId as string | undefined;
    const personaTypeParam = (req.query.personaType as string | undefined);
    const personaType: 'mbti' | 'user' | 'all' =
      personaTypeParam === 'user' ? 'user' : personaTypeParam === 'all' ? 'all' : 'mbti';

    const allScenarios = await fileManager.getAllScenarios();
    let scenarioIds: string[] | undefined = undefined;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        scenarioIds = allScenarios
          .filter((s: any) => String(s.categoryId) === String(categoryIdParam))
          .map((s: any) => s.id as string);
      }
    } else if (user.role === 'operator') {
      const accessible = await getOperatorAccessibleCategoryIds(user);
      if (accessible.length > 0) {
        scenarioIds = allScenarios
          .filter((s: any) => accessible.includes(String(s.categoryId)))
          .map((s: any) => s.id as string);
      } else {
        scenarioIds = [];
      }
    }

    if (scenarioIds && scenarioIds.length === 0) {
      return res.json({
        emotions: [],
        totalEmotions: 0,
        uniqueEmotions: 0
      });
    }

    const emotionStats = await storage.getAllEmotionStats(scenarioIds, personaType);

    const emotionEmojis: Record<string, string> = {
      '기쁨': '😊', '슬픔': '😢', '분노': '😠', '놀람': '😲', '중립': '😐',
      '호기심': '🤔', '불안': '😰', '피로': '😫', '실망': '😞', '당혹': '😕', '단호': '😤'
    };

    const totalEmotions = emotionStats.reduce((sum, e) => sum + e.count, 0);

    const emotionsWithDetails = emotionStats.map(e => ({
      emotion: e.emotion,
      emoji: emotionEmojis[e.emotion] || '❓',
      count: e.count,
      percentage: totalEmotions > 0 ? Math.round((e.count / totalEmotions) * 100) : 0
    }));

    res.json({
      emotions: emotionsWithDetails,
      totalEmotions,
      uniqueEmotions: emotionStats.length
    });
  }));

  router.get("/api/admin/analytics/emotions/by-scenario", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;

    if (user.role !== 'admin' && user.role !== 'operator') {
      throw createHttpError(403, "관리자 또는 운영자만 접근할 수 있습니다");
    }

    const categoryIdParam = req.query.categoryId as string | undefined;
    const personaTypeParam = (req.query.personaType as string | undefined);
    const personaType: 'mbti' | 'user' | 'all' =
      personaTypeParam === 'user' ? 'user' : personaTypeParam === 'all' ? 'all' : 'mbti';

    const allScenarios = await fileManager.getAllScenarios();
    let scenarioIds: string[] | undefined = undefined;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        scenarioIds = allScenarios
          .filter((s: any) => String(s.categoryId) === String(categoryIdParam))
          .map((s: any) => s.id as string);
      }
    } else if (user.role === 'operator') {
      const accessible = await getOperatorAccessibleCategoryIds(user);
      if (accessible.length > 0) {
        scenarioIds = allScenarios
          .filter((s: any) => accessible.includes(String(s.categoryId)))
          .map((s: any) => s.id as string);
      } else {
        scenarioIds = [];
      }
    }

    if (scenarioIds && scenarioIds.length === 0) {
      return res.json({ scenarios: [] });
    }

    const scenarioStats = await storage.getEmotionStatsByScenario(scenarioIds, personaType);

    const emotionEmojis: Record<string, string> = {
      '기쁨': '😊', '슬픔': '😢', '분노': '😠', '놀람': '😲', '중립': '😐',
      '호기심': '🤔', '불안': '😰', '피로': '😫', '실망': '😞', '당혹': '😕', '단호': '😤'
    };

    const scenariosWithDetails = scenarioStats.map(scenario => ({
      ...scenario,
      emotions: scenario.emotions.map(e => ({
        ...e,
        emoji: emotionEmojis[e.emotion] || '❓',
        percentage: scenario.totalCount > 0 ? Math.round((e.count / scenario.totalCount) * 100) : 0
      })),
      topEmotion: scenario.emotions[0] ? {
        emotion: scenario.emotions[0].emotion,
        emoji: emotionEmojis[scenario.emotions[0].emotion] || '❓',
        count: scenario.emotions[0].count
      } : null
    }));

    res.json({ scenarios: scenariosWithDetails });
  }));

  router.get("/api/admin/analytics/emotions/by-mbti", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;

    if (user.role !== 'admin' && user.role !== 'operator') {
      throw createHttpError(403, "관리자 또는 운영자만 접근할 수 있습니다");
    }

    const categoryIdParam = req.query.categoryId as string | undefined;

    const allScenarios = await fileManager.getAllScenarios();
    let scenarioIds: string[] | undefined = undefined;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        scenarioIds = allScenarios
          .filter((s: any) => String(s.categoryId) === String(categoryIdParam))
          .map((s: any) => s.id as string);
      }
    } else if (user.role === 'operator') {
      const accessible = await getOperatorAccessibleCategoryIds(user);
      if (accessible.length > 0) {
        scenarioIds = allScenarios
          .filter((s: any) => accessible.includes(String(s.categoryId)))
          .map((s: any) => s.id as string);
      } else {
        scenarioIds = [];
      }
    }

    if (scenarioIds && scenarioIds.length === 0) {
      return res.json({ mbtiStats: [] });
    }

    const mbtiStats = await storage.getEmotionStatsByMbti(scenarioIds);

    const emotionEmojis: Record<string, string> = {
      '기쁨': '😊', '슬픔': '😢', '분노': '😠', '놀람': '😲', '중립': '😐',
      '호기심': '🤔', '불안': '😰', '피로': '😫', '실망': '😞', '당혹': '😕', '단호': '😤'
    };

    const mbtiWithDetails = mbtiStats.map(mbti => ({
      ...mbti,
      emotions: mbti.emotions.map(e => ({
        ...e,
        emoji: emotionEmojis[e.emotion] || '❓',
        percentage: mbti.totalCount > 0 ? Math.round((e.count / mbti.totalCount) * 100) : 0
      })),
      topEmotion: mbti.emotions[0] ? {
        emotion: mbti.emotions[0].emotion,
        emoji: emotionEmojis[mbti.emotions[0].emotion] || '❓',
        count: mbti.emotions[0].count
      } : null
    }));

    res.json({ mbtiStats: mbtiWithDetails });
  }));

  router.get("/api/admin/analytics/emotions/by-difficulty", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;

    if (user.role !== 'admin' && user.role !== 'operator') {
      throw createHttpError(403, "관리자 또는 운영자만 접근할 수 있습니다");
    }

    const categoryIdParam = req.query.categoryId as string | undefined;
    const personaTypeParam = (req.query.personaType as string | undefined);
    const personaType: 'mbti' | 'user' | 'all' =
      personaTypeParam === 'user' ? 'user' : personaTypeParam === 'all' ? 'all' : 'mbti';

    const allScenarios = await fileManager.getAllScenarios();
    let scenarioIds: string[] | undefined = undefined;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        scenarioIds = allScenarios
          .filter((s: any) => String(s.categoryId) === String(categoryIdParam))
          .map((s: any) => s.id as string);
      }
    } else if (user.role === 'operator') {
      const accessible = await getOperatorAccessibleCategoryIds(user);
      if (accessible.length > 0) {
        scenarioIds = allScenarios
          .filter((s: any) => accessible.includes(String(s.categoryId)))
          .map((s: any) => s.id as string);
      } else {
        scenarioIds = [];
      }
    }

    if (scenarioIds && scenarioIds.length === 0) {
      return res.json({ difficultyStats: [] });
    }

    const difficultyStats = await storage.getEmotionStatsByDifficulty(scenarioIds, personaType);

    const emotionEmojis: Record<string, string> = {
      '기쁨': '😊', '슬픔': '😢', '분노': '😠', '놀람': '😲', '중립': '😐',
      '호기심': '🤔', '불안': '😰', '피로': '😫', '실망': '😞', '당혹': '😕', '단호': '😤'
    };

    const difficultyNames: Record<number, string> = {
      1: '입문', 2: '기본', 3: '심화', 4: '전문가'
    };

    const difficultyWithDetails = difficultyStats.map(diff => ({
      ...diff,
      difficultyName: difficultyNames[diff.difficulty] || `레벨 ${diff.difficulty}`,
      emotions: diff.emotions.map(e => ({
        ...e,
        emoji: emotionEmojis[e.emotion] || '❓',
        percentage: diff.totalCount > 0 ? Math.round((e.count / diff.totalCount) * 100) : 0
      })),
      topEmotion: diff.emotions[0] ? {
        emotion: diff.emotions[0].emotion,
        emoji: emotionEmojis[diff.emotions[0].emotion] || '❓',
        count: diff.emotions[0].count
      } : null
    }));

    res.json({ difficultyStats: difficultyWithDetails });
  }));

  router.get("/api/admin/analytics/emotions/by-persona", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;

    if (user.role !== 'admin' && user.role !== 'operator') {
      throw createHttpError(403, "관리자 또는 운영자만 접근할 수 있습니다");
    }

    const categoryIdParam = req.query.categoryId as string | undefined;
    const sinceParam = req.query.since as string | undefined;
    let since: Date | undefined;
    if (sinceParam === '30d') {
      since = new Date();
      since.setDate(since.getDate() - 30);
    }

    const personaTypeParam = (req.query.personaType as string | undefined);
    const personaType: 'mbti' | 'user' | 'all' =
      personaTypeParam === 'user' ? 'user' : personaTypeParam === 'all' ? 'all' : 'mbti';

    const allScenarios = await fileManager.getAllScenarios();
    let scenarioIds: string[] | undefined = undefined;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        scenarioIds = allScenarios
          .filter((s: any) => String(s.categoryId) === String(categoryIdParam))
          .map((s: any) => s.id as string);
      }
    } else if (user.role === 'operator') {
      const accessible = await getOperatorAccessibleCategoryIds(user);
      if (accessible.length > 0) {
        scenarioIds = allScenarios
          .filter((s: any) => accessible.includes(String(s.categoryId)))
          .map((s: any) => s.id as string);
      } else {
        scenarioIds = [];
      }
    }

    if (scenarioIds && scenarioIds.length === 0) {
      return res.json({ personaStats: [] });
    }

    const personaStats = await storage.getEmotionStatsByPersona(scenarioIds, personaType, since);

    const emotionEmojis: Record<string, string> = {
      '기쁨': '😊', '슬픔': '😢', '분노': '😠', '놀람': '😲', '중립': '😐',
      '호기심': '🤔', '불안': '😰', '피로': '😫', '실망': '😞', '당혹': '😕', '단호': '😤'
    };

    const personaWithDetails = personaStats.map(persona => ({
      ...persona,
      emotions: persona.emotions.map(e => ({
        ...e,
        emoji: emotionEmojis[e.emotion] || '❓',
        percentage: persona.totalCount > 0 ? Math.round((e.count / persona.totalCount) * 100) : 0
      })),
      topEmotion: persona.emotions[0] ? {
        emotion: persona.emotions[0].emotion,
        emoji: emotionEmojis[persona.emotions[0].emotion] || '❓',
        count: persona.emotions[0].count,
        percentage: persona.totalCount > 0 ? Math.round((persona.emotions[0].count / persona.totalCount) * 100) : 0
      } : null
    }));

    res.json({ personaStats: personaWithDetails });
  }));

  router.get("/api/admin/analytics/emotions/timeline/:personaRunId", isAuthenticated, asyncHandler(async (req, res) => {
    const { personaRunId } = req.params;

    if (!personaRunId) {
      throw createHttpError(400, "personaRunId is required");
    }

    const timeline = await storage.getEmotionTimelineByPersonaRun(personaRunId);

    const emotionEmojis: Record<string, string> = {
      '기쁨': '😊', '슬픔': '😢', '분노': '😠', '놀람': '😲', '중립': '😐',
      '호기심': '🤔', '불안': '😰', '피로': '😫', '실망': '😞', '당혹': '😕', '단호': '😤'
    };

    const timelineWithEmojis = timeline.map(item => ({
      ...item,
      emoji: item.emotion ? (emotionEmojis[item.emotion] || '❓') : null
    }));

    res.json({ timeline: timelineWithEmojis });
  }));

  router.get("/api/admin/analytics/participants", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const categoryIdParam = req.query.categoryId as string | undefined;
    const search = (req.query.search as string || '').toLowerCase().trim();

    const allScenarioRuns = (await storage.getAllScenarioRuns()).filter(sr => !isPersonaXScenarioId(sr.scenarioId));
    const allPersonaRuns = await storage.getAllPersonaRuns();
    const allFeedbacks = await storage.getAllFeedbacks();
    const allScenarios = await fileManager.getAllScenarios();
    const allUsers = await storage.getAllUsers();
    const allCategories = await storage.getAllCategories();

    let accessibleCategoryIds: string[] = [];
    let restrictToEmpty = false;

    if (user.role === 'admin') {
      if (categoryIdParam) {
        accessibleCategoryIds = [categoryIdParam];
      } else {
        accessibleCategoryIds = [];
      }
    } else if (user.role === 'operator') {
      accessibleCategoryIds = await getOperatorAccessibleCategoryIds(user);
      if (accessibleCategoryIds.length === 0) {
        restrictToEmpty = true;
      }
    }

    if (restrictToEmpty) {
      return res.json({ participants: [] });
    }

    const scenarios = accessibleCategoryIds.length > 0
      ? allScenarios.filter((s: any) => accessibleCategoryIds.includes(String(s.categoryId)))
      : allScenarios;
    const scenarioIds = new Set(scenarios.map((s: any) => s.id));

    const scenarioRuns = accessibleCategoryIds.length > 0
      ? allScenarioRuns.filter(sr => scenarioIds.has(sr.scenarioId) && sr.status !== 'abandoned')
      : allScenarioRuns.filter(sr => sr.status !== 'abandoned');

    const scenarioRunIds = new Set(scenarioRuns.map(sr => sr.id));
    const personaRuns = allPersonaRuns.filter(pr => scenarioRunIds.has(pr.scenarioRunId));
    const personaRunIds = new Set(personaRuns.map(pr => pr.id));

    const feedbacks = allFeedbacks.filter(f =>
      f.personaRunId && personaRunIds.has(f.personaRunId) && f.reportStatus !== 'insufficient_data'
    );

    const scenarioRunsByUser = new Map<string, any[]>();
    for (const sr of scenarioRuns) {
      if (!scenarioRunsByUser.has(sr.userId!)) {
        scenarioRunsByUser.set(sr.userId!, []);
      }
      scenarioRunsByUser.get(sr.userId!)!.push(sr);
    }

    const scenarioRunMap = new Map(scenarioRuns.map(sr => [sr.id, sr]));

    const personaRunToUserId = new Map<string, string>();
    for (const pr of personaRuns) {
      const sr = scenarioRunMap.get(pr.scenarioRunId);
      if (sr) personaRunToUserId.set(pr.id, sr.userId!);
    }

    const feedbacksByUser = new Map<string, any[]>();
    for (const f of feedbacks) {
      if (!f.personaRunId) continue;
      const uid = personaRunToUserId.get(f.personaRunId!);
      if (!uid) continue;
      if (!feedbacksByUser.has(uid)) feedbacksByUser.set(uid, []);
      feedbacksByUser.get(uid)!.push(f);
    }

    const lastTrainingByUser = new Map<string, Date>();
    for (const sr of scenarioRuns) {
      if (!sr.completedAt) continue;
      const existing = lastTrainingByUser.get(sr.userId!);
      if (!existing || sr.completedAt > existing) {
        lastTrainingByUser.set(sr.userId!, sr.completedAt);
      }
    }

    const scenarioToCategoryName = new Map<string, string>();
    for (const s of scenarios) {
      const cat = allCategories.find(c => c.id === String((s as any).categoryId));
      if (cat) scenarioToCategoryName.set(s.id, cat.name);
    }

    const userCategoriesMap = new Map<string, Set<string>>();
    for (const sr of scenarioRuns) {
      const catName = scenarioToCategoryName.get(sr.scenarioId);
      if (!catName) continue;
      if (!userCategoriesMap.has(sr.userId!)) userCategoriesMap.set(sr.userId!, new Set<string>());
      userCategoriesMap.get(sr.userId!)!.add(catName);
    }

    const participantUserIds = new Set(personaRuns.map(pr => {
      const sr = scenarioRunMap.get(pr.scenarioRunId);
      return sr?.userId;
    }).filter(Boolean) as string[]);

    const participants = [];
    for (const uid of Array.from(participantUserIds)) {
      const u = allUsers.find(u => u.id === uid);
      if (!u) continue;

      if (search) {
        const nameMatch = u.name.toLowerCase().includes(search);
        const emailMatch = u.email.toLowerCase().includes(search);
        if (!nameMatch && !emailMatch) continue;
      }

      const userScenarioRuns = scenarioRunsByUser.get(uid) || [];
      const completedRuns = userScenarioRuns.filter(sr => sr.status === 'completed');
      const userFeedbacks = feedbacksByUser.get(uid) || [];
      const avgScore = userFeedbacks.length > 0
        ? Math.round(userFeedbacks.reduce((acc, f) => acc + f.overallScore, 0) / userFeedbacks.length)
        : null;
      const latestFeedback = userFeedbacks.sort((a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      )[0];
      const lastTraining = lastTrainingByUser.get(uid);
      const categories = Array.from(userCategoriesMap.get(uid) || []);

      participants.push({
        userId: uid,
        name: u.name,
        email: u.email,
        role: u.role,
        tier: u.tier,
        totalSessions: userScenarioRuns.length,
        completedSessions: completedRuns.length,
        averageScore: avgScore,
        latestScore: latestFeedback?.overallScore ?? null,
        lastTrainingAt: lastTraining?.toISOString() ?? null,
        categories,
      });
    }

    participants.sort((a, b) => {
      if (!a.lastTrainingAt && !b.lastTrainingAt) return 0;
      if (!a.lastTrainingAt) return 1;
      if (!b.lastTrainingAt) return -1;
      return new Date(b.lastTrainingAt).getTime() - new Date(a.lastTrainingAt).getTime();
    });

    res.json({ participants });
  }));

  router.get("/api/admin/users/:userId/scenario-runs", isAuthenticated, asyncHandler(async (req: any, res) => {
    const requestUser = req.user;
    const { userId } = req.params;

    if (requestUser.role !== 'admin' && requestUser.role !== 'operator') {
      throw createHttpError(403, "Access denied");
    }

    const userScenarioRuns = await storage.getUserScenarioRuns(userId);
    const allScenarios = await fileManager.getAllScenarios();
    const allCategories = await storage.getAllCategories();

    let filteredRuns = userScenarioRuns;
    if (requestUser.role === 'operator') {
      const accessibleCategoryIds = await getOperatorAccessibleCategoryIds(requestUser);
      filteredRuns = userScenarioRuns.filter(sr => {
        const scenario = allScenarios.find(s => s.id === sr.scenarioId);
        return scenario && accessibleCategoryIds.includes(String(scenario.categoryId));
      });
    }

    const runsWithDetails = await Promise.all(filteredRuns.map(async (run: any) => {
      const scenario = allScenarios.find(s => s.id === run.scenarioId);
      const category = scenario ? allCategories.find(c => c.id === String(scenario.categoryId)) : null;

      const personaRuns = await storage.getPersonaRunsByScenarioRun(run.id);
      const personaRunsWithFeedback = await Promise.all(personaRuns.map(async (pr) => {
        const feedback = await storage.getFeedbackByConversationId(pr.id);
        return {
          ...pr,
          feedback: feedback ? {
            overallScore: feedback.overallScore,
            scores: feedback.scores,
            criteriaSetVersion: feedback.criteriaSetVersion ?? null,
          } : null
        };
      }));

      let scenarioVersionNumber: number | null = null;
      if ((run as any).scenarioVersionId) {
        try {
          const sv = await storage.getScenarioVersion((run as any).scenarioVersionId);
          scenarioVersionNumber = sv?.version ?? null;
        } catch { /* ignore */ }
      }

      return {
        ...run,
        scenarioTitle: scenario?.title || run.scenarioId,
        categoryName: category?.name || "Unknown",
        personaRuns: personaRunsWithFeedback,
        scenarioVersion: scenarioVersionNumber,
      };
    }));

    res.json(runsWithDetails.sort((a: any, b: any) =>
      new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    ));
  }));

  router.get("/api/admin/analytics/performance", isAuthenticated, asyncHandler(async (req: any, res) => {
    const user = req.user;
    const categoryIdParam = req.query.categoryId as string | undefined;

    const allFeedbacks = await storage.getAllFeedbacks();
    const allPersonaRuns = await storage.getAllPersonaRuns();
    const allScenarioRuns = (await storage.getAllScenarioRuns()).filter(sr => !isPersonaXScenarioId(sr.scenarioId));
    const allScenarios = await fileManager.getAllScenarios();
    const allCategories = await storage.getAllCategories();
    const allUsers = await storage.getAllUsers();
    const userMap = new Map(allUsers.map(u => [u.id, u.name || u.email || u.id]));

    let accessibleCategoryIds: string[] = [];
    if (user.role === 'admin') {
      if (categoryIdParam) {
        accessibleCategoryIds = [categoryIdParam];
      }
    } else if (user.role === 'operator') {
      accessibleCategoryIds = await getOperatorAccessibleCategoryIds(user);
    }

    const filteredScenarios = accessibleCategoryIds.length > 0
      ? allScenarios.filter((s: any) => accessibleCategoryIds.includes(String(s.categoryId)))
      : allScenarios;
    const scenarioIds = new Set(filteredScenarios.map((s: any) => s.id));

    const filteredScenarioRuns = accessibleCategoryIds.length > 0
      ? allScenarioRuns.filter(sr => scenarioIds.has(sr.scenarioId) && sr.status !== 'abandoned')
      : allScenarioRuns.filter(sr => sr.status !== 'abandoned');
    const scenarioRunIds = new Set(filteredScenarioRuns.map(sr => sr.id));

    const filteredPersonaRuns = allPersonaRuns.filter(pr => scenarioRunIds.has(pr.scenarioRunId));
    const personaRunIds = new Set(filteredPersonaRuns.map(pr => pr.id));

    const feedbacks = allFeedbacks.filter(f =>
      f.personaRunId && personaRunIds.has(f.personaRunId) && f.reportStatus !== 'insufficient_data'
    );

    const scenarioRunMap = new Map(filteredScenarioRuns.map(sr => [sr.id, sr]));
    const personaRunMap = new Map(filteredPersonaRuns.map(pr => [pr.id, pr]));

    const scoreRanges = { excellent: 0, good: 0, average: 0, needsImprovement: 0, poor: 0 };
    const categoryPerformance: Record<string, { total: number; count: number; name: string; average: number }> = {};
    const scenarioPerformance: Record<string, { scores: number[]; name: string; average: number; sessionCount: number; difficulty: number; personaCount: number }> = {};
    const mbtiPerformance: Record<string, { scores: number[]; count: number; average: number }> = {};
    const strengthCounts: Record<string, number> = {};
    const improvementCounts: Record<string, number> = {};
    let totalScore = 0;
    let highestScore = 0;
    const recentSessions: any[] = [];

    for (const fb of feedbacks) {
      const score = fb.overallScore || 0;
      totalScore += score;
      if (score > highestScore) highestScore = score;

      if (score >= 90) scoreRanges.excellent++;
      else if (score >= 80) scoreRanges.good++;
      else if (score >= 70) scoreRanges.average++;
      else if (score >= 60) scoreRanges.needsImprovement++;
      else scoreRanges.poor++;

      const personaRun = personaRunMap.get(fb.personaRunId || '');
      const scenarioRun = personaRun ? scenarioRunMap.get(personaRun.scenarioRunId) : null;
      if (!scenarioRun) continue;

      const scenario = allScenarios.find((s: any) => s.id === scenarioRun.scenarioId);
      if (!scenario) continue;

      const catId = String((scenario as any).categoryId || '');
      const category = allCategories.find((c: any) => String(c.id) === catId);
      if (catId) {
        if (!categoryPerformance[catId]) {
          categoryPerformance[catId] = { total: 0, count: 0, name: category?.name || catId, average: 0 };
        }
        categoryPerformance[catId].total += score;
        categoryPerformance[catId].count++;
        categoryPerformance[catId].average = Math.round(categoryPerformance[catId].total / categoryPerformance[catId].count);
      }

      const scenId = (scenario as any).id;
      if (!scenarioPerformance[scenId]) {
        scenarioPerformance[scenId] = {
          scores: [],
          name: (scenario as any).title || scenId,
          average: 0,
          sessionCount: 0,
          difficulty: (scenario as any).difficulty || 4,
          personaCount: ((scenario as any).personas || []).length
        };
      }
      scenarioPerformance[scenId].scores.push(score);
      scenarioPerformance[scenId].sessionCount++;
      scenarioPerformance[scenId].average = Math.round(
        scenarioPerformance[scenId].scores.reduce((a: number, b: number) => a + b, 0) / scenarioPerformance[scenId].scores.length
      );

      const mbti = (personaRun as any)?.mbti || (scenario as any)?.personas?.[0]?.mbti || 'UNKNOWN';
      if (!mbtiPerformance[mbti]) mbtiPerformance[mbti] = { scores: [], count: 0, average: 0 };
      mbtiPerformance[mbti].scores.push(score);
      mbtiPerformance[mbti].count++;
      mbtiPerformance[mbti].average = Math.round(
        mbtiPerformance[mbti].scores.reduce((a: number, b: number) => a + b, 0) / mbtiPerformance[mbti].count
      );

      const scores = (fb.scores as any[]) || [];
      for (const dim of scores) {
        if (dim.score >= 4 && dim.name) {
          strengthCounts[dim.name] = (strengthCounts[dim.name] || 0) + 1;
        }
        if (dim.score <= 2 && dim.name) {
          improvementCounts[dim.name] = (improvementCounts[dim.name] || 0) + 1;
        }
      }

      recentSessions.push({
        id: fb.id,
        score,
        scenarioName: (scenario as any).title || scenId,
        mbti,
        userId: scenarioRun.userId,
        userName: userMap.get(scenarioRun.userId!) || scenarioRun.userId!,
        completedAt: scenarioRun.completedAt || scenarioRun.startedAt,
        difficulty: (scenario as any).difficulty || 4,
        criteriaSetVersion: fb.criteriaSetVersion ?? null,
        personaRunId: fb.personaRunId ?? null,
      });
    }

    recentSessions.sort((a, b) => new Date(b.completedAt).getTime() - new Date(a.completedAt).getTime());

    const topStrengths = Object.entries(strengthCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([text, count]) => ({ text, count }));

    const topImprovements = Object.entries(improvementCounts)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([text, count]) => ({ text, count }));

    const totalFeedbacks = feedbacks.length;
    const averageScore = totalFeedbacks > 0 ? parseFloat((totalScore / totalFeedbacks).toFixed(1)) : 0;
    const completedPersonaRuns = filteredPersonaRuns.filter(pr => pr.status === 'completed').length;
    // Count unique personaRunIds that have at least one feedback to avoid double-counting
    // when a run has multiple feedback records (e.g. regenerated feedback).
    const personaRunsWithFeedback = new Set(feedbacks.map(f => f.personaRunId).filter(Boolean)).size;
    const feedbackCompletionRate = completedPersonaRuns > 0
      ? Math.min(100, Math.round((personaRunsWithFeedback / completedPersonaRuns) * 100))
      : 0;

    res.json({
      scoreRanges,
      categoryPerformance,
      scenarioPerformance,
      mbtiPerformance,
      topStrengths,
      topImprovements,
      highestScore,
      averageScore,
      feedbackCompletionRate,
      totalFeedbacks,
      recentSessions: recentSessions.slice(0, 20),
    });
  }));

  // Benchmark group comparison endpoint
  router.get('/api/admin/analytics/benchmark-groups', isAuthenticated, asyncHandler(async (req: any, res: any) => {

    const user = req.user;
    if (user?.role !== 'admin' && user?.role !== 'operator') {
      return res.status(403).json({ message: 'Forbidden' });
    }
    const allScenarios = await storage.getAllScenarios() as any[];
    const allFeedbacks = await storage.getAllFeedbacks() as any[];
    const allPersonaRuns = await storage.getAllPersonaRuns() as any[];

    // Map personaRunId -> scenarioId via scenarioRuns
    const allScenarioRuns = (await storage.getAllScenarioRuns()).filter(sr => !isPersonaXScenarioId(sr.scenarioId)) as any[];
    const scenarioRunToScenario: Record<string, number> = {};
    for (const sr of allScenarioRuns) {
      scenarioRunToScenario[sr.id] = sr.scenarioId;
    }
    const personaRunToScenario: Record<string, number> = {};
    for (const pr of allPersonaRuns) {
      if (pr.scenarioRunId && scenarioRunToScenario[pr.scenarioRunId] !== undefined) {
        personaRunToScenario[pr.id] = scenarioRunToScenario[pr.scenarioRunId];
      }
    }

    // Group scenarios by benchmarkGroup
    const groups: Record<string, { scenarioIds: Set<number>; scenarioTitles: string[] }> = {};
    for (const s of allScenarios) {
      const bg = (s.analyticsSpec as any)?.benchmarkGroup;
      if (!bg) continue;
      if (!groups[bg]) groups[bg] = { scenarioIds: new Set(), scenarioTitles: [] };
      groups[bg].scenarioIds.add(s.id);
      groups[bg].scenarioTitles.push(s.title || `Scenario ${s.id}`);
    }

    const result: Array<{
      benchmarkGroup: string;
      scenarioCount: number;
      scenarioTitles: string[];
      averageScore: number | null;
      sessionCount: number;
    }> = [];

    for (const [bg, info] of Object.entries(groups)) {
      const groupFeedbacks = allFeedbacks.filter((f: any) => {
        const sid = personaRunToScenario[f.personaRunId];
        return sid !== undefined && info.scenarioIds.has(sid);
      });
      const scores = groupFeedbacks.map((f: any) => f.overallScore).filter((s: any) => typeof s === 'number');
      const avg = scores.length > 0 ? Math.round(scores.reduce((a: number, b: number) => a + b, 0) / scores.length) : null;
      result.push({
        benchmarkGroup: bg,
        scenarioCount: info.scenarioIds.size,
        scenarioTitles: info.scenarioTitles,
        averageScore: avg,
        sessionCount: groupFeedbacks.length,
      });
    }

    result.sort((a, b) => a.benchmarkGroup.localeCompare(b.benchmarkGroup));
    return res.json(result);
  }));

  // Benchmark group detail: per-scenario breakdown
  router.get('/api/admin/analytics/benchmark-groups/:groupName', isAuthenticated, asyncHandler(async (req: any, res: any) => {
    const user = req.user;
    if (user?.role !== 'admin' && user?.role !== 'operator') {
      return res.status(403).json({ message: 'Forbidden' });
    }
    const groupName = decodeURIComponent(req.params.groupName);

    const allScenarios = await storage.getAllScenarios() as any[];
    const allFeedbacks = await storage.getAllFeedbacks() as any[];
    const allPersonaRuns = await storage.getAllPersonaRuns() as any[];
    const allScenarioRuns = (await storage.getAllScenarioRuns()).filter(sr => !isPersonaXScenarioId(sr.scenarioId)) as any[];

    const scenarioRunToScenario: Record<string, number> = {};
    for (const sr of allScenarioRuns) {
      scenarioRunToScenario[sr.id] = sr.scenarioId;
    }
    const personaRunToScenario: Record<string, number> = {};
    for (const pr of allPersonaRuns) {
      if (pr.scenarioRunId && scenarioRunToScenario[pr.scenarioRunId] !== undefined) {
        personaRunToScenario[pr.id] = scenarioRunToScenario[pr.scenarioRunId];
      }
    }

    const groupScenarios = allScenarios.filter((s: any) => (s.analyticsSpec as any)?.benchmarkGroup === groupName);
    if (groupScenarios.length === 0) {
      return res.status(404).json({ message: 'Benchmark group not found' });
    }

    // Compute per-scenario stats
    const scenarioStats = groupScenarios.map((s: any) => {
      const scenarioFeedbacks = allFeedbacks.filter((f: any) => personaRunToScenario[f.personaRunId] === s.id);
      const scores = scenarioFeedbacks.map((f: any) => f.overallScore).filter((v: any) => typeof v === 'number') as number[];
      const avg = scores.length > 0 ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null;
      const distribution = {
        '0-20': 0, '21-40': 0, '41-60': 0, '61-80': 0, '81-100': 0,
      };
      for (const score of scores) {
        if (score <= 20) distribution['0-20']++;
        else if (score <= 40) distribution['21-40']++;
        else if (score <= 60) distribution['41-60']++;
        else if (score <= 80) distribution['61-80']++;
        else distribution['81-100']++;
      }
      return {
        scenarioId: s.id,
        scenarioTitle: s.title || `Scenario ${s.id}`,
        sessionCount: scenarioFeedbacks.length,
        averageScore: avg,
        scoreDistribution: distribution,
      };
    });

    const allGroupIds = new Set(groupScenarios.map((s: any) => s.id));
    const allGroupFeedbacks = allFeedbacks.filter((f: any) => {
      const sid = personaRunToScenario[f.personaRunId];
      return sid !== undefined && allGroupIds.has(sid);
    });
    const groupScores = allGroupFeedbacks.map((f: any) => f.overallScore).filter((v: any) => typeof v === 'number') as number[];
    const groupAverage = groupScores.length > 0 ? Math.round(groupScores.reduce((a, b) => a + b, 0) / groupScores.length) : null;

    scenarioStats.sort((a: any, b: any) => (b.averageScore ?? -1) - (a.averageScore ?? -1));

    return res.json({ groupName, groupAverage, scenarios: scenarioStats });
  }));

  router.get("/api/admin/users/:userId/feedbacks", isAuthenticated, asyncHandler(async (req: any, res) => {
    const requestUser = req.user;
    const { userId } = req.params;

    if (requestUser.role !== 'admin' && requestUser.role !== 'operator') {
      throw createHttpError(403, "Access denied");
    }

    const userScenarioRuns = await storage.getUserScenarioRuns(userId);

    let filteredRuns = userScenarioRuns;
    if (requestUser.role === 'operator') {
      const allScenarios = await fileManager.getAllScenarios();
      const accessibleCategoryIds = await getOperatorAccessibleCategoryIds(requestUser);
      filteredRuns = userScenarioRuns.filter(sr => {
        const scenario = allScenarios.find((s: any) => s.id === sr.scenarioId);
        return scenario && accessibleCategoryIds.includes(String(scenario.categoryId));
      });
    }

    const results: any[] = [];
    for (const run of filteredRuns) {
      const personaRuns = await storage.getPersonaRunsByScenarioRun(run.id);
      for (const pr of personaRuns) {
        const feedback = await storage.getFeedbackByConversationId(pr.id);
        if (feedback) {
          results.push({
            personaRunId: pr.id,
            scenarioRunId: run.id,
            overallScore: feedback.overallScore,
            scores: feedback.scores,
          });
        }
      }
    }

    res.json(results);
  }));

  router.post("/api/admin/bulk-feedback-export", isAuthenticated, asyncHandler(async (req: any, res) => {
    const requestUser = req.user;

    if (requestUser.role !== 'admin' && requestUser.role !== 'operator') {
      throw createHttpError(403, "Access denied");
    }

    const { userIds } = req.body;
    if (!Array.isArray(userIds) || userIds.length === 0) {
      throw createHttpError(400, "userIds array is required");
    }

    const allScenarios = await fileManager.getAllScenarios();
    let accessibleCategoryIds: string[] = [];
    if (requestUser.role === 'operator') {
      accessibleCategoryIds = await getOperatorAccessibleCategoryIds(requestUser);
    }

    const results: any[] = [];

    for (const userId of userIds) {
      const user = await storage.getUser(userId);
      if (!user) continue;

      const userScenarioRuns = await storage.getUserScenarioRuns(userId);
      let filteredRuns = userScenarioRuns;
      if (requestUser.role === 'operator') {
        filteredRuns = userScenarioRuns.filter(sr => {
          const scenario = allScenarios.find((s: any) => s.id === sr.scenarioId);
          return scenario && accessibleCategoryIds.includes(String(scenario.categoryId));
        });
      }

      for (const run of filteredRuns) {
        const personaRuns = await storage.getPersonaRunsByScenarioRun(run.id);
        for (const pr of personaRuns) {
          if (pr.status !== 'completed') continue;
          const feedback = await storage.getFeedbackByConversationId(pr.id);
          if (!feedback) continue;

          const scenario = allScenarios.find((s: any) => s.id === run.scenarioId);
          results.push({
            user: { id: user.id, name: user.name, email: user.email },
            scenarioTitle: scenario?.title || run.scenarioId,
            personaRunId: pr.id,
            overallScore: feedback.overallScore,
            scores: feedback.scores,
            detailedFeedback: feedback.detailedFeedback,
          });
        }
      }
    }

    res.json({ results });
  }));

  // ─────────────────────────────────────────────────────────────────────────────
  // GET /api/admin/analytics/ai-usage
  // Operator-scoped AI usage from ai_usage_logs (conversations, feedback, voice …)
  // Query params: ?from=YYYY-MM-DD&to=YYYY-MM-DD
  // ─────────────────────────────────────────────────────────────────────────────
  router.get("/api/admin/analytics/ai-usage", isAuthenticated, asyncHandler(async (req: any, res: any) => {
    const user = req.user;
    if (user?.role !== "admin" && user?.role !== "operator") {
      return res.status(403).json({ message: "Forbidden" });
    }

    const today = new Date();
    const defaultFrom = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
    const defaultTo = today.toISOString().slice(0, 10);

    const fromStr = (req.query.from as string | undefined) ?? defaultFrom;
    const toStr   = (req.query.to   as string | undefined) ?? defaultTo;
    const targetUserId = (req.query.userId as string | undefined) ?? null;

    const startDate = new Date(`${fromStr}T00:00:00.000Z`);
    const endDate   = new Date(`${toStr}T23:59:59.999Z`);

    // Resolve which userIds are in the operator's scope by tracing
    // categories → scenarios → scenario_runs → userId
    let userIdFilter: string[] | null = null; // null = no filter (admin, all)

    if (user.role === "operator") {
      const accessibleCategoryIds = await getOperatorAccessibleCategoryIds(user);

      if (accessibleCategoryIds.length === 0) {
        // Operator has no category access — return empty
        return res.json({
          rows: [],
          summary: { totalRequests: 0, totalInputTokens: 0, totalOutputTokens: 0, totalCachedTokens: 0, totalErrors: 0, totalCostUsd: 0 },
          byFeature: [],
          byModel: [],
          byUser: [],
        });
      }

      const allScenarios = await fileManager.getAllScenarios() as any[];
      const scenarioIds = new Set(
        allScenarios
          .filter((s: any) => accessibleCategoryIds.includes(String(s.categoryId)))
          .map((s: any) => s.id)
      );

      const allScenarioRuns = await storage.getAllScenarioRuns();
      const uids = new Set<string>();
      for (const sr of allScenarioRuns) {
        if (scenarioIds.has(sr.scenarioId) && sr.userId) uids.add(String(sr.userId));
      }
      userIdFilter = Array.from(uids);

      if (userIdFilter.length === 0) {
        return res.json({
          rows: [],
          summary: { totalRequests: 0, totalInputTokens: 0, totalOutputTokens: 0, totalCachedTokens: 0, totalErrors: 0, totalCostUsd: 0 },
          byFeature: [],
          byModel: [],
          byUser: [],
        });
      }
    }

    // If a specific userId drill-down is requested, validate it is in scope then narrow the filter
    if (targetUserId) {
      if (userIdFilter !== null && !userIdFilter.includes(targetUserId)) {
        return res.status(403).json({ message: "Forbidden" });
      }
      userIdFilter = [targetUserId];
    }

    // Build WHERE conditions
    const baseConditions: any[] = [
      gte(aiUsageLogs.occurredAt, startDate),
      lte(aiUsageLogs.occurredAt, endDate),
    ];
    if (userIdFilter !== null) {
      baseConditions.push(inArray(aiUsageLogs.userId, userIdFilter));
    }
    const where = and(...baseConditions);

    // Daily breakdown
    const dailyRaw = await db
      .select({
        date: sql<string>`TO_CHAR(${aiUsageLogs.occurredAt}, 'YYYY-MM-DD')`,
        requestCount:    sql<number>`COUNT(*)::int`,
        inputTokens:     sql<number>`COALESCE(SUM(${aiUsageLogs.promptTokens}), 0)::int`,
        outputTokens:    sql<number>`COALESCE(SUM(${aiUsageLogs.completionTokens}), 0)::int`,
        totalTokens:     sql<number>`COALESCE(SUM(${aiUsageLogs.totalTokens}), 0)::int`,
        cachedTokens:    sql<number>`COALESCE(SUM(${aiUsageLogs.cachedTokens}), 0)::int`,
        totalCostUsd:    sql<number>`COALESCE(SUM(${aiUsageLogs.totalCostUsd}), 0)::float`,
      })
      .from(aiUsageLogs)
      .where(where)
      .groupBy(sql`TO_CHAR(${aiUsageLogs.occurredAt}, 'YYYY-MM-DD')`)
      .orderBy(asc(sql`TO_CHAR(${aiUsageLogs.occurredAt}, 'YYYY-MM-DD')`));

    const rows = dailyRaw.map(r => ({
      date:         r.date,
      requestCount: Number(r.requestCount),
      inputTokens:  Number(r.inputTokens),
      outputTokens: Number(r.outputTokens),
      totalTokens:  Number(r.totalTokens),
      cachedTokens: Number(r.cachedTokens),
      totalCostUsd: Number(r.totalCostUsd),
    }));

    // Summary
    const summary = rows.reduce(
      (acc, r) => {
        acc.totalRequests      += r.requestCount;
        acc.totalInputTokens   += r.inputTokens;
        acc.totalOutputTokens  += r.outputTokens;
        acc.totalCachedTokens  += r.cachedTokens;
        acc.totalCostUsd       += r.totalCostUsd;
        return acc;
      },
      { totalRequests: 0, totalInputTokens: 0, totalOutputTokens: 0, totalCachedTokens: 0, totalErrors: 0, totalCostUsd: 0 }
    );

    // By feature
    const byFeatureRaw = await db
      .select({
        feature:      aiUsageLogs.feature,
        requestCount: sql<number>`COUNT(*)::int`,
        totalTokens:  sql<number>`COALESCE(SUM(${aiUsageLogs.totalTokens}), 0)::int`,
        totalCostUsd: sql<number>`COALESCE(SUM(${aiUsageLogs.totalCostUsd}), 0)::float`,
      })
      .from(aiUsageLogs)
      .where(where)
      .groupBy(aiUsageLogs.feature)
      .orderBy(desc(sql`SUM(${aiUsageLogs.totalTokens})`));

    const byFeature = byFeatureRaw.map(r => ({
      feature:      r.feature,
      requestCount: Number(r.requestCount),
      totalTokens:  Number(r.totalTokens),
      totalCostUsd: Number(r.totalCostUsd),
    }));

    // By model
    const byModelRaw = await db
      .select({
        model:        aiUsageLogs.model,
        provider:     aiUsageLogs.provider,
        requestCount: sql<number>`COUNT(*)::int`,
        totalTokens:  sql<number>`COALESCE(SUM(${aiUsageLogs.totalTokens}), 0)::int`,
        totalCostUsd: sql<number>`COALESCE(SUM(${aiUsageLogs.totalCostUsd}), 0)::float`,
      })
      .from(aiUsageLogs)
      .where(where)
      .groupBy(aiUsageLogs.model, aiUsageLogs.provider)
      .orderBy(desc(sql`SUM(${aiUsageLogs.totalTokens})`));

    const byModel = byModelRaw.map(r => ({
      model:        r.model,
      provider:     r.provider,
      requestCount: Number(r.requestCount),
      totalTokens:  Number(r.totalTokens),
      totalCostUsd: Number(r.totalCostUsd),
    }));

    // By user
    const byUserRaw = await db
      .select({
        userId:       aiUsageLogs.userId,
        userName:     users.name,
        userEmail:    users.email,
        requestCount: sql<number>`COUNT(*)::int`,
        totalTokens:  sql<number>`COALESCE(SUM(${aiUsageLogs.totalTokens}), 0)::int`,
        totalCostUsd: sql<number>`COALESCE(SUM(${aiUsageLogs.totalCostUsd}), 0)::float`,
      })
      .from(aiUsageLogs)
      .leftJoin(users, eq(aiUsageLogs.userId, users.id))
      .where(where)
      .groupBy(aiUsageLogs.userId, users.name, users.email)
      .orderBy(desc(sql`SUM(${aiUsageLogs.totalTokens})`));

    const byUser = byUserRaw.map(r => ({
      userId:       r.userId ?? null,
      userName:     r.userName ?? "(알 수 없음)",
      userEmail:    r.userEmail ?? "",
      requestCount: Number(r.requestCount),
      totalTokens:  Number(r.totalTokens),
      totalCostUsd: Number(r.totalCostUsd),
    }));

    res.json({ rows, summary, byFeature, byModel, byUser });
  }));

  return router;
}
