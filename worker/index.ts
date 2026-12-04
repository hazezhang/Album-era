/** Cloudflare Worker entry point for the vinext-starter template. */
import { handleImageOptimization, DEFAULT_DEVICE_SIZES, DEFAULT_IMAGE_SIZES } from "vinext/server/image-optimization";
import handler from "vinext/server/app-router-entry";
import { IMAGE_GENERATION_TIMEOUT_MS, VISION_TIMEOUT_MS } from "../lib/generation-contract";
import {
  fileDataUrl,
  handleGeneration,
  imageProvider,
  requestImage,
  requestVision,
  timed,
  visionProvider,
  type GenerationEnv,
} from "./generation";
import {
  buildAnalysisPrompt,
  buildGenerationPrompt,
  buildQaPrompt,
  type BouquetAnalysis,
  type BouquetMode,
  type BouquetQa,
} from "./aesthetic-runtime";

interface Env extends GenerationEnv {
  ASSETS: Fetcher;
  DB: D1Database;
  IMAGES: {
    input(stream: ReadableStream): {
      transform(options: Record<string, unknown>): {
        output(options: { format: string; quality: number }): Promise<{ response(): Response }>;
      };
    };
  };
}

const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const ALLOWED_ORIGINS = new Set([
  "https://album-era.hazellfish-z.chatgpt.site",
  "https://hazezhang.github.io",
  "http://localhost:3000",
  "http://localhost:5173",
]);
const DEV_ORIGINS = import.meta.env.DEV
  ? new Set(["http://terminal.local:4173", "http://localhost:4173", "http://127.0.0.1:4173"])
  : new Set<string>();
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const generationRequests = new Map<string, number[]>();

function isAllowedOrigin(request: Request) {
  const origin = request.headers.get("Origin") ?? "";
  return ALLOWED_ORIGINS.has(origin) || DEV_ORIGINS.has(origin);
}

function corsHeaders(request: Request) {
  const origin = request.headers.get("Origin") ?? "";
  return {
    ...(isAllowedOrigin(request) ? { "Access-Control-Allow-Origin": origin } : {}),
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Cache-Control": "no-store",
    "Vary": "Origin",
  };
}

function jsonResponse(request: Request, value: unknown, status = 200) {
  return Response.json(value, { status, headers: corsHeaders(request) });
}

function cleanAnalysis(value: unknown): BouquetAnalysis {
  if (!value || typeof value !== "object") throw new Error("Vision model returned invalid JSON.");
  const raw = value as Record<string, unknown>;
  const number = (key: string, fallback: number) => {
    const value = Number(raw[key]);
    return Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : fallback;
  };
  const text = (key: string, fallback: string) => typeof raw[key] === "string" && raw[key] ? String(raw[key]).slice(0, 280) : fallback;
  const palette = Array.isArray(raw.palette)
    ? raw.palette.filter((item): item is string => typeof item === "string" && /^#[0-9a-f]{6}$/i.test(item)).slice(0, 4)
    : [];
  const recipe = Array.isArray(raw.recipe) ? raw.recipe.slice(0, 6).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    if (typeof row.flower !== "string") return [];
    return [{ flower: row.flower.slice(0, 60), role: String(row.role ?? "support").slice(0, 60), quantity: String(row.quantity ?? "3 stems").slice(0, 40) }];
  }) : [];
  if (palette.length < 3 || recipe.length < 3) throw new Error("Vision analysis was incomplete.");
  const signatureColor = typeof raw.signatureColor === "string" && /^#[0-9a-f]{6}$/i.test(raw.signatureColor)
    ? raw.signatureColor.toLowerCase()
    : palette[0];
  const accentColor = typeof raw.accentColor === "string" && /^#[0-9a-f]{6}$/i.test(raw.accentColor)
    ? raw.accentColor.toLowerCase()
    : palette[palette.length - 1];
  const brightness = number("brightness", 50);
  const contrast = number("contrast", 50);
  const density = number("density", 50);
  const negativeSpace = number("negativeSpace", 50);
  const warmth = number("warmth", 50);
  const darkMass = number("darkMass", 25);
  const derivedMood = [
    brightness < 35 ? "nocturnal" : brightness > 68 ? "luminous" : "muted",
    contrast > 70 ? "dramatic" : contrast < 35 ? "soft" : "rhythmic",
    warmth > 62 ? "warm" : warmth < 38 ? "cool" : density > 65 ? "lush" : negativeSpace > 58 ? "airy" : "balanced",
  ].join(" · ");
  return {
    title: text("title", "Untitled arrangement"), palette,
    dominantColorWorld: text("dominantColorWorld", `${palette[0]} expressed through a dark, mid and light tonal ladder`),
    supportingHue: text("supportingHue", palette[1] ?? palette[0]),
    shadowNeutral: text("shadowNeutral", palette[2] ?? "soft neutral shadow"),
    signatureColor,
    signatureColorRole: text("signatureColorRole", "the image's most identity-defining chromatic signal"),
    accentColor,
    accentColorRole: text("accentColorRole", "a small but memorable contrasting signal"),
    brightness, contrast, density, negativeSpace, warmth, darkMass, mood: text("mood", derivedMood),
    primaryGesture: text("primaryGesture", "one off-centre mass held against a deliberate open void"),
    spatialLogic: text("spatialLogic", "off-axis"),
    dominantTension: text("dominantTension", "soft botanical forms held against one clean graphic plane"),
    composition: text("composition", "off-centre with deliberate negative space"), shape: text("shape", "A source-led sculptural silhouette."),
    materialLanguage: text("materialLanguage", "matte botanicals contrasted with one translucent or reflective surface"),
    constructionPlan: text("constructionPlan", "All non-floral materials are wired or taped to stems and secured at one hand-held binding point."),
    packaging: text("packaging", "one incomplete graphic plane placed where it reinforces the Primary Gesture"),
    lightingBackground: text("lightingBackground", "a clean studio field matching the source brightness and temperature"),
    culturalStyle: text("culturalStyle", "contemporary editorial still life"),
    humanInterferenceRemoved: text("humanInterferenceRemoved", "none, or incidental hair, skin and facial features when a person is present"),
    rationale: text("rationale", "The bouquet translates the source image's visual hierarchy and atmosphere."), recipe,
  };
}

