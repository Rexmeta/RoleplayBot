import { checkLms } from "../server/services/enterprise/lmsImpact";

const args = process.argv.slice(2);
if (args.length !== 1 && !(args.length === 3 && args[1] === "--live" && args[2])) {
  console.error("Usage: tsx scripts/check-lms-impact.ts ORG [--live MAPPING_ID]");
  process.exitCode = 2;
} else {
  checkLms(args[0], args[2])
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error("LMS impact check failed. Verify organization, settings and requested connector.");
      process.exitCode = 1;
    });
}
