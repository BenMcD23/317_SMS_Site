"use client";

import { useState } from "react";
import { useAssessmentDraft } from "@/hooks/useAssessmentDraft";
import { useSession } from "next-auth/react";
import { Card, CardContent, CardHeader, CardTitle } from "@317/ui-common/components/ui/card";
import { Button } from "@317/ui-common/components/ui/button";
import { Label } from "@317/ui-common/components/ui/label";
import { Textarea } from "@317/ui-common/components/ui/textarea";
import { Badge } from "@317/ui-common/components/ui/badge";
import { Skeleton } from "@317/ui-common/components/ui/skeleton";
import { cn } from "@317/ui-common/lib/utils";
import { StickyActions } from "@/components/sticky-actions";
import { Loader2, CheckCircle2, XCircle, RotateCcw } from "lucide-react";

import { API_BASE } from "@/lib/config";
import { useFillAssessorName, useSavedSignature } from "@/lib/assessor-defaults";
import { sendOrQueue } from "@/lib/outbox";
import { DraftSaveStatus } from "@/components/draft-save-status";
import { SavedHeading } from "@/components/assessments/saved-heading";

import { CadetSearchInput } from "@/components/cadet-search";
import { LeadershipTaskField } from "@/components/assessments/leadership-task-field";
import { AssessorCard } from "@/components/assessments/assessor-card";
import { SectionHeading } from "@317/ui-common/components/section-heading";
import { todayLocal } from "@/lib/format";

const DEBRIEF_MAX = 540;

const QUESTIONS = [
  {
    id: 1,
    text: 'Did the team leader follow "SMEAC" as a briefing tool?',
    labels: { 1: "No", 3: "Almost", 5: "Yes" },
  },
  { id: 2, text: "Were ALL the limitations mentioned?", labels: { 1: "No", 3: "Some", 5: "All" } },
  {
    id: 3,
    text: "Was the time limitation mentioned then monitored?",
    labels: { 1: "No", 3: "Sometimes", 5: "Yes" },
  },
  { id: 4, text: "Was there an initial plan?", labels: { 1: "No", 3: "Almost", 5: "Yes" } },
  {
    id: 5,
    text: "Did the team leader re-evaluate when things went wrong?",
    labels: { 1: "No", 3: "Indecisive", 5: "Yes" },
  },
  {
    id: 6,
    text: "Did the rest of the team know what was meant to be happening?",
    labels: { 1: "Never", 3: "Sometimes", 5: "Always" },
  },
  { id: 7, text: "Were limitations monitored?", labels: { 1: "Never", 3: "Sometimes", 5: "Always" } },
  { id: 8, text: "Was the leader confident?", labels: { 1: "Never", 3: "Sometimes", 5: "Always" } },
  {
    id: 9,
    text: "If you had just entered the room, would you be able to tell who was in charge?",
    labels: { 1: "Unlikely", 3: "Maybe", 5: "Always" },
  },
  {
    id: 10,
    text: "Was praise/encouragement given when necessary?",
    labels: { 1: "No", 3: "Sometimes", 5: "Yes" },
  },
];

