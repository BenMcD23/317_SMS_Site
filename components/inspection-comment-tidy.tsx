"use client";

import { useState } from "react";
import { Check, ListChecks, Loader2, Sparkles, ThumbsDown, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@317/ui-common/components/ui/badge";
import { Button } from "@317/ui-common/components/ui/button";
import { Checkbox } from "@317/ui-common/components/ui/checkbox";
import { Skeleton } from "@317/ui-common/components/ui/skeleton";
import { EmptyState } from "@317/ui-common/components/empty-state";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
} from "@317/ui-common/components/responsive-dialog";
import { cn } from "@317/ui-common/lib/utils";
import { apiRequest } from "@/lib/api-fetch";
import { API_BASE } from "@/lib/config";

/** One suggested merge: every text in `merge` becomes `into`. */
export type CommentMerge = {
  region: string;
  type: "fault" | "positive";
  into: string;
  merge: string[];
};
type Suggestion = CommentMerge & { count: number; source: "rules" | "ai" };
type TidyResponse = { suggestions: Suggestion[]; model: string | null; ai_error: string | null };

const keyOf = (s: Suggestion) => `${s.region}|${s.type}|${s.into}|${s.merge.join("|")}`;

/**
 * "Tidy up" for the inspection sheet's quick-pick list (staff only). Typos and
 * punctuation are already folded together as comments are typed; this merges
 * them on the saved sheets too, so the cadet histories agree, and on request
 * asks the AI for the same fault in different words ("not bulled" and "shoes
 * need polishing"). Nothing changes until the staff member picks the merges
 * they agree with: the AI's groups are suggestions, never applied unseen.
 */
