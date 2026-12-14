import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { bootstrapPlay, isPlayPath } from "./lib/playBootstrap";
import { bootstrapLmsPlay, isLmsPlayPath } from "./lib/lmsPlayBootstrap";

async function start() {
  // 외부 연결 대화창은 링크 사용(redeem)이 끝난 뒤에 앱을 그려야 첫 요청부터 대화 전용 토큰을 쓴다.
  if (isPlayPath()) await bootstrapPlay();
  else if (isLmsPlayPath()) await bootstrapLmsPlay();
  createRoot(document.getElementById("root")!).render(<App />);
}

void start();
