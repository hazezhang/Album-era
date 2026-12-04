import type { Interpretation } from "../lib/generation-contract.js";

export const PROVISIONAL_VISION_PROMPT = `Translate the reference into a florist's design brief. Return only JSON with description (a short visual reading), generationPrompt (an English botanical recipe and arrangement), and metadata (an object). In generationPrompt, name at least three real flowers or botanicals and specify the palette, placement, and tying point. Translate colour, shape, light and texture into petals, foliage, stems and their placement. For portraits and clothing, translate folds into petal layers and dramatic lines into stem direction. The designed object must be a hand-tied bouquet with visible flower heads and gathered stems. Keep people, clothing, props and the reference background out of the design.`;
export const PROVISIONAL_IMAGE_PROMPT = `Photorealistic florist studio photograph of one hand-tied bouquet with abundant, oversized real flower heads, layered petals, foliage and gathered cut stems held by a narrow ribbon tie. Entire bouquet visible against a clean neutral studio background. Follow this botanical design: {{generationPrompt}}`;

export const BOUQUET_SUBJECT = "A single hand-tied florist bouquet is the only subject. Show abundant recognizable flower heads, foliage and exposed gathered stems. Fill the frame with flowers.";
export const BOUQUET_NEGATIVE_PROMPT = "person, portrait, mannequin, dress, gown, clothing, garment, fabric sculpture, oversized fabric bow, bare vase";
export const BOUQUET_CHECK_PROMPT = 'Check the main subject of the generated image. A real florist bouquet is a group of clearly recognizable flowers arranged together with stems. A dress, garment, mannequin, studio portrait, fabric sculpture, or decorative bow with few or no flowers fails, even if it resembles petals. Return only JSON: {"isBouquet": true} for a recognizable bouquet of flowers, or {"isBouquet": false} otherwise.';

export function generationPrompt(template: string, interpretation: Interpretation) {
  // One substitution pass: tokens supplied by the model must not become new templates.
  return template.replace(/\{\{(description|generationPrompt)\}\}/g, (_, key: "description" | "generationPrompt") => interpretation[key]);
}