function cleanQa(value: unknown): BouquetQa {
  if (!value || typeof value !== "object") throw new Error("Visual QA returned invalid JSON.");
  const raw = value as Record<string, unknown>;
  const reasons = Array.isArray(raw.hardRejectReasons)
    ? raw.hardRejectReasons.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 5)
    : [];
  const sentence = (key: string, fallback: string) => typeof raw[key] === "string" && raw[key]
    ? String(raw[key]).slice(0, 240)
    : fallback;
  return {
    pass: raw.pass === true && reasons.length === 0,
    hardRejectReasons: reasons,
    referenceFidelity: sentence("referenceFidelity", "Reference fidelity requires review."),
    artDirection: sentence("artDirection", "Art direction requires review."),
    visualQuality: sentence("visualQuality", "Visual quality requires review."),
    feasibility: sentence("feasibility", "Physical construction requires review."),
    backgroundConsistency: sentence("backgroundConsistency", "Background consistency requires review."),
    primaryGestureVisible: raw.primaryGestureVisible === true,
    ordinaryFloristWouldNotDo: sentence("ordinaryFloristWouldNotDo", "No distinctive non-retail decision was identified."),
  };
}

function authorizeApiRequest<T>(request: Request, resolveProvider: () => T, bucket: string, maxRequests: number): T | Response {
  if (!isAllowedOrigin(request)) return jsonResponse(request, { error: "Origin not allowed." }, 403);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
  if (request.method !== "POST") return jsonResponse(request, { error: "Method not allowed." }, 405);
  let provider: T;
  try { provider = resolveProvider(); }
  catch (error) {
    return jsonResponse(request, {
      error: error instanceof Error ? error.message : "Generation service is not configured.",
      code: error && typeof error === "object" && "code" in error ? error.code : "NOT_CONFIGURED",
    }, 503);
  }
  const now = Date.now();
  const clientId = `${request.headers.get("CF-Connecting-IP") ?? "unknown"}:${bucket}`;
  const recentRequests = (generationRequests.get(clientId) ?? []).filter((timestamp) => now - timestamp < RATE_LIMIT_WINDOW_MS);
  if (recentRequests.length >= maxRequests) {
    return jsonResponse(request, { error: "Too many generations. Please try again in a few minutes." }, 429);
  }
  recentRequests.push(now);
  generationRequests.set(clientId, recentRequests);
  return provider;
}

function imageFromForm(form: FormData, key = "image") {
  const image = form.get(key);
  if (!(image instanceof File) || !ALLOWED_IMAGE_TYPES.has(image.type)) throw new Error(`${key} must be a JPEG, PNG or WebP image.`);
  if (image.size > MAX_UPLOAD_BYTES) throw new Error(`${key} must be 8 MB or smaller.`);
  return image;
}

function analysisFromForm(form: FormData) {
  const raw = form.get("analysis");
  if (typeof raw !== "string") throw new Error("Visual analysis is required.");
  return cleanAnalysis(JSON.parse(raw));
}

