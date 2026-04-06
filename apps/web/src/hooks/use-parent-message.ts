"use client";

import { useEffect } from "react";
import { EditorCore } from "@/core";
import { processMediaAssets } from "@/lib/media/processing";
import { buildElementFromMedia } from "@/lib/timeline/element-utils";
import { TIMELINE_CONSTANTS } from "@/constants/timeline-constants";
import { toast } from "sonner";

// ─── postMessage action constants ─────────────────────────────────────────────
export const PM_ACTION_LOAD_VIDEO = "LOAD_EXTERNAL_VIDEO";
export const PM_ACTION_VIDEO_LOADED = "VIDEO_LOADED";

// ─── Allowed origins that may send messages into OpenCut ──────────────────────
// Add your production UserDashboard URL here when deploying.
const ALLOWED_ORIGINS = [
	"http://localhost:4200",
	"http://localhost:4000",
	"https://lrnova.ai",
	"https://staging.lrnova.ai",
	// "https://your-production-dashboard.com",
];

interface LoadExternalVideoMessage {
	action: typeof PM_ACTION_LOAD_VIDEO;
	videoUrl: string;
	/** Optional display name shown in the assets panel */
	videoName?: string;
}

/**
 * useParentMessage
 *
 * Listens for postMessage events from the parent window (UserDashboard iframe).
 * When it receives a LOAD_EXTERNAL_VIDEO message it:
 *   1. Downloads the video URL as a Blob
 *   2. Runs it through the existing processMediaAssets pipeline (thumbnail, duration, etc.)
 *   3. Registers the asset via EditorCore.media.addMediaAsset()
 *   4. Inserts a video element on the timeline via EditorCore.timeline.insertElement()
 *   5. Replies to the parent with VIDEO_LOADED
 *
 * Must be used inside a component rendered within EditorProvider so that an
 * active project is guaranteed.
 */
export function useParentMessage() {
	useEffect(() => {
		const handleMessage = async (event: MessageEvent) => {
			// ── Security: validate origin ───────────────────────────────────────
			if (!ALLOWED_ORIGINS.includes(event.origin)) {
				// Silently ignore unknown origins (don't log — avoids leaking info)
				return;
			}

			const data = event.data as LoadExternalVideoMessage;
			if (!data || data.action !== PM_ACTION_LOAD_VIDEO) return;

			const { videoUrl, videoName = "AI Generated Video" } = data;
			if (!videoUrl) {
				console.warn("[ParentMessage] LOAD_EXTERNAL_VIDEO received without videoUrl");
				return;
			}

			console.log("[ParentMessage] Loading external video:", videoUrl);
			toast.loading("Loading AI video into timeline…", { id: "parent-video" });

			try {
				const editor = EditorCore.getInstance();
				const activeProject = editor.project.getActiveOrNull();

				if (!activeProject) {
					toast.error("No active project. Please open a project first.", {
						id: "parent-video",
					});
					_replyToParent(event, { success: false, error: "No active project" });
					return;
				}

				// ── 1. Fetch the video URL as a Blob ───────────────────────────
				const response = await fetch(videoUrl);
				if (!response.ok) {
					throw new Error(`Failed to fetch video: ${response.statusText}`);
				}

				const blob = await response.blob();

				// Determine file extension from Content-Type or URL
				const contentType = blob.type || "video/mp4";
				const ext = contentType.split("/")[1]?.split(";")[0] ?? "mp4";
				const fileName = `${videoName}.${ext}`;

				const file = new File([blob], fileName, { type: contentType });

				// ── 2. Process the file (thumbnail, duration, metadata) ─────────
				const [processedAsset] = await processMediaAssets({ files: [file] });

				if (!processedAsset) {
					throw new Error("Failed to process the video file");
				}

				// ── 3. Register the asset with MediaManager (saves to IndexedDB) ─
				const savedAsset = await editor.media.addMediaAsset({
					projectId: activeProject.metadata.id,
					asset: processedAsset,
				});

				if (!savedAsset) {
					throw new Error("Failed to save media asset to storage");
				}

				// ── 4. Build and insert a video element on the timeline ─────────
				const duration =
					savedAsset.duration ?? TIMELINE_CONSTANTS.DEFAULT_ELEMENT_DURATION;

				const element = buildElementFromMedia({
					mediaId: savedAsset.id,
					mediaType: savedAsset.type,
					name: savedAsset.name,
					duration,
					startTime: 0,
				});

				editor.timeline.insertElement({
					element,
					placement: { mode: "auto" },
				});

				toast.success("AI video loaded into timeline!", { id: "parent-video" });
				console.log("[ParentMessage] Video successfully loaded, assetId:", savedAsset.id);

				// ── 5. Notify parent of success ─────────────────────────────────
				_replyToParent(event, { success: true, assetId: savedAsset.id });
			} catch (error) {
				const message = error instanceof Error ? error.message : "Unknown error";
				console.error("[ParentMessage] Failed to load video:", message);
				toast.error(`Failed to load video: ${message}`, { id: "parent-video" });
				_replyToParent(event, { success: false, error: message });
			}
		};

		window.addEventListener("message", handleMessage);
		return () => window.removeEventListener("message", handleMessage);
	}, []);
}

/** Sends a VIDEO_LOADED reply back to the source window */
function _replyToParent(
	event: MessageEvent,
	payload: { success: boolean; assetId?: string; error?: string },
) {
	try {
		event.source?.postMessage(
			{ action: PM_ACTION_VIDEO_LOADED, ...payload },
			{ targetOrigin: event.origin },
		);
	} catch {
		// postMessage can throw if the source window is closed
	}
}
