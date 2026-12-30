
"use client";

import { useRef, useState } from "react";
import Image from "next/image";

export type CreativeReference = {
  id: string;
  type: "image" | "url";
  name: string;
  value: string;
  file?: File;
};

type Props = {
  disabled?: boolean;
  prompt: string;
  onPromptChange: (prompt: string) => void;
  onSubmit: (prompt: string, references: CreativeReference[]) => void;
};

const MAX_REFERENCES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export default function CreativeComposer({
  disabled = false,
  prompt,
  onPromptChange,
  onSubmit,
}: Props) {
  const [references, setReferences] = useState<CreativeReference[]>([]);
  const [imageUrl, setImageUrl] = useState("");
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  function addFiles(files: FileList | null) {
    if (!files) return;

    const selectedFiles = Array.from(files);

    const validFiles = selectedFiles.filter((file) => {
      if (!file.type.startsWith("image/")) {
        setError("Only image files are supported.");
        return false;
      }

      if (file.size > MAX_FILE_SIZE) {
        setError(`${file.name} exceeds the 10 MB limit.`);
        return false;
      }

      return true;
    });

    const availableSlots = MAX_REFERENCES - references.length;
    const filesToAdd = validFiles.slice(0, availableSlots);

    if (validFiles.length > availableSlots) {
      setError(`You can attach a maximum of ${MAX_REFERENCES} references.`);
    } else if (filesToAdd.length > 0) {
      setError("");
    }

    const newReferences: CreativeReference[] = filesToAdd.map((file) => ({
      id: crypto.randomUUID(),
      type: "image",
      name: file.name,
      value: URL.createObjectURL(file),
      file,
    }));

    setReferences((previous) => [...previous, ...newReferences]);
  }

  function addImageUrl() {
    const value = imageUrl.trim();

    if (!value) return;

    if (references.length >= MAX_REFERENCES) {
      setError(`You can attach a maximum of ${MAX_REFERENCES} references.`);
      return;
    }

    try {
      const parsed = new URL(value);

      if (!["http:", "https:"].includes(parsed.protocol)) {
        throw new Error("Invalid URL");
      }

      setReferences((previous) => [
        ...previous,
        {
          id: crypto.randomUUID(),
          type: "url",
          name: parsed.hostname,
          value,
        },
      ]);

      setImageUrl("");
      setError("");
    } catch {
      setError("Enter a valid HTTP or HTTPS image URL.");
    }
  }

  function removeReference(id: string) {
    setReferences((previous) => {
      const reference = previous.find((item) => item.id === id);

      if (reference?.type === "image") {
        URL.revokeObjectURL(reference.value);
      }

      return previous.filter((item) => item.id !== id);
    });

    setError("");
  }

  function submit() {
    if (!prompt.trim() || disabled) return;

    onSubmit(prompt.trim(), references);

    references.forEach((reference) => {
      if (reference.type === "image") {
        URL.revokeObjectURL(reference.value);
      }
    });

    onPromptChange("");
    setReferences([]);
    setImageUrl("");
    setError("");

    if (fileInput.current) {
      fileInput.current.value = "";
    }
  }

  return (
    <div className="rounded-2xl border border-white/[0.1] bg-[#121219] p-3 shadow-[0_12px_40px_rgba(0,0,0,0.2)] transition-colors focus-within:border-violet-400/30 sm:p-4">
      {references.length > 0 && (
        <div className="mb-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-violet-300">
              Editing with references
            </p>
            <span className="text-[10px] tabular-nums text-zinc-600">
              {references.length}/{MAX_REFERENCES}
            </span>
          </div>
          <div className="flex flex-wrap gap-3">
            {references.map((reference) => (
              <div
                key={reference.id}
                className="group relative h-20 w-20 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950"
              >
                {reference.type === "image" ? (
                  <Image
                    src={reference.value}
                    alt={reference.name}
                    width={128}
                    height={128}
                    unoptimized
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full flex-col items-center justify-center p-2 text-center">
                    <span className="text-xl text-violet-400">↗</span>
                    <span className="w-full truncate text-[10px] text-zinc-400">
                      {reference.name}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => removeReference(reference.id)}
                  disabled={disabled}
                  className="absolute right-1 top-1 rounded-full bg-black/80 px-1.5 text-xs text-white transition hover:bg-red-600 disabled:opacity-50"
                  title="Remove reference"
                  aria-label={`Remove ${reference.name}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <textarea
        value={prompt}
        onChange={(event) => onPromptChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submit();
          }
        }}
        aria-label="Creative prompt"
        placeholder={
          references.length > 0
            ? "Describe how you would like to edit the reference…"
            : "Describe the image you want to create…"
        }
        rows={2}
        disabled={disabled}
        className="max-h-40 min-h-16 w-full resize-y bg-transparent px-2 py-2 text-sm leading-6 text-zinc-100 outline-none placeholder:text-zinc-600 disabled:opacity-50"
      />

      <div className="mt-2 space-y-3 border-t border-white/[0.07] pt-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={disabled || references.length >= MAX_REFERENCES}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/[0.1] px-3 py-2.5 text-xs font-medium text-zinc-300 transition hover:border-violet-400/30 hover:bg-white/[0.04] disabled:opacity-40 sm:py-2"
          >
            <span aria-hidden="true" className="text-sm leading-none">＋</span>
            Add image
          </button>

          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(event) => {
              addFiles(event.target.files);
              event.target.value = "";
            }}
          />

          <input
            value={imageUrl}
            onChange={(event) => setImageUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addImageUrl();
              }
            }}
            aria-label="Reference image URL"
            placeholder="Paste an image URL"
            disabled={disabled || references.length >= MAX_REFERENCES}
            className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-black/20 px-3 py-2.5 text-xs outline-none transition placeholder:text-zinc-600 focus:border-violet-400/50 disabled:opacity-50 sm:py-2"
          />

          <button
            type="button"
            onClick={addImageUrl}
            disabled={disabled || !imageUrl.trim() || references.length >= MAX_REFERENCES}
            className="rounded-lg border border-white/[0.1] px-3 py-2.5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.05] disabled:opacity-40 sm:py-2"
          >
            Add URL
          </button>

          <button
            type="button"
            onClick={submit}
            disabled={!prompt.trim() || disabled}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-violet-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-400 disabled:cursor-not-allowed disabled:opacity-40 sm:ml-auto"
          >
            {disabled
              ? "Working…"
              : references.length > 0
                ? "Edit image"
                : "Create image"}
            {!disabled && (
              <span aria-hidden="true" className="text-base leading-none">
                ↗
              </span>
            )}
          </button>
        </div>

        {error && (
          <p className="text-xs text-red-300" role="alert">{error}</p>
        )}

        <p className="text-[10px] leading-4 text-zinc-600">
          {references.length > 0
            ? "Reference images guide the edit. Add up to five images or image URLs (10 MB per file)."
            : "Add a reference image to guide an edit, or create from text alone."}{" "}
          <span className="hidden sm:inline">Press Enter to send, Shift+Enter for a new line.</span>
        </p>
      </div>
    </div>
  );
}