async function handleAnalyse(request: Request, env: Env) {
  const provider = authorizeApiRequest(request, () => visionProvider(env), "analyse", 3);
  if (provider instanceof Response) return provider;
  try {
    const form = await request.formData();
    const image = imageFromForm(form);
    const mode = form.get("mode") === "preserved" ? "preserved" : "fresh";
    const imageUrl = await fileDataUrl(image);
    const result = await timed("vision", VISION_TIMEOUT_MS, signal => requestVision(provider, [
      { type: "input_text", text: buildAnalysisPrompt(mode) },
      { type: "input_image", image_url: imageUrl, detail: "high" },
    ], 4000, signal), request.signal);
    const analysis = cleanAnalysis(result);
    return jsonResponse(request, { analysis });
  } catch (error) {
    console.error("bouquet_analysis_failed", error);
    return jsonResponse(request, { error: error instanceof Error ? error.message : "Analysis failed." }, 502);
  }
}

async function handleRender(request: Request, env: Env) {
  const provider = authorizeApiRequest(request, () => imageProvider(env), "render", 6);
  if (provider instanceof Response) return provider;
  try {
    const form = await request.formData();
    const image = imageFromForm(form);
    const mode = form.get("mode") === "preserved" ? "preserved" : "fresh";
    const analysis = analysisFromForm(form);
    const revisionReasonsRaw = form.get("revisionReasons");
    const revisionReasons = typeof revisionReasonsRaw === "string"
      ? (JSON.parse(revisionReasonsRaw) as unknown[]).filter((item): item is string => typeof item === "string").slice(0, 5)
      : [];
    const prompt = buildGenerationPrompt(mode, analysis, revisionReasons);
    const imageDataUrl = await timed("generation", IMAGE_GENERATION_TIMEOUT_MS, signal =>
      requestImage(provider, image, prompt, signal, { compression: "88" }), request.signal);
    return jsonResponse(request, { imageDataUrl });
  } catch (error) {
    console.error("bouquet_render_failed", error);
    return jsonResponse(request, { error: error instanceof Error ? error.message : "Rendering failed." }, 502);
  }
}

async function handleQa(request: Request, env: Env) {
  const provider = authorizeApiRequest(request, () => visionProvider(env), "qa", 6);
  if (provider instanceof Response) return provider;
  try {
    const form = await request.formData();
    const reference = imageFromForm(form);
    const candidate = imageFromForm(form, "candidate");
    const analysis = analysisFromForm(form);
    const [referenceUrl, candidateUrl] = await Promise.all([fileDataUrl(reference), fileDataUrl(candidate)]);
    const result = await timed("vision", VISION_TIMEOUT_MS, signal => requestVision(provider, [
      { type: "input_text", text: buildQaPrompt(analysis) },
      { type: "input_text", text: "IMAGE 1 — REFERENCE" },
      { type: "input_image", image_url: referenceUrl, detail: "high" },
      { type: "input_text", text: "IMAGE 2 — GENERATED BOUQUET" },
      { type: "input_image", image_url: candidateUrl, detail: "high" },
    ], 2500, signal), request.signal);
    const qa = cleanQa(result);
    return jsonResponse(request, { qa });
  } catch (error) {
    console.error("bouquet_visual_qa_failed", error);
    return jsonResponse(request, { error: error instanceof Error ? error.message : "Visual QA failed." }, 502);
  }
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException(): void;
}

// Image security config. SVG sources with .svg extension auto-skip the
// optimization endpoint on the client side (served directly, no proxy).
// To route SVGs through the optimizer (with security headers), set
// dangerouslyAllowSVG: true in next.config.js and uncomment below:
// const imageConfig: ImageConfig = { dangerouslyAllowSVG: true };

const worker = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/analyse") return handleAnalyse(request, env);
    if (url.pathname === "/api/render") return handleRender(request, env);
    if (url.pathname === "/api/qa") return handleQa(request, env);
    if (url.pathname === "/api/generate") return handleGeneration(request, env, { development: import.meta.env.DEV });

    if (url.pathname === "/_vinext/image") {
      const allowedWidths = [...DEFAULT_DEVICE_SIZES, ...DEFAULT_IMAGE_SIZES];
      return handleImageOptimization(request, {
        fetchAsset: (path) => env.ASSETS.fetch(new Request(new URL(path, request.url))),
        transformImage: async (body, { width, format, quality }) => {
          const result = await env.IMAGES.input(body).transform(width > 0 ? { width } : {}).output({ format, quality });
          return result.response();
        },
      }, allowedWidths);
    }

    return handler.fetch(request, env, ctx);
  },
};

export default worker;
