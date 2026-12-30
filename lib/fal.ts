import { createFalClient } from "@fal-ai/client";

export const falClient = createFalClient({
  credentials: process.env.FAL_KEY,
  retry: {
    maxRetries: 3,
  },
});

export const falAgent = falClient.agent;