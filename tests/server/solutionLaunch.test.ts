import { describe, expect, it } from 'vitest';
import { solutionLaunch, safeAuthTarget } from '../../shared/solutionLaunch';
import { resolveConversationLanguage } from '../../shared/conversationLanguage';
import { learnerRun, learnerScenario, learnerTranslation } from '../../server/services/learnerProjection';
import { solutionCatalog } from '../../server/services/solutionCatalog';
import { applyPassingRule, calculateWeightedOverallScore } from '../../server/services/evaluationEngine';

describe('solution handoff', () => {
  it.each(['ko','en','zh','ja'])('keeps %s through login without starting a run', lang => {
    const launch = solutionLaunch('/home', '?scenarioId=test-id&lang='+lang+'&token=x');
    expect(safeAuthTarget(launch?.target ?? null)).toBe('/home?scenarioId=test-id&lang='+lang);
    expect(resolveConversationLanguage(null, launch?.lang, 'ko')).toBe(lang);
    expect(resolveConversationLanguage('ja', launch?.lang, 'ko')).toBe('ja');
  });
  it.each(['//other','/a/..//other','/auth','https://other','/home?scenarioId=abc&personaId=test',
    '/home?scenarioId=abc&scenarioId=def','/home?scenarioId=..%2Fabc'])('rejects %s', target => {
    expect(safeAuthTarget(target)).toBe('/home');
  });
  it('drops unsupported languages', () => {
    expect(safeAuthTarget('/home?scenarioId=abc&lang=fr')).toBe('/home?scenarioId=abc');
  });
  it('never serializes nested author material', () => {
    const persona = {name:'Alex',goal:'PRIVATE',stance:'PRIVATE',triggerHints:['PRIVATE'],npcBehavior:{secret:'PRIVATE'}};
    const scenario = {title:'Brief',context:{playerRole:{position:'Lead',hint:'PRIVATE'}},
      successCriteria:'PRIVATE',evaluationHarness:'PRIVATE',personas:[persona]};
    const out = [learnerScenario(scenario),learnerTranslation({personaContexts:[persona],successCriteriaGood:'PRIVATE'}),
      learnerRun({scenarioSnapshot:scenario,evaluationHarnessSnapshot:'PRIVATE',personaRuns:[{personaSnapshot:persona,feedback:{rubricSnapshot:"PRIVATE"}}]})];
    expect(JSON.stringify(out)).not.toContain('PRIVATE');
    expect(out[0]).toMatchObject({title:'Brief',personas:[{name:'Alex'}]});
  });
});

describe('approved catalog', () => {
  const approval = {key:'demo',scenarioId:'abc',versionId:'rev',languages:['ko']};
  const source = (changes = {}, version = 'rev') => ({
    async getScenario() { return {id:'abc',isPublic:true,contentxScenarioKey:'demo',
      contentxPackageId:'roleplayx-solutions-demo',internal:true,...changes}; },
    async getLatestPublishedVersion() {return {id:version,scenarioId:'abc',status:'published'};}
  });
  const config = JSON.stringify([approval]);
  it('includes only approved metadata', async () => {
    expect(await solutionCatalog(source(),config)).toEqual({cases:[approval]});
  });
  it('withdraws deleted, private, mismatched and superseded cases', async () => {
    for(const db of [source({isDeleted:true}),source({isPublic:false}),source({contentxScenarioKey:'other'}),
      source({contentxPackageId:'other'}),source({},'new')]){
      expect(await solutionCatalog(db,config)).toEqual({cases:[]});
    }
  });
  it.each([undefined,'{',JSON.stringify([approval,approval]),config.replace('ko','xx')])('fails closed for %s', async value=>{
    expect(await solutionCatalog(source(),value)).toEqual({cases:[]});
  });
});

describe('percentage gates', () => {
  const rule = {minAverageScore:70,requiredDimensions:[{key:'ownership',minScore:60},{key:'actionPlan',minScore:60}]};
  const dimensions = ['clarity','empathy','logic','ownership','actionPlan'].map((key,i)=>({
    key,weight:[15,20,25,20,20][i],minScore:1,maxScore:10
  }));
  const score = (ownership:number,other:number) => {
    const rows = dimensions.map(d=>({category:d.key,score:d.key==='ownership'?ownership:other,maxScore:10}));
    const total = calculateWeightedOverallScore(Object.fromEntries(rows.map(r=>[r.category,r.score])),{dimensions} as any);
    return {total,...applyPassingRule(total,rows,rule)};
  };
  it('preserves uniform scores and enforces independent minima', () => {
    expect(score(7,7)).toMatchObject({total:70,passed:true});
    expect(score(5,9)).toMatchObject({total:82,passed:false,failedDimensions:['ownership']});
    expect(score(6,9).passed).toBe(true);
    expect(score(5.99,9).passed).toBe(false);
  });
  it('fails on missing or invalid required scores', () => {
    expect(applyPassingRule(90,[],rule).failedDimensions).toEqual(['ownership','actionPlan']);
    expect(score(NaN,9).passed).toBe(false);
    expect(score(11,9).passed).toBe(false);
  });
});
