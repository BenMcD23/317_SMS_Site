"use client";

import { use, useRef, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { API_BASE } from "@/lib/config";
import { apiFetch } from "@/lib/api-fetch";
import { useApiQuery } from "@/lib/use-api-query";
import { PageHeader } from "@317/ui-common/components/page-header";
import { Badge } from "@317/ui-common/components/ui/badge";
import { Button } from "@317/ui-common/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@317/ui-common/components/ui/card";
import { Skeleton } from "@317/ui-common/components/ui/skeleton";
import { Textarea } from "@317/ui-common/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  ResponsiveDialog,
  ResponsiveDialogContent,
  ResponsiveDialogDescription,
  ResponsiveDialogFooter,
  ResponsiveDialogHeader,
  ResponsiveDialogTitle,
  ResponsiveDialogTrigger,
} from "@317/ui-common/components/responsive-dialog";
import {
  ArrowLeft,
  Download,
  Send,
  Check,
  X,
  Loader2,
  Upload,
  Trash2,
  FileText,
  CircleDollarSign,
  BadgePoundSterling,
  Undo2,
  Pencil,
} from "lucide-react";
import {
  type CommitteeRequestDetail,
  STATUS_LABELS,
  STATUS_STYLE,
  formatGBP,
  formatDateTime,
} from "@/lib/committee";
import { ErrorAlert } from "@317/ui-common/components/error-alert";
import { usePrivateText } from "@/components/private";
import { EditCommitteeRequestDialog } from "@/components/committee/edit-request-dialog";

const RECEIPT_ACCEPT = "image/png,image/jpeg,application/pdf";
const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;

interface BankProfile {
  bank_account_name: string;
  bank_sort_code: string;
  bank_account_number: string;
}

