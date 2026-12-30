"use client";

import Image from "next/image";
import { useState } from "react";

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

type ArtifactPreviewProps = {
  artifacts: AgentArtifact[];
  prompt?: string;
  model?: string;
  operation?: "generate" | "edit";
  onImageLoad?: (url: string) => void;
  onImageError?: (url: string) => void;
};

export default function ArtifactPreview({
  artifacts,
  prompt,
  model,
  operation,
  onImageLoad,
  onImageError,
}: ArtifactPreviewProps) {
  const [copied, setCopied] = useState(false);

  if ((!artifacts || artifacts.length === 0) && !prompt) {
    return null;
  }

  async function copyPrompt() {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="mt-5 space-y-4">
      {prompt && (
        <div className="rounded-xl border border-white/[0.07] bg-black/20 p-4">
          <div className="mb-2 flex items-center justify-between gap-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-violet-300">
              Original creative brief
            </p>
            <button
              type="button"
              onClick={copyPrompt}
              className="shrink-0 rounded-lg px-2 py-1 text-[10px] font-medium text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
            >
              {copied ? "Copied" : "Copy prompt"}
            </button>
          </div>
          <p className="whitespace-pre-wrap break-words text-sm leading-6 text-zinc-300">
            {prompt}
          </p>
        </div>
      )}

      {(artifacts || []).map((artifact) => {
        const files = artifact.files || [];
        const mediaLabel =
          artifact.media_type === "image"
            ? "Image"
            : artifact.media_type === "video"
              ? "Video"
              : artifact.media_type === "audio"
                ? "Audio"
                : artifact.media_type === "3d"
                  ? "3D content"
                  : artifact.kind === "file"
                    ? "Generated file"
                    : "Generated content";

        return (
          <div
            key={artifact.id}
            className="group overflow-hidden rounded-2xl border border-white/[0.09] bg-[#0c0c12] transition-colors hover:border-violet-300/20"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3.5 sm:px-5">
              <div>
                <p className="text-sm font-semibold text-zinc-100">{mediaLabel}</p>
                <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px] text-zinc-500">
                  <span>Revision {artifact.revision}</span>
                  {operation && (
                    <>
                      <span aria-hidden="true" className="text-zinc-700">·</span>
                      <span>{operation === "edit" ? "Edited" : "Generated"}</span>
                    </>
                  )}
                  {model && (
                    <>
                      <span aria-hidden="true" className="text-zinc-700">·</span>
                      <span className="max-w-[14rem] truncate" title={model}>{model}</span>
                    </>
                  )}
                </div>
              </div>
              <span className="rounded-full border border-violet-300/10 bg-violet-400/[0.07] px-2.5 py-1 text-[10px] font-medium text-violet-300">
                Result
              </span>
            </div>

            {artifact.media_type === "image" &&
              files.map((file, index) => (
                <div key={`${artifact.id}-${index}`} className="bg-black/30">
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block overflow-hidden"
                    title="Open full-size image in a new tab"
                    aria-label={`Open full-size image ${index + 1}`}
                  >
                    <Image
                      src={file.url}
                      alt={`CREO ${operation === "edit" ? "edited" : "generated"} image, revision ${artifact.revision}`}
                      width={file.width && file.width > 0 ? file.width : 1200}
                      height={file.height && file.height > 0 ? file.height : 900}
                      unoptimized
                      loading="lazy"
                      sizes="(max-width: 768px) 100vw, 768px"
                      className="mx-auto h-auto max-h-[min(70vh,720px)] w-full object-contain transition-transform duration-300 group-hover:scale-[1.005]"
                      onLoad={() => onImageLoad?.(file.url)}
                      onError={() => onImageError?.(file.url)}
                    />
                  </a>
                  <div className="flex justify-end border-t border-white/[0.06] px-3 py-2">
                    <a
                      href={file.url}
                      download={`creo-revision-${artifact.revision}.${file.mime_type === "image/jpeg" ? "jpg" : "png"}`}
                      className="rounded-lg px-2.5 py-1.5 text-[10px] font-medium text-zinc-400 transition hover:bg-white/[0.06] hover:text-white"
                    >
                      Download image ↓
                    </a>
                  </div>
                </div>
              ))}

            {artifact.media_type === "video" &&
              files.map((file, index) => (
                <video
                  key={`${artifact.id}-${index}`}
                  src={file.url}
                  controls
                  playsInline
                  preload="metadata"
                  className="max-h-[550px] w-full bg-black"
                />
              ))}

            {artifact.media_type === "audio" &&
              files.map((file, index) => (
                <div key={`${artifact.id}-${index}`} className="p-4">
                  <audio src={file.url} controls className="w-full" />
                </div>
              ))}

            {artifact.media_type === "3d" && (
              <div className="p-5 text-sm text-zinc-400">
                3D content is available, but an interactive preview is not supported yet.
              </div>
            )}

            {!artifact.media_type && artifact.kind !== "file" && (
              <div className="p-5 text-sm text-zinc-400">
                Generated content is available.
              </div>
            )}

            {artifact.kind === "file" &&
              files.map((file, index) => (
                <div
                  key={`${artifact.id}-${index}`}
                  className="flex items-center justify-between gap-3 p-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs text-zinc-300">
                      {file.role || "Generated file"}
                    </p>
                    <p className="mt-1 text-[10px] text-zinc-500">
                      {file.mime_type || "File"}
                    </p>
                  </div>
                  <a
                    href={file.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="shrink-0 rounded-lg bg-violet-600 px-3 py-2 text-xs font-medium text-white transition hover:bg-violet-500"
                  >
                    Open file ↗
                  </a>
                </div>
              ))}

            {files.length === 0 && (
              <p className="p-4 text-xs text-zinc-500">
                No downloadable files are attached to this artifact.
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