export function InspectionCommentTidy({
  uniform,
  token,
  onMerged,
}: {
  uniform: "blues" | "mtp";
  token: string | undefined;
  /** Called with the merges the API applied, to tidy tonight's sheet too. */
  onMerged: (merges: CommentMerge[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  // Suggestion key → the spelling picked to keep, where it isn't the suggested one.
  const [kept, setKept] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [asked, setAsked] = useState<"rules" | "ai" | null>(null);
  const [busy, setBusy] = useState<"rules" | "ai" | "merge" | null>(null);

  async function load(ai: boolean) {
    if (!token) return;
    setBusy(ai ? "ai" : "rules");
    setLoadError(null);
    try {
      const res = await apiRequest<TidyResponse>(token, `${API_BASE}/inspections/comments/tidy`, {
        method: "POST",
        body: { uniform, ai },
      });
      // Keep what was ticked or unticked; anything new starts ticked.
      setChosen((before) => {
        const known = new Set((suggestions ?? []).map(keyOf));
        return new Set(res.suggestions.map(keyOf).filter((k) => !known.has(k) || before.has(k)));
      });
      setSuggestions(res.suggestions);
      setAiNote(res.ai_error);
      setAsked(ai ? "ai" : "rules");
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Couldn't check the list.");
    } finally {
      setBusy(null);
    }
  }

  async function merge() {
    if (!token || !suggestions) return;
    const merges: CommentMerge[] = suggestions
      .filter((s) => chosen.has(keyOf(s)))
      .map((s) => {
        const keep = kept[keyOf(s)] ?? s.into;
        const merge = [s.into, ...s.merge].filter((t) => t !== keep);
        return { region: s.region, type: s.type, into: keep, merge };
      });
    if (!merges.length) return;
    setBusy("merge");
    try {
      const res = await apiRequest<{ changed: number; sheets: number }>(
        token,
        `${API_BASE}/inspections/comments/merge`,
        { method: "POST", body: { uniform, merges } }
      );
      toast.success(
        res.changed
          ? `Merged ${res.changed} comment${res.changed === 1 ? "" : "s"} on ${res.sheets} sheet${res.sheets === 1 ? "" : "s"}`
          : "List tidied"
      );
      onMerged(merges);
      setOpen(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't merge the comments.");
    } finally {
      setBusy(null);
    }
  }

  function openChange(o: boolean) {
    setOpen(o);
    if (o) {
      setSuggestions(null);
      setChosen(new Set());
      setKept({});
      setAiNote(null);
      setAsked(null);
      void load(false);
    }
  }

  const count = suggestions?.filter((s) => chosen.has(keyOf(s))).length ?? 0;

  return (
    <>
      <Button variant="outline" onClick={() => openChange(true)} disabled={!token}>
        <ListChecks className="h-4 w-4" />
        Tidy up list
      </Button>
      <ResponsiveDialog open={open} onOpenChange={openChange}>
        <ResponsiveDialogContent className="sm:max-w-lg">
          <ResponsiveDialogHeader>
            <ResponsiveDialogTitle>Tidy up the comment list</ResponsiveDialogTitle>
            <ResponsiveDialogDescription>
              {uniform === "mtp" ? "MTP" : "Blues"} comments that are the same fault written differently.
              Ticked ones become the wording in bold on every saved sheet; tap another spelling to keep that
              instead.
            </ResponsiveDialogDescription>
          </ResponsiveDialogHeader>

          <div className="flex max-h-[55vh] flex-col gap-3 overflow-y-auto py-1">
            <ErrorAlert message={loadError} title="Couldn't check the list" />
            {aiNote && (
              <p role="status" className="text-warning text-sm">
                The AI couldn&apos;t look this time, so only typo fixes are shown. {aiNote}
              </p>
            )}
            {busy === "rules" && !suggestions ? (
              <div className="flex flex-col gap-2" aria-label="Loading suggestions">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : suggestions && suggestions.length === 0 ? (
              <EmptyState
                icon={ListChecks}
                title="Nothing to tidy"
                description={
                  asked === "ai"
                    ? "Every comment on the list is its own fault."
                    : "No typos to merge. The AI can look for the same fault in different words."
                }
              />
            ) : (
              suggestions && (
                <ul className="divide-y rounded-md border" aria-label="Suggested merges">
                  {suggestions.map((s, i) => {
                    const k = keyOf(s);
                    const id = `tidy-${i}`;
                    const keep = kept[k] ?? s.into;
                    return (
                      <li key={k} className="flex items-start gap-3 px-3 py-2.5">
                        <Checkbox
                          id={id}
                          className="mt-0.5"
                          checked={chosen.has(k)}
                          onCheckedChange={(v) =>
                            setChosen((before) => {
                              const next = new Set(before);
                              if (v === true) next.add(k);
                              else next.delete(k);
                              return next;
                            })
                          }
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm">
                          <label htmlFor={id} className="flex flex-col gap-0.5">
                            <span className="flex flex-wrap items-center gap-1.5">
                              {s.type === "fault" ? (
                                <ThumbsDown
                                  className="text-destructive h-3.5 w-3.5 shrink-0"
                                  aria-label="Fault"
                                />
                              ) : (
                                <ThumbsUp
                                  className="text-success h-3.5 w-3.5 shrink-0"
                                  aria-label="Positive"
                                />
                              )}
                              <span className="font-semibold">{keep}</span>
                              {s.source === "ai" && (
                                <Badge variant="secondary" className="gap-1 text-[10px]">
                                  <Sparkles className="h-3 w-3" />
                                  AI
                                </Badge>
                              )}
                            </span>
                            <span className="text-muted-foreground text-xs">
                              {s.region} · used {s.count}×
                            </span>
                          </label>
                          {/* The most used spelling leads, but that can be the
                              typo; tapping another keeps that one instead. */}
                          <div
                            role="group"
                            aria-label={`Wording to keep for ${keep}`}
                            className="flex flex-wrap gap-1.5"
                          >
                            {[s.into, ...s.merge].map((t) => (
                              <Button
                                key={t}
                                type="button"
                                size="sm"
                                variant="outline"
                                aria-pressed={t === keep}
                                onClick={() => setKept((before) => ({ ...before, [k]: t }))}
                                className={cn(
                                  "h-auto min-h-8 rounded-full px-2.5 py-1 text-left text-xs whitespace-normal",
                                  t === keep && "border-primary bg-primary/10 text-foreground"
                                )}
                              >
                                {t === keep && <Check className="h-3 w-3" />}
                                {t}
                              </Button>
                            ))}
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )
            )}
          </div>

          <ResponsiveDialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => void load(true)}
              disabled={busy !== null || asked === "ai" || !suggestions}
            >
              {busy === "ai" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {busy === "ai" ? "Asking the AI…" : "Find more with AI"}
            </Button>
            <Button onClick={() => void merge()} disabled={busy !== null || count === 0}>
              {busy === "merge" && <Loader2 className="h-4 w-4 animate-spin" />}
              {count ? `Merge ${count}` : "Merge"}
            </Button>
          </ResponsiveDialogFooter>
        </ResponsiveDialogContent>
      </ResponsiveDialog>
    </>
  );
}
