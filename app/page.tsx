
"use client";

import { useEffect, useRef, useState } from "react";
import ArtifactPreview from "@/components/ArtifactPreview";
import CreativeComposer, {
  type CreativeReference,
} from "@/components/CreativeComposer";

type ArtifactFile = {
  role: string;
  url: string;
  mime_type: string;
  url_expires_at?: string | null;
  width?: number;
  height?: number;
};

type AgentArtifact = {
  id: string;
  type: "fal.artifact";
  kind: "media" | "file" | "data" | "composition";
  media_type?: "image" | "video" | "audio" | "3d";
  revision: number;
  files?: ArtifactFile[];
};

type Message = {
  id: string;
  role: "user" | "assistant";
  content: string;
  prompt?: string;
  model?: string;
  operation?: "generate" | "edit";
  artifacts?: AgentArtifact[];
};

type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  falConversationId: string | null;
  updatedAt: number;
  pendingAgentContext?: PendingAgentContext | null;
};

type AgentQuestion = {
  id: string;
  text: string;
  multiple: boolean;
  allow_text: boolean;
  options: {
    id: string;
    label: string;
    description?: string;
  }[];
};

type PendingClarification = {
  responseId: string;
  requestId: string;
  prompt: string;
  questions: AgentQuestion[];
};
type PendingApproval = {
  responseId: string;
  requestId: string;
  prompt: string;
  target: {
    item_id: string;
    revision: number;
  };
};

type PendingAgentContext = {
  referenceUrls: string[];
  requiresReferences: boolean;
  clarification: PendingClarification | null;
  approval: PendingApproval | null;
};

type PendingAgentInput = {
  id: string;
  kind: "clarification" | "approval";
  status: string;
  prompt: string;
  questions?: AgentQuestion[];
  target?: PendingApproval["target"];
};

type AgentApiResponse = {
  id?: string;
  status?: string;
  output_text?: string;
  conversation_id?: string;
  reference_urls?: string[];
  pending_inputs?: PendingAgentInput[];
  plan?: {
    operation: "generate" | "edit";
    model: string;
    prompt: string;
  };
  model?: string;
  operation?: "generate" | "edit";
  artifacts?: AgentArtifact[];
  final_artifacts?: AgentArtifact[];
};

const STORAGE_KEY = "creo-studio-conversations";
const AUTH_SESSION_STORAGE_KEY = "creo-studio-auth-session";
const ACTIVE_CONVERSATION_STORAGE_PREFIX = "creo-studio-active-conversation:";

const PROMPT_SUGGESTIONS = [
  "A quiet glasshouse in a forest at blue hour, editorial architecture photography",
  "A sculptural ceramic vase with wildflowers, soft natural studio light",
  "A tiny red cabin beside a still alpine lake at sunrise",
];

type ProgressStatus =
  | "idle"
  | "processing"
  | "awaiting-input"
  | "completed"
  | "error";

type ProgressResponse = {
  status?: string;
  pending_inputs?: {
    kind?: string;
    status?: string;
  }[];
};

function isHttpReferenceUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function hasRestorableReferences(
  context: PendingAgentContext | null | undefined
) {
  if (!context) return true;
  return (
    Array.isArray(context.referenceUrls) &&
    (!context.requiresReferences || context.referenceUrls.length > 0) &&
    context.referenceUrls.every(
      (url) => typeof url === "string" && isHttpReferenceUrl(url)
    )
  );
}

function createPendingAgentContext(
  data: AgentApiResponse,
  fallbackReferenceUrls: string[] = []
): PendingAgentContext | null {
  const pendingInputs =
    data.pending_inputs?.filter((item) => item.status === "pending") || [];
  const clarificationInput = pendingInputs.find(
    (item) => item.kind === "clarification"
  );
  const approvalInput = pendingInputs.find(
    (item) => item.kind === "approval"
  );

  if (!clarificationInput && !approvalInput) return null;

  const referenceUrls =
    Array.isArray(data.reference_urls) && data.reference_urls.length > 0
      ? data.reference_urls
      : fallbackReferenceUrls;
  const clarification =
    clarificationInput && data.id
      ? {
          responseId: data.id,
          requestId: clarificationInput.id,
          prompt: clarificationInput.prompt,
          questions: clarificationInput.questions || [],
        }
      : null;
  const approval =
    approvalInput && data.id && approvalInput.target
      ? {
          responseId: data.id,
          requestId: approvalInput.id,
          prompt: approvalInput.prompt,
          target: approvalInput.target,
        }
      : null;

  if (
    (clarificationInput && !clarification) ||
    (approvalInput && !approval)
  ) {
    return null;
  }

  return {
    referenceUrls,
    requiresReferences: referenceUrls.length > 0,
    clarification,
    approval,
  };
}

function sendFormData(
  url: string,
  formData: FormData,
  onUploadProgress: () => void,
  onUploadComplete: () => void
) {
  return new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);

    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && event.loaded < event.total) {
        onUploadProgress();
      }
    });
    xhr.upload.addEventListener("load", onUploadComplete, { once: true });
    xhr.addEventListener(
      "load",
      () => {
        if (xhr.status === 0) {
          reject(new Error("The request could not reach CREO Studio."));
          return;
        }

        const headers = new Headers();
        const contentType = xhr.getResponseHeader("content-type");

        if (contentType) {
          headers.set("content-type", contentType);
        }

        resolve(
          new Response(xhr.responseText, {
            status: xhr.status,
            statusText: xhr.statusText,
            headers,
          })
        );
      },
      { once: true }
    );
    xhr.addEventListener(
      "error",
      () => reject(new Error("The request could not reach CREO Studio.")),
      { once: true }
    );
    xhr.addEventListener(
      "abort",
      () => reject(new Error("The request was cancelled.")),
      { once: true }
    );

    xhr.send(formData);
  });
}

