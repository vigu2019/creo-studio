
"use client";

import { useRef, useState } from "react";

export type CreativeReference = {
  id: string;
  type: "image" | "url";
  name: string;
  value: string;
  file?: File;
};

type Props = {
  disabled?: boolean;
  onSubmit: (prompt: string, references: CreativeReference[]) => void;
};

const MAX_REFERENCES = 5;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export default function CreativeComposer({
  disabled = false,
  onSubmit,
}: Props) {
  const [prompt, setPrompt] = useState("");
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

    setPrompt("");
    setReferences([]);
    setImageUrl("");
    setError("");

    if (fileInput.current) {
      fileInput.current.value = "";
    }
  }

  return (
    <div className="rounded-2xl border border-zinc-700 bg-zinc-900 p-3 shadow-xl">
      {references.length > 0 && (
        <div className="mb-3">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
            Reference materials ({references.length}/{MAX_REFERENCES})
          </p>

          <div className="flex flex-wrap gap-3">
            {references.map((reference) => (
              <div
                key={reference.id}
                className="group relative h-20 w-20 overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950"
              >
                {reference.type === "image" ? (
                  <img
                    src={reference.value}
                    alt={reference.name}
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
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            submit();
          }
        }}
        placeholder="Describe what you want to create..."
        rows={3}
        disabled={disabled}
        className="w-full resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-zinc-500 disabled:opacity-50"
      />

      <div className="mt-2 space-y-2 border-t border-zinc-800 pt-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInput.current?.click()}
            disabled={disabled || references.length >= MAX_REFERENCES}
            className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            <span className="mr-1">＋</span>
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
            placeholder="Paste image URL..."
            disabled={disabled || references.length >= MAX_REFERENCES}
            className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs outline-none focus:border-violet-500 disabled:opacity-50"
          />

          <button
            type="button"
            onClick={addImageUrl}
            disabled={disabled || !imageUrl.trim() || references.length >= MAX_REFERENCES}
            className="rounded-lg border border-zinc-700 px-3 py-2 text-xs text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-40"
          >
            Add URL
          </button>

          <button
            type="button"
            onClick={submit}
            disabled={!prompt.trim() || disabled}
            className="ml-auto rounded-xl bg-violet-600 px-5 py-2.5 text-sm font-medium transition hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {disabled ? "Working..." : "Create"}
          </button>
        </div>

        {error && (
          <p className="text-xs text-red-400">{error}</p>
        )}

        <p className="text-[11px] text-zinc-500">
          Add up to 5 image references (10 MB each). Press Enter to create.
        </p>
      </div>
    </div>
  );
}
