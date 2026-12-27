import { NextResponse } from "next/server";
import { getDeploymentGuardStatus, getSarvamConfig } from "@/lib/sarvam/config";
import { getStorageMode } from "@/lib/db";
import { getSamvaadProvisioningStatus } from "@/lib/sarvam/samvaad";

export async function GET() {
  const cfg = getSarvamConfig();
  const guard = getDeploymentGuardStatus();
  const samvaad = getSamvaadProvisioningStatus();
  return NextResponse.json({
    ok: true,
    mode: cfg.apiKey ? "live" : "demo",
    storage: getStorageMode(),
    deploymentGuard: guard,
    samvaad,
    models: {
      stt: cfg.sttModel,
      llm: cfg.llmModel,
      translate: cfg.translateModel,
      tts: cfg.ttsModel,
      dictate: cfg.dictateModel,
      prism: cfg.prismModel,
    },
    features: {
      samvaadVoiceAgents: samvaad.liveDialingAllowed ? "configured" : "setup-required",
      saaras: true,
      sarvam105b: true,
      mayura: true,
      bulbul: true,
      dictate: true,
      prism: true,
      documentAi: true,
      contentStudio: "local-srt-export",
    },
  });
}
