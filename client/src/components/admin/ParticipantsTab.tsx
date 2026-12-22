import { useState } from "react";
import i18n from "@/lib/i18n";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Link } from "wouter";
import { Download, ExternalLink } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import type { Participant } from "./adminTypes";
import { useTranslation } from "react-i18next";

interface ParticipantsTabProps {
  participantsData: { participants: Participant[] } | undefined;
  participantsLoading: boolean;
}

const buildReportHtml = (r: any): string => {
  const safe = (v: any): string => String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const df = r.detailedFeedback || {};
  const scores: any[] = Array.isArray(r.scores) ? r.scores : [];
  const behaviorGuides: any[] = Array.isArray(df.behaviorGuides) ? df.behaviorGuides : [];
  const conversationGuides: any[] = Array.isArray(df.conversationGuides) ? df.conversationGuides : [];
  const developmentPlan: any = df.developmentPlan || null;
  const sequenceAnalysis: any = df.sequenceAnalysis || null;
  const now = new Date().toLocaleDateString(i18n.language);

  const overallScore = Number(r.overallScore ?? 0);
  const grade = overallScore >= 90 ? { letter: 'S', color: '#7c3aed' }
    : overallScore >= 80 ? { letter: 'A', color: '#16a34a' }
    : overallScore >= 70 ? { letter: 'B', color: '#2563eb' }
    : overallScore >= 60 ? { letter: 'C', color: '#d97706' }
    : { letter: 'D', color: '#dc2626' };

  const p: string[] = [];
  p.push('<!DOCTYPE html><html lang="' + i18n.language + '"><head>');
  p.push('<meta charset="UTF-8"><meta name="color-scheme" content="light only">');
  p.push('<meta name="viewport" content="width=device-width,initial-scale=1.0">');
  p.push('<title>' + safe(i18n.t('adminConsole.report.title', { name: r.user?.name ?? '', scenario: r.scenarioTitle ?? '' })) + '</title>');
  p.push('<link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;500;600;700&display=swap" rel="stylesheet">');
  p.push('<style>');
  p.push('*{box-sizing:border-box;margin:0;padding:0;}html,body{background:#f8fafc;color:#1e293b;}');
  p.push('body{font-family:"Noto Sans KR","Apple SD Gothic Neo","Malgun Gothic",sans-serif;padding:40px 20px;max-width:900px;margin:0 auto;}');
  p.push('.print-tip{background:linear-gradient(135deg,#4f46e5,#6366f1);color:#fff;padding:16px 24px;border-radius:10px;margin-bottom:28px;display:flex;align-items:center;justify-content:space-between;}');
  p.push('.print-tip p{font-size:13px;opacity:.9;}.print-tip button{background:#fff;color:#4f46e5;border:none;padding:8px 18px;border-radius:6px;font-size:14px;font-weight:600;cursor:pointer;}');
  p.push('.hdr{background:linear-gradient(135deg,#4f46e5,#6366f1);color:#fff;padding:24px 28px;border-radius:12px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:flex-start;}');
  p.push('.hdr h1{font-size:22px;font-weight:700;margin-bottom:4px;}.hdr .sub{font-size:13px;opacity:.8;margin-bottom:2px;}');
  p.push('.hdr-meta{font-size:12px;opacity:.7;margin-top:6px;}');
  p.push('.grade-box{background:#fff;border-radius:8px;padding:12px 20px;text-align:center;min-width:80px;}');
  p.push('.grade-letter{font-size:36px;font-weight:900;line-height:1;}.grade-score{font-size:13px;color:#4b5563;margin-top:2px;}');
  p.push('.sec{background:#fff;border-radius:10px;padding:22px 26px;margin-bottom:16px;box-shadow:0 1px 3px rgba(0,0,0,.07);}');
  p.push('.sec-title{font-size:18px;font-weight:700;color:#1f2937;border-bottom:2px solid #4f46e5;padding-bottom:8px;margin-bottom:16px;}');
  p.push('.criteria-box{background:#eef2ff;border:1px solid #c7d2fe;border-radius:8px;padding:10px 14px;margin-bottom:16px;font-size:13px;color:#4338ca;}');
  p.push('.dur-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;}');
  p.push('.dur-card{border-radius:8px;padding:14px;text-align:center;}');
  p.push('.dur-card-blue{background:#f0f9ff;border:1px solid #bae6fd;}');
  p.push('.dur-val-blue{font-size:22px;font-weight:700;color:#0284c7;}');
  p.push('.dur-lbl-blue{font-size:12px;color:#0369a1;}');
  p.push('.dur-card-green{background:#f0fdf4;border:1px solid #bbf7d0;}');
  p.push('.dur-val-green{font-size:22px;font-weight:700;color:#16a34a;}');
  p.push('.dur-lbl-green{font-size:12px;color:#15803d;}');
  p.push('.dur-card-orange{background:#fff7ed;border:1px solid #ffedd5;}');
  p.push('.dur-rating-lbl{font-size:16px;font-weight:600;}');
  p.push('.dur-lbl-orange{font-size:11px;color:#9a3412;margin-top:4px;}');
  p.push('.score-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:20px;}');
  p.push('.score-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;}');
  p.push('.score-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;}');
  p.push('.score-name{font-size:13px;font-weight:600;color:#374151;}.score-badge{background:#dbeafe;color:#1e40af;padding:3px 8px;border-radius:4px;font-size:12px;font-weight:600;}');
  p.push('.score-weight{font-weight:400;color:#94a3b8;font-size:11px;}');
  p.push('.score-bar-bg{height:6px;background:#e2e8f0;border-radius:3px;overflow:hidden;margin-bottom:6px;}');
  p.push('.score-bar-fill{height:100%;border-radius:3px;background:linear-gradient(90deg,#3b82f6,#6366f1);}');
  p.push('.score-fb{font-size:12px;color:#6b7280;line-height:1.5;}');
  p.push('.eval-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:18px;}');
  p.push('.eval-heading{font-size:15px;font-weight:600;color:#374151;margin-bottom:14px;}');
  p.push('.strength-hdg{font-size:13px;font-weight:600;color:#16a34a;margin-bottom:8px;}');
  p.push('.improve-hdg{font-size:13px;font-weight:600;color:#ea580c;margin-bottom:8px;}');
  p.push('.nextstep-hdg{font-size:13px;font-weight:600;color:#2563eb;margin-bottom:8px;}');
  p.push('.tri-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;}');
  p.push('.list-item{font-size:13px;color:#4b5563;margin-bottom:5px;line-height:1.5;}');
  p.push('.expert-box{border-top:1px solid #e2e8f0;padding-top:14px;margin-top:14px;font-size:13px;color:#374151;line-height:1.6;}');
  p.push('.summary-text{background:#f0f9ff;border-left:4px solid #3b82f6;border-radius:0 6px 6px 0;padding:14px 16px;font-size:13px;line-height:1.8;color:#334155;}');
  p.push('.guide-card{background:#fffbeb;border:1px solid #fde68a;border-radius:8px;padding:14px;margin-bottom:12px;}');
  p.push('.guide-card-teal{background:#f0fdfa;border:1px solid #99f6e4;}');
  p.push('.guide-situation{font-size:15px;font-weight:600;color:#92400e;margin-bottom:10px;}');
  p.push('.guide-section{margin-bottom:8px;}');
  p.push('.guide-lbl-indigo{font-size:13px;font-weight:600;color:#4f46e5;margin-bottom:4px;}');
  p.push('.guide-action-text{font-size:13px;color:#374151;background:#f0f9ff;padding:8px;border-radius:4px;}');
  p.push('.guide-lbl-green{font-size:13px;font-weight:600;color:#16a34a;margin-bottom:4px;}');
  p.push('.guide-example-text{font-size:13px;color:#166534;background:#dcfce7;padding:8px;border-radius:4px;font-style:italic;}');
  p.push('.guide-lbl-blue{font-size:13px;font-weight:600;color:#2563eb;margin-bottom:4px;}');
  p.push('.guide-impact-text{font-size:13px;color:#374151;}');
  p.push('.cg-scenario{font-size:15px;font-weight:600;color:#0f766e;margin-bottom:10px;}');
  p.push('.eg-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:10px;margin:10px 0;}');
  p.push('.eg-good{background:#dcfce7;border:1px solid #86efac;padding:10px;border-radius:4px;}');
  p.push('.eg-bad{background:#fef2f2;border:1px solid #fecaca;padding:10px;border-radius:4px;}');
  p.push('.eg-good-lbl{font-size:12px;font-weight:600;color:#16a34a;margin-bottom:4px;}');
  p.push('.eg-good-txt{font-size:12px;color:#166534;}');
  p.push('.eg-bad-lbl{font-size:12px;font-weight:600;color:#dc2626;margin-bottom:4px;}');
  p.push('.eg-bad-txt{font-size:12px;color:#991b1b;}');
  p.push('.kp-lbl{font-size:12px;font-weight:600;color:#4f46e5;margin-bottom:4px;}');
  p.push('.kp-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:4px;}');
  p.push('.kp-item{font-size:12px;color:#4b5563;}');
  p.push('.dev-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;}');
  p.push('.dev-card{padding:14px;border-radius:0 8px 8px 0;}');
  p.push('.dev-card-heading{font-size:14px;font-weight:600;margin-bottom:10px;}');
  p.push('.dev-item{background:#fff;padding:10px;border-radius:4px;margin-bottom:8px;}');
  p.push('.dev-item-goal{font-size:13px;font-weight:600;margin-bottom:6px;}');
  p.push('.dev-action{font-size:12px;color:#4b5563;}');
  p.push('.dev-measurable{font-size:11px;padding:3px 8px;border-radius:4px;margin-top:6px;}');
  p.push('.res-box{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;margin-top:14px;}');
  p.push('.res-heading{font-size:14px;font-weight:600;color:#374151;margin-bottom:10px;}');
  p.push('.res-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px;}');
  p.push('.res-item{background:#fff;padding:8px 12px;border-radius:4px;font-size:13px;color:#4b5563;}');
  p.push('.seq-box{background:#fdf4ff;border-left:4px solid #a855f7;padding:18px;border-radius:0 8px 8px 0;}');
  p.push('.seq-header{display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;}');
  p.push('.seq-title{font-size:15px;font-weight:600;color:#7c3aed;}');
  p.push('.seq-badge{background:#e9d5ff;color:#7c3aed;padding:6px 14px;border-radius:8px;font-size:17px;font-weight:700;}');
  p.push('.seq-rationale{font-size:13px;color:#6b21a8;margin-bottom:12px;}');
  p.push('.seq-lbl-blue{font-size:13px;font-weight:600;color:#2563eb;margin-bottom:4px;}');
  p.push('.seq-text-box{font-size:13px;color:#374151;background:#fff;padding:10px;border-radius:4px;margin-bottom:12px;}');
  p.push('.seq-lbl-yellow{font-size:13px;font-weight:600;color:#eab308;margin-bottom:4px;}');
  p.push('.seq-insights-box{font-size:13px;color:#374151;background:#fef9c3;padding:10px;border-radius:4px;border-left:4px solid #eab308;margin-bottom:12px;}');
  p.push('.seq-lbl-green{font-size:13px;font-weight:600;color:#16a34a;margin-bottom:6px;}');
  p.push('.alt-item{display:flex;align-items:flex-start;gap:8px;background:#dcfce7;padding:10px;border-radius:4px;margin-bottom:6px;}');
  p.push('.alt-num{background:#22c55e;color:#fff;padding:2px 7px;border-radius:4px;font-size:12px;}');
  p.push('.alt-text{font-size:13px;color:#166534;}');
  p.push('.footer{text-align:center;padding-top:20px;border-top:1px solid #e2e8f0;color:#9ca3af;font-size:12px;margin-top:20px;}');
  p.push('@media print{.print-tip{display:none!important;}body{background:#fff;padding:20px;}}');
  p.push('</style></head><body>');

  p.push('<div class="print-tip"><p>' + i18n.t('adminConsole.report.printTip') + '</p><button onclick="window.print()">' + i18n.t('adminConsole.report.printButton') + '</button></div>');
  p.push('<div class="hdr"><div>');
  p.push('<h1>' + safe(i18n.t('adminConsole.report.heading', { name: r.user?.name ?? '' })) + '</h1>');
  p.push('<div class="sub">' + i18n.t('adminConsole.report.scenario') + safe(r.scenarioTitle) + '</div>');
  p.push('<div class="sub">' + i18n.t('adminConsole.report.partner') + safe(r.personaName) + '</div>');
  p.push('<div class="hdr-meta">' + i18n.t('adminConsole.report.completedAt') + (r.completedAt ? new Date(r.completedAt).toLocaleDateString(i18n.language) : '-') + ' · ' + i18n.t('adminConsole.report.generated') + now + '</div>');
  p.push('</div><div class="grade-box">');
  p.push('<div class="grade-letter" style="color:' + grade.color + ';">' + grade.letter + '</div>');
  p.push('<div class="grade-score">' + overallScore.toFixed(1) + i18n.t('adminConsole.report.points') + '</div></div></div>');

  if (df.evaluationCriteriaSetName) {
    p.push('<div class="criteria-box">📋 ' + i18n.t('adminConsole.report.criteria') + safe(df.evaluationCriteriaSetName) + '</div>');
  }
  if (df.conversationDuration) {
    const dur = Number(df.conversationDuration);
    const timeRating = df.timePerformance;
    p.push('<div class="sec"><div class="sec-title">⏱️ ' + i18n.t('adminConsole.report.durationTitle') + '</div>');
    p.push('<div class="dur-grid">');
    p.push('<div class="dur-card dur-card-blue">');
    p.push('<div class="dur-val-blue">' + Math.floor(dur / 60) + ':' + String(dur % 60).padStart(2, '0') + '</div>');
    p.push('<div class="dur-lbl-blue">' + i18n.t('adminConsole.report.totalTime') + '</div></div>');
    if (df.averageResponseTime) {
      p.push('<div class="dur-card dur-card-green">');
      p.push('<div class="dur-val-green">' + df.averageResponseTime + i18n.t('adminConsole.report.seconds') + '</div>');
      p.push('<div class="dur-lbl-green">' + i18n.t('adminConsole.report.responseTime') + '</div></div>');
    }
    if (timeRating) {
      const rtColor = timeRating.rating === 'excellent' ? '#16a34a' : timeRating.rating === 'good' ? '#2563eb' : timeRating.rating === 'average' ? '#d97706' : '#dc2626';
      const rtLabel = timeRating.rating === 'excellent' ? '🎯 ' + i18n.t('adminConsole.report.rtExcellent') : timeRating.rating === 'good' ? '✅ ' + i18n.t('adminConsole.report.rtGood') : timeRating.rating === 'average' ? '🔶 ' + i18n.t('adminConsole.report.rtAverage') : '⚠️ ' + i18n.t('adminConsole.report.rtPoor');
      p.push('<div class="dur-card dur-card-orange">');
      p.push('<div class="dur-rating-lbl" style="color:' + rtColor + ';">' + rtLabel + '</div>');
      p.push('<div class="dur-lbl-orange">' + safe(timeRating.feedback) + '</div></div>');
    }
    p.push('</div></div>');
  }
  if (scores.length > 0) {
    p.push('<div class="sec"><div class="sec-title">📊 ' + i18n.t('adminConsole.report.performance') + '</div><div class="score-grid">');
    scores.forEach((s: any) => {
      const val = Number(s.score ?? 0);
      const pct = Math.round((val / 10) * 100);
      p.push('<div class="score-card"><div class="score-header">');
      p.push('<span class="score-name">' + safe(s.icon || '') + ' ' + safe(s.name || s.category || '') + (s.weight ? ' <span class="score-weight">(' + s.weight + '%)</span>' : '') + '</span>');
      p.push('<span class="score-badge">' + val.toFixed(1) + '/10</span></div>');
      p.push('<div class="score-bar-bg"><div class="score-bar-fill" style="width:' + pct + '%;"></div></div>');
      if (s.feedback) p.push('<div class="score-fb">' + safe(s.feedback) + '</div>');
      p.push('</div>');
    });
    p.push('</div>');
    const strengths: string[] = Array.isArray(df.strengths) ? df.strengths : [];
    const improvements: string[] = Array.isArray(df.improvements) ? df.improvements : [];
    const nextSteps: string[] = Array.isArray(df.nextSteps) ? df.nextSteps : [];
    if (strengths.length || improvements.length || nextSteps.length) {
      p.push('<div class="eval-box">');
      p.push('<div class="eval-heading">📈 ' + i18n.t('adminConsole.report.overall') + '</div><div class="tri-grid">');
      p.push('<div><div class="strength-hdg">✅ ' + i18n.t('adminConsole.report.strengths') + '</div>');
      strengths.forEach(s => p.push('<div class="list-item">• ' + safe(s) + '</div>'));
      p.push('</div><div><div class="improve-hdg">⬆️ ' + i18n.t('adminConsole.report.improvements') + '</div>');
      improvements.forEach(s => p.push('<div class="list-item">• ' + safe(s) + '</div>'));
      p.push('</div><div><div class="nextstep-hdg">➡️ ' + i18n.t('adminConsole.report.nextSteps') + '</div>');
      nextSteps.forEach(s => p.push('<div class="list-item">• ' + safe(s) + '</div>'));
      p.push('</div></div>');
      if (df.ranking) p.push('<div class="expert-box"><strong>' + i18n.t('adminConsole.report.expert') + '</strong> ' + safe(df.ranking) + '</div>');
      p.push('</div>');
    }
    p.push('</div>');
  }
  if (df.summary) {
    p.push('<div class="sec"><div class="sec-title">💬 ' + i18n.t('adminConsole.report.summary') + '</div>');
    p.push('<div class="summary-text">' + safe(df.summary) + '</div></div>');
  }
  if (behaviorGuides.length > 0) {
    p.push('<div class="sec"><div class="sec-title">🎯 ' + i18n.t('adminConsole.report.behaviorGuide') + '</div>');
    behaviorGuides.forEach((g: any) => {
      p.push('<div class="guide-card"><div class="guide-situation">💡 ' + safe(g.situation) + '</div>');
      p.push('<div class="guide-section"><div class="guide-lbl-indigo">' + i18n.t('adminConsole.report.action') + '</div>');
      p.push('<div class="guide-action-text">' + safe(g.action) + '</div></div>');
      if (g.example) {
        p.push('<div class="guide-section"><div class="guide-lbl-green">' + i18n.t('adminConsole.report.example') + '</div>');
        p.push('<div class="guide-example-text">"' + safe(g.example) + '"</div></div>');
      }
      if (g.impact) {
        p.push('<div><div class="guide-lbl-blue">' + i18n.t('adminConsole.report.impact') + '</div>');
        p.push('<div class="guide-impact-text">' + safe(g.impact) + '</div></div>');
      }
      p.push('</div>');
    });
    p.push('</div>');
  }
  if (conversationGuides.length > 0) {
    p.push('<div class="sec"><div class="sec-title">💬 ' + i18n.t('adminConsole.report.conversationGuide') + '</div>');
    conversationGuides.forEach((g: any) => {
      p.push('<div class="guide-card guide-card-teal">');
      p.push('<div class="cg-scenario">💭 ' + safe(g.scenario) + '</div>');
      p.push('<div class="eg-grid">');
      p.push('<div class="eg-good"><div class="eg-good-lbl">✅ ' + i18n.t('adminConsole.report.goodExample') + '</div><div class="eg-good-txt">' + safe(g.goodExample) + '</div></div>');
      p.push('<div class="eg-bad"><div class="eg-bad-lbl">❌ ' + i18n.t('adminConsole.report.badExample') + '</div><div class="eg-bad-txt">' + safe(g.badExample) + '</div></div>');
      p.push('</div>');
      if (Array.isArray(g.keyPoints) && g.keyPoints.length > 0) {
        p.push('<div class="kp-lbl">🔑 ' + i18n.t('adminConsole.report.keyPoints') + '</div>');
        p.push('<div class="kp-grid">');
        g.keyPoints.forEach((pt: string) => p.push('<div class="kp-item">• ' + safe(pt) + '</div>'));
        p.push('</div>');
      }
      p.push('</div>');
    });
    p.push('</div>');
  }
  if (developmentPlan) {
    p.push('<div class="sec"><div class="sec-title">📈 ' + i18n.t('adminConsole.report.developmentPlan') + '</div><div class="dev-grid">');
    const planSections = [
      { key: 'shortTerm', label: '📅 ' + i18n.t('adminConsole.report.shortTerm'), bg: '#f0fdf4', border: '#22c55e', hColor: '#16a34a', measBg: '#dcfce7', measColor: '#166534' },
      { key: 'mediumTerm', label: '📆 ' + i18n.t('adminConsole.report.mediumTerm'), bg: '#eff6ff', border: '#3b82f6', hColor: '#2563eb', measBg: '#dbeafe', measColor: '#1e40af' },
      { key: 'longTerm', label: '🗓️ ' + i18n.t('adminConsole.report.longTerm'), bg: '#faf5ff', border: '#a855f7', hColor: '#7c3aed', measBg: '#f3e8ff', measColor: '#6b21a8' },
    ];
    planSections.forEach(ps => {
      const items: any[] = Array.isArray(developmentPlan[ps.key]) ? developmentPlan[ps.key] : [];
      p.push('<div class="dev-card" style="background:' + ps.bg + ';border-left:4px solid ' + ps.border + ';">');
      p.push('<div class="dev-card-heading" style="color:' + ps.hColor + ';">' + ps.label + '</div>');
      items.forEach(item => {
        p.push('<div class="dev-item">');
        p.push('<div class="dev-item-goal" style="color:' + ps.hColor + ';">' + safe(item.goal) + '</div>');
        (Array.isArray(item.actions) ? item.actions : []).forEach((a: string) =>
          p.push('<div class="dev-action">→ ' + safe(a) + '</div>')
        );
        if (item.measurable) p.push('<div class="dev-measurable" style="background:' + ps.measBg + ';color:' + ps.measColor + ';">' + i18n.t('adminConsole.report.metric') + safe(item.measurable) + '</div>');
        p.push('</div>');
      });
      p.push('</div>');
    });
    p.push('</div>');
    const resources: string[] = Array.isArray(developmentPlan.recommendedResources) ? developmentPlan.recommendedResources : [];
    if (resources.length > 0) {
      p.push('<div class="res-box">');
      p.push('<div class="res-heading">📚 ' + i18n.t('adminConsole.report.resources') + '</div>');
      p.push('<div class="res-grid">');
      resources.forEach(res => p.push('<div class="res-item">📖 ' + safe(res) + '</div>'));
      p.push('</div></div>');
    }
    p.push('</div>');
  }
  if (sequenceAnalysis) {
    p.push('<div class="sec"><div class="sec-title">🎮 ' + i18n.t('adminConsole.report.strategy') + '</div>');
    p.push('<div class="seq-box">');
    p.push('<div class="seq-header">');
    p.push('<span class="seq-title">' + i18n.t('adminConsole.report.strategyScore') + '</span>');
    p.push('<span class="seq-badge">' + safe(String(sequenceAnalysis.strategicScore ?? i18n.t('adminConsole.report.pending'))) + '</span>');
    p.push('</div>');
    if (sequenceAnalysis.strategicRationale) p.push('<div class="seq-rationale">' + safe(sequenceAnalysis.strategicRationale) + '</div>');
    if (sequenceAnalysis.sequenceEffectiveness) {
      p.push('<div class="seq-lbl-blue">🎯 ' + i18n.t('adminConsole.report.sequence') + '</div>');
      p.push('<div class="seq-text-box">' + safe(sequenceAnalysis.sequenceEffectiveness) + '</div>');
    }
    if (sequenceAnalysis.strategicInsights) {
      p.push('<div class="seq-lbl-yellow">💡 ' + i18n.t('adminConsole.report.insights') + '</div>');
      p.push('<div class="seq-insights-box">' + safe(sequenceAnalysis.strategicInsights) + '</div>');
    }
    const altApproaches: string[] = Array.isArray(sequenceAnalysis.alternativeApproaches) ? sequenceAnalysis.alternativeApproaches : [];
    if (altApproaches.length > 0) {
      p.push('<div class="seq-lbl-green">🛤️ ' + i18n.t('adminConsole.report.alternatives') + '</div>');
      altApproaches.forEach((a, i) => {
        p.push('<div class="alt-item">');
        p.push('<span class="alt-num">' + (i + 1) + '</span>');
        p.push('<div class="alt-text">' + safe(a) + '</div></div>');
      });
    }
    p.push('</div></div>');
  }
  p.push('<div class="footer">');
  p.push(i18n.t('adminConsole.report.generatedOn') + now + ' · ' + i18n.t('adminConsole.report.footer') + '</div>');
  p.push('</body></html>');
  return p.join('\n');
};

