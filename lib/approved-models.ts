
export const APPROVED_MODELS = {
  textToImage: [
    "fal-ai/flux/schnell",
    "fal-ai/flux/dev",
    "google/nano-banana-2.1",
    "openai/gpt-image-2",
  ],
  imageEditing: [
    "google/nano-banana-2.1/edit",
    "openai/gpt-image-2/edit",
  ],
} as const;

export type GenerationOperation = "generate" | "edit";

export function isApprovedModel(
  modelId: string,
  operation: GenerationOperation
): boolean {
  const allowedModels =
    operation === "generate"
      ? APPROVED_MODELS.textToImage
      : APPROVED_MODELS.imageEditing;

  return (allowedModels as readonly string[]).includes(modelId);
}

export function getApprovedModels(operation: GenerationOperation) {
  return operation === "generate"
    ? APPROVED_MODELS.textToImage
    : APPROVED_MODELS.imageEditing;
}