export default function Home() {
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] =
    useState<string | null>(null);

  const [messages, setMessages] = useState<Message[]>([]);
  const [falConversationId, setFalConversationId] =
    useState<string | null>(null);
  const [pendingAgentContext, setPendingAgentContext] =
    useState<PendingAgentContext | null>(null);

  const [generationStage, setGenerationStage] = useState("");
  const [progressStatus, setProgressStatus] =
    useState<ProgressStatus>("idle");
  const [isLoading, setIsLoading] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);
  const [composerPrompt, setComposerPrompt] = useState("");
  const [pendingReferenceError, setPendingReferenceError] =
    useState<string | null>(null);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const pendingImageBatchRef = useRef<{
    messageId: string;
    urls: Set<string>;
  } | null>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);

  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const clarification = pendingAgentContext?.clarification || null;
  const approval = pendingAgentContext?.approval || null;
  const pendingReferenceUrls = pendingAgentContext?.referenceUrls || [];

  const [selectedOptions, setSelectedOptions] = useState<
    Record<string, string[]>
  >({});

  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});

  function updateProgressFromResponse(
    data: ProgressResponse,
    artifacts: AgentArtifact[],
    messageId: string
  ) {
    const pendingInput = data.pending_inputs?.find(
      (item) => item.status === "pending"
    );

    if (pendingInput) {
      pendingImageBatchRef.current = null;
      setProgressStatus("awaiting-input");
      setGenerationStage(
        pendingInput.kind === "approval"
          ? "Waiting for your approval"
          : "Waiting for your clarification"
      );
      return;
    }

    const imageUrls = artifacts.flatMap((artifact) =>
      artifact.media_type === "image"
        ? (artifact.files || [])
            .filter((file) => file.role === "output" && Boolean(file.url))
            .map((file) => file.url)
        : []
    );

    if (data.status === "completed" && imageUrls.length > 0) {
      pendingImageBatchRef.current = {
        messageId,
        urls: new Set(imageUrls),
      };
      setProgressStatus("processing");
      setGenerationStage("Displaying your result");
      return;
    }

    pendingImageBatchRef.current = null;
    if (data.status === "completed") {
      setProgressStatus("error");
      setGenerationStage("The request completed without a displayable image.");
      return;
    }

    setProgressStatus("idle");
    setGenerationStage("");
  }

  function handleArtifactImageLoad(messageId: string, url: string) {
    const batch = pendingImageBatchRef.current;
    if (!batch || batch.messageId !== messageId || !batch.urls.delete(url)) {
      return;
    }

    if (batch.urls.size === 0) {
      pendingImageBatchRef.current = null;
      setProgressStatus("completed");
      setGenerationStage("Completed");
    }
  }

  function handleArtifactImageError(messageId: string) {
    if (pendingImageBatchRef.current?.messageId !== messageId) return;

    pendingImageBatchRef.current = null;
    setProgressStatus("error");
    setGenerationStage(
      "The generated image could not be displayed. Check your connection and try again."
    );
  }

  // Restore conversations from browser storage.
  useEffect(() => {
    let cancelled = false;

    async function restoreWorkspace() {
      try {
        const sessionResponse = await fetch("/api/auth/session", {
          cache: "no-store",
        });
        if (sessionResponse.status === 401) {
          window.location.replace("/login?expired=1");
          return;
        }
        if (!sessionResponse.ok) {
          throw new Error("Could not verify your CREO session.");
        }

        const sessionData = (await sessionResponse.json()) as {
          sessionId?: string;
        };
        if (!sessionData.sessionId) {
          throw new Error("Could not verify your CREO session.");
        }

        const previousSessionId = localStorage.getItem(
          AUTH_SESSION_STORAGE_KEY
        );
        const isSameSession = previousSessionId === sessionData.sessionId;
        if (previousSessionId && !isSameSession) {
          localStorage.removeItem(
            `${ACTIVE_CONVERSATION_STORAGE_PREFIX}${previousSessionId}`
          );
        }
        localStorage.setItem(AUTH_SESSION_STORAGE_KEY, sessionData.sessionId);

        const saved = localStorage.getItem(STORAGE_KEY);
        const parsed: unknown = saved ? JSON.parse(saved) : [];
        const restored = Array.isArray(parsed)
          ? (parsed as Conversation[])
          : [];
        setConversations(restored);

        const activeConversationId = isSameSession
          ? localStorage.getItem(
              `${ACTIVE_CONVERSATION_STORAGE_PREFIX}${sessionData.sessionId}`
            )
          : null;
        const activeConversation = restored.find(
          (conversation) => conversation.id === activeConversationId
        );

        if (activeConversation) {
          const context = activeConversation.pendingAgentContext || null;
          const canRestorePendingContext = hasRestorableReferences(context);

          setActiveConversationId(activeConversation.id);
          setMessages(activeConversation.messages || []);
          setFalConversationId(activeConversation.falConversationId);
          setPendingAgentContext(
            canRestorePendingContext ? context : null
          );
          if (!canRestorePendingContext) {
            setPendingReferenceError(
              "The reference image for this pending edit could not be restored. Reattach it and start a new edit."
            );
          }
        } else {
          setActiveConversationId(null);
          setMessages([]);
          setFalConversationId(null);
          setPendingAgentContext(null);
          if (isSameSession && activeConversationId) {
            localStorage.removeItem(
              `${ACTIVE_CONVERSATION_STORAGE_PREFIX}${sessionData.sessionId}`
            );
          }
        }
        setWorkspaceError(null);
      } catch {
        setWorkspaceError(
          "CREO could not restore this workspace. Refresh the page to try again."
        );
      } finally {
        if (!cancelled) {
          setIsHydrated(true);
        }
      }
    }

    void restoreWorkspace();

    return () => {
      cancelled = true;
    };
  }, []);

  // Update the active conversation.
  useEffect(() => {
    if (!isHydrated || !activeConversationId) return;

    const frame = window.requestAnimationFrame(() => {
      setConversations((previous) => {
        const existing = previous.find(
          (conversation) => conversation.id === activeConversationId
        );
        const firstUserMessage = messages.find(
          (message) => message.role === "user"
        );
        const generatedTitle = firstUserMessage
          ? firstUserMessage.content.slice(0, 42) +
            (firstUserMessage.content.length > 42 ? "..." : "")
          : "New creation";
        const updated: Conversation = {
          id: activeConversationId,
          title: existing?.title || generatedTitle,
          messages,
          falConversationId,
          pendingAgentContext,
          updatedAt: Date.now(),
        };

        return existing
          ? previous.map((conversation) =>
              conversation.id === activeConversationId ? updated : conversation
            )
          : [updated, ...previous];
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [
    messages,
    falConversationId,
    activeConversationId,
    pendingAgentContext,
    isHydrated,
  ]);

  // Persist conversation changes.
  useEffect(() => {
    if (!isHydrated) return;

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
    } catch {
      console.error("Could not save CREO conversation history.");
    }
  }, [conversations, isHydrated]);

  useEffect(() => {
    if (!isHydrated || !activeConversationId) return;

    const frame = window.requestAnimationFrame(() => {
      const container = chatScrollRef.current;
      container?.scrollTo({
        top: container.scrollHeight,
        behavior: "smooth",
      });
    });

    return () => window.cancelAnimationFrame(frame);
  }, [
    activeConversationId,
    isHydrated,
    messages,
    progressStatus,
    clarification,
    approval,
  ]);

  function saveActiveConversationId(id: string | null) {
    try {
      const sessionId = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
      if (!sessionId) return;

      const key = `${ACTIVE_CONVERSATION_STORAGE_PREFIX}${sessionId}`;
      if (id) {
        localStorage.setItem(key, id);
      } else {
        localStorage.removeItem(key);
      }
    } catch {
      setWorkspaceError(
        "CREO could not save the selected conversation in this browser."
      );
    }
  }

  function handleNewCreation() {
    if (isLoading) return;
    saveActiveConversationId(null);
    setComposerPrompt("");
    setProgressStatus("idle");
    setGenerationStage("");
    pendingImageBatchRef.current = null;
    setPendingAgentContext(null);
    setPendingReferenceError(null);
    setActiveConversationId(null);
    setMessages([]);
    setFalConversationId(null);
    setSelectedOptions({});
    setTextAnswers({});
    setEditingId(null);
  }

  function handleOpenConversation(conversation: Conversation) {
    if (isLoading) return;
    saveActiveConversationId(conversation.id);
    setIsSidebarOpen(false);
    setComposerPrompt("");
    setProgressStatus("idle");
    setGenerationStage("");
    pendingImageBatchRef.current = null;
    setActiveConversationId(conversation.id);
    setMessages(conversation.messages);
    setFalConversationId(conversation.falConversationId);
    const context = conversation.pendingAgentContext || null;
    const canRestorePendingContext = hasRestorableReferences(context);
    setPendingAgentContext(canRestorePendingContext ? context : null);
    setPendingReferenceError(
      canRestorePendingContext
        ? null
        : "The reference image for this pending edit could not be restored. Reattach it and start a new edit."
    );
    setSelectedOptions({});
    setTextAnswers({});
    setEditingId(null);
  }

  function handleDeleteConversation(id: string) {
    if (isLoading) return;

    const conversation = conversations.find((item) => item.id === id);

    if (!conversation) return;

    const confirmed = window.confirm(
      `Delete "${conversation.title}"? This cannot be undone.`
    );

    if (!confirmed) return;

    const remaining = conversations.filter((item) => item.id !== id);

    setConversations(remaining);

    if (activeConversationId === id) {
      saveActiveConversationId(null);
      setComposerPrompt("");
      setActiveConversationId(null);
      setMessages([]);
      setFalConversationId(null);
      setPendingAgentContext(null);
      setPendingReferenceError(null);
      setSelectedOptions({});
      setTextAnswers({});
    }
  }

  function handleRenameConversation(id: string) {
    const title = editingTitle.trim();

    if (!title) return;

    setConversations((previous) =>
      previous.map((conversation) =>
        conversation.id === id
          ? { ...conversation, title, updatedAt: Date.now() }
          : conversation
      )
    );

    setEditingId(null);
    setEditingTitle("");
  }

  function handleOptionChange(
    questionId: string,
    optionId: string,
    multiple: boolean
  ) {
    setSelectedOptions((previous) => {
      const current = previous[questionId] || [];

      if (multiple) {
        return {
          ...previous,
          [questionId]: current.includes(optionId)
            ? current.filter((id) => id !== optionId)
            : [...current, optionId],
        };
      }

      return {
        ...previous,
        [questionId]: [optionId],
      };
    });
  }

  async function readAgentResponse(response: Response) {
    const data = (await response.json()) as AgentApiResponse & {
      error?: string;
    };
    if (response.status === 401) {
      window.location.replace("/login?expired=1");
    }
    if (!response.ok) {
      throw new Error(data.error || "The Agent request failed.");
    }
    return data;
  }

  async function generateFromPlan(data: AgentApiResponse) {
    if (!data.plan) return data;

    const { operation, model, prompt: plannedPrompt } = data.plan;
    const referenceUrls = data.reference_urls || [];
    if (
      !plannedPrompt.trim() ||
      (operation !== "generate" && operation !== "edit") ||
      !model
    ) {
      throw new Error("The Agent returned an invalid image plan.");
    }
    if (operation === "edit" && referenceUrls.length === 0) {
      throw new Error(
        "The reference image for this pending edit is unavailable. Reattach it and start a new edit."
      );
    }

    setGenerationStage(
      operation === "edit"
        ? "Editing your reference image"
        : "Generating your image"
    );

    const formData = new FormData();
    formData.append("prompt", plannedPrompt);
    formData.append("operation", operation);
    formData.append("model", model);
    referenceUrls.forEach((url) => formData.append("reference_urls", url));

    const generationResponse = await fetch("/api/generate", {
      method: "POST",
      body: formData,
    });
    const generationData = await readAgentResponse(generationResponse);
    if (!generationResponse.ok) {
      throw new Error(generationData.error || "Image generation failed.");
    }

    return {
      ...data,
      ...generationData,
      id: data.id,
      conversation_id: data.conversation_id,
      reference_urls: referenceUrls,
      pending_inputs: [],
    };
  }

  function showAgentResult(
    data: AgentApiResponse,
    fallbackReferenceUrls: string[],
    prompt?: string
  ) {
    if (data.conversation_id) {
      setFalConversationId(data.conversation_id);
    }

    const context = createPendingAgentContext(data, fallbackReferenceUrls);
    if (!hasRestorableReferences(context)) {
      setPendingAgentContext(null);
      setPendingReferenceError(
        "The reference image for this pending edit could not be restored. Reattach it and start a new edit."
      );
    } else {
      setPendingAgentContext(context);
      setPendingReferenceError(null);
    }

    if (!context?.clarification) {
      setSelectedOptions({});
      setTextAnswers({});
    }

    const artifacts =
      data.final_artifacts?.length
        ? data.final_artifacts
        : data.artifacts || [];
    const messageId = crypto.randomUUID();
    setMessages((previous) => [
      ...previous,
      {
        id: messageId,
        role: "assistant",
        content:
          data.output_text ||
          context?.clarification?.prompt ||
          context?.approval?.prompt ||
          "Your request has been processed.",
        ...(prompt ? { prompt } : {}),
        ...(data.model ? { model: data.model } : {}),
        ...(data.operation ? { operation: data.operation } : {}),
        artifacts,
      },
    ]);
    updateProgressFromResponse(data, artifacts, messageId);
  }

  function addErrorMessage(error: unknown, fallback: string) {
    const errorMessage = error instanceof Error ? error.message : fallback;
    pendingImageBatchRef.current = null;
    setMessages((previous) => [
      ...previous,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content: errorMessage,
      },
    ]);
    setProgressStatus("error");
    setGenerationStage(errorMessage);
  }

  async function handleCreate(
    userPrompt: string,
    references: CreativeReference[] = []
  ) {
    if (!userPrompt.trim() || isLoading) return;

    setComposerPrompt("");
    const conversationId = activeConversationId || crypto.randomUUID();
    saveActiveConversationId(conversationId);
    setActiveConversationId(conversationId);
    setMessages((previous) => [
      ...previous,
      {
        id: crypto.randomUUID(),
        role: "user",
        content: userPrompt,
      },
    ]);
    setIsLoading(true);
    setProgressStatus("processing");
    setGenerationStage("Preparing your request");
    setPendingAgentContext(null);
    setPendingReferenceError(null);
    pendingImageBatchRef.current = null;

    try {
      const formData = new FormData();
      formData.append("prompt", userPrompt);
      if (falConversationId) {
        formData.append("conversation_id", falConversationId);
      }
      references.forEach((reference) => {
        if (reference.type === "image" && reference.file) {
          formData.append("references", reference.file);
        } else if (reference.type === "url") {
          formData.append("reference_urls", reference.value);
        }
      });

      setGenerationStage(
        references.length > 0
          ? "Uploading reference images"
          : "Analysing your prompt"
      );
      const response = await sendFormData(
        "/api/agent",
        formData,
        () => {
          if (references.length > 0) {
            setGenerationStage("Uploading reference images");
          }
        },
        () => setGenerationStage("Analysing your prompt")
      );

      const agentData = await readAgentResponse(response);
      if (agentData.plan) {
        setGenerationStage("Preparing your image");
      }
      const result = await generateFromPlan(agentData);
      showAgentResult(result, agentData.reference_urls || [], userPrompt);
    } catch (error) {
      addErrorMessage(error, "Something went wrong. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }

  function getContextReferenceError(
    kind: "clarification" | "approval",
    responseId: string,
    requestId: string
  ) {
    const matchingInput =
      kind === "clarification"
        ? pendingAgentContext?.clarification
        : pendingAgentContext?.approval;
    const validContext =
      matchingInput?.responseId === responseId &&
      matchingInput.requestId === requestId;
    const validReferences = hasRestorableReferences(pendingAgentContext);

    if (!validContext) {
      return "This pending Agent request is no longer available. Start a new creation.";
    }
    if (!validReferences) {
      return "The reference image for this pending edit is unavailable. Reattach it and start a new edit.";
    }
    return null;
  }

  async function handleApprovalDecision(decision: "approve" | "reject") {
    if (!approval || isLoading) return;
    const contextError = getContextReferenceError(
      "approval",
      approval.responseId,
      approval.requestId
    );
    if (contextError) {
      setPendingReferenceError(contextError);
      setProgressStatus("error");
      setGenerationStage(contextError);
      return;
    }

    setIsLoading(true);
    setProgressStatus("processing");
    setGenerationStage(
      decision === "approve"
        ? "Submitting your approval"
        : "Submitting your rejection"
    );

    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer",
          response_id: approval.responseId,
          input_request_id: approval.requestId,
          answer: { kind: "approval", decision },
          reference_urls: pendingReferenceUrls,
        }),
      });
      const agentData = await readAgentResponse(response);
      const result = await generateFromPlan(agentData);
      showAgentResult(result, pendingReferenceUrls);
    } catch (error) {
      addErrorMessage(error, "Could not submit your decision.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleClarificationSubmit() {
    if (!clarification || isLoading) return;
    const contextError = getContextReferenceError(
      "clarification",
      clarification.responseId,
      clarification.requestId
    );
    if (contextError) {
      setPendingReferenceError(contextError);
      setProgressStatus("error");
      setGenerationStage(contextError);
      return;
    }

    const answers = clarification.questions.map((question) => ({
      question_id: question.id,
      selected_option_ids: selectedOptions[question.id] || [],
      ...(textAnswers[question.id]?.trim()
        ? { text: textAnswers[question.id].trim() }
        : {}),
    }));
    const hasMissingAnswer = answers.some(
      (answer, index) =>
        answer.selected_option_ids.length === 0 &&
        !answer.text &&
        clarification.questions[index].allow_text
    );
    if (hasMissingAnswer) return;

    setIsLoading(true);
    setProgressStatus("processing");
    setGenerationStage("Submitting your clarification");

    try {
      const response = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer",
          response_id: clarification.responseId,
          input_request_id: clarification.requestId,
          answer: { kind: "answers", answers },
          reference_urls: pendingReferenceUrls,
        }),
      });
      const agentData = await readAgentResponse(response);
      const result = await generateFromPlan(agentData);
      showAgentResult(result, pendingReferenceUrls);
    } catch (error) {
      addErrorMessage(error, "Could not submit your answers.");
    } finally {
      setIsLoading(false);
    }
  }

  const sortedConversations = [...conversations].sort(
    (a, b) => b.updatedAt - a.updatedAt
  );

  const filteredConversations = sortedConversations.filter(
    (conversation) =>
      conversation.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      conversation.messages.some((message) =>
        message.content.toLowerCase().includes(searchQuery.toLowerCase())
      )
  );

  return (
    <main className="flex h-dvh w-full overflow-hidden bg-[#0b0b10] text-zinc-100">
      {isSidebarOpen && (
        <button
          aria-label="Close conversation sidebar"
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={() => setIsSidebarOpen(false)}
          type="button"
        />
      )}

      <aside
        id="creo-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-[min(20rem,88vw)] flex-col border-r border-white/[0.08] bg-[#101016] p-4 transition-transform duration-200 lg:relative lg:z-0 lg:h-full lg:w-72 lg:translate-x-0 ${
          isSidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="mb-7 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500 text-sm font-bold text-white shadow-sm shadow-violet-950/30">
              C
            </div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">
                CREO<span className="text-violet-400">.</span>
              </h1>
              <p className="text-[11px] text-zinc-500">Creative studio</p>
            </div>
          </div>
          <button
            aria-label="Close sidebar"
            className="rounded-lg p-2 text-zinc-400 transition hover:bg-white/[0.06] hover:text-white lg:hidden"
            onClick={() => setIsSidebarOpen(false)}
            type="button"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5">
              <path
                d="m5 5 10 10M15 5 5 15"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>

        <button
          onClick={() => {
            handleNewCreation();
            setIsSidebarOpen(false);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-violet-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400"
          type="button"
        >
          <span aria-hidden="true" className="text-lg leading-none">+</span>
          New conversation
        </button>

        <div className="mt-6 border-t border-white/[0.07] pt-5">
          <p className="mb-3 px-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
            Workspace
          </p>
          <div className="flex items-center gap-3 rounded-xl border border-violet-400/15 bg-violet-400/[0.06] px-3 py-3 text-sm text-zinc-200">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-violet-500/15 text-violet-300">
              ✦
            </span>
            <span>Creative assistant</span>
          </div>
        </div>

        <div className="mt-6 flex min-h-0 flex-1 flex-col border-t border-white/[0.07] pt-5">
          <div className="mb-3 flex items-center justify-between px-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-500">
              Recent conversations
            </p>
            <span className="text-[10px] tabular-nums text-zinc-600">
              {conversations.length}
            </span>
          </div>

          <label className="relative mb-3 block">
            <span className="sr-only">Search conversations</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
            >
              <circle
                cx="8.5"
                cy="8.5"
                r="5.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
              />
              <path
                d="m13 13 4 4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
            </svg>
            <input
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search conversations"
              className="w-full rounded-xl border border-white/[0.08] bg-black/20 py-2.5 pl-9 pr-3 text-xs text-white outline-none transition placeholder:text-zinc-600 focus:border-violet-400/60"
            />
          </label>

          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1">
            {filteredConversations.length === 0 ? (
              <p className="px-3 py-4 text-xs leading-5 text-zinc-600">
                {searchQuery
                  ? "No matching conversations."
                  : "Your creations will appear here."}
              </p>
            ) : (
              filteredConversations.map((conversation) => (
                <div
                  key={conversation.id}
                  className={`group flex min-w-0 items-center rounded-xl border transition ${
                    activeConversationId === conversation.id
                      ? "border-violet-400/20 bg-violet-500/[0.10]"
                      : "border-transparent hover:bg-white/[0.045]"
                  }`}
                >
                  {editingId === conversation.id ? (
                    <div className="w-full p-2">
                      <input
                        autoFocus
                        value={editingTitle}
                        onChange={(event) =>
                          setEditingTitle(event.target.value)
                        }
                        onKeyDown={(event) => {
                          if (event.key === "Enter") {
                            handleRenameConversation(conversation.id);
                          }
                          if (event.key === "Escape") setEditingId(null);
                        }}
                        className="w-full rounded-lg border border-violet-400/40 bg-black/30 px-2.5 py-2 text-xs outline-none"
                      />
                      <div className="mt-2 flex gap-3">
                        <button
                          onClick={() =>
                            handleRenameConversation(conversation.id)
                          }
                          className="text-xs text-violet-300 hover:text-violet-200"
                          type="button"
                        >
                          Save
                        </button>
                        <button
                          onClick={() => setEditingId(null)}
                          className="text-xs text-zinc-500 hover:text-zinc-200"
                          type="button"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <button
                        onClick={() => handleOpenConversation(conversation)}
                        disabled={isLoading}
                        title={conversation.title}
                        className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-3 text-left text-xs text-zinc-300 disabled:opacity-50"
                        type="button"
                      >
                        <span
                          aria-hidden="true"
                          className={`shrink-0 text-[11px] ${
                            activeConversationId === conversation.id
                              ? "text-violet-300"
                              : "text-zinc-600"
                          }`}
                        >
                          ◷
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {conversation.title}
                        </span>
                      </button>
                      <div className="flex shrink-0 items-center pr-1">
                        <button
                          onClick={() => {
                            setEditingId(conversation.id);
                            setEditingTitle(conversation.title);
                          }}
                          title="Rename conversation"
                          aria-label={`Rename ${conversation.title}`}
                          className="rounded-md p-1.5 text-zinc-600 opacity-100 transition hover:bg-white/[0.08] hover:text-zinc-200 lg:opacity-0 lg:group-hover:opacity-100"
                          type="button"
                        >
                          ✎
                        </button>
                        <button
                          onClick={() =>
                            handleDeleteConversation(conversation.id)
                          }
                          title="Delete conversation"
                          aria-label={`Delete ${conversation.title}`}
                          className="rounded-md p-1.5 text-zinc-600 opacity-100 transition hover:bg-red-500/10 hover:text-red-300 lg:opacity-0 lg:group-hover:opacity-100"
                          type="button"
                        >
                          ×
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="mt-4 border-t border-white/[0.07] pt-4">
          <p className="px-2 text-[11px] text-zinc-600">
            CREO Studio <span className="px-1 text-zinc-700">/</span> Version 1
          </p>
        </div>
      </aside>

      <section className="flex h-full min-w-0 flex-1 flex-col">
        <header className="z-10 flex h-[68px] shrink-0 items-center justify-between border-b border-white/[0.08] bg-[#0b0b10]/95 px-3 backdrop-blur-md sm:px-5 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              aria-controls="creo-sidebar"
              aria-expanded={isSidebarOpen}
              aria-label="Open conversation sidebar"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] text-zinc-300 transition hover:bg-white/[0.06] lg:hidden"
              onClick={() => setIsSidebarOpen(true)}
              type="button"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" className="h-5 w-5">
                <path
                  d="M3 5h14M3 10h14M3 15h14"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
            </button>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-semibold tracking-tight text-zinc-100">
                {activeConversationId
                  ? conversations.find(
                      (conversation) => conversation.id === activeConversationId
                    )?.title || "Creative workspace"
                  : "New conversation"}
              </h2>
              <p className="mt-0.5 hidden text-[11px] text-zinc-500 sm:block">
                Turn a creative brief into a considered image
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={handleNewCreation}
              className="hidden items-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-violet-400/30 hover:bg-violet-500/[0.07] hover:text-white sm:flex"
              type="button"
            >
              <span aria-hidden="true" className="text-base leading-none">+</span>
              New
            </button>
            <form action="/api/auth/logout" method="post">
              <button
                className="rounded-lg px-3 py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
                type="submit"
              >
                Log out
              </button>
            </form>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col">
          <div
            ref={chatScrollRef}
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            <div className="mx-auto flex min-h-full w-full max-w-4xl flex-col px-4 py-6 sm:px-6 lg:px-8">
              {workspaceError && (
                <div
                  role="alert"
                  className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-400/20 bg-red-400/[0.06] px-4 py-3 text-sm text-red-200"
                >
                  <span>{workspaceError}</span>
                  <button
                    className="rounded-lg border border-red-300/20 px-3 py-1.5 text-xs transition hover:bg-red-300/10"
                    onClick={() => window.location.reload()}
                    type="button"
                  >
                    Refresh
                  </button>
                </div>
              )}

              {!isHydrated && (
                <div className="flex flex-1 items-center justify-center py-16 text-sm text-zinc-500">
                  Restoring your workspace…
                </div>
              )}

              {isHydrated && !workspaceError && messages.length === 0 && (
                <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
                  <div className="mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/15 bg-violet-400/[0.08] text-xl text-violet-300">
                    ✦
                  </div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-violet-300/80">
                    Your creative workspace
                  </p>
                  <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                    What would you like to create?
                  </h2>
                  <p className="mt-3 max-w-lg text-sm leading-6 text-zinc-400">
                    Start with a visual idea, or attach a reference image to
                    guide an edit. CREO will help shape your brief before it
                    creates.
                  </p>
                  <div className="mt-8 w-full max-w-2xl">
                    <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-600">
                      Try a starting point
                    </p>
                    <div className="flex flex-wrap justify-center gap-2">
                      {PROMPT_SUGGESTIONS.map((suggestion) => (
                        <button
                          key={suggestion}
                          onClick={() => setComposerPrompt(suggestion)}
                          className="max-w-full rounded-xl border border-white/[0.08] bg-white/[0.025] px-3.5 py-2.5 text-left text-xs leading-5 text-zinc-400 transition hover:border-violet-400/30 hover:bg-violet-400/[0.06] hover:text-zinc-200"
                          type="button"
                        >
                          {suggestion}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {isHydrated && !workspaceError && messages.length > 0 && (
                <div className="space-y-7 pb-5">
                  {messages.map((message) => (
                    <div
                      key={message.id}
                      className={`flex gap-3 ${
                        message.role === "user"
                          ? "justify-end"
                          : "justify-start"
                      }`}
                    >
                      {message.role === "assistant" && (
                        <div className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-violet-400/15 bg-violet-400/[0.08] text-xs text-violet-300">
                          C
                        </div>
                      )}
                      <div
                        className={`min-w-0 max-w-[94%] break-words sm:max-w-[82%] ${
                          message.role === "user"
                            ? "rounded-2xl rounded-br-md border border-violet-300/10 bg-violet-600 px-4 py-3.5 text-white shadow-sm shadow-black/10"
                            : "w-full rounded-2xl rounded-tl-md border border-white/[0.07] bg-[#111118] px-4 py-4 text-zinc-200 transition-colors hover:border-white/[0.11] sm:px-5"
                        }`}
                      >
                        {message.role === "assistant" && (
                          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                            CREO
                          </p>
                        )}
                        <p className="whitespace-pre-wrap break-words text-sm leading-6">
                          {message.content}
                        </p>

                        {message.role === "assistant" && (
                          <ArtifactPreview
                            artifacts={message.artifacts || []}
                            prompt={message.prompt}
                            model={message.model}
                            operation={message.operation}
                            onImageLoad={(url) =>
                              handleArtifactImageLoad(message.id, url)
                            }
                            onImageError={() =>
                              handleArtifactImageError(message.id)
                            }
                          />
                        )}
                      </div>
                    </div>
                  ))}

                  {progressStatus !== "idle" && (
                    <div
                      aria-atomic="true"
                      aria-live="polite"
                      className={`rounded-xl border px-4 py-3.5 ${
                        progressStatus === "error"
                          ? "border-red-400/20 bg-red-400/[0.05]"
                          : progressStatus === "completed"
                            ? "border-emerald-400/20 bg-emerald-400/[0.05]"
                            : progressStatus === "awaiting-input"
                              ? "border-amber-400/20 bg-amber-400/[0.05]"
                              : "border-violet-400/20 bg-violet-400/[0.04]"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <div
                          className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                            progressStatus === "error"
                              ? "bg-red-400"
                              : progressStatus === "completed"
                                ? "bg-emerald-400"
                                : progressStatus === "awaiting-input"
                                  ? "bg-amber-400"
                                  : "animate-pulse bg-violet-400"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-medium text-zinc-200">
                            {progressStatus === "processing"
                              ? "CREO is working"
                              : progressStatus === "awaiting-input"
                                ? "Your input is needed"
                                : progressStatus === "completed"
                                  ? "Image ready"
                                  : "Request stopped"}
                          </p>
                          <p className="mt-1 text-xs text-zinc-500">
                            {generationStage}
                          </p>
                        </div>
                        <span className="text-[10px] text-zinc-500">
                          {progressStatus === "processing"
                            ? "In progress"
                            : progressStatus === "awaiting-input"
                              ? "Action needed"
                              : progressStatus === "completed"
                                ? "100%"
                                : "Stopped"}
                        </span>
                      </div>
                      {(progressStatus === "processing" ||
                        progressStatus === "completed") && (
                        <div
                          aria-label="CREO request progress"
                          aria-valuemax={100}
                          aria-valuemin={0}
                          aria-valuenow={
                            progressStatus === "completed" ? 100 : undefined
                          }
                          aria-valuetext={generationStage}
                          className="creo-progress-track mt-3 h-1 rounded-full bg-white/[0.08]"
                          role="progressbar"
                        >
                          <div
                            className={
                              progressStatus === "completed"
                                ? "absolute inset-y-0 left-0 w-full rounded-full bg-emerald-400"
                                : "creo-progress-indeterminate rounded-full bg-violet-400"
                            }
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {clarification && (
                <section className="mb-5 rounded-2xl border border-violet-400/20 bg-[#111118] p-4 sm:p-5">
                  <div className="mb-4 flex items-start gap-3">
                    <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-violet-400/10 text-violet-300">
                      ✦
                    </span>
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-100">
                        Let&apos;s refine your idea
                      </h3>
                      <p className="mt-1 text-sm leading-6 text-zinc-400">
                        {clarification.prompt}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-5">
                    {clarification.questions.map((question) => (
                      <div key={question.id}>
                        <p className="mb-2.5 text-sm font-medium text-zinc-200">
                          {question.text}
                        </p>
                        <div className="grid gap-2 sm:grid-cols-2">
                          {question.options.map((option) => {
                            const selected =
                              selectedOptions[question.id] || [];
                            const isSelected = selected.includes(option.id);
                            return (
                              <button
                                key={option.id}
                                onClick={() =>
                                  handleOptionChange(
                                    question.id,
                                    option.id,
                                    question.multiple
                                  )
                                }
                                disabled={isLoading}
                                className={`rounded-xl border px-3.5 py-3 text-left transition ${
                                  isSelected
                                    ? "border-violet-400/50 bg-violet-400/[0.08]"
                                    : "border-white/[0.08] bg-black/10 hover:border-white/[0.16]"
                                }`}
                                type="button"
                              >
                                <span className="text-xs font-medium text-zinc-200">
                                  {option.label}
                                </span>
                                {option.description && (
                                  <span className="mt-1 block text-[11px] leading-4 text-zinc-500">
                                    {option.description}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                        {question.allow_text && (
                          <textarea
                            value={textAnswers[question.id] || ""}
                            onChange={(event) =>
                              setTextAnswers((previous) => ({
                                ...previous,
                                [question.id]: event.target.value,
                              }))
                            }
                            placeholder="Or add a short note"
                            rows={2}
                            className="mt-2.5 w-full resize-y rounded-xl border border-white/[0.08] bg-black/20 p-3 text-sm outline-none transition placeholder:text-zinc-600 focus:border-violet-400/50"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                  <button
                    onClick={handleClarificationSubmit}
                    disabled={isLoading}
                    className="mt-4 rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                    type="button"
                  >
                    {isLoading ? "Submitting…" : "Continue"}
                  </button>
                </section>
              )}

              {approval && (
                <section className="mb-5 rounded-2xl border border-amber-400/20 bg-[#111118] p-4 sm:p-5">
                  <h3 className="text-sm font-semibold text-zinc-100">
                    Approval required
                  </h3>
                  <p className="mt-1.5 text-sm leading-6 text-zinc-400">
                    {approval.prompt}
                  </p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button
                      onClick={() => handleApprovalDecision("approve")}
                      disabled={isLoading}
                      className="rounded-xl bg-violet-600 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-500 disabled:opacity-50"
                      type="button"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => handleApprovalDecision("reject")}
                      disabled={isLoading}
                      className="rounded-xl border border-white/[0.1] px-4 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.05] disabled:opacity-50"
                      type="button"
                    >
                      Reject
                    </button>
                  </div>
                </section>
              )}

              {pendingReferenceError && (
                <p
                  role="alert"
                  className="mb-5 rounded-xl border border-amber-400/20 bg-amber-400/[0.05] px-4 py-3 text-sm text-amber-200"
                >
                  {pendingReferenceError}
                </p>
              )}
            </div>
          </div>

          <div className="shrink-0 border-t border-white/[0.08] bg-[#0b0b10]/95 px-3 py-3 backdrop-blur-md sm:px-5 sm:py-4">
            <div className="mx-auto w-full max-w-4xl">
              <CreativeComposer
                key={activeConversationId || "new-conversation"}
                disabled={
                  !isHydrated ||
                  !!workspaceError ||
                  isLoading ||
                  !!clarification ||
                  !!approval
                }
                prompt={composerPrompt}
                onPromptChange={setComposerPrompt}
                onSubmit={handleCreate}
              />
              <p className="mt-2 hidden text-center text-[10px] text-zinc-600 sm:block">
                CREO can make mistakes. Review your brief before creating.
              </p>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