const triggerDownload = (html: string, filename: string) => {
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
};

export function ParticipantsTab({ participantsData, participantsLoading }: ParticipantsTabProps) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [participantSearch, setParticipantSearch] = useState('');
  const [participantDateFrom, setParticipantDateFrom] = useState('');
  const [participantDateTo, setParticipantDateTo] = useState('');
  const [participantSortKey, setParticipantSortKey] = useState<keyof Participant>('lastTrainingAt');
  const [participantSortAsc, setParticipantSortAsc] = useState(false);
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<Set<string>>(new Set());
  const [isBulkDownloading, setIsBulkDownloading] = useState(false);

  const handleBulkDownload = async () => {
    if (selectedParticipantIds.size === 0) return;
    setIsBulkDownloading(true);
    try {
      const token = localStorage.getItem('authToken');
      const resp = await fetch('/api/admin/bulk-feedback-export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        credentials: 'include',
        body: JSON.stringify({ userIds: Array.from(selectedParticipantIds) }),
      });
      if (!resp.ok) throw new Error(i18n.t('adminConsole.report.serverError'));
      const { results } = await resp.json();
      if (!results || results.length === 0) {
        toast({ title: i18n.t('adminConsole.report.unavailable'), description: i18n.t('adminConsole.report.noReports'), variant: 'destructive' });
        return;
      }
      const dateStr = new Date().toISOString().slice(0, 10);
      for (let i = 0; i < results.length; i++) {
        const r = results[i];
        const html = buildReportHtml(r);
        const safeName = String(r.user?.name ?? 'unknown').replace(new RegExp('[^\\p{L}\\p{N}]', 'gu'), '_');
        await new Promise<void>(resolve => setTimeout(() => { triggerDownload(html, i18n.t('adminConsole.report.filePrefix') + safeName + '_' + dateStr + '.html'); resolve(); }, i * 400));
      }
      toast({ title: i18n.t('adminConsole.report.done'), description: i18n.t('adminConsole.report.downloaded', { count: results.length }) });
    } catch (err) {
      console.error(err);
      toast({ title: i18n.t('adminConsole.report.failed'), description: i18n.t('adminConsole.report.failedDesc'), variant: 'destructive' });
    } finally {
      setIsBulkDownloading(false);
    }
  };

  const tierColors: Record<string, string> = {
    bronze: 'bg-orange-100 text-orange-700',
    silver: 'bg-slate-100 text-slate-600',
    gold: 'bg-yellow-100 text-yellow-700',
    platinum: 'bg-cyan-100 text-cyan-700',
    diamond: 'bg-purple-100 text-purple-700',
  };

  const scoreColor = (score: number | null) => {
    if (score === null) return 'text-slate-400';
    if (score >= 90) return 'text-emerald-600 font-bold';
    if (score >= 70) return 'text-blue-600 font-semibold';
    if (score >= 50) return 'text-amber-600';
    return 'text-red-500';
  };

  const allParticipants = participantsData?.participants || [];
  const dateFromTs = participantDateFrom ? new Date(participantDateFrom).setHours(0, 0, 0, 0) : null;
  const dateToTs = participantDateTo ? new Date(participantDateTo).setHours(23, 59, 59, 999) : null;

  const filtered = allParticipants.filter(p => {
    if (participantSearch) {
      const s = participantSearch.toLowerCase();
      if (!p.name.toLowerCase().includes(s) && !p.email.toLowerCase().includes(s)) return false;
    }
    if (dateFromTs !== null || dateToTs !== null) {
      if (!p.lastTrainingAt) return false;
      const t = new Date(p.lastTrainingAt).getTime();
      if (dateFromTs !== null && t < dateFromTs) return false;
      if (dateToTs !== null && t > dateToTs) return false;
    }
    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    const av = a[participantSortKey];
    const bv = b[participantSortKey];
    if (av === null || av === undefined) return 1;
    if (bv === null || bv === undefined) return -1;
    if (typeof av === 'string' && typeof bv === 'string') return participantSortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
    if (typeof av === 'number' && typeof bv === 'number') return participantSortAsc ? av - bv : bv - av;
    return 0;
  });

  const handleSort = (key: keyof Participant) => {
    if (participantSortKey === key) {
      setParticipantSortAsc(!participantSortAsc);
    } else {
      setParticipantSortKey(key);
      setParticipantSortAsc(false);
    }
  };

  const SortIcon = ({ col }: { col: keyof Participant }) => (
    <span className="ml-1 text-xs text-slate-400">
      {participantSortKey === col ? (participantSortAsc ? '▲' : '▼') : '⇅'}
    </span>
  );

  return (
    <Card className="card-enhanced">
      <CardHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <h3 className="text-lg font-semibold text-slate-800">{t("adminConsole.participants.title")}</h3>
            <Input
              placeholder={t("adminConsole.participants.search")}
              value={participantSearch}
              onChange={e => setParticipantSearch(e.target.value)}
              className="w-full md:w-56 h-9 text-sm"
              data-testid="participant-search"
            />
          </div>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2">
            <span className="text-sm text-slate-500 font-medium whitespace-nowrap">{t("adminConsole.participants.lastTrainingRange")}</span>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-2 flex-wrap w-full sm:w-auto">
              <Input
                type="date"
                value={participantDateFrom}
                onChange={e => setParticipantDateFrom(e.target.value)}
                className="h-9 text-sm w-full sm:w-40"
                data-testid="participant-date-from"
              />
              <span className="text-slate-400 text-sm hidden sm:inline">~</span>
              <Input
                type="date"
                value={participantDateTo}
                onChange={e => setParticipantDateTo(e.target.value)}
                className="h-9 text-sm w-full sm:w-40"
                data-testid="participant-date-to"
              />
              {(participantDateFrom || participantDateTo) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-9 px-3 text-slate-500 hover:text-slate-700"
                  onClick={() => { setParticipantDateFrom(''); setParticipantDateTo(''); }}
                  data-testid="participant-date-reset"
                >
                  {t("adminConsole.introVideo.reset")}
                </Button>
              )}
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {participantsLoading ? (
          <div className="flex items-center justify-center py-12">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-corporate-600"></div>
          </div>
        ) : (
          <>
            <div className="text-sm text-slate-500 mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span>{t("adminConsole.participants.totalPrefix")}{" "} <span className="font-semibold text-slate-700">{sorted.length}</span>{t("adminConsole.participants.totalSuffix")}</span>
                {participantSearch && (
                  <span className="px-2 py-0.5 bg-slate-100 rounded text-xs">{t("adminConsole.participants.searching", { participantSearch })}</span>
                )}
                {(participantDateFrom || participantDateTo) && (
                  <span className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded text-xs">
                    {t("adminConsole.participants.trainedBetween", { value: participantDateFrom || '∞', value2: participantDateTo || '∞' })}
                  </span>
                )}
              </div>
              {selectedParticipantIds.size > 0 && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-corporate-700 font-medium bg-corporate-50 px-2 py-1 rounded">
                    {t("adminConsole.participants.selected", { size: selectedParticipantIds.size })}
                  </span>
                  <Button
                    size="sm"
                    variant="default"
                    className="bg-corporate-600 hover:bg-corporate-700 h-8 text-xs"
                    onClick={handleBulkDownload}
                    disabled={isBulkDownloading}
                  >
                    {isBulkDownloading ? (
                      <><div className="animate-spin rounded-full h-3 w-3 border-b border-white mr-1" />{t("adminConsole.participants.processing")}</>
                    ) : (
                      <><Download className="w-3 h-3 mr-1" />{t("adminConsole.participants.downloadReports")}</>
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 text-xs text-slate-500"
                    onClick={() => setSelectedParticipantIds(new Set())}
                  >
                    {t("adminConsole.participants.clear")}
                  </Button>
                </div>
              )}
            </div>
            <div className="overflow-x-auto rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 border-b border-slate-200">
                  <tr>
                    <th className="p-3 w-10">
                      <Checkbox
                        checked={sorted.length > 0 && sorted.every(p => selectedParticipantIds.has(p.userId))}
                        onCheckedChange={(checked) => {
                          if (checked) setSelectedParticipantIds(new Set(sorted.map(p => p.userId)));
                          else setSelectedParticipantIds(new Set());
                        }}
                        aria-label={t("adminConsole.participants.selectAll")}
                      />
                    </th>
                    <th className="p-3 text-left font-medium text-slate-600 cursor-pointer hover:text-slate-800" onClick={() => handleSort('name')}>
                      {t("adminConsole.language.name")}{" "} <SortIcon col="name" />
                    </th>
                    <th className="p-3 text-left font-medium text-slate-600 cursor-pointer hover:text-slate-800 hidden md:table-cell" onClick={() => handleSort('email')}>
                      {t("adminConsole.participants.email")}{" "} <SortIcon col="email" />
                    </th>
                    <th className="p-3 text-left font-medium text-slate-600 hidden md:table-cell">{t("adminConsole.participants.category")}</th>
                    <th className="p-3 text-center font-medium text-slate-600 cursor-pointer hover:text-slate-800" onClick={() => handleSort('completedSessions')}>
                      {t("adminConsole.history.completedSessions")}{" "} <SortIcon col="completedSessions" />
                    </th>
                    <th className="p-3 text-center font-medium text-slate-600 cursor-pointer hover:text-slate-800" onClick={() => handleSort('averageScore')}>
                      {t("adminConsole.history.averageScore")}{" "} <SortIcon col="averageScore" />
                    </th>
                    <th className="p-3 text-center font-medium text-slate-600 cursor-pointer hover:text-slate-800 hidden sm:table-cell" onClick={() => handleSort('latestScore')}>
                      {t("adminConsole.participants.recentScore")}{" "} <SortIcon col="latestScore" />
                    </th>
                    <th className="p-3 text-center font-medium text-slate-600 cursor-pointer hover:text-slate-800 hidden sm:table-cell" onClick={() => handleSort('lastTrainingAt')}>
                      {t("adminConsole.participants.lastTraining")}{" "} <SortIcon col="lastTrainingAt" />
                    </th>
                    <th className="p-3 text-center font-medium text-slate-600 cursor-pointer hover:text-slate-800 hidden md:table-cell" onClick={() => handleSort('tier')}>
                      {t("adminConsole.participants.tier")}{" "} <SortIcon col="tier" />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-8 text-center text-slate-400">
                        {(participantSearch || participantDateFrom || participantDateTo) ? t("adminConsole.participants.noMatch") : t("adminConsole.participants.none")}
                      </td>
                    </tr>
                  ) : sorted.map((p, idx) => (
                    <tr key={p.userId} className={`border-b hover:bg-slate-50 transition-colors ${selectedParticipantIds.has(p.userId) ? 'bg-corporate-50/40' : idx % 2 === 0 ? '' : 'bg-slate-50/40'}`} data-testid={`participant-row-${idx}`}>
                      <td className="p-3">
                        <Checkbox
                          checked={selectedParticipantIds.has(p.userId)}
                          onCheckedChange={(checked) => {
                            const next = new Set(selectedParticipantIds);
                            if (checked) next.add(p.userId); else next.delete(p.userId);
                            setSelectedParticipantIds(next);
                          }}
                          aria-label={t("adminConsole.participants.selectName", { name: p.name })}
                        />
                      </td>
                      <td className="p-3">
                        <Link href={`/admin/participant/${p.userId}`} className="font-medium text-corporate-600 hover:text-corporate-700 hover:underline flex items-center gap-1">
                          {p.name.replace(/^익명 사용자 /, '')}
                          <ExternalLink className="w-3 h-3 opacity-50" />
                        </Link>
                      </td>
                      <td className="p-3 text-slate-500 text-xs hidden md:table-cell">
                        {p.email.endsWith('@anonymized.internal') ? '—' : p.email}
                      </td>
                      <td className="p-3 hidden md:table-cell">
                        <div className="flex flex-wrap gap-1">
                          {p.categories.length > 0
                            ? p.categories.map((cat, ci) => (
                                <span key={ci} className="px-2 py-0.5 bg-blue-50 text-blue-700 rounded text-xs">{cat}</span>
                              ))
                            : <span className="text-slate-400 text-xs">-</span>
                          }
                        </div>
                      </td>
                      <td className="p-3 text-center">
                        <Link href={`/admin/participant/${p.userId}`} className="inline-flex items-center gap-1 group">
                          <span className="font-semibold text-corporate-600 group-hover:underline">{p.completedSessions}</span>
                          <span className="text-slate-400 text-xs"> / {p.totalSessions}</span>
                        </Link>
                      </td>
                      <td className={`p-3 text-center ${scoreColor(p.averageScore)}`}>
                        {p.averageScore !== null ? t("adminConsole.history.points", { value: Number(p.averageScore).toFixed(1) }) : '-'}
                      </td>
                      <td className={`p-3 text-center hidden sm:table-cell ${scoreColor(p.latestScore)}`}>
                        {p.latestScore !== null ? t("adminConsole.history.points", { value: Number(p.latestScore).toFixed(1) }) : '-'}
                      </td>
                      <td className="p-3 text-center text-slate-500 text-xs hidden sm:table-cell">
                        {p.lastTrainingAt
                          ? new Date(p.lastTrainingAt).toLocaleDateString(i18n.language, { year: 'numeric', month: '2-digit', day: '2-digit' })
                          : '-'}
                      </td>
                      <td className="p-3 text-center hidden md:table-cell">
                        <span className={`px-2 py-0.5 rounded text-xs font-medium ${tierColors[p.tier] || 'bg-slate-100 text-slate-600'}`}>
                          {p.tier}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
