import { zipSync, strToU8 } from "fflate";
import type { ScormVersion } from "@shared/schema";

export interface ScormPackageBuildConfig {
  packageId: string;
  name: string;
  scenarioTitle: string;
  scormVersion: ScormVersion;
  passingScore: number;
  language: string;
  launchSecret: string;
  appBaseUrl: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function safeIdentifier(raw: string): string {
  const cleaned = raw.replace(/[^A-Za-z0-9_.-]/g, "_");
  return /^[A-Za-z_]/.test(cleaned) ? cleaned : `pkg_${cleaned}`;
}

export function buildScormManifestXml(config: ScormPackageBuildConfig): string {
  const manifestId = safeIdentifier(`roleplayx_${config.packageId}`);
  const title = escapeXml(config.name || config.scenarioTitle);
  const scaledPassing = (Math.max(0, Math.min(100, config.passingScore)) / 100).toFixed(2);

  if (config.scormVersion === "1.2") {
    return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${manifestId}" version="1.0"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="org_roleplayx">
    <organization identifier="org_roleplayx">
      <title>${title}</title>
      <item identifier="item_roleplayx" identifierref="res_roleplayx" isvisible="true">
        <title>${title}</title>
        <adlcp:masteryscore>${Math.max(0, Math.min(100, config.passingScore))}</adlcp:masteryscore>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res_roleplayx" type="webcontent" adlcp:scormtype="sco" href="index.html">
      <file href="index.html"/>
      <file href="scorm-bridge.js"/>
    </resource>
  </resources>
</manifest>
`;
  }

  const schemaVersion = config.scormVersion === "2004_4th" ? "2004 4th Edition" : "2004 3rd Edition";
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${manifestId}" version="1.0"
  xmlns="http://www.imsglobal.org/xsd/imscp_v1p1"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_v1p3"
  xmlns:adlseq="http://www.adlnet.org/xsd/adlseq_v1p3"
  xmlns:imsss="http://www.imsglobal.org/xsd/imsss"
  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>${schemaVersion}</schemaversion>
  </metadata>
  <organizations default="org_roleplayx">
    <organization identifier="org_roleplayx">
      <title>${title}</title>
      <item identifier="item_roleplayx" identifierref="res_roleplayx" isvisible="true">
        <title>${title}</title>
        <imsss:sequencing>
          <imsss:objectives>
            <imsss:primaryObjective objectiveID="obj_roleplayx" satisfiedByMeasure="true">
              <imsss:minNormalizedMeasure>${scaledPassing}</imsss:minNormalizedMeasure>
            </imsss:primaryObjective>
          </imsss:objectives>
        </imsss:sequencing>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res_roleplayx" type="webcontent" adlcp:scormType="sco" href="index.html">
      <file href="index.html"/>
      <file href="scorm-bridge.js"/>
    </resource>
  </resources>
</manifest>
`;
}

export function buildScormBridgeJs(config: ScormPackageBuildConfig): string {
  const is2004 = config.scormVersion !== "1.2";
  const safeBaseUrl = config.appBaseUrl.replace(/\/+$/, "");
  const bootstrapJson = JSON.stringify({
    packageId: config.packageId,
    launchSecret: config.launchSecret,
    appBaseUrl: safeBaseUrl,
    scormVersion: config.scormVersion,
    passingScore: config.passingScore,
    language: config.language,
  });

  return `(function () {
  "use strict";
  var CONFIG = ${bootstrapJson};
  var IS_2004 = ${is2004 ? "true" : "false"};
  var startedAt = Date.now();
  var api = null;
  var initialized = false;
  var terminated = false;

  function findApi(win, name) {
    var attempts = 0;
    var current = win;
    while (current && attempts < 10) {
      try {
        if (current[name]) return current[name];
      } catch (e) {}
      if (current.parent && current.parent !== current) {
        current = current.parent;
      } else {
        break;
      }
      attempts++;
    }
    return null;
  }

  function locateScormApi() {
    var names = IS_2004 ? ["API_1484_11", "API"] : ["API", "API_1484_11"];
    for (var i = 0; i < names.length; i++) {
      var found = findApi(window, names[i]);
      if (!found && window.opener) found = findApi(window.opener, names[i]);
      if (found) {
        IS_2004 = names[i] === "API_1484_11";
        return found;
      }
    }
    return null;
  }

  function scormInit() {
    api = locateScormApi();
    if (!api) return false;
    try {
      var ok = IS_2004 ? api.Initialize("") : api.LMSInitialize("");
      initialized = ok === "true" || ok === true;
      return initialized;
    } catch (e) {
      return false;
    }
  }

  function scormGet(key) {
    if (!api || !initialized) return "";
    try {
      return String(IS_2004 ? api.GetValue(key) : api.LMSGetValue(key)) || "";
    } catch (e) {
      return "";
    }
  }

  function scormSet(key, value) {
    if (!api || !initialized) return;
    try {
      if (IS_2004) api.SetValue(key, String(value));
      else api.LMSSetValue(key, String(value));
    } catch (e) {}
  }

  function scormCommit() {
    if (!api || !initialized) return;
    try {
      if (IS_2004) api.Commit("");
      else api.LMSCommit("");
    } catch (e) {}
  }

  function scormFinish() {
    if (!api || !initialized || terminated) return;
    terminated = true;
    try {
      scormCommit();
      if (IS_2004) api.Terminate("");
      else api.LMSFinish("");
    } catch (e) {}
  }

  function formatScorm12Time(totalSeconds) {
    var sec = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
  }

  function formatScorm2004Time(totalSeconds) {
    var sec = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(sec / 3600);
    var m = Math.floor((sec % 3600) / 60);
    var s = sec % 60;
    return "PT" + h + "H" + m + "M" + s + "S";
  }

  function reportIncomplete() {
    if (IS_2004) {
      scormSet("cmi.completion_status", "incomplete");
    } else {
      scormSet("cmi.core.lesson_status", "incomplete");
    }
    scormCommit();
  }

  function reportCompletion(scoreRaw, maxScore, passed, durationSeconds) {
    var max = maxScore > 0 ? maxScore : 100;
    var score = Math.max(0, Math.min(max, Math.round(scoreRaw)));
    var scaled = (score / max).toFixed(4);
    var elapsed = typeof durationSeconds === "number" && durationSeconds > 0
      ? durationSeconds
      : Math.floor((Date.now() - startedAt) / 1000);

    if (IS_2004) {
      scormSet("cmi.score.min", "0");
      scormSet("cmi.score.max", String(max));
      scormSet("cmi.score.raw", String(score));
      scormSet("cmi.score.scaled", scaled);
      scormSet("cmi.completion_status", "completed");
      scormSet("cmi.success_status", passed ? "passed" : "failed");
      scormSet("cmi.session_time", formatScorm2004Time(elapsed));
    } else {
      scormSet("cmi.core.score.min", "0");
      scormSet("cmi.core.score.max", String(max));
      scormSet("cmi.core.score.raw", String(score));
      scormSet("cmi.core.lesson_status", passed ? "passed" : "failed");
      scormSet("cmi.core.session_time", formatScorm12Time(elapsed));
    }
    scormCommit();
  }

  function setStatus(msg, isError) {
    var el = document.getElementById("status");
    if (!el) return;
    el.textContent = msg;
    el.style.color = isError ? "#dc2626" : "#475569";
  }

  function boot() {
    scormInit();
    reportIncomplete();

    var learnerId = scormGet(IS_2004 ? "cmi.learner_id" : "cmi.core.student_id") || "scorm-learner";
    var learnerName = scormGet(IS_2004 ? "cmi.learner_name" : "cmi.core.student_name") || "LMS Learner";

    fetch(CONFIG.appBaseUrl + "/api/lms/scorm/launch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        packageId: CONFIG.packageId,
        launchSecret: CONFIG.launchSecret,
        learnerId: learnerId,
        learnerName: learnerName,
        origin: window.location.origin,
      }),
    })
      .then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      })
      .then(function (data) {
        var iframe = document.getElementById("roleplay-frame");
        var loader = document.getElementById("loader");
        if (!iframe || !data.playUrl) throw new Error("Missing playUrl");
        iframe.src = data.playUrl;
        iframe.style.display = "block";
        if (loader) loader.style.display = "none";
      })
      .catch(function (err) {
        setStatus("AI 역할극 세션을 시작하지 못했습니다: " + (err && err.message ? err.message : String(err)), true);
      });

    window.addEventListener("message", function (event) {
      if (event.origin !== new URL(CONFIG.appBaseUrl).origin) return;
      var msg = event.data;
      if (!msg || msg.source !== "roleplayx-lms") return;
      if (msg.type === "lms.started") {
        reportIncomplete();
      } else if (msg.type === "lms.progress" && IS_2004 && typeof msg.progress === "number") {
        scormSet("cmi.progress_measure", Math.max(0, Math.min(1, msg.progress)).toFixed(2));
        scormCommit();
      } else if (msg.type === "lms.completed") {
        reportCompletion(
          typeof msg.score === "number" ? msg.score : 0,
          typeof msg.maxScore === "number" ? msg.maxScore : 100,
          Boolean(msg.passed),
          msg.durationSeconds
        );
      }
    });

    window.addEventListener("beforeunload", scormFinish);
    window.addEventListener("pagehide", scormFinish);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
`;
}

export function buildScormRuntimeHtml(config: ScormPackageBuildConfig): string {
  const title = escapeXml(config.name || config.scenarioTitle);
  return `<!DOCTYPE html>
<html lang="${escapeXml(config.language || "ko")}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title}</title>
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; }
    #loader { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100%; height: 100%; gap: 12px; }
    #status { font-size: 14px; color: #475569; }
    #roleplay-frame { display: none; width: 100%; height: 100%; border: 0; }
  </style>
</head>
<body>
  <div id="loader">
    <div id="status">AI 역할극 훈련을 불러오는 중입니다...</div>
  </div>
  <iframe id="roleplay-frame" allow="microphone; camera; autoplay; clipboard-write" allowfullscreen></iframe>
  <script src="scorm-bridge.js"></script>
</body>
</html>
`;
}

export function buildScormZipBuffer(config: ScormPackageBuildConfig): Buffer {
  const zipped = zipSync(
    {
      "imsmanifest.xml": strToU8(buildScormManifestXml(config)),
      "index.html": strToU8(buildScormRuntimeHtml(config)),
      "scorm-bridge.js": strToU8(buildScormBridgeJs(config)),
    },
    { level: 6 },
  );
  return Buffer.from(zipped);
}
