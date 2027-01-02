"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { PageHeader } from "@317/ui-common/components/page-header";
import { SessionPlanForm } from "@/components/session-plans/session-plan-form";
import { Button } from "@317/ui-common/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@317/ui-common/components/ui/card";
import { ArrowLeft, FileText, Loader2, Save, Send, Trash2, Upload } from "lucide-react";
import { savePlan, submitPlan, uploadAttachments } from "@/lib/session-plans-api";
import {
  ATTACHMENT_ACCEPT,
  EMPTY_PLAN,
  MAX_ATTACHMENT_BYTES,
  missingForSubmit,
  type SessionPlanContent,
} from "@/lib/session-plans";
import { useWarnBeforeLeaving } from "@/hooks/useWarnBeforeLeaving";

export default function NewSessionPlanPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [plan, setPlan] = useState<SessionPlanContent>(EMPTY_PLAN);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState<"draft" | "submit" | null>(null);
  useWarnBeforeLeaving(files.length > 0 || JSON.stringify(plan) !== JSON.stringify(EMPTY_PLAN));

  const missing = missingForSubmit(plan);
  const token = session?.id_token;

  // Nothing to attach files to until the plan exists, so they queue here and go
  // up straight after it's created.
  const addFiles = (chosen: FileList) => {
    const picked = Array.from(chosen);
    const tooBig = picked.find((f) => f.size > MAX_ATTACHMENT_BYTES);
    if (tooBig) {
      toast.error(`${tooBig.name}: each file must be under 10 MB.`);
      return;
    }
    setFiles((current) => [...current, ...picked]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  // Both buttons create the plan; "submit" just carries straight on to the
  // approval request, so a half-finished plan is never lost either way.
  const create = async (thenSubmit: boolean) => {
    if (!token) {
      toast.error("You're signed out. Sign in again.");
      return;
    }
    setBusy(thenSubmit ? "submit" : "draft");
    try {
      const created = await savePlan(token, plan);
      // The plan is saved by this point — a failed upload shouldn't lose it, so
      // it's a warning and the files can be re-added from the edit page.
      if (files.length > 0) {
        try {
          await uploadAttachments(token, created.id, files);
        } catch (e) {
          toast.warning(e instanceof Error ? e.message : "Attachments failed to upload.");
        }
      }
      if (thenSubmit) {
        await submitPlan(token, created.id);
        toast.success("Session plan submitted. Staff have been emailed.");
      } else {
        toast.success("Draft saved.");
      }
      queryClient.invalidateQueries({ queryKey: ["session-plans"] });
      router.push(`/nco-team/session-plans/${created.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save the plan.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        title="New Session Plan"
        description="Save it as a draft while you work on it, then send it to staff for approval"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/nco-team/session-plans">
              <ArrowLeft /> Back
            </Link>
          </Button>
        }
      />

      <SessionPlanForm value={plan} onChange={setPlan} disabled={busy !== null} />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Attachments</CardTitle>
          <p className="text-muted-foreground text-sm">
            A map, a diagram, anything else staff should see. PNG, JPEG, WebP or PDF, up to 10 MB each.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {files.length > 0 && (
            <ul className="flex flex-col divide-y">
              {files.map((f, i) => (
                <li key={`${f.name}-${i}`} className="flex items-center gap-2 py-2">
                  <FileText className="text-muted-foreground size-4 shrink-0" />
                  <span className="flex-1 truncate text-sm">{f.name}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy !== null}
                    aria-label={`Remove ${f.name}`}
                    onClick={() => setFiles((c) => c.filter((_, j) => j !== i))}
                  >
                    <Trash2 className="text-muted-foreground" />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept={ATTACHMENT_ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) addFiles(e.target.files);
            }}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy !== null}
          >
            <Upload /> Attach a file
          </Button>
          <p className="text-muted-foreground text-xs">These upload when you save the plan.</p>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center gap-2 border-t pt-4">
        <Button variant="outline" onClick={() => create(false)} disabled={busy !== null}>
          {busy === "draft" ? <Loader2 className="animate-spin" /> : <Save />} Save draft
        </Button>
        <Button onClick={() => create(true)} disabled={busy !== null || missing.length > 0}>
          {busy === "submit" ? <Loader2 className="animate-spin" /> : <Send />} Submit for approval
        </Button>
        {missing.length > 0 && (
          <p className="text-muted-foreground text-xs">
            Still needed before submitting: {missing.join(", ")}.
          </p>
        )}
      </div>
    </div>
  );
}
