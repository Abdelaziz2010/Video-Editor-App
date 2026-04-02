"use client";

/**
 * /editor/new — Auto-Create Project Page
 *
 * This page is the entry point when OpenCut is opened from the UserDashboard
 * iframe with an external video URL. It:
 * 1. Creates a new OpenCut project automatically
 * 2. Redirects to /editor/<newId>?externalVideo=<url>
 *
 * The EditorProvider at /editor/[project_id] then reads the externalVideo
 * param and injects the video onto the timeline once the project is loaded.
 *
 * Route: GET /editor/new?externalVideo=<encoded-s3-url>
 */

import { useEffect, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { EditorCore } from "@/core";

// 1. We move the actual logic into a sub-component
function EditorSetup() {
    const router = useRouter();
    const searchParams = useSearchParams();
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;

        const createAndRedirect = async () => {
            try {
                const editor = EditorCore.getInstance();

                const newProjectId = await editor.project.createNewProject({
                    name: "AI Video Project",
                });

                if (cancelled) return;

                const externalVideo = searchParams.get("externalVideo");
                const redirectUrl = externalVideo
                    ? `/editor/${newProjectId}?externalVideo=${encodeURIComponent(externalVideo)}`
                    : `/editor/${newProjectId}`;

                router.replace(redirectUrl);
            } catch (err) {
                if (cancelled) return;
                const message = err instanceof Error ? err.message : "Failed to create project";
                console.error("[NewEditorPage] Error creating project:", message);
                setError(message);
            }
        };

        createAndRedirect();

        return () => {
            cancelled = true;
        };
    }, [router, searchParams]);

    if (error) {
        return (
            <div className="flex flex-col items-center gap-4">
                <p className="text-destructive text-sm">{error}</p>
                <button
                    type="button"
                    className="text-muted-foreground text-sm underline"
                    onClick={() => router.replace("/projects")}
                >
                    Go to projects
                </button>
            </div>
        );
    }

    return (
        <div className="flex flex-col items-center gap-4">
            <Loader2 className="text-muted-foreground size-8 animate-spin" />
            <p className="text-muted-foreground text-sm">Setting up your editor…</p>
        </div>
    );
}

// 2. We wrap it in Suspense in the main page export
export default function NewEditorPage() {
    return (
        <div className="bg-background flex h-screen w-screen items-center justify-center">
            <Suspense
                fallback={
                    <div className="flex flex-col items-center gap-4">
                        <Loader2 className="text-muted-foreground size-8 animate-spin" />
                        <p className="text-muted-foreground text-sm">Loading…</p>
                    </div>
                }
            >
                <EditorSetup />
            </Suspense>
        </div>
    );
}