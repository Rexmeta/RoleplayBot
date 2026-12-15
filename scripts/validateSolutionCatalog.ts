import "dotenv/config";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { storage } from "../server/storage";
import {
  formatSolutionCatalogValidationReport,
  validateSolutionCatalog,
  type SolutionCatalogValidationReport,
  type SolutionCatalogValidationSource,
} from "../server/services/solutionCatalog";

export interface ValidateSolutionCatalogCliOptions {
  json: boolean;
  filePath?: string;
}

export function parseValidateSolutionCatalogArgs(
  argv: string[],
): ValidateSolutionCatalogCliOptions {
  let json = false;
  let filePath: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--file") {
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw new Error("--file 옵션에는 승인 목록 JSON 파일 경로가 필요합니다.");
      }
      filePath = next;
      i += 1;
    }
  }

  return { json, filePath };
}

export async function runSolutionCatalogValidation(
  source: SolutionCatalogValidationSource,
  options: ValidateSolutionCatalogCliOptions,
  envConfig: string | undefined = process.env.ROLEPLAYX_SOLUTION_APPROVALS,
): Promise<SolutionCatalogValidationReport> {
  const config = options.filePath
    ? await readFile(options.filePath, "utf8")
    : envConfig;

  return validateSolutionCatalog(source, config);
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectExecution) {
  let options: ValidateSolutionCatalogCliOptions;
  try {
    options = parseValidateSolutionCatalogArgs(process.argv.slice(2));
  } catch (error) {
    console.error(
      "[validateSolutionCatalog]",
      error instanceof Error ? error.message : error,
    );
    process.exit(2);
  }

  runSolutionCatalogValidation(storage, options)
    .then((report) => {
      if (options.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(formatSolutionCatalogValidationReport(report));
      }
      process.exit(report.ok ? 0 : 1);
    })
    .catch((error) => {
      console.error("[validateSolutionCatalog] 검증 중 오류 발생:", error);
      process.exit(2);
    });
}
