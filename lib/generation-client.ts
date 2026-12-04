const healthEndpoint = process.env.NEXT_PUBLIC_GENERATION_HEALTH_URL;
export const hasGenerationHealthCheck = Boolean(healthEndpoint);

export async function waitForGenerationService(signal = new AbortController().signal) {
  if (!healthEndpoint) return;
  const deadline = Date.now() + 75_000;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    try {
      const response = await fetch(healthEndpoint, {
        cache: "no-store",
        signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(8_000, Math.max(1, deadline - Date.now())))]),
      });
      if (response.ok && response.headers.get("content-type")?.includes("application/json")) {
        if ((await response.json()).ok === true) return;
      }
    } catch {
      signal.throwIfAborted();
    }
    await new Promise(resolve => setTimeout(resolve, Math.min(2_500, Math.max(0, deadline - Date.now()))));
  }
  throw new Error("The generation service is taking too long to start. Please try again.");
}
