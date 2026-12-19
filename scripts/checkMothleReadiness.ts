import 'dotenv/config';
import {storage} from '../server/storage';
import {checkMothle} from '../server/services/mothleReadiness';

// Operations only. No writes, no automatic approval, no prompt or personal data.
checkMothle(storage,process.env.ROLEPLAYX_SOLUTION_APPROVALS).then(rows=>{
  console.log(JSON.stringify(rows,null,2));
  process.exitCode=rows.every(r=>r.status==='ready') ? 0 : 1;
}).catch(()=>{
  console.error('Unable to inspect the target database. Check the deployment environment.');
  process.exitCode=2;
});
