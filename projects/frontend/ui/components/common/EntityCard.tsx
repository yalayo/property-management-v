import React from "react";
import { useTranslation } from "react-i18next";
import { Badge } from "../ui/badge";
import { Card } from "../ui/card";
import { formatDate } from "../../lib/date";
import { leaseLength } from "../../lib/occupancy";

/** Shared look of the apartment, tenant and garage cards: icon, a title that opens the entity, a status badge. */
export function EntityCard({ icon, title, onOpen, badge, children }: {
  icon: React.ReactNode;
  title: string;
  onOpen?: () => void;
  badge: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Card className="overflow-hidden">
      <div className="p-4 flex flex-col gap-3 h-full">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="shrink-0">{icon}</span>
            <button
              type="button"
              className="font-semibold text-lg leading-tight hover:underline hover:text-primary transition-colors text-left break-words min-w-0"
              onClick={onOpen}
            >
              {title}
            </button>
          </div>
          <span className="shrink-0">{badge}</span>
        </div>
        {children}
      </div>
    </Card>
  );
}

export function OccupancyBadge({ occupied }: { occupied: boolean }) {
  const { t } = useTranslation("apartments");
  return (
    <Badge variant={occupied ? "secondary" : "outline"} className={occupied ? "" : "text-green-600 border-green-300"}>
      {occupied ? t("occupied") : t("available")}
    </Badge>
  );
}

/** One line of detail with a small icon in front. */
export function CardLine({ icon: Icon, children, className = "text-muted-foreground" }: {
  icon: React.ComponentType<{ className?: string }>;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-1.5 text-xs ${className}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">{children}</span>
    </div>
  );
}

export function formatEur(value: number): string {
  return `€ ${value.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatArea(value: number): string {
  return `${value.toLocaleString("de-DE", { maximumFractionDigits: 2 })} m²`;
}

export function AmountBox({ rows, total }: { rows?: [string, number][]; total: [string, number] }) {
  return (
    <div className="rounded-md bg-muted/50 px-3 py-2 space-y-1 text-xs">
      {(rows ?? []).map(([label, value]) => (
        <div key={label} className="flex justify-between text-muted-foreground">
          <span>{label}</span>
          <span className="tabular-nums">{formatEur(value)}</span>
        </div>
      ))}
      <div className={`flex justify-between font-semibold ${rows?.length ? "border-t pt-1" : ""}`}>
        <span>{total[0]}</span>
        <span className="tabular-nums">{formatEur(total[1])}</span>
      </div>
    </div>
  );
}

export function LeasePeriod({ tenant }: { tenant: any }) {
  const { t } = useTranslation("tenants");
  if (!tenant["start-date"]) return null;
  const length = leaseLength(tenant);
  const from = formatDate(tenant["start-date"]);
  const duration = !length ? null
    : length.years && length.months ? t("durationYearsMonths", { years: length.years, months: length.months })
    : length.years ? t("durationYears", { count: length.years })
    : length.months ? t("durationMonths", { count: length.months })
    : t("durationLessThanMonth");
  return (
    <div className="space-y-0.5 text-xs">
      <p className="text-muted-foreground">
        {tenant["end-date"] ? t("fromTo", { from, to: formatDate(tenant["end-date"]) }) : t("from", { from })}
        {length && <span className="ml-1 tabular-nums">({t("days", { count: length.days })})</span>}
      </p>
      {duration && <p className="font-medium text-primary">{duration}</p>}
    </div>
  );
}
