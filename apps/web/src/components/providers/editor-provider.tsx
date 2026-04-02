"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { EditorCore } from "@/core";
import { useEditor } from "@/hooks/use-editor";
import { useKeybindingsListener } from "@/hooks/use-keybindings";
import { useKeybindingsStore } from "@/stores/keybindings-store";
import { useEditorActions } from "@/hooks/actions/use-editor-actions";
import { loadFontAtlas } from "@/lib/fonts/google-fonts";
import { useParentMessage } from "@/hooks/use-parent-message";
import { processMediaAssets } from "@/lib/media/processing";
import { buildElementFromMedia } from "@/lib/timeline/element-utils";
import { TIMELINE_CONSTANTS } from "@/constants/timeline-constants";
import { toast } from "sonner";

interface EditorProviderProps {
	projectId: string;
	children: React.ReactNode;
}

export function EditorProvider({ projectId, children }: EditorProviderProps) {
	const activeProject = useEditor((e) => e.project.getActiveOrNull());
	const router = useRouter();
	const searchParams = useSearchParams();
	const [isLoading, setIsLoading] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const { setLoadingProject } = useKeybindingsStore();

	useEffect(() => {
		setLoadingProject(isLoading);
	}, [isLoading, setLoadingProject]);

	useEffect(() => {
		let cancelled = false;
		const editor = EditorCore.getInstance();

		const loadProject = async () => {
			try {
				setIsLoading(true);
				await editor.project.loadProject({ id: projectId });

				if (cancelled) return;

				setIsLoading(false);
				loadFontAtlas();
			} catch (err) {
				if (cancelled) return;

				const isNotFound =
					err instanceof Error &&
					(err.message.includes("not found") ||
						err.message.includes("does not exist"));

				if (isNotFound) {
					try {
						const newProjectId = await editor.project.createNewProject({
							name: "Untitled Project",
						});
						router.replace(`/editor/${newProjectId}`);
					} catch (_createErr) {
						setError("Failed to create project");
						setIsLoading(false);
					}
				} else {
					setError(
						err instanceof Error ? err.message : "Failed to load project",
					);
					setIsLoading(false);
				}
			}
		};

		loadProject();

		return () => {
			cancelled = true;
		};
	}, [projectId, router]);

	if (error) {
		return (
			<div className="bg-background flex h-screen w-screen items-center justify-center">
				<div className="flex flex-col items-center gap-4">
					<p className="text-destructive text-sm">{error}</p>
				</div>
			</div>
		);
	}

	if (isLoading) {
		return (
			<div className="bg-background flex h-screen w-screen items-center justify-center">
				<div className="flex flex-col items-center gap-4">
					<Loader2 className="text-muted-foreground size-8 animate-spin" />
					<p className="text-muted-foreground text-sm">Loading project...</p>
				</div>
			</div>
		);
	}

	if (!activeProject) {
		return (
			<div className="bg-background flex h-screen w-screen items-center justify-center">
				<div className="flex flex-col items-center gap-4">
					<Loader2 className="text-muted-foreground size-8 animate-spin" />
					<p className="text-muted-foreground text-sm">Exiting project...</p>
				</div>
			</div>
		);
	}

	return (
		<>
			<EditorRuntimeBindings externalVideoUrl={searchParams.get("externalVideo")} />
			{children}
		</>
	);
}

interface EditorRuntimeBindingsProps {
	/** S3 video URL passed from the UserDashboard via query param — auto-loaded once on mount */
	externalVideoUrl: string | null;
}

function EditorRuntimeBindings({ externalVideoUrl }: EditorRuntimeBindingsProps) {
	const editor = useEditor();
	const router = useRouter();

	// ── Prevent navigation away when there are unsaved changes ──────────────
	useEffect(() => {
		const handleBeforeUnload = (event: BeforeUnloadEvent) => {
			if (!editor.save.getIsDirty()) return;
			event.preventDefault();
			(event as unknown as { returnValue: string }).returnValue = "";
		};

		window.addEventListener("beforeunload", handleBeforeUnload);
		return () => window.removeEventListener("beforeunload", handleBeforeUnload);
	}, [editor]);

	// ── Auto-load externalVideo from query param ─────────────────────────────
	// This runs once when the editor is ready (after EditorProvider has resolved).
	// It fetches the S3 URL, processes it through the existing media pipeline,
	// and places the video clip on the timeline automatically.
	useEffect(() => {
		if (!externalVideoUrl) return;

		let cancelled = false;

		const loadExternalVideo = async () => {
			const activeProject = editor.project.getActiveOrNull();
			if (!activeProject) return;

			console.log("[EditorProvider] Auto-loading external video:", externalVideoUrl);
			toast.loading("Loading AI video into timeline…", { id: "ext-video" });

			try {
				// 1. Fetch the S3 URL as a Blob
				const response = await fetch(externalVideoUrl);
				if (!response.ok) throw new Error(`Fetch failed: ${response.statusText}`);

				const blob = await response.blob();
				const contentType = blob.type || "video/mp4";
				const ext = contentType.split("/")[1]?.split(";")[0] ?? "mp4";
				const file = new File([blob], `AI Video Project.${ext}`, { type: contentType });

				if (cancelled) return;

				// 2. Process (thumbnail, duration, fps, etc.)
				const [processedAsset] = await processMediaAssets({ files: [file] });
				if (!processedAsset) throw new Error("Failed to process video");

				if (cancelled) return;

				// 3. Save to IndexedDB via MediaManager
				const savedAsset = await editor.media.addMediaAsset({
					projectId: activeProject.metadata.id,
					asset: processedAsset,
				});
				if (!savedAsset) throw new Error("Failed to save media asset");

				// 4. Build element and insert on timeline
				const duration = savedAsset.duration ?? TIMELINE_CONSTANTS.DEFAULT_ELEMENT_DURATION;
				const element = buildElementFromMedia({
					mediaId: savedAsset.id,
					mediaType: savedAsset.type,
					name: savedAsset.name,
					duration,
					startTime: 0,
				});

				editor.timeline.insertElement({ element, placement: { mode: "auto" } });

				toast.success("AI video loaded into timeline!", { id: "ext-video" });
				console.log("[EditorProvider] External video loaded, assetId:", savedAsset.id);

				// 5. Clean the URL so refreshing doesn't re-add the video
				// We use replaceState to avoid a Next.js router re-render
				const cleanUrl = window.location.pathname;
				window.history.replaceState({}, "", cleanUrl);
			} catch (err) {
				if (cancelled) return;
				const message = err instanceof Error ? err.message : "Unknown error";
				console.error("[EditorProvider] Failed to load external video:", message);
				toast.error(`Failed to load video: ${message}`, { id: "ext-video" });
			}
		};

		loadExternalVideo();

		return () => {
			cancelled = true;
		};
	// externalVideoUrl is intentionally excluded from deps — we only want this
	// to run once when the editor mounts, not every re-render.
	// eslint-disable-next-line react-hooks/exhaustive-deps
	}, []);

	useEditorActions();
	useKeybindingsListener();
	// Also keep postMessage listener for manual/standalone usage
	useParentMessage();
	return null;
}

