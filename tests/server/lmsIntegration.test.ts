import { describe, it, expect } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import {
  buildScormManifestXml,
  buildScormZipBuffer,
} from "../../server/services/lms/scormPackageBuilder";
import { extractLtiClaims, LTI_CLAIMS, LTI_AGS_SCORE_SCOPE } from "../../server/services/lms/ltiCore";
import { buildAgsScorePayload, buildScoresEndpointUrl } from "../../server/services/lms/lmsAgs";
import { normalizeScoreTo100 } from "../../server/services/lms/lmsLaunchSession";

describe("LMS score normalization", () => {
  it("converts 5-point AI scores to 0..100 integer scale", () => {
    expect(normalizeScoreTo100(4.2)).toBe(84);
    expect(normalizeScoreTo100(5)).toBe(100);
    expect(normalizeScoreTo100(3.5)).toBe(70);
    expect(normalizeScoreTo100(0)).toBe(0);
  });

  it("preserves and clamps 0..100 scores", () => {
    expect(normalizeScoreTo100(88)).toBe(88);
    expect(normalizeScoreTo100(125)).toBe(100);
    expect(normalizeScoreTo100(-5)).toBe(0);
    expect(normalizeScoreTo100(NaN)).toBe(0);
  });
});

describe("LTI 1.3 claims extraction & AGS payload", () => {
  const platform: any = {
    id: "plat-1",
    name: "Test Canvas",
    issuer: "https://canvas.example.com",
    clientId: "client-123",
    deploymentId: "dep-1",
    passingScore: 75,
  };

  it("extracts learner, custom scenario, and AGS endpoint claims", () => {
    const claims = extractLtiClaims(
      {
        sub: "user-42",
        name: "김학습",
        email: "learner@example.com",
        [LTI_CLAIMS.VERSION]: "1.3.0",
        [LTI_CLAIMS.MESSAGE_TYPE]: "LtiResourceLinkRequest",
        [LTI_CLAIMS.DEPLOYMENT_ID]: "dep-1",
        [LTI_CLAIMS.CONTEXT]: { id: "course-101" },
        [LTI_CLAIMS.RESOURCE_LINK]: { id: "link-99" },
        [LTI_CLAIMS.CUSTOM]: { scenario_id: "scen-abc", language: "ko" },
        [LTI_CLAIMS.AGS_ENDPOINT]: {
          lineitem: "https://canvas.example.com/api/lti/courses/1/line_items/55",
          scope: [LTI_AGS_SCORE_SCOPE],
        },
      },
      platform,
    );

    expect(claims.lmsUserId).toBe("user-42");
    expect(claims.lmsUserName).toBe("김학습");
    expect(claims.lmsUserEmail).toBe("learner@example.com");
    expect(claims.lmsContextId).toBe("course-101");
    expect(claims.lmsResourceLinkId).toBe("link-99");
    expect(claims.custom.scenario_id).toBe("scen-abc");
    expect(claims.agsLineItemUrl).toBe("https://canvas.example.com/api/lti/courses/1/line_items/55");
    expect(claims.agsScopes).toContain(LTI_AGS_SCORE_SCOPE);
  });

  it("rejects mismatched deployment_id or invalid LTI version", () => {
    expect(() =>
      extractLtiClaims(
        {
          sub: "u1",
          [LTI_CLAIMS.VERSION]: "1.1.0",
          [LTI_CLAIMS.MESSAGE_TYPE]: "LtiResourceLinkRequest",
        },
        platform,
      ),
    ).toThrow(/Unsupported LTI version/);

    expect(() =>
      extractLtiClaims(
        {
          sub: "u1",
          [LTI_CLAIMS.VERSION]: "1.3.0",
          [LTI_CLAIMS.MESSAGE_TYPE]: "LtiResourceLinkRequest",
          [LTI_CLAIMS.DEPLOYMENT_ID]: "wrong-dep",
        },
        platform,
      ),
    ).toThrow(/deployment_id mismatch/);
  });

  it("builds AGS /scores URL cleanly with query params and trailing slashes", () => {
    expect(buildScoresEndpointUrl("https://lms.test/lineitems/12/")).toBe("https://lms.test/lineitems/12/scores");
    expect(buildScoresEndpointUrl("https://lms.test/lineitems/12?type_id=3")).toBe(
      "https://lms.test/lineitems/12/scores?type_id=3",
    );
    expect(buildScoresEndpointUrl("https://lms.test/lineitems/12/scores")).toBe("https://lms.test/lineitems/12/scores");
  });

  it("builds standard IMS LTI AGS 2.0 score payload", () => {
    const payload = buildAgsScorePayload({
      lmsUserId: "user-42",
      scoreRaw: 87.6,
      scoreMax: 100,
      comment: "우수한 공감 표현",
      completed: true,
    });
    expect(payload.userId).toBe("user-42");
    expect(payload.scoreGiven).toBe(88);
    expect(payload.scoreMaximum).toBe(100);
    expect(payload.activityProgress).toBe("Completed");
    expect(payload.gradingProgress).toBe("FullyGraded");
    expect(payload.comment).toBe("우수한 공감 표현");
  });
});

