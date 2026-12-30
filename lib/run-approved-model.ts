
import { falClient } from "@/lib/fal";
import {
  isApprovedModel,
  type GenerationOperation,
} from "@/lib/approved-models";

export async function runApprovedModel(
  modelId: string,
  operation: GenerationOperation,
  input: Record<string, unknown>
) {
  if (!isApprovedModel(modelId, operation)) {
    throw new Error(
      `Model "${modelId}" is not approved for ${operation}.`
    );
  }

  return falClient.subscribe(modelId, { input });
}
