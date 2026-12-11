"use client";

import * as React from "react";

import { File, FileSpreadsheet, FileText, Upload } from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  deleteUploadSession,
  type UploadClientTarget,
  UploadRejectedError,
  UploadTransportError,
  uploadFileWithResume,
} from "@/lib/uploads/upload-client";
import {
  computeUploadProgress,
  failUploadLane,
  formatByteSize,
  formatRemainingLabel,
  formatSpeedLabel,
  type QueueLane,
  RELEASE_TO_UPLOAD,
  UPLOAD_CONNECTION_LOST,
  UPLOADED_JUST_NOW,
} from "@/lib/uploads/upload-progress";
import { cn } from "@/lib/utils";

export interface UploadedFileResult {
  laneId: string;
  uploadId: string;
  url: string | null;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface UploadLaneSnapshot {
  id: string;
  uploadId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  status: QueueLane["status"];
  url: string | null;
  acknowledgedBytes: number;
  percent: number | null;
}

interface Lane extends QueueLane {
  uploadId: string;
  file: File;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  prepared: boolean;
  bytesPerSecond: number | null;
  lengthComputable: boolean;
  url: string | null;
  previewUrl: string | null;
}

interface HoverFile {
  name: string;
  size: number | null;
}

export interface FileDropzoneProps {
  target: UploadClientTarget;
  folder?: "products" | "branding";
  accept?: string;
  multiple?: boolean;
  maxBytes?: number;
  maxFiles?: number;
  density?: "comfortable" | "compact";
  idleTitle: string;
  idleHint?: string;
  prepareFile?: (file: File) => Promise<File>;
  onUploaded?: (result: UploadedFileResult) => void;
  onRemoved?: (result: UploadedFileResult) => void;
  onBusyChange?: (busy: boolean) => void;
  onLanesChange?: (lanes: UploadLaneSnapshot[]) => void;
  renderLaneExtra?: (lane: UploadLaneSnapshot) => React.ReactNode;
  className?: string;
  disabled?: boolean;
}

function fileTypeLabel(mime: string, name: string): string {
  const ext = name.includes(".") ? name.split(".").pop()?.toUpperCase() || "" : "";
  if (mime === "image/jpeg" || ext === "JPG" || ext === "JPEG") return "JPEG";
  if (mime === "image/png" || ext === "PNG") return "PNG";
  if (mime === "image/webp" || ext === "WEBP") return "WEBP";
  if (mime === "image/gif" || ext === "GIF") return "GIF";
  if (mime === "image/avif" || ext === "AVIF") return "AVIF";
  if (ext) return ext.slice(0, 8);
  return "FILE";
}

function LanePreview({ lane }: { lane: Lane }) {
  const typeLabel = fileTypeLabel(lane.mimeType, lane.fileName);
  if (lane.previewUrl && lane.mimeType.startsWith("image/")) {
    return (
      // Local preview of the file that was just uploaded.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={lane.previewUrl} alt="" className="size-full object-cover" />
    );
  }
  if (typeLabel === "XLSX" || typeLabel === "XLS") {
    return <FileSpreadsheet className="size-5 text-muted-foreground" />;
  }
  if (typeLabel === "CSV") {
    return <FileText className="size-5 text-muted-foreground" />;
  }
  return <File className="size-5 text-muted-foreground" />;
}

function LaneMeter({ lane, progress }: { lane: Lane; progress: ReturnType<typeof computeUploadProgress> }) {
  if (lane.status === "preparing") {
    return <p className="text-muted-foreground text-xs">Preparing…</p>;
  }
  if (!progress.showDeterminate) {
    if (lane.status !== "uploading") return null;
    return <p className="text-muted-foreground text-xs">Waiting for byte progress…</p>;
  }
  const eta = formatRemainingLabel(progress.remainingMs);
  const speed = formatSpeedLabel(lane.bytesPerSecond);
  return (
    <Progress
      value={progress.percent}
      aria-label={`Upload progress for ${lane.fileName}`}
      className="w-full flex-col items-stretch gap-1.5"
    >
      <div className="flex w-full items-center justify-between gap-2 text-muted-foreground text-xs">
        <span className="tabular-nums">{progress.percent}%</span>
        <span className="tabular-nums" dir="ltr">
          {[eta, speed].filter(Boolean).join(" · ")}
        </span>
      </div>
    </Progress>
  );
}

function formatHover(files: HoverFile[]): string {
  const first = files[0];
  if (!first) return "";
  const head = first.size != null ? `${first.name} · ${formatByteSize(first.size)}` : first.name;
  if (files.length === 1) return head;
  return `${head} + ${files.length - 1} more`;
}

function toResult(lane: Lane): UploadedFileResult {
  return {
    laneId: lane.id,
    uploadId: lane.uploadId,
    url: lane.url,
    fileName: lane.fileName,
    mimeType: lane.mimeType,
    sizeBytes: lane.sizeBytes,
  };
}

function toSnapshot(lane: Lane): UploadLaneSnapshot {
  const progress = computeUploadProgress({
    totalBytes: lane.sizeBytes,
    acknowledgedBytes: lane.acknowledgedBytes,
    inFlightBytes: lane.inFlightBytes,
    lengthComputable: lane.lengthComputable,
    serverComplete: lane.serverComplete,
    bytesPerSecond: lane.bytesPerSecond,
  });
  return {
    id: lane.id,
    uploadId: lane.uploadId,
    fileName: lane.fileName,
    mimeType: lane.mimeType,
    sizeBytes: lane.sizeBytes,
    status: lane.status,
    url: lane.url,
    acknowledgedBytes: lane.acknowledgedBytes,
    percent: progress.showDeterminate ? progress.percent : null,
  };
}

type FileHandleLike = { kind?: string; getFile?: () => Promise<File> };

async function describeDrag(dataTransfer: DataTransfer): Promise<HoverFile[]> {
  const direct = Array.from(dataTransfer.files ?? []);
  if (direct.length > 0) {
    return direct.map((file) => ({ name: file.name, size: file.size }));
  }
  const described: HoverFile[] = [];
  for (const item of Array.from(dataTransfer.items ?? [])) {
    if (item.kind !== "file") continue;
    const withHandle = item as DataTransferItem & {
      getAsFileSystemHandle?: () => Promise<FileHandleLike | null>;
      webkitGetAsEntry?: () => { name?: string; isFile?: boolean } | null;
    };
    try {
      const handle = await withHandle.getAsFileSystemHandle?.();
      if (handle?.kind === "file" && handle.getFile) {
        const file = await handle.getFile();
        described.push({ name: file.name, size: file.size });
        continue;
      }
    } catch {
      // The browser hid the file until drop. Fall through to the name-only path.
    }
    const file = item.getAsFile();
    const entry = withHandle.webkitGetAsEntry?.();
    const name = file?.name || entry?.name;
    if (!name) continue;
    described.push({ name, size: file ? file.size : null });
  }
  return described;
}

function failureMessage(err: unknown): string {
  if (err instanceof UploadRejectedError && err.message) return err.message;
  if (err instanceof Error && err.message && !(err instanceof UploadTransportError)) return err.message;
  return UPLOAD_CONNECTION_LOST;
}

function makeLane(file: File): Lane {
  const previewUrl = file.type.startsWith("image/") ? URL.createObjectURL(file) : null;
  return {
    id: crypto.randomUUID(),
    uploadId: crypto.randomUUID(),
    file,
    fileName: file.name || "file",
    mimeType: file.type || "application/octet-stream",
    sizeBytes: file.size,
    prepared: false,
    acknowledgedBytes: 0,
    inFlightBytes: 0,
    bytesPerSecond: null,
    lengthComputable: false,
    serverComplete: false,
    status: "preparing",
    errorMessage: null,
    url: null,
    previewUrl,
  };
}

export function FileDropzone({
  target,
  folder,
  accept,
  multiple = true,
  maxBytes,
  maxFiles = 20,
  density = "comfortable",
  idleTitle,
  idleHint,
  prepareFile,
  onUploaded,
  onRemoved,
  onBusyChange,
  onLanesChange,
  renderLaneExtra,
  className,
  disabled = false,
}: FileDropzoneProps) {
  const [lanes, setLanes] = React.useState<Lane[]>([]);
  const [dragging, setDragging] = React.useState(false);
  const [hoverFiles, setHoverFiles] = React.useState<HoverFile[]>([]);
  const [announcement, setAnnouncement] = React.useState("");
  const lanesRef = React.useRef<Lane[]>([]);
  const aborts = React.useRef(new Map<string, AbortController>());
  const dragDepth = React.useRef(0);
  const dragToken = React.useRef(0);
  const buckets = React.useRef(new Map<string, number>());
  const inputRef = React.useRef<HTMLInputElement>(null);
  const replaceRef = React.useRef<HTMLInputElement>(null);
  const replaceLaneId = React.useRef<string | null>(null);
  const hintId = React.useId();
  const onUploadedRef = React.useRef(onUploaded);
  const onRemovedRef = React.useRef(onRemoved);
  const onBusyChangeRef = React.useRef(onBusyChange);
  const onLanesChangeRef = React.useRef(onLanesChange);
  const prepareRef = React.useRef(prepareFile);
  onUploadedRef.current = onUploaded;
  onRemovedRef.current = onRemoved;
  onBusyChangeRef.current = onBusyChange;
  onLanesChangeRef.current = onLanesChange;
  prepareRef.current = prepareFile;

  const commit = React.useCallback((updater: (current: Lane[]) => Lane[]) => {
    const next = updater(lanesRef.current);
    lanesRef.current = next;
    setLanes(next);
  }, []);

  React.useEffect(() => {
    onLanesChangeRef.current?.(lanes.map(toSnapshot));
    onBusyChangeRef.current?.(lanes.some((lane) => lane.status === "preparing" || lane.status === "uploading"));
  }, [lanes]);

  React.useEffect(() => {
    const controllers = aborts.current;
    return () => {
      for (const controller of controllers.values()) controller.abort();
      for (const lane of lanesRef.current) {
        if (lane.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(lane.previewUrl);
      }
    };
  }, []);

  const runLane = React.useCallback(
    async (laneId: string) => {
      const existing = lanesRef.current.find((lane) => lane.id === laneId);
      if (!existing || existing.status === "done") return;
      const controller = new AbortController();
      aborts.current.get(laneId)?.abort();
      aborts.current.set(laneId, controller);

      let file = existing.file;
      try {
        if (!existing.prepared && prepareRef.current) {
          file = await prepareRef.current(file);
          if (controller.signal.aborted) return;
        }
        if (file.size <= 0) throw new UploadRejectedError("The file is empty.");
        if (maxBytes && file.size > maxBytes) {
          throw new UploadRejectedError(`${file.name} is larger than the allowed upload size.`);
        }
        const previewUrl =
          file !== existing.file && file.type.startsWith("image/") ? URL.createObjectURL(file) : existing.previewUrl;
        if (previewUrl !== existing.previewUrl && existing.previewUrl?.startsWith("blob:")) {
          URL.revokeObjectURL(existing.previewUrl);
        }
        commit((current) =>
          current.map((lane) =>
            lane.id === laneId
              ? {
                  ...lane,
                  file,
                  fileName: file.name || lane.fileName,
                  mimeType: file.type || lane.mimeType,
                  sizeBytes: file.size,
                  previewUrl,
                  prepared: true,
                  status: "uploading",
                  errorMessage: null,
                }
              : lane,
          ),
        );

        const latest = lanesRef.current.find((lane) => lane.id === laneId);
        const result = await uploadFileWithResume({
          file,
          uploadId: latest?.uploadId || existing.uploadId,
          acknowledgedBytes: latest?.acknowledgedBytes ?? existing.acknowledgedBytes,
          target,
          folder,
          signal: controller.signal,
          onProgress: (event) => {
            commit((current) =>
              current.map((lane) =>
                lane.id === laneId
                  ? {
                      ...lane,
                      acknowledgedBytes: event.acknowledgedBytes,
                      inFlightBytes: event.inFlightBytes,
                      lengthComputable: event.lengthComputable,
                      bytesPerSecond: event.bytesPerSecond,
                      serverComplete: event.serverComplete,
                      status: event.serverComplete ? "done" : "uploading",
                    }
                  : lane,
              ),
            );
            const view = lanesRef.current.find((lane) => lane.id === laneId);
            if (!view) return;
            const progress = computeUploadProgress({
              totalBytes: view.sizeBytes,
              acknowledgedBytes: event.acknowledgedBytes,
              inFlightBytes: event.inFlightBytes,
              lengthComputable: event.lengthComputable,
              serverComplete: event.serverComplete,
              bytesPerSecond: event.bytesPerSecond,
            });
            if (!progress.showDeterminate) return;
            const bucket = event.serverComplete ? 100 : Math.floor(progress.percent / 25) * 25;
            if (buckets.current.get(laneId) === bucket) return;
            buckets.current.set(laneId, bucket);
            setAnnouncement(`${view.fileName} ${event.serverComplete ? 100 : progress.percent}%`);
          },
        });
        if (controller.signal.aborted) return;

        commit((current) =>
          current.map((lane) =>
            lane.id === laneId
              ? {
                  ...lane,
                  status: "done",
                  serverComplete: true,
                  url: result.url,
                  acknowledgedBytes: result.receivedBytes,
                  inFlightBytes: 0,
                  lengthComputable: true,
                  errorMessage: null,
                }
              : lane,
          ),
        );
        const doneLane = lanesRef.current.find((lane) => lane.id === laneId);
        if (doneLane) {
          setAnnouncement(`${doneLane.fileName}. ${UPLOADED_JUST_NOW}`);
          onUploadedRef.current?.(toResult(doneLane));
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        const message = failureMessage(err);
        commit((current) => failUploadLane(current, laneId, message));
        setAnnouncement(message);
      } finally {
        if (aborts.current.get(laneId) === controller) aborts.current.delete(laneId);
      }
    },
    [commit, folder, maxBytes, target],
  );

  const addFiles = (files: File[]) => {
    if (disabled || files.length === 0) return;
    const room = Math.max(0, maxFiles - lanesRef.current.length);
    const accepted = files.slice(0, room).map((file) => makeLane(file));
    const overflow = files.slice(room).map((file) => ({
      ...makeLane(file),
      status: "failed" as const,
      errorMessage: `You can upload up to ${maxFiles} files at a time.`,
    }));
    commit((current) => [...current, ...accepted, ...overflow]);
    for (const lane of accepted) void runLane(lane.id);
  };

  const removeLane = (laneId: string) => {
    const lane = lanesRef.current.find((item) => item.id === laneId);
    aborts.current.get(laneId)?.abort();
    aborts.current.delete(laneId);
    if (lane?.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(lane.previewUrl);
    if (lane) void deleteUploadSession(lane.uploadId);
    commit((current) => current.filter((item) => item.id !== laneId));
    if (lane?.url) onRemovedRef.current?.(toResult(lane));
  };

  const beginReplace = (laneId: string) => {
    replaceLaneId.current = laneId;
    replaceRef.current?.click();
  };

  const onReplacePicked = (file: File | undefined) => {
    const laneId = replaceLaneId.current;
    replaceLaneId.current = null;
    if (!file || !laneId) return;
    const previous = lanesRef.current.find((lane) => lane.id === laneId);
    if (!previous) return;
    aborts.current.get(laneId)?.abort();
    if (previous.previewUrl?.startsWith("blob:")) URL.revokeObjectURL(previous.previewUrl);
    void deleteUploadSession(previous.uploadId);
    if (previous.url) onRemovedRef.current?.(toResult(previous));
    const fresh = { ...makeLane(file), id: laneId };
    buckets.current.delete(laneId);
    commit((current) => current.map((lane) => (lane.id === laneId ? fresh : lane)));
    void runLane(laneId);
  };

  const retryLane = (laneId: string) => {
    commit((current) =>
      current.map((lane) => (lane.id === laneId ? { ...lane, status: "uploading", errorMessage: null } : lane)),
    );
    const lane = lanesRef.current.find((item) => item.id === laneId);
    setAnnouncement(lane ? `${lane.fileName}. Retry` : "Retry");
    void runLane(laneId);
  };

  const showDrag = async (dataTransfer: DataTransfer, token: number) => {
    const files = await describeDrag(dataTransfer);
    if (token !== dragToken.current) return;
    setHoverFiles(files);
    if (files.length > 0) setAnnouncement(`${RELEASE_TO_UPLOAD}. ${formatHover(files)}`);
  };

  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
      <div
        data-drag={dragging ? "true" : "false"}
        className={cn(
          "relative overflow-hidden rounded-xl border-2 border-border border-dashed bg-muted/20 text-center",
          "transition-[border-color,box-shadow,background-color] duration-200 ease-out motion-reduce:transition-none",
          "focus-within:border-primary focus-within:ring-3 focus-within:ring-ring/50",
          "data-[drag=true]:border-primary data-[drag=true]:bg-primary/10 data-[drag=true]:shadow-lg data-[drag=true]:ring-4 data-[drag=true]:ring-primary/30",
          density === "compact" ? "min-h-28 px-4 py-4" : "min-h-44 px-6 py-6",
          disabled && "pointer-events-none opacity-60",
        )}
      >
        <div className="pointer-events-none flex flex-col items-center justify-center gap-2">
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Upload className="size-5" />
          </div>
          <p className="font-medium text-sm" dir="auto">
            {dragging ? RELEASE_TO_UPLOAD : idleTitle}
          </p>
          <p id={hintId} className="text-muted-foreground text-xs" dir="auto">
            {dragging ? formatHover(hoverFiles) || idleHint : idleHint}
          </p>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept={accept}
          multiple={multiple}
          disabled={disabled}
          aria-label={idleTitle}
          aria-describedby={idleHint ? hintId : undefined}
          className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              event.currentTarget.click();
            }
          }}
          onChange={(event) => {
            addFiles(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
          onDragEnter={(event) => {
            event.preventDefault();
            dragDepth.current += 1;
            setDragging(true);
            const token = dragToken.current;
            void showDrag(event.dataTransfer, token);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            dragDepth.current -= 1;
            if (dragDepth.current <= 0) {
              dragDepth.current = 0;
              dragToken.current += 1;
              setDragging(false);
              setHoverFiles([]);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            dragDepth.current = 0;
            dragToken.current += 1;
            setDragging(false);
            setHoverFiles([]);
            addFiles(Array.from(event.dataTransfer.files ?? []));
          }}
        />
      </div>

      <input
        ref={replaceRef}
        type="file"
        accept={accept}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          onReplacePicked(event.target.files?.[0]);
          event.target.value = "";
        }}
      />

      {lanes.length > 0 && (
        <ul className="flex flex-col gap-2" aria-label="Uploads">
          {lanes.map((lane) => {
            const progress = computeUploadProgress({
              totalBytes: lane.sizeBytes,
              acknowledgedBytes: lane.acknowledgedBytes,
              inFlightBytes: lane.inFlightBytes,
              lengthComputable: lane.lengthComputable,
              serverComplete: lane.serverComplete,
              bytesPerSecond: lane.bytesPerSecond,
            });
            const snapshot = toSnapshot(lane);
            const typeLabel = fileTypeLabel(lane.mimeType, lane.fileName);

            return (
              <li key={lane.id} aria-busy={lane.status === "uploading" || lane.status === "preparing"}>
                {lane.status === "done" ? (
                  <Card size="sm">
                    <CardContent className="flex gap-3">
                      <div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted">
                        <LanePreview lane={lane} />
                      </div>
                      <div className="flex min-w-0 flex-1 flex-col gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-medium">{lane.fileName}</p>
                          <p className="text-muted-foreground text-xs" dir="ltr">
                            {typeLabel} · {formatByteSize(lane.sizeBytes)} · {UPLOADED_JUST_NOW}
                          </p>
                        </div>
                        {renderLaneExtra?.(snapshot)}
                        <div className="flex flex-wrap gap-2">
                          <Button type="button" size="sm" variant="outline" onClick={() => beginReplace(lane.id)}>
                            Replace
                          </Button>
                          <Button type="button" size="sm" variant="ghost" onClick={() => removeLane(lane.id)}>
                            Remove
                          </Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <Card size="sm">
                    <CardContent className="flex flex-col gap-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="min-w-0 truncate font-medium text-sm">{lane.fileName}</p>
                        <p className="shrink-0 text-muted-foreground text-xs">{formatByteSize(lane.sizeBytes)}</p>
                      </div>
                      <LaneMeter lane={lane} progress={progress} />
                      {lane.status === "failed" && (
                        <div className="flex flex-col gap-2">
                          <Alert variant="destructive" className="py-2">
                            <AlertDescription>{lane.errorMessage ?? UPLOAD_CONNECTION_LOST}</AlertDescription>
                          </Alert>
                          <div className="flex flex-wrap gap-2">
                            <Button type="button" size="sm" onClick={() => retryLane(lane.id)}>
                              Retry
                            </Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => removeLane(lane.id)}>
                              Remove
                            </Button>
                          </div>
                        </div>
                      )}
                      {renderLaneExtra?.(snapshot)}
                    </CardContent>
                  </Card>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
