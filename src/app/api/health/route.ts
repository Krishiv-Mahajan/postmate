import { NextResponse } from "next/server";
import { getDeploymentGuardStatus, getSarvamConfig } from "@/lib/sarvam/config";
import { getDb, getResolvedDbPath, getStorageMode } from "@/lib/db";
import { remoteEnabled } from "@/lib/db/remote";
import { getSamvaadProvisioningStatus } from "@/lib/sarvam/samvaad";

export const dynamic = "force-dynamic";

function probeStorage(): { storage: "disk" | "ephemeral"; storagePath: string | null; storageError?: string } {
  try {
    getDb();
    return { storage: getStorageMode(), storagePath: getResolvedDbPath() };
  } catch (err) {
    const e = err as NodeJS.ErrnoException;
    return { storage: "disk", storagePath: getResolvedDbPath(), storageError: `${e.code ?? e.name}: ${e.message}` };
  }
}

export async function GET() {
  const cfg = getSarvamConfig();
  const guard = getDeploymentGuardStatus();
  const samvaad = getSamvaadProvisioningStatus();
  return NextResponse.json({
    ok: true,
    mode: cfg.apiKey ? "live" : "demo",
    ...probeStorage(),
    durableStore: remoteEnabled() ? "postgres" : "none",
    // A scheduled call needs something to fire it. Until a tick is installed the
    // UI must not offer a time it cannot honour.
    scheduler: {
      armed: process.env.POSTMATE_SCHEDULER_ARMED === "true",
      reason:
        process.env.POSTMATE_SCHEDULER_ARMED === "true"
          ? "A five-minute tick is configured, so scheduled calls fire."
          : "No tick is configured for this deployment, so a call cannot be scheduled for later. Call now, or set POSTMATE_SCHEDULER_ARMED=true once the workflow is installed.",
    },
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