function ScoreSelector({
  question,
  value,
  onChange,
}: {
  question: (typeof QUESTIONS)[0];
  value: number | null;
  onChange: (v: number) => void;
}) {
  return (
    <div className="p-4" role="group" aria-label={`Question ${question.id}`}>
      <div className="mb-3 flex items-start gap-3">
        <span className="bg-primary/10 text-primary flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold">
          {question.id}
        </span>
        <p className="text-sm leading-snug font-medium">{question.text}</p>
      </div>
      <div className="flex items-center gap-1.5">
        {[1, 2, 3, 4, 5].map((score) => {
          const label = question.labels[score as keyof typeof question.labels];
          const isSelected = value === score;
          return (
            <button
              key={score}
              type="button"
              aria-pressed={isSelected}
              aria-label={label ? `${score}, ${label}` : String(score)}
              onClick={() => onChange(score)}
              className={cn(
                "group relative flex min-h-12 flex-1 cursor-pointer flex-col items-center gap-0.5 rounded-md border py-3 text-sm font-semibold transition-colors sm:min-h-0 sm:py-2.5 sm:text-xs",
                isSelected
                  ? score === 1
                    ? "border-destructive bg-destructive text-white"
                    : score === 5
                      ? "border-success bg-success text-white"
                      : "border-primary bg-primary text-primary-foreground"
                  : "border-muted text-muted-foreground hover:border-primary/40 hover:bg-muted"
              )}
            >
              <span>{score}</span>
              {label && (
                <span
                  className={cn(
                    "text-[10px] leading-none font-normal",
                    isSelected ? "opacity-90" : "opacity-50"
                  )}
                >
                  {label}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type FormState = {
  cadetCin: number | null;
  cadetName: string;
  /** The bank task picked; null for a typed exercise. Missing from drafts saved before the bank. */
  taskId?: number | null;
  exerciseNo: string;
  exerciseName: string;
  scores: Record<number, number | null>;
  assessorName: string;
  assessorRole: string;
  date: string;
  debriefingNotes: string;
};

const initialState = (): FormState => ({
  cadetCin: null,
  cadetName: "",
  taskId: null,
  exerciseNo: "",
  exerciseName: "",
  scores: Object.fromEntries(QUESTIONS.map((q) => [q.id, null])),
  assessorName: "",
  assessorRole: "",
  date: todayLocal(),
  debriefingNotes: "",
});

export default function LeadershipAssessmentPage() {
  const { data: session } = useSession();
  const {
    state: form,
    setState: setForm,
    clearDraft,
    outboxTag,
    releaseToOutbox,
    draftRestored,
    restoredFromServer,
    serverStatus,
  } = useAssessmentDraft("leadership", initialState(), session?.user?.email, (s) => s.cadetCin !== null, {
    // Saved to the server a few seconds after each change, so a cleared cache
    // or another phone doesn't lose a half-done assessment.
    token: session?.id_token,
    serverSave: "auto",
  });
  const [draftBannerDismissed, setDraftBannerDismissed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [queued, setQueued] = useState(false);
  const [assessmentId, setAssessmentId] = useState<number | null>(null);

  // Signature state
  const [showDrawOverride, setShowDrawOverride] = useState(false);

  const [overrideSignature, setOverrideSignature] = useState<string | null>(null);

  const { signature: savedSignature, loading: sigLoading } = useSavedSignature();
  const fillAssessorName = useFillAssessorName((assessorName) => setForm((f) => ({ ...f, assessorName })));

  const answeredScores = Object.values(form.scores).filter((v): v is number => v !== null);
  const totalScore = answeredScores.reduce((a, b) => a + b, 0);
  const allAnswered = answeredScores.length === QUESTIONS.length;
  const hasOneInCol = Object.values(form.scores).some((v) => v === 1);
  const passed = allAnswered && totalScore >= 30 && !hasOneInCol;
  const completionPct = Math.round((answeredScores.length / QUESTIONS.length) * 100);

  const effectiveSignature = overrideSignature ?? savedSignature ?? null;

  const handleReset = () => {
    setShowDrawOverride(false);
    setForm(initialState());
    setError(null);
    setOverrideSignature(null);
    setSubmitted(false);
    setQueued(false);
    setAssessmentId(null);
    clearDraft();
    setDraftBannerDismissed(true);
    fillAssessorName();
  };

  const handleSubmit = async () => {
    const hasExercise = form.taskId != null || (!!form.exerciseNo && !!form.exerciseName);
    if (!form.cadetCin || !hasExercise) {
      setError("Please select a cadet from the search results and choose the task.");
      return;
    }
    if (!allAnswered) {
      setError("Please answer all 10 questions before submitting.");
      return;
    }
    if (!form.assessorName) {
      setError("Please enter the assessor name.");
      return;
    }

    setError(null);
    if (!session?.id_token || !session.user?.email) {
      setError("You're signed out. Sign in again, then submit.");
      return;
    }
    setLoading(true);

    try {
      const payload = {
        cadet_cin: form.cadetCin,
        cadet_name: form.cadetName,
        task_id: form.taskId ?? null,
        exercise_no: form.exerciseNo,
        exercise_name: form.exerciseName,
        scores: form.scores,
        assessor_name: form.assessorName,
        assessor_signature: effectiveSignature,
        date: form.date,
        debriefing_notes: form.debriefingNotes,
      };

      // Without signal the sheet is kept on this phone and sent later
      // (lib/outbox.ts); an answer from the server is handled as before.
      const sent = await sendOrQueue(
        {
          url: `${API_BASE}/assessments/leadership/add-assessment`,
          method: "POST",
          body: payload,
          label: `Leadership assessment — ${form.cadetName}`,
          draft: outboxTag(),
        },
        { token: session.id_token, owner: session.user.email }
      );
      if (sent.queued) {
        // The server's draft stays until the outbox has sent the sheet.
        releaseToOutbox();
        setQueued(true);
        setSubmitted(true);
        return;
      }
      const res = sent.res;

      if (!res.ok) {
        const detail = await res.json().catch(() => ({ detail: res.statusText }));
        throw new Error(detail?.detail || "Failed to save assessment");
      }

      const result = await res.json();
      clearDraft();
      setAssessmentId(result.assessment_id);
      setSubmitted(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  if (submitted) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-16">
        <SectionHeading title="Leadership Assessment" description="Blue Badge — Air Cadet Foundation" />

        <div className="border-success/30 bg-success/10 flex flex-col items-center gap-6 rounded-xl border px-8 py-12 text-center">
          <SavedHeading
            title="Assessment Saved"
            what={`${form.cadetName}'s leadership assessment`}
            queued={queued}
            assessmentId={assessmentId}
          />

          <div className="bg-card w-full max-w-xs space-y-1.5 rounded-lg border px-4 py-3 text-left text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Cadet</span>
              <span className="font-medium">{form.cadetName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Exercise</span>
              <span className="font-medium">{form.exerciseName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Score</span>
              <span className="font-medium">{totalScore} / 50</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Result</span>
              {passed ? (
                <Badge className="bg-success hover:bg-success gap-1 text-xs text-white">
                  <CheckCircle2 className="h-3 w-3" /> PASS
                </Badge>
              ) : (
                <Badge variant="destructive" className="gap-1 text-xs">
                  <XCircle className="h-3 w-3" /> FAIL
                </Badge>
              )}
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Assessor</span>
              <span className="font-medium">{form.assessorName}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Date</span>
              <span className="font-medium">{form.date}</span>
            </div>
          </div>

          <Button onClick={handleReset} variant="outline" className="mt-2">
            <RotateCcw className="mr-2 h-4 w-4" />
            Submit Another Assessment
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-16">
      <SectionHeading title="Leadership Assessment" description="Blue Badge — Air Cadet Foundation" />

      {(draftRestored || restoredFromServer) && !draftBannerDismissed && (
        <div className="border-warning/30 bg-warning/10 flex items-center justify-between rounded-lg border px-4 py-3 text-sm">
          <span className="text-warning">
            {restoredFromServer
              ? "Draft restored from the server."
              : "Draft restored from your last session."}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={handleReset}
            className="border-warning/40 text-warning hover:bg-warning/10 hover:text-warning ml-4"
          >
            Reset Form
          </Button>
        </div>
      )}
      <DraftSaveStatus status={serverStatus} />

      {sigLoading ? (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <Skeleton className="h-5 w-36" />
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full sm:col-span-2" />
            </CardContent>
          </Card>

          <Skeleton className="h-16 w-full rounded-lg" />

          <div className="space-y-3">
            {QUESTIONS.map((q) => (
              <Skeleton key={q.id} className="h-24 w-full rounded-lg" />
            ))}
          </div>

          <Card>
            <CardHeader>
              <Skeleton className="h-5 w-24" />
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
              </div>
              <Skeleton className="h-14 w-32" />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <Skeleton className="h-5 w-36" />
            </CardHeader>
            <CardContent>
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>

          <div className="flex gap-3">
            <Skeleton className="h-10 flex-1 sm:w-48 sm:flex-none" />
            <Skeleton className="h-10 w-28" />
          </div>
        </div>
      ) : (
        <>
          {/* Exercise details */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Exercise Details</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Exercise Leader (Cadet)</Label>
                <CadetSearchInput
                  token={session?.id_token ?? null}
                  selectedCin={form.cadetCin}
                  selectedName={form.cadetName}
                  onSelect={(cin, name) => setForm((f) => ({ ...f, cadetCin: cin || null, cadetName: name }))}
                />
              </div>
              <LeadershipTaskField
                idPrefix="leadership"
                cin={form.cadetCin}
                cadetName={form.cadetName}
                value={{
                  taskId: form.taskId ?? null,
                  exerciseNo: form.exerciseNo,
                  exerciseName: form.exerciseName,
                }}
                onChange={(ex) => setForm((f) => ({ ...f, ...ex }))}
              />
            </CardContent>
          </Card>

          {/* Progress + live score */}
          <div className="bg-card flex items-center gap-4 rounded-lg border p-4">
            <div className="flex-1">
              <div className="mb-1.5 flex items-center justify-between text-sm">
                <span className="text-muted-foreground font-medium">
                  {answeredScores.length} / {QUESTIONS.length} answered
                </span>
                {allAnswered && <span className="font-mono font-semibold">Score: {totalScore} / 50</span>}
              </div>
              <div className="bg-muted h-2 w-full overflow-hidden rounded-full">
                <div
                  className="bg-primary h-full rounded-full transition-all duration-300"
                  style={{ width: `${completionPct}%` }}
                />
              </div>
            </div>
            {allAnswered && (
              <div className="shrink-0">
                {passed ? (
                  <Badge className="bg-success hover:bg-success gap-1.5 text-white">
                    <CheckCircle2 className="h-3.5 w-3.5" /> PASS
                  </Badge>
                ) : (
                  <Badge variant="destructive" className="gap-1.5">
                    <XCircle className="h-3.5 w-3.5" /> FAIL
                  </Badge>
                )}
              </div>
            )}
          </div>

          {/* Questions: one frame with hairlines between, not a box each. */}
          <div className="bg-card divide-y rounded-lg border">
            {QUESTIONS.map((q) => (
              <ScoreSelector
                key={q.id}
                question={q}
                value={form.scores[q.id]}
                onChange={(v) => setForm((f) => ({ ...f, scores: { ...f.scores, [q.id]: v } }))}
              />
            ))}
          </div>

          {/* Pass/fail detail */}
          {allAnswered && (
            <div
              className={cn(
                "rounded-lg border px-4 py-3 text-sm",
                passed
                  ? "border-success/30 bg-success/10 text-success"
                  : "border-destructive/30 bg-destructive/10 text-destructive"
              )}
            >
              {passed ? (
                <p>
                  <strong>PASS</strong> — Score of <strong>{totalScore}/50</strong>, no scores of 1. Cadet has
                  achieved the Blue Badge leadership standard.
                </p>
              ) : (
                <p>
                  <strong>FAIL</strong> — Score of <strong>{totalScore}/50</strong>.{" "}
                  {totalScore < 30
                    ? `Needs at least 30 to pass (${30 - totalScore} more required).`
                    : "Has at least one score of 1 — must be re-assessed on another exercise."}
                </p>
              )}
            </div>
          )}

          {/* Assessor */}
          <AssessorCard
            assessorName={form.assessorName}
            onAssessorNameChange={(v) => setForm((f) => ({ ...f, assessorName: v }))}
            assessorRole={form.assessorRole}
            onAssessorRoleChange={(v) => setForm((f) => ({ ...f, assessorRole: v }))}
            date={form.date}
            onDateChange={(v) => setForm((f) => ({ ...f, date: v }))}
            showNameFromAccount={!!session?.user?.name}
            sigLoading={sigLoading}
            savedSignatureUrl={savedSignature}
            overrideSignature={overrideSignature}
            onOverrideSignature={setOverrideSignature}
            showDraw={showDrawOverride}
            onSetShowDraw={setShowDrawOverride}
          />

          {/* Debriefing notes */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Debriefing Notes</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="debriefingNotes">Notes</Label>
                  <span
                    className={cn(
                      "text-xs",
                      form.debriefingNotes.length > DEBRIEF_MAX ? "text-destructive" : "text-muted-foreground"
                    )}
                  >
                    {form.debriefingNotes.length} / {DEBRIEF_MAX}
                  </span>
                </div>
                <Textarea
                  id="debriefingNotes"
                  placeholder="Enter debrief notes..."
                  rows={5}
                  maxLength={DEBRIEF_MAX}
                  value={form.debriefingNotes}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, debriefingNotes: e.target.value.slice(0, DEBRIEF_MAX) }))
                  }
                />
              </div>
            </CardContent>
          </Card>

          {error && (
            <p className="border-destructive/30 bg-destructive/10 text-destructive rounded-lg border px-4 py-3 text-sm">
              {error}
            </p>
          )}

          <StickyActions>
            <Button onClick={handleSubmit} disabled={loading} className="flex-1 sm:min-w-48 sm:flex-none">
              {loading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving…
                </>
              ) : (
                <>
                  <CheckCircle2 className="mr-2 h-4 w-4" />
                  Submit Assessment
                </>
              )}
            </Button>
            <Button variant="outline" onClick={handleReset}>
              Reset Form
            </Button>
          </StickyActions>
        </>
      )}
    </div>
  );
}
