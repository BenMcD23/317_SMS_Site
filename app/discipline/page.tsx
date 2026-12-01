"use client";

import { useEffect, useMemo, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Gavel, Pencil, Plus, Trash2 } from "lucide-react";

import { PageHeader } from "@317/ui-common/components/page-header";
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
import { Badge } from "@317/ui-common/components/ui/badge";
import { Button } from "@317/ui-common/components/ui/button";
import { Input } from "@317/ui-common/components/ui/input";
import { Textarea } from "@317/ui-common/components/ui/textarea";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { CadetLink } from "@/components/cadet-link";
import { CadetSearchInput } from "@/components/cadet-search";
import { useConfirm } from "@/components/confirm-dialog";
import { ListSkeleton } from "@/components/list-skeleton";
import { formatDate, todayLocal } from "@/lib/format";
import { useApiQuery } from "@/lib/use-api-query";
import {
  deleteEntry,
  disciplinePayload,
  disciplineSchema,
  editEntry,
  logEntry,
  type DisciplineEntry,
  type DisciplineForm,
  type DisciplineList,
} from "@/lib/discipline";

type Filter = "all" | "open";

export default function DisciplinePage() {
  const { data: session } = useSession();
  const token = session?.id_token;
  const queryClient = useQueryClient();
  const { confirm, confirmDialog } = useConfirm();

  const { data, isLoading, error } = useApiQuery<DisciplineList>(["discipline"], "/discipline");
  // An error body in place of the list would otherwise crash the page.
  const entries = useMemo(() => (Array.isArray(data?.entries) ? data.entries : []), [data]);
  const open = entries.filter((e) => !e.action_taken).length;

  const [filter, setFilter] = useState<Filter>("all");
  const shown = filter === "open" ? entries.filter((e) => !e.action_taken) : entries;

  // Undefined while closed, null while logging a new one, the entry while editing.
  const [editing, setEditing] = useState<DisciplineEntry | null | undefined>(undefined);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["discipline"] });

  const onDelete = (entry: DisciplineEntry) =>
    confirm(`Delete this entry about ${entry.cadet_name}? It can't be brought back.`, async () => {
      if (!token) return;
      try {
        await deleteEntry(token, entry.id);
        toast.success("Entry deleted");
        refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Couldn't delete the entry.");
      }
    });

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 pb-16">
      <PageHeader
        title="Discipline Log"
        description="What happened, and what was done about it. Only staff can see this log."
        actions={
          <Button size="sm" onClick={() => setEditing(null)}>
            <Plus /> Log an entry
          </Button>
        }
      />

      {entries.length > 0 && (
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Show"
          className="self-start"
          value={filter}
          onValueChange={(v) => v && setFilter(v as Filter)}
        >
          <ToggleGroupItem value="all" className="px-3">
            All {entries.length}
          </ToggleGroupItem>
          <ToggleGroupItem value="open" className="px-3">
            No action yet {open}
          </ToggleGroupItem>
        </ToggleGroup>
      )}

      {isLoading ? (
        <ListSkeleton rows={4} className="h-24" />
      ) : error ? (
        <ErrorAlert message={error.message} title="Could not load the discipline log" />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={Gavel}
          title={filter === "open" ? "Nothing waiting for action" : "No entries yet"}
          description={
            filter === "open"
              ? "Every entry has an action recorded."
              : "Log what happened and what was done, so whoever deals with it next knows where it was left."
          }
        />
      ) : (
        <ul className="bg-card divide-y rounded-lg border" aria-label="Discipline entries">
          {shown.map((entry) => (
            <EntryRow
              key={entry.id}
              entry={entry}
              onEdit={() => setEditing(entry)}
              onDelete={() => onDelete(entry)}
            />
          ))}
        </ul>
      )}

      <EntryDialog
        entry={editing}
        token={token}
        onClose={() => setEditing(undefined)}
        onSaved={() => {
          setFilter("all");
          return refresh();
        }}
      />
      {confirmDialog}
    </div>
  );
}

