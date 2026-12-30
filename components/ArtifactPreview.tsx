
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

type ArtifactPreviewProps = {
  artifacts: AgentArtifact[];
  prompt?: string;
};

export default function ArtifactPreview({
  artifacts,
  prompt,
}: ArtifactPreviewProps) {
  if ((!artifacts || artifacts.length === 0) && !prompt) {
  return null;
}

  return (
    <div className="mt-5 space-y-4">
      {prompt && (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4">
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-violet-400">
            Original creative brief
          </p>
          <p className="whitespace-pre-wrap text-sm leading-6 text-zinc-300">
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
            className="overflow-hidden rounded-xl border border-zinc-700 bg-zinc-950"
          >
            <div className="flex items-center justify-between border-b border-zinc-800 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-zinc-200">
                  {mediaLabel}
                </p>
                <p className="mt-1 text-[10px] text-zinc-500">
                  Revision {artifact.revision}
                </p>
              </div>

              <span className="rounded-full bg-violet-500/10 px-2.5 py-1 text-[10px] text-violet-300">
                Artifact
              </span>
            </div>

            {artifact.media_type === "image" &&
              files.map((file, index) => (
                <a
                  key={`${artifact.id}-${index}`}
                  href={file.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block bg-black"
                  title="Open full-size image"
                >
                  <img
                    src={file.url}
                    alt={`Generated image ${index + 1}`}
                    loading="lazy"
                    className="mx-auto h-auto max-h-[550px] w-full object-contain"
                  />
                </a>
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
                  <audio
                    src={file.url}
                    controls
                    className="w-full"
                  />
                </div>
              ))}

            {artifact.media_type === "3d" && (
              <div className="p-5 text-sm text-zinc-400">
                3D content is available, but an interactive preview is not
                supported yet.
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
