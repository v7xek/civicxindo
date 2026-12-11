import { ArrowRight } from "lucide-react";
import { PLink } from "./PLink";

/** Consistent section heading: small overline, title, optional subtitle and "view all" link. */
export function SectionHeader({ id, overline, title, sub, action }: { id: string; overline?: string; title: string; sub?: string; action?: { to: string; label: string } }) {
  return (
    <div className="mb-5 flex items-end justify-between gap-4">
      <div className="min-w-0">
        {overline && (
          <p className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
            <span className="h-[3px] w-5 rounded-full bg-saffron" aria-hidden />
            {overline}
          </p>
        )}
        <h2 id={id} className="t-scale text-[22px] font-semibold leading-tight tracking-[-0.01em] md:text-[26px]">{title}</h2>
        {sub && <p className="mt-1 max-w-[60ch] text-[15px] text-body">{sub}</p>}
      </div>
      {action && (
        <PLink to={action.to} className="group hidden shrink-0 items-center gap-1 rounded-full px-3 py-1.5 text-sm font-semibold text-info hover:bg-info/10 sm:flex">
          {action.label} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </PLink>
      )}
    </div>
  );
}
