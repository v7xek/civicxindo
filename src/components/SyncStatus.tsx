import { Database, CloudOff, RefreshCw, CheckCircle2, AlertTriangle, HardDrive } from "lucide-react";
import { useSync, remoteEnabled, remoteHost } from "@/db/remote";
import { useT } from "@/i18n";
import { formatDate, cn } from "@/lib/utils";

const ICON = { off: HardDrive, connecting: RefreshCw, syncing: RefreshCw, synced: CheckCircle2, offline: CloudOff, error: AlertTriangle };

/** Where the data lives and whether it is in sync. `compact` for the footer. */
export function SyncStatus({ compact, className }: { compact?: boolean; className?: string }) {
  const { t, lang } = useT();
  const { state, lastSync, error } = useSync();
  const Icon = ICON[state];
  const tone = state === "synced" ? "text-approved" : state === "error" ? "text-rejected-ink" : state === "offline" ? "text-review-ink" : "text-muted";
  if (compact)
    return (
      <span className={cn("inline-flex items-center gap-1.5", className)}>
        <Database className="size-3.5" aria-hidden />
        {remoteEnabled ? t(`sync.${state}`) : t("sync.off")}
      </span>
    );
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <span className="icon-tint size-10 shrink-0"><Database className="size-5" aria-hidden /></span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-ink">{remoteEnabled ? t("sync.title_remote") : t("sync.title_local")}</p>
        <p className="text-[13px] text-muted">{remoteEnabled ? `PostgreSQL · ${remoteHost}` : t("sync.local_sub")}</p>
        <p className={cn("mt-1 flex items-center gap-1.5 text-[13px] font-semibold", tone)} role="status" aria-live="polite">
          <Icon className={cn("size-3.5", (state === "syncing" || state === "connecting") && "animate-spin")} aria-hidden />
          {t(`sync.${state}`)}
          {lastSync && state === "synced" && <span className="font-normal text-muted">· {formatDate(lastSync, lang, true)}</span>}
        </p>
        {error && state === "error" && <p className="mt-1 break-words text-xs text-muted">{error}</p>}
      </div>
    </div>
  );
}