describe("SCORM 1.2 & SCORM 2004 package builder", () => {
  it("generates a valid SCORM 1.2 ZIP package with imsmanifest.xml, index.html, and scorm-bridge.js", () => {
    const buf = buildScormZipBuffer({
      packageId: "pkg-123",
      name: "고객 응대 & 클레임 <훈련>",
      scenarioTitle: "고객 응대",
      scormVersion: "1.2",
      passingScore: 75,
      language: "ko",
      launchSecret: "scs_secret_value_1234567890",
      appBaseUrl: "https://roleplayx.example.com",
    });

    const files = unzipSync(new Uint8Array(buf));
    expect(Object.keys(files).sort()).toEqual(["imsmanifest.xml", "index.html", "scorm-bridge.js"]);

    const manifest = strFromU8(files["imsmanifest.xml"]);
    expect(manifest).toContain("<schemaversion>1.2</schemaversion>");
    expect(manifest).toContain('adlcp:scormtype="sco"');
    expect(manifest).toContain("<adlcp:masteryscore>75</adlcp:masteryscore>");
    expect(manifest).toContain("고객 응대 &amp; 클레임 &lt;훈련&gt;");

    const bridge = strFromU8(files["scorm-bridge.js"]);
    expect(bridge).toContain("/api/lms/scorm/launch");
    expect(bridge).toContain("cmi.core.score.raw");
    expect(bridge).toContain("LMSCommit");
    expect(bridge).toContain("roleplayx-lms");
    expect(bridge).toContain("lms.completed");
  });

  it("generates valid SCORM 2004 3rd and 4th Edition manifests with sequencing minNormalizedMeasure", () => {
    const m3 = buildScormManifestXml({
      packageId: "pkg-2004-3",
      name: "리더십 코칭",
      scenarioTitle: "리더십 코칭",
      scormVersion: "2004_3rd",
      passingScore: 80,
      language: "ko",
      launchSecret: "scs_secret_value_1234567890",
      appBaseUrl: "https://roleplayx.example.com",
    });
    expect(m3).toContain("<schemaversion>2004 3rd Edition</schemaversion>");
    expect(m3).toContain('adlcp:scormType="sco"');
    expect(m3).toContain("<imsss:minNormalizedMeasure>0.80</imsss:minNormalizedMeasure>");

    const m4 = buildScormManifestXml({
      packageId: "pkg-2004-4",
      name: "리더십 코칭",
      scenarioTitle: "리더십 코칭",
      scormVersion: "2004_4th",
      passingScore: 65,
      language: "ko",
      launchSecret: "scs_secret_value_1234567890",
      appBaseUrl: "https://roleplayx.example.com",
    });
    expect(m4).toContain("<schemaversion>2004 4th Edition</schemaversion>");
    expect(m4).toContain("<imsss:minNormalizedMeasure>0.65</imsss:minNormalizedMeasure>");
  });
});