function EntryRow({
  entry,
  onEdit,
  onDelete,
}: {
  entry: DisciplineEntry;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <li className="flex flex-col gap-2 p-4">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-medium">
          {entry.cadet_cin ? (
            <CadetLink cin={entry.cadet_cin}>{entry.cadet_name}</CadetLink>
          ) : (
            entry.cadet_name
          )}
        </span>
        {entry.flight && <span className="text-muted-foreground text-xs">Flt {entry.flight}</span>}
        <span className="text-muted-foreground text-sm">{formatDate(entry.incident_date)}</span>
        {!entry.action_taken && (
          <Badge variant="outline" className="border-warning/40 text-warning font-normal">
            No action yet
          </Badge>
        )}
      </div>
      <p className="text-sm whitespace-pre-line">{entry.description}</p>
      {entry.action_taken && (
        <p className="text-sm whitespace-pre-line">
          <span className="font-medium">Action taken: </span>
          {entry.action_taken}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-muted-foreground text-xs">
          Logged by {entry.is_mine ? "you" : entry.logged_by}
          {entry.updated_at && ` · edited ${formatDate(entry.updated_at)}`}
        </span>
        {entry.can_change && (
          <span className="ml-auto flex gap-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={onEdit}
              aria-label={`Edit entry about ${entry.cadet_name}`}
            >
              <Pencil /> Edit
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={onDelete}
              aria-label={`Delete entry about ${entry.cadet_name}`}
            >
              <Trash2 /> Delete
            </Button>
          </span>
        )}
      </div>
    </li>
  );
}

/** Logs a new entry (`entry` null) or edits one; closed while `entry` is undefined. */
function EntryDialog({
  entry,
  token,
  onClose,
  onSaved,
}: {
  entry: DisciplineEntry | null | undefined;
  token: string | undefined;
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const today = todayLocal();
  const { control, register, handleSubmit, reset, setValue, formState } = useForm<DisciplineForm>({
    resolver: zodResolver(disciplineSchema(today)),
    mode: "onTouched",
  });
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (entry === undefined) return;
    reset({
      cadetCin: entry?.cadet_cin ?? 0,
      cadetName: entry?.cadet_name ?? "",
      incidentDate: entry?.incident_date?.slice(0, 10) ?? today,
      description: entry?.description ?? "",
      actionTaken: entry?.action_taken ?? "",
    });
  }, [entry, reset, today]);

  const close = () => {
    setSaveError(null);
    onClose();
  };

  const submit = handleSubmit(async (values) => {
    if (!token) return;
    setSaveError(null);
    try {
      const body = disciplinePayload(values);
      if (entry) await editEntry(token, entry.id, body);
      else await logEntry(token, body);
      toast.success(entry ? "Entry updated" : "Entry logged");
      await onSaved();
      close();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : "Couldn't save the entry.");
    }
  });

  const cadetCin = useWatch({ control, name: "cadetCin" });
  const cadetName = useWatch({ control, name: "cadetName" });
  const errors = formState.errors;

  return (
    <ResponsiveDialog open={entry !== undefined} onOpenChange={(o) => !o && close()}>
      <ResponsiveDialogContent className="sm:max-w-lg">
        <ResponsiveDialogHeader>
          <ResponsiveDialogTitle>{entry ? "Edit entry" : "Log an entry"}</ResponsiveDialogTitle>
          <ResponsiveDialogDescription>
            Leave the action blank if nothing has been done yet, and add it later.
          </ResponsiveDialogDescription>
        </ResponsiveDialogHeader>
        <div className="flex flex-col gap-4 px-4 sm:px-0">
          {/* Outside the <form>: the picker's trigger is a plain button, which
              inside a form would submit it. */}
          <Field data-invalid={!!errors.cadetCin || undefined}>
            <FieldLabel>Cadet</FieldLabel>
            <CadetSearchInput
              token={token ?? null}
              selectedCin={cadetCin || null}
              selectedName={cadetName ?? ""}
              onSelect={(cin, name) => {
                setValue("cadetName", name);
                setValue("cadetCin", cin, { shouldValidate: true, shouldTouch: true });
              }}
            />
            <FieldError>{errors.cadetCin?.message}</FieldError>
          </Field>
          <form id="discipline-entry" onSubmit={submit} noValidate className="flex flex-col gap-4">
            <Field data-invalid={!!errors.incidentDate || undefined}>
              <FieldLabel htmlFor="discipline-date">Date it happened</FieldLabel>
              <Input id="discipline-date" type="date" max={today} {...register("incidentDate")} />
              <FieldError>{errors.incidentDate?.message}</FieldError>
            </Field>
            <Field data-invalid={!!errors.description || undefined}>
              <FieldLabel htmlFor="discipline-description">What happened</FieldLabel>
              <Textarea id="discipline-description" rows={4} {...register("description")} />
              <FieldError>{errors.description?.message}</FieldError>
            </Field>
            <Field data-invalid={!!errors.actionTaken || undefined}>
              <FieldLabel htmlFor="discipline-action">Action taken (optional)</FieldLabel>
              <Textarea
                id="discipline-action"
                rows={3}
                placeholder="e.g. spoken to after parade, parents told"
                {...register("actionTaken")}
              />
              <FieldError>{errors.actionTaken?.message}</FieldError>
            </Field>
            <ErrorAlert message={saveError} title="Entry not saved" />
          </form>
        </div>
        <ResponsiveDialogFooter>
          <Button type="button" variant="outline" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form="discipline-entry" disabled={formState.isSubmitting}>
            {formState.isSubmitting ? "Saving…" : entry ? "Save changes" : "Log entry"}
          </Button>
        </ResponsiveDialogFooter>
      </ResponsiveDialogContent>
    </ResponsiveDialog>
  );
}
