import React, { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { History, Loader2, UserCog } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Badge } from "../ui/badge";

type AuditFact = {
  "tx-id": number;
  "entity-id": string;
  "entity-type"?: string;
  attribute: string;
  added: boolean;
};

type AuditTransaction = {
  "tx-id": number;
  "tx-time": string;
  "tx-meta"?: {
    "actor-email"?: string;
    "actor-id"?: string;
    "org-id"?: string;
    "impersonated-by"?: string;
  };
  facts?: AuditFact[];
};

type Props = {
  transactions?: AuditTransaction[];
  isLoading?: boolean;
  onLoad?: () => void;
};

function formatTime(iso?: string) {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString();
}

function summarizeFacts(facts: AuditFact[] = []) {
  const touched = new Map<string, { entityType?: string; created: boolean }>();
  facts.forEach(f => {
    const key = f["entity-id"];
    const existing = touched.get(key);
    const created = f.added && !existing;
    touched.set(key, { entityType: f["entity-type"] ?? existing?.entityType, created: existing?.created ?? created });
  });
  return Array.from(touched.entries()).map(([entityId, info]) => ({ entityId, ...info }));
}

export default function AuditLog({ transactions = [], isLoading, onLoad }: Props) {
  const { t } = useTranslation("auditLog");

  useEffect(() => {
    if (onLoad) onLoad();
  }, []);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-2 pb-3">
        <History className="h-5 w-5 text-muted-foreground" />
        <CardTitle className="text-base">{t("title")}</CardTitle>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground py-6 justify-center">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("loading")}
          </div>
        ) : transactions.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">{t("empty")}</p>
        ) : (
          <div className="divide-y">
            {transactions.map(tx => {
              const meta = tx["tx-meta"] ?? {};
              const entities = summarizeFacts(tx.facts);
              return (
                <div key={tx["tx-id"]} className="py-2.5 flex items-start gap-3 text-sm">
                  <span className="w-40 shrink-0 text-xs text-muted-foreground tabular-nums pt-0.5">
                    {formatTime(tx["tx-time"])}
                  </span>
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <UserCog className="h-3.5 w-3.5 text-muted-foreground" />
                      <span className="font-medium">{meta["actor-email"] ?? t("unknownActor")}</span>
                      {meta["impersonated-by"] && (
                        <Badge variant="outline" className="text-xs">
                          {t("impersonatedBy", { admin: meta["impersonated-by"] })}
                        </Badge>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {entities.map(e => (
                        <Badge key={e.entityId} variant="secondary" className="text-xs font-normal">
                          {e.created ? t("created", { type: e.entityType ?? "?" }) : t("updated", { type: e.entityType ?? "?" })}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
