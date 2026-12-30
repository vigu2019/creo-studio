
"use client";

import { useEffect, useState } from "react";
import ArtifactPreview from "@/components/ArtifactPreview";
import CreativeComposer, {
  type CreativeReference,
} from "@/components/CreativeComposer";

type ArtifactFile = {
  role: string;
  url: string;
  mime_type: string;
  url_expires_at?: string | null;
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
  artifacts?: AgentArtifact[];
};

type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  falConversationId: string | null;
  updatedAt: number;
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

const STORAGE_KEY = "creo-studio-conversations";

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
  const DEMO_MODE = false;
  const [pendingReferenceUrls, setPendingReferenceUrls] = useState<string[]>([]);


  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversationId, setActiveConversationId] =
    useState<string | null>(null);

  const [messages, setMessages] = useState<Message[]>([]);
  const [falConversationId, setFalConversationId] =
    useState<string | null>(null);

  const [prompt, setPrompt] = useState("");
  const [generationStage, setGenerationStage] = useState("");
  const [progressStatus, setProgressStatus] =
    useState<ProgressStatus>("idle");
  const [isLoading, setIsLoading] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState("");

  const [clarification, setClarification] =
    useState<PendingClarification | null>(null);
  const [approval, setApproval] =
  useState<PendingApproval | null>(null);

  const [selectedOptions, setSelectedOptions] = useState<
    Record<string, string[]>
  >({});

  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});

  function updateProgressFromResponse(
    data: ProgressResponse,
    artifacts: AgentArtifact[]
  ) {
    const pendingInput = data.pending_inputs?.find(
      (item) => item.status === "pending"
    );

    if (pendingInput) {
      setProgressStatus("awaiting-input");
      setGenerationStage(
        pendingInput.kind === "approval"
          ? "Waiting for your approval"
          : "Waiting for your clarification"
      );
      return;
    }

    const hasDisplayedImage = artifacts.some(
      (artifact) =>
        artifact.media_type === "image" &&
        artifact.files?.some(
          (file) => file.role === "output" && Boolean(file.url)
        )
    );

    if (data.status === "completed" && hasDisplayedImage) {
      setProgressStatus("completed");
      setGenerationStage("Completed");
      return;
    }

    setProgressStatus("idle");
    setGenerationStage("");
  }

  // Restore conversations from browser storage.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);

      if (saved) {
        const parsed: Conversation[] = JSON.parse(saved);

        if (Array.isArray(parsed)) {
          setConversations(parsed);

          if (parsed.length > 0) {
            const latest = [...parsed].sort(
              (a, b) => b.updatedAt - a.updatedAt
            )[0];

            setActiveConversationId(latest.id);
            setMessages(latest.messages);
            setFalConversationId(latest.falConversationId);
          }
        }
      }
    } catch (error) {
      console.error("Could not load conversations:", error);
    } finally {
      setIsHydrated(true);
    }
  }, []);

  // Update the active conversation.
  useEffect(() => {
    if (!isHydrated || !activeConversationId) return;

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
        updatedAt: Date.now(),
      };

      if (existing) {
        return previous.map((conversation) =>
          conversation.id === activeConversationId
            ? updated
            : conversation
        );
      }

      return [updated, ...previous];
    });
  }, [messages, falConversationId, activeConversationId, isHydrated]);

  // Persist conversation changes.
  useEffect(() => {
    if (!isHydrated) return;

    localStorage.setItem(STORAGE_KEY, JSON.stringify(conversations));
  }, [conversations, isHydrated]);

  function handleNewCreation() {
    setApproval(null);
    if (isLoading) return;
    setProgressStatus("idle");
    setGenerationStage("");
    setPendingReferenceUrls([]);
    setActiveConversationId(null);
    setMessages([]);
    setFalConversationId(null);
    setPrompt("");
    setClarification(null);
    setSelectedOptions({});
    setTextAnswers({});
    setEditingId(null);
  }

  function handleOpenConversation(conversation: Conversation) {
    if (isLoading) return;
    setProgressStatus("idle");
    setGenerationStage("");
    setPendingReferenceUrls([]);
    setActiveConversationId(conversation.id);
    setMessages(conversation.messages);
    setFalConversationId(conversation.falConversationId);
    setPrompt("");
    setClarification(null);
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
      setActiveConversationId(null);
      setMessages([]);
      setFalConversationId(null);
      setClarification(null);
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

  async function handleCreate(
  userPrompt: string,
  references: CreativeReference[] = []
) {
  if (!userPrompt.trim() || isLoading) return;

  const conversationId =
    activeConversationId || crypto.randomUUID();

  const userMessage: Message = {
    id: crypto.randomUUID(),
    role: "user",
    content: userPrompt,
  };

  setActiveConversationId(conversationId);
  setMessages((previous) => [...previous, userMessage]);
  setIsLoading(true);
  setProgressStatus("processing");
  setGenerationStage("Preparing your request");
  setClarification(null);

  try {
    let response: Response;

    if (DEMO_MODE) {
      const formData = new FormData();

      formData.append("prompt", userPrompt);

      references.forEach((reference) => {
        if (reference.type === "image" && reference.file) {
          formData.append("references", reference.file);
        } else if (reference.type === "url") {
          formData.append("references", reference.value);
        }
      });

      response = await fetch("/api/demo", {
        method: "POST",
        body: formData,
      });
    } else {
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
      : "Analyzing your prompt"
  );
  response = await sendFormData(
    "/api/agent",
    formData,
    () => {
      if (references.length > 0) {
        setGenerationStage("Uploading reference images");
      }
    },
    () => {
      setGenerationStage(
        references.length > 0
          ? "Analyzing your prompt and preparing your image edit"
          : "Analyzing your prompt"
      );
    }
  );
}

    setGenerationStage("Finalizing your result");
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Agent request failed.");
    }
      if (Array.isArray(data.reference_urls)) {
    setPendingReferenceUrls(data.reference_urls);
    }

    if (data.conversation_id) {
      setFalConversationId(data.conversation_id);
    }

    const pendingInput = data.pending_inputs?.find(
      (item: { kind?: string; status?: string }) =>
        item.kind === "clarification" &&
        item.status === "pending"
    );
    const pendingApproval = data.pending_inputs?.find(
  (item: { kind?: string; status?: string }) =>
    item.kind === "approval" &&
    item.status === "pending"
);

if (pendingApproval) {
  setApproval({
    responseId: data.id,
    requestId: pendingApproval.id,
    prompt: pendingApproval.prompt,
    target: pendingApproval.target,
  });
}

    if (pendingInput) {
      setClarification({
        responseId: data.id,
        requestId: pendingInput.id,
        prompt: pendingInput.prompt,
        questions: pendingInput.questions || [],
      });
    }

    const artifacts =
      data.final_artifacts?.length > 0
        ? data.final_artifacts
        : data.artifacts || [];

    setMessages((previous) => [
      ...previous,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content:
            data.output_text ||
            pendingInput?.prompt ||
            "Your request has been processed.",
        prompt: userPrompt,
        artifacts,
      },
    ]);
    updateProgressFromResponse(data, artifacts);
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Something went wrong. Please try again.";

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
  } finally {
    setIsLoading(false);
  }
}
  async function handleApprovalDecision(
  decision: "approve" | "reject"
) {
  if (!approval || isLoading) return;

  setIsLoading(true);
  setGenerationStage(
    decision === "approve"
      ? "Submitting your approval..."
      : "Submitting your rejection..."
  );
  setProgressStatus("processing");

  try {
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
     body: JSON.stringify({
       action: "answer",
      response_id: approval.responseId,
      input_request_id: approval.requestId,
      answer: {
        kind: "approval",
        decision,
      },
      reference_urls: pendingReferenceUrls,
      }),
    });

    setGenerationStage("Finalizing your result");
    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not submit your decision.");
    }

    if (data.conversation_id) {
      setFalConversationId(data.conversation_id);
    }

    const nextApproval = data.pending_inputs?.find(
      (item: { kind?: string; status?: string }) =>
        item.kind === "approval" && item.status === "pending"
    );

    const nextClarification = data.pending_inputs?.find(
      (item: { kind?: string; status?: string }) =>
        item.kind === "clarification" && item.status === "pending"
    );

    setApproval(
      nextApproval
        ? {
            responseId: data.id,
            requestId: nextApproval.id,
            prompt: nextApproval.prompt,
            target: nextApproval.target,
          }
        : null
    );

    setClarification(
      nextClarification
        ? {
            responseId: data.id,
            requestId: nextClarification.id,
            prompt: nextClarification.prompt,
            questions: nextClarification.questions || [],
          }
        : null
    );

    const artifacts =
      data.final_artifacts?.length > 0
        ? data.final_artifacts
        : data.artifacts || [];

    setMessages((previous) => [
      ...previous,
      {
        id: crypto.randomUUID(),
        role: "assistant",
        content:
          data.output_text ||
          "Your decision has been submitted.",
        artifacts,
      },
    ]);
    updateProgressFromResponse(data, artifacts);
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : "Could not submit your decision.";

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
  } finally {
    setIsLoading(false);
  }
}
  async function handleClarificationSubmit() {
    if (!clarification || isLoading) return;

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
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          action: "answer",
          response_id: clarification.responseId,
          input_request_id: clarification.requestId,
          answer: {
            kind: "answers",
            answers,
          },
          reference_urls: pendingReferenceUrls,
        }),
      });

      setGenerationStage("Finalizing your result");
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Could not submit your answers.");
      }

      const pendingInput = data.pending_inputs?.find(
        (item: { kind?: string; status?: string }) =>
          item.kind === "clarification" &&
          item.status === "pending"
      );
      const pendingApproval = data.pending_inputs?.find(
        (item: { kind?: string; status?: string }) =>
          item.kind === "approval" &&
          item.status === "pending"
      );

      const artifacts =
        data.final_artifacts?.length > 0
          ? data.final_artifacts
          : data.artifacts || [];

      setMessages((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          content:
            data.output_text ||
            pendingInput?.prompt ||
            "Your answers have been submitted.",
          artifacts,
        },
      ]);

      if (pendingApproval) {
        setApproval({
          responseId: data.id,
          requestId: pendingApproval.id,
          prompt: pendingApproval.prompt,
          target: pendingApproval.target,
        });
      } else {
        setApproval(null);
      }

      if (pendingInput) {
        setClarification({
          responseId: data.id,
          requestId: pendingInput.id,
          prompt: pendingInput.prompt,
          questions: pendingInput.questions || [],
        });
      } else {
        setClarification(null);
        setSelectedOptions({});
        setTextAnswers({});
      }
      updateProgressFromResponse(data, artifacts);
    } catch (error) {
      const errorMessage =
        error instanceof Error
          ? error.message
          : "Could not submit your answers.";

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
    <main className="flex min-h-screen bg-zinc-950 text-white">
      <aside className="hidden w-72 shrink-0 border-r border-zinc-800 bg-zinc-950 p-5 md:flex md:flex-col">
        <div className="mb-10">
          <h1 className="text-2xl font-bold tracking-tight">
            CREO<span className="text-violet-500">.</span>
          </h1>
          <p className="mt-1 text-xs text-zinc-500">
            Your AI creative workspace
          </p>
        </div>

        <button
          onClick={handleNewCreation}
          className="rounded-xl bg-violet-600 px-4 py-3 text-sm font-medium transition hover:bg-violet-500"
        >
          + New creation
        </button>

        <div className="mt-8">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Workspace
          </p>

          <div className="rounded-lg bg-zinc-900 px-3 py-3 text-sm text-zinc-300">
            <span className="mr-2">✦</span>
            Creative assistant
          </div>
        </div>

        <div className="mt-8 flex min-h-0 flex-1 flex-col">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Recent conversations
          </p>

          <input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search conversations..."
            className="mb-3 w-full rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs text-white outline-none placeholder:text-zinc-500 focus:border-violet-500"
          />

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto">
            {filteredConversations.length === 0 ? (
              <p className="py-3 text-xs text-zinc-600">
                {searchQuery
                  ? "No matching conversations."
                  : "No conversations yet."}
              </p>
            ) : (
              filteredConversations.map((conversation) => (
                <div
                  key={conversation.id}
                  className={`group rounded-lg border ${
                    activeConversationId === conversation.id
                      ? "border-violet-500/20 bg-violet-600/15"
                      : "border-transparent hover:bg-zinc-900"
                  }`}
                >
                  {editingId === conversation.id ? (
                    <div className="p-2">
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

                          if (event.key === "Escape") {
                            setEditingId(null);
                          }
                        }}
                        className="w-full rounded border border-zinc-700 bg-zinc-950 px-2 py-2 text-xs outline-none focus:border-violet-500"
                      />

                      <div className="mt-2 flex gap-2">
                        <button
                          onClick={() =>
                            handleRenameConversation(conversation.id)
                          }
                          className="text-xs text-violet-400 hover:text-violet-300"
                        >
                          Save
                        </button>

                        <button
                          onClick={() => setEditingId(null)}
                          className="text-xs text-zinc-500 hover:text-white"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center">
                      <button
                        onClick={() =>
                          handleOpenConversation(conversation)
                        }
                        disabled={isLoading}
                        title={conversation.title}
                        className="min-w-0 flex-1 truncate px-3 py-3 text-left text-xs text-zinc-300"
                      >
                        <span className="mr-2 text-violet-400">◷</span>
                        {conversation.title}
                      </button>

                      <div className="flex shrink-0 items-center pr-2">
                        <button
                          onClick={() => {
                            setEditingId(conversation.id);
                            setEditingTitle(conversation.title);
                          }}
                          title="Rename conversation"
                          className="rounded p-1.5 text-zinc-500 opacity-100 transition hover:bg-zinc-800 hover:text-white md:opacity-0 md:group-hover:opacity-100"
                        >
                          ✎
                        </button>

                        <button
                          onClick={() =>
                            handleDeleteConversation(conversation.id)
                          }
                          title="Delete conversation"
                          className="rounded p-1.5 text-zinc-500 opacity-100 transition hover:bg-red-500/10 hover:text-red-400 md:opacity-0 md:group-hover:opacity-100"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>

        <div className="mt-5 border-t border-zinc-800 pt-5">
          <p className="text-xs text-zinc-500">
            CREO Studio · Version 1
          </p>
        </div>
      </aside>

      <section className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-4 md:px-8">
          <div>
          <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-sm font-semibold">Creative workspace</h2>

                {DEMO_MODE && (
                <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-[10px] font-medium text-amber-400">
                DEMO MODE
                </span>
         )}
        </div>

        <p className="mt-1 text-xs text-zinc-500">
            Turn your ideas into visual content
        </p>
        </div>

          <div className="flex items-center gap-2">
            <form action="/api/auth/logout" method="post">
              <button
                className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition hover:bg-zinc-800"
                type="submit"
              >
                Log out
              </button>
            </form>

            <button
              onClick={handleNewCreation}
              className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition hover:bg-zinc-800 md:hidden"
            >
              New creation
            </button>
          </div>
        </header>

        <div className="flex flex-1 flex-col">
          <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-4 py-8 md:px-8">
            {messages.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center text-center">
                <div className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-violet-600/15 text-2xl text-violet-400">
                  ✦
                </div>

                <h2 className="text-3xl font-semibold tracking-tight">
                  What are we creating today?
                </h2>

                <p className="mt-3 max-w-md text-sm leading-6 text-zinc-400">
                  Describe your idea. CREO will help you shape it and
                  generate visual content from your prompt.
                </p>
              </div>
            ) : (
              <div className="space-y-8 pb-8">
                {messages.map((message) => (
                  <div
                    key={message.id}
                    className={`flex ${
                      message.role === "user"
                        ? "justify-end"
                        : "justify-start"
                    }`}
                  >
                    <div
                      className={`max-w-[90%] ${
                        message.role === "user"
                          ? "rounded-2xl rounded-br-sm bg-violet-600 px-4 py-3 md:max-w-[75%]"
                          : "w-full rounded-2xl rounded-bl-sm bg-zinc-900 px-4 py-4 md:max-w-[85%]"
                      }`}
                    >
                      <p className="whitespace-pre-wrap text-sm leading-6">
                        {message.content}
                      </p>

                      {message.role === "assistant" && (
                        <ArtifactPreview
                          artifacts={message.artifacts || []}
                          prompt={message.prompt}
                        />
                      )}
                    </div>
                  </div>
                ))}

                {progressStatus !== "idle" && (
                  <div
                    aria-atomic="true"
                    aria-live="polite"
                    className={`rounded-xl border p-4 ${
                      progressStatus === "error"
                        ? "border-red-500/20 bg-red-500/5"
                        : progressStatus === "completed"
                          ? "border-emerald-500/20 bg-emerald-500/5"
                          : progressStatus === "awaiting-input"
                            ? "border-amber-500/20 bg-amber-500/5"
                            : "border-violet-500/20 bg-violet-500/5"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`h-3 w-3 rounded-full ${
                          progressStatus === "error"
                            ? "bg-red-400"
                            : progressStatus === "completed"
                              ? "bg-emerald-400"
                              : progressStatus === "awaiting-input"
                                ? "bg-amber-400"
                                : "animate-pulse bg-violet-500"
                        }`}
                      />

                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-zinc-200">
                          {progressStatus === "processing"
                            ? "CREO is working"
                            : progressStatus === "awaiting-input"
                              ? "Your request needs you"
                              : progressStatus === "completed"
                                ? "Completed"
                                : "Request failed"}
                        </p>

                        <p className="mt-1 text-xs text-zinc-400">
                          {generationStage}
                        </p>
                      </div>

                      <span
                        className={`text-xs ${
                          progressStatus === "error"
                            ? "text-red-300"
                            : progressStatus === "completed"
                              ? "text-emerald-300"
                              : progressStatus === "awaiting-input"
                                ? "text-amber-300"
                                : "text-violet-400"
                        }`}
                      >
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
                        className="creo-progress-track mt-4 h-1 rounded-full bg-zinc-800"
                        role="progressbar"
                      >
                        <div
                          className={
                            progressStatus === "completed"
                              ? "absolute inset-y-0 left-0 w-full rounded-full bg-emerald-500 transition-[width] duration-300"
                              : "creo-progress-indeterminate rounded-full bg-violet-500"
                          }
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {clarification && (
              <div className="mb-6 rounded-2xl border border-violet-500/30 bg-zinc-900 p-5">
                <h3 className="text-base font-semibold">
                  Let's refine your idea
                </h3>

                <p className="mt-2 text-sm text-zinc-400">
                  {clarification.prompt}
                </p>

                <div className="mt-5 space-y-6">
                  {clarification.questions.map((question) => (
                    <div key={question.id}>
                      <p className="mb-3 text-sm font-medium">
                        {question.text}
                      </p>

                      <div className="space-y-2">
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
                              className={`w-full rounded-xl border px-4 py-3 text-left transition ${
                                isSelected
                                  ? "border-violet-500 bg-violet-500/10"
                                  : "border-zinc-700 bg-zinc-950 hover:border-zinc-500"
                              }`}
                            >
                              <span className="text-sm font-medium">
                                {option.label}
                              </span>

                              {option.description && (
                                <span className="mt-1 block text-xs text-zinc-500">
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
                          placeholder="Or describe what you have in mind..."
                          rows={2}
                          className="mt-3 w-full resize-none rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-sm outline-none focus:border-violet-500"
                        />
                      )}
                    </div>
                  ))}
                </div>

                <button
                  onClick={handleClarificationSubmit}
                  disabled={isLoading}
                  className="mt-5 rounded-xl bg-violet-600 px-5 py-3 text-sm font-medium transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isLoading ? "Submitting..." : "Continue"}
                </button>
              </div>
            )}
            {approval && (
  <div className="mb-6 rounded-2xl border border-amber-500/30 bg-zinc-900 p-5">
    <h3 className="text-base font-semibold">
      Approval required
    </h3>

    <p className="mt-2 text-sm text-zinc-400">
      {approval.prompt}
    </p>

    <div className="mt-5 flex flex-wrap gap-3">
      <button
        onClick={() => handleApprovalDecision("approve")}
        disabled={isLoading}
        className="rounded-xl bg-violet-600 px-5 py-3 text-sm font-medium hover:bg-violet-500 disabled:opacity-50"
      >
        Approve
      </button>

      <button
        onClick={() => handleApprovalDecision("reject")}
        disabled={isLoading}
        className="rounded-xl border border-zinc-700 px-5 py-3 text-sm font-medium hover:bg-zinc-800 disabled:opacity-50"
      >
        Reject
      </button>
    </div>
  </div>
)}

            <CreativeComposer
                disabled={isLoading || !!clarification || !!approval}
                onSubmit={handleCreate}
              />
          </div>
        </div>
      </section>
    </main>
  );
}