export default function CommitteeRequestDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data: session } = useSession();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [busy, setBusy] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const {
    data: req,
    isLoading,
    error,
  } = useApiQuery<CommitteeRequestDetail>(["committee-request", id], `/committee-requests/${id}`);

  // Requester's own bank details — gates the "Send for payment" button.
  const { data: bank } = useApiQuery<BankProfile>(["user-profile"], "/settings/user-profile");
  const hasBankDetails = !!(bank?.bank_account_name && bank?.bank_sort_code && bank?.bank_account_number);

  const token = session?.id_token;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["committee-request", id] });
    queryClient.invalidateQueries({ queryKey: ["committee-requests"] });
    queryClient.invalidateQueries({ queryKey: ["oc-dashboard"] });
  };

  const action = async (label: string, path: string, body?: unknown, success?: string) => {
    if (!token) return;
    setBusy(label);
    try {
      const res = await apiFetch(`${API_BASE}/committee-requests/${id}/${path}`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.detail ?? "Action failed.");
        return false;
      }
      toast.success(success ?? "Done.");
      refresh();
      return true;
    } catch {
      toast.error("Server unreachable.");
      return false;
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async () => {
    if (!token || !req) return;
    setBusy("pdf");
    try {
      const res = await apiFetch(`${API_BASE}/committee-requests/${id}/pdf`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        toast.error("Couldn't download PDF.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${req.reference}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Server unreachable.");
    } finally {
      setBusy(null);
    }
  };

  const viewReceipt = async (receiptId: number) => {
    if (!token) return;
    try {
      const res = await apiFetch(`${API_BASE}/committee-requests/${id}/receipts/${receiptId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        toast.error("Couldn't open receipt.");
        return;
      }
      const blob = await res.blob();
      window.open(URL.createObjectURL(blob), "_blank");
    } catch {
      toast.error("Server unreachable.");
    }
  };

  const uploadReceipts = async (files: FileList) => {
    if (!token) return;
    const chosen = Array.from(files);
    for (const f of chosen) {
      if (f.size > MAX_RECEIPT_BYTES) {
        toast.error(`${f.name}: each receipt must be under 10 MB.`);
        return;
      }
    }
    setBusy("upload");
    try {
      const form = new FormData();
      chosen.forEach((f) => form.append("files", f));
      const res = await apiFetch(`${API_BASE}/committee-requests/${id}/receipts`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.detail ?? "Upload failed.");
        return;
      }
      toast.success("Receipts uploaded.");
      refresh();
    } catch {
      toast.error("Server unreachable.");
    } finally {
      setBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const deleteReceipt = async (receiptId: number) => {
    if (!token) return;
    setBusy(`del-${receiptId}`);
    try {
      const res = await apiFetch(`${API_BASE}/committee-requests/${id}/receipts/${receiptId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.detail ?? "Delete failed.");
        return;
      }
      toast.success("Receipt removed.");
      refresh();
    } catch {
      toast.error("Server unreachable.");
    } finally {
      setBusy(null);
    }
  };

  if (isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <Skeleton className="h-9 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }
  if (error || !req) {
    return (
      <div className="mx-auto w-full max-w-3xl">
        <ErrorAlert message={error?.message ?? "Request not found."} />
        <Button asChild variant="ghost" size="sm" className="mt-2">
          <Link href="/squadron/committee-requests">
            <ArrowLeft /> Back to requests
          </Link>
        </Button>
      </div>
    );
  }

  const style = STATUS_STYLE[req.status];
  const isOc = req.can_approve;
  const isRequester = req.is_requester;

  const ocHasActions = isOc && ["submitted", "sent_to_committee", "sent_for_payment"].includes(req.status);
  // Matches the API: a paid or withdrawn request is a closed record.
  const canEdit = isOc && req.status !== "paid" && req.status !== "withdrawn";
  const requesterHasActions = isRequester && req.status !== "paid" && req.status !== "withdrawn";
  const showActions = ocHasActions || requesterHasActions;

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <PageHeader
        title={
          <span className="flex items-center gap-3">
            {req.reference}
            <Badge variant={style.variant} className={style.className}>
              {STATUS_LABELS[req.status]}
            </Badge>
          </span>
        }
        description={req.title}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && (
              <Button variant="outline" size="sm" onClick={() => setEditOpen(true)}>
                <Pencil /> Edit
              </Button>
            )}
            <Button variant="outline" size="sm" onClick={downloadPdf} disabled={busy === "pdf"}>
              {busy === "pdf" ? <Loader2 className="animate-spin" /> : <Download />} PDF
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/squadron/committee-requests">
                <ArrowLeft /> Back
              </Link>
            </Button>
          </div>
        }
      />

      {/* Actions */}
      {showActions && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Actions</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {isOc && req.status === "submitted" && (
              <Button
                size="sm"
                disabled={busy !== null}
                onClick={() =>
                  action("send", "send-to-committee", undefined, "Approved and sent to the committee.")
                }
              >
                {busy === "send" ? <Loader2 className="animate-spin" /> : <Send />} Approve / Send to
                Committee
              </Button>
            )}
            {isOc && req.status === "sent_to_committee" && (
              <Button
                size="sm"
                disabled={busy !== null}
                onClick={() =>
                  action(
                    "approve",
                    "approve",
                    undefined,
                    "Committee approval recorded. The requester has been told."
                  )
                }
              >
                {busy === "approve" ? <Loader2 className="animate-spin" /> : <Check />} Committee Approved
              </Button>
            )}
            {isOc && (req.status === "submitted" || req.status === "sent_to_committee") && (
              <ResponsiveDialog open={rejectOpen} onOpenChange={setRejectOpen}>
                <ResponsiveDialogTrigger asChild>
                  <Button size="sm" variant="destructive" disabled={busy !== null}>
                    <X /> {req.status === "submitted" ? "Reject" : "Committee Rejected"}
                  </Button>
                </ResponsiveDialogTrigger>
                <ResponsiveDialogContent>
                  <ResponsiveDialogHeader>
                    <ResponsiveDialogTitle>
                      {req.status === "submitted" ? "Reject" : "Record committee rejection for"}{" "}
                      {req.reference}
                    </ResponsiveDialogTitle>
                    <ResponsiveDialogDescription>
                      The requester will be emailed. Add an optional reason.
                    </ResponsiveDialogDescription>
                  </ResponsiveDialogHeader>
                  <Textarea
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Reason (optional)"
                    rows={3}
                  />
                  <ResponsiveDialogFooter>
                    <Button variant="ghost" onClick={() => setRejectOpen(false)}>
                      Cancel
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={busy !== null}
                      onClick={async () => {
                        const ok = await action(
                          "reject",
                          "reject",
                          { reason: rejectReason },
                          "Request rejected."
                        );
                        if (ok) {
                          setRejectOpen(false);
                          setRejectReason("");
                        }
                      }}
                    >
                      {busy === "reject" ? <Loader2 className="animate-spin" /> : null} Reject
                    </Button>
                  </ResponsiveDialogFooter>
                </ResponsiveDialogContent>
              </ResponsiveDialog>
            )}
            {isOc && req.status === "sent_for_payment" && (
              <Button
                size="sm"
                disabled={busy !== null}
                onClick={() => action("paid", "mark-paid", undefined, "Marked as paid.")}
              >
                {busy === "paid" ? <Loader2 className="animate-spin" /> : <BadgePoundSterling />} Mark paid
              </Button>
            )}
            {isRequester && req.status === "approved" && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept={RECEIPT_ACCEPT}
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    if (e.target.files?.length) uploadReceipts(e.target.files);
                  }}
                />
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => fileInputRef.current?.click()}
                >
                  {busy === "upload" ? <Loader2 className="animate-spin" /> : <Upload />} Upload receipts
                </Button>
                <Button
                  size="sm"
                  disabled={busy !== null || req.receipts.length === 0 || !hasBankDetails}
                  onClick={() =>
                    action("pay", "send-for-payment", undefined, "Sent to committee for payment.")
                  }
                >
                  {busy === "pay" ? <Loader2 className="animate-spin" /> : <CircleDollarSign />} Send for
                  payment
                </Button>
              </>
            )}

            {/* Requester can withdraw from any non-terminal state. */}
            {isRequester && req.status !== "paid" && req.status !== "withdrawn" && (
              <ResponsiveDialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
                <ResponsiveDialogTrigger asChild>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy !== null}
                    className="text-muted-foreground"
                  >
                    <Undo2 /> Withdraw
                  </Button>
                </ResponsiveDialogTrigger>
                <ResponsiveDialogContent>
                  <ResponsiveDialogHeader>
                    <ResponsiveDialogTitle>Withdraw request {req.reference}?</ResponsiveDialogTitle>
                    <ResponsiveDialogDescription>
                      This cancels the request and tells the OC. This cannot be undone.
                    </ResponsiveDialogDescription>
                  </ResponsiveDialogHeader>
                  <ResponsiveDialogFooter>
                    <Button variant="ghost" onClick={() => setWithdrawOpen(false)}>
                      Keep it
                    </Button>
                    <Button
                      variant="destructive"
                      disabled={busy !== null}
                      onClick={async () => {
                        const ok = await action("withdraw", "withdraw", undefined, "Request withdrawn.");
                        if (ok) setWithdrawOpen(false);
                      }}
                    >
                      {busy === "withdraw" ? <Loader2 className="animate-spin" /> : null} Withdraw
                    </Button>
                  </ResponsiveDialogFooter>
                </ResponsiveDialogContent>
              </ResponsiveDialog>
            )}

            {isRequester && req.status === "approved" && !hasBankDetails && (
              <p className="text-warning w-full text-xs">
                Add your bank details in{" "}
                <Link href="/settings" className="underline underline-offset-2">
                  Settings
                </Link>{" "}
                before sending for payment.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Items */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Details</CardTitle>
        </CardHeader>
        <CardContent>
          {req.justification && (
            <div className="mb-4">
              <p className="text-muted-foreground text-xs">Justification</p>
              <p className="text-sm whitespace-pre-wrap">{req.justification}</p>
            </div>
          )}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Item</TableHead>
                <TableHead className="text-right">Qty</TableHead>
                <TableHead className="text-right">Unit cost</TableHead>
                <TableHead className="text-right">Total</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {req.items.map((item, i) => (
                <TableRow key={i}>
                  <TableCell className="whitespace-normal">
                    {item.description}
                    {item.details && (
                      <p className="text-muted-foreground mt-0.5 text-xs whitespace-pre-wrap">
                        {item.details}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="text-right">{item.quantity}</TableCell>
                  <TableCell className="text-right">{formatGBP(item.unit_cost)}</TableCell>
                  <TableCell className="text-right">{formatGBP(item.cost)}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell colSpan={3}>Total</TableCell>
                <TableCell className="text-right">{formatGBP(req.total)}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
          {req.status === "rejected" && req.rejection_reason && (
            <div className="border-destructive/30 bg-destructive/10 text-destructive mt-4 rounded-md border px-3 py-2 text-sm">
              <span className="font-medium">Rejected: </span>
              {req.rejection_reason}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Receipts */}
      {(req.receipts.length > 0 || (isRequester && req.status === "approved")) && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Receipts</CardTitle>
          </CardHeader>
          <CardContent>
            {req.receipts.length === 0 ? (
              <p className="text-muted-foreground text-sm">No receipts uploaded yet.</p>
            ) : (
              <ul className="flex flex-col divide-y">
                {req.receipts.map((rec) => (
                  <li key={rec.id} className="flex items-center gap-2 py-2">
                    <FileText className="text-muted-foreground size-4 shrink-0" />
                    <button
                      onClick={() => viewReceipt(rec.id)}
                      className="flex-1 truncate text-left text-sm hover:underline"
                    >
                      {rec.filename}
                    </button>
                    {isRequester && req.status === "approved" && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => deleteReceipt(rec.id)}
                        disabled={busy === `del-${rec.id}`}
                        aria-label="Delete receipt"
                      >
                        {busy === `del-${rec.id}` ? (
                          <Loader2 className="animate-spin" />
                        ) : (
                          <Trash2 className="text-muted-foreground" />
                        )}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      )}

      {/* Timeline */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">History</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <TimelineRow label="Submitted" who={req.requester_email} when={req.created_at} />
          <TimelineRow
            label="Sent to committee"
            who={req.sent_to_committee_by}
            when={req.sent_to_committee_at}
          />
          {req.status === "rejected" ? (
            <TimelineRow label="Rejected" who={req.decided_by} when={req.decided_at} />
          ) : (
            <TimelineRow label="Committee approved" who={req.decided_by} when={req.decided_at} />
          )}
          <TimelineRow label="Sent for payment" who={req.requester_email} when={req.sent_for_payment_at} />
          <TimelineRow label="Paid" who={req.paid_marked_by} when={req.paid_at} />
          {req.withdrawn_at && (
            <TimelineRow label="Withdrawn" who={req.withdrawn_by} when={req.withdrawn_at} />
          )}
        </CardContent>
      </Card>

      {canEdit && (
        <EditCommitteeRequestDialog
          req={req}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSaved={(saved) => {
            queryClient.setQueryData(["committee-request", id], saved);
            refresh();
            toast.success("Request updated.");
          }}
        />
      )}
    </div>
  );
}

function TimelineRow({ label, who, when }: { label: string; who: string | null; when: string | null }) {
  const privateText = usePrivateText();
  const done = !!when;
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className={done ? "font-medium" : "text-muted-foreground"}>{label}</span>
      <span className="text-muted-foreground text-right text-xs">
        {done ? (
          <>
            {formatDateTime(when)}
            {who ? ` · ${privateText(who)}` : ""}
          </>
        ) : (
          "—"
        )}
      </span>
    </div>
  );
}
