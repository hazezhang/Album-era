export type Interpretation = {
  description: string;
  generationPrompt: string;
  metadata: Record<string, unknown>;
};

export type GenerationStage = "upload" | "backend" | "vision" | "generation";
export type GenerationResult = {
  requestId: string;
  imageDataUrl: string;
  interpretation: Interpretation;
  timings: { visionMs: number; generationMs: number; totalMs: number };
};

export type GenerationFailure = {
  requestId: string;
  error: string;
  code: string;
  stage: GenerationStage;
  retryable: boolean;
  upstreamStatus?: number;
  retryAfterSeconds?: number;
};

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
export const VISION_TIMEOUT_MS = 45_000;
export const IMAGE_GENERATION_TIMEOUT_MS = 90_000;
export const BOUQUET_CHECK_TIMEOUT_MS = 20_000;
export const GENERATION_REQUEST_TIMEOUT_MS = VISION_TIMEOUT_MS + IMAGE_GENERATION_TIMEOUT_MS + BOUQUET_CHECK_TIMEOUT_MS + 15_000;
