"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Loader2 } from "lucide-react";

import { API_BASE } from "@/lib/config";
import { apiRequest } from "@/lib/api-fetch";
import type { CommitteeRequestDetail } from "@/lib/committee";
import {
  type CommitteeRequestForm,
  committeeRequestSchema,
  emptyRequest,
  formToPayload,
} from "@/lib/committee-form";
import { CommitteeRequestFields } from "@/components/committee/request-fields";
import { PageHeader } from "@317/ui-common/components/page-header";
import { Button } from "@317/ui-common/components/ui/button";

export default function NewCommitteeRequestPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const form = useForm<CommitteeRequestForm>({
    resolver: zodResolver(committeeRequestSchema),
    defaultValues: emptyRequest(),
    mode: "onTouched",
  });

  const submit = form.handleSubmit(async (values) => {
    if (!session?.id_token) {
      toast.error("You're signed out. Sign in again.");
      return;
    }
    try {
      const created = await apiRequest<CommitteeRequestDetail>(
        session.id_token,
        `${API_BASE}/committee-requests`,
        { method: "POST", body: formToPayload(values) },
        "Couldn't submit request."
      );
      queryClient.invalidateQueries({ queryKey: ["committee-requests"] });
      toast.success(`Request ${created.reference} submitted. The OC has been told.`);
      router.push(`/squadron/committee-requests/${created.id}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't submit request.");
    }
  });

  const submitting = form.formState.isSubmitting;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-16">
      <PageHeader
        title="New Committee Request"
        description="Ask to buy something. The OC gets a PDF by email to approve."
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href="/squadron/committee-requests">
              <ArrowLeft /> Back
            </Link>
          </Button>
        }
      />

      <form onSubmit={submit} noValidate className="flex flex-col gap-6">
        <CommitteeRequestFields form={form} idPrefix="new" />
        <Button type="submit" className="h-10 w-full" disabled={submitting}>
          {submitting ? <Loader2 className="animate-spin" /> : null}
          {submitting ? "Submitting…" : "Submit request"}
        </Button>
      </form>
    </div>
  );
}
