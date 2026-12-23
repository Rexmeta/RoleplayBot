import {checkMothle} from '../server/services/mothleReadiness';
import assert from 'node:assert/strict';
import {matchesApproval, safeAuthTarget, solutionLaunch} from '../shared/solutionLaunch';
import {publicSolutionCatalog} from '../server/services/solutionCatalog';

async function verify() {
  const target = '/home?scenarioId=sc1&lang=ko&versionId=ver1&solutionKey=insurance';
  const parse = (value: string) => solutionLaunch('/home',value.split('?')[1]);
  const launch = parse(target)!;
  assert.equal(safeAuthTarget(target+'&token=ignored'), target);
  assert.equal(parse(target+'&lang=ja'),null);
  assert.equal(parse(target+'&versionId=other'),null);
  assert.equal(parse(target+'&personaId=private'),null);
  assert.equal(parse('/home?scenarioId=sc1&lang=ko')?.target,'/home?scenarioId=sc1&lang=ko');
  const row = {key:'insurance',scenarioId:'sc1',versionId:'ver1',languages:['ko','ja']};
  const source = {
    getScenario:async()=>({id:'sc1',isPublic:true,contentxScenarioKey:'insurance',contentxPackageId:'roleplayx-solutions-insurance'}),
    getLatestPublishedVersion:async()=>({id:'ver1',status:'published',scenarioId:'sc1'}),
    getScenarioTranslations:async()=>[{locale:'ko',title:'Demo'},{locale:'ja',title:' '}],
  };
  const catalog = await publicSolutionCatalog(source,JSON.stringify([row]));
  assert.deepEqual(catalog.cases,[{...row,languages:['ko']}]);
  assert(matchesApproval(catalog,launch));
  assert(!matchesApproval(catalog,parse(target.replace('ko','ja'))!));
  assert(!matchesApproval(catalog,parse(target.replace('ver1','ver2'))!));
  assert(!matchesApproval({cases:[row,row]},launch));
  assert(!matchesApproval({cases:[]},launch));
  assert.deepEqual(await publicSolutionCatalog(source,undefined),{cases:[]});
  const inspect = async (n:number) => checkMothle({...source,
    getAllScenarios:async()=>Promise.all(Array.from({length:n},()=>source.getScenario()))},JSON.stringify([row]));
  const report = await inspect(1);
  assert.equal(report.length,14);
  assert.equal(report[0].status,'partial');
  assert.equal(report[1].status,'missing');
  assert.equal((await inspect(2))[0].status,'duplicate');
  console.log('Mothle launch checks passed');
}
verify().catch(error=>{ console.error(error);process.exitCode=1; });
