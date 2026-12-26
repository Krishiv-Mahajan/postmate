import { NextResponse } from "next/server";
import { getDeploymentGuardStatus, getSarvamConfig } from "@/lib/sarvam/config";

export async function GET() {
  const cfg = getSarvamConfig();
  const guard = getDeploymentGuardStatus();
  return NextResponse.json({
    ok: true,
    mode: cfg.apiKey ? "live" : "demo",
    deploymentGuard: guard,
    models: {
      stt: cfg.sttModel,
      llm: cfg.llmModel,
      translate: cfg.translateModel,
      tts: cfg.ttsModel,
      dictate: cfg.dictateModel,
      prism: cfg.prismModel,
    },
    features: {
      saaras: true,
      sarvam105b: true,
      mayura: true,
      bulbul: true,
      dictate: true,
      prism: true,
      documentAi: true,
      voiceAgents: "deferred",
      contentStudio: "local-srt-export",
    },
  });
}
