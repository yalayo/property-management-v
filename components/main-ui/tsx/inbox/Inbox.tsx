import React, { useEffect, useState } from "react";
import { Mail, Copy, Check, ArrowLeft } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Skeleton } from "../ui/skeleton";
import { formatDateTime } from "../../lib/date";

type EmailSummary = {
  id: string;
  from?: string;
  subject?: string;
  receivedAt?: number;
};

type EmailFull = EmailSummary & {
  to?: string;
  text?: string;
  html?: string;
};

type Props = {
  address?: string;
  emails?: EmailSummary[];
  isLoading?: boolean;
  selected?: EmailFull | null;
  isLoadingDetail?: boolean;
  onLoad?: () => void;
  onSelect?: (id: string) => void;
  onClearSelected?: () => void;
};

function formatDate(ts?: number): string {
  if (!ts) return "";
  return formatDateTime(ts);
}

export default function Inbox({
  address,
  emails = [],
  isLoading = false,
  selected = null,
  isLoadingDetail = false,
  onLoad,
  onSelect,
  onClearSelected,
}: Props) {
  const { t } = useTranslation("inbox");
  const [copied, setCopied] = useState(false);
  const emailList = emails ?? [];

  useEffect(() => { onLoad?.(); }, []);

  const handleCopy = () => {
    if (!address) return;
    navigator.clipboard?.writeText(address).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  if (selected || isLoadingDetail) {
    return (
      <Card>
        <CardHeader className="flex flex-row items-center gap-2">
          <Button variant="ghost" size="icon" onClick={() => onClearSelected?.()}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <CardTitle className="truncate">{selected?.subject || t("noSubject")}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoadingDetail || !selected ? (
            <div className="space-y-2">
              <Skeleton className="h-4 w-1/2" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : (
            <>
              <div className="text-sm text-muted-foreground mb-4 space-y-1">
                <p><span className="font-medium">{t("from")}:</span> {selected.from}</p>
                <p><span className="font-medium">{t("receivedAt")}:</span> {formatDate(selected.receivedAt)}</p>
              </div>
              {selected.html ? (
                <iframe
                  title={selected.subject || t("noSubject")}
                  sandbox=""
                  srcDoc={selected.html}
                  className="w-full border rounded-md"
                  style={{ minHeight: "400px" }}
                />
              ) : (
                <pre className="whitespace-pre-wrap text-sm">{selected.text || t("noContent")}</pre>
              )}
            </>
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div className="flex items-center gap-2">
          <Mail className="h-5 w-5 text-primary" />
          <CardTitle>{t("title")}</CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground mb-2">{t("description")}</p>
        {address && (
          <div className="flex items-center gap-2 mb-4 p-2 rounded-md border bg-muted/40">
            <code className="text-sm flex-1 truncate">{address}</code>
            <Button variant="outline" size="icon" className="h-7 w-7" onClick={handleCopy}>
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            </Button>
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2">
            {[1, 2, 3].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
          </div>
        ) : emailList.length === 0 ? (
          <div className="text-center py-10">
            <Mail className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
            <p className="text-muted-foreground font-medium">{t("empty")}</p>
            <p className="text-sm text-muted-foreground mt-1">{t("emptyHint")}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {emailList.map((e) => (
              <button
                key={e.id}
                onClick={() => onSelect?.(e.id)}
                className="w-full flex items-center justify-between p-3 border rounded-lg bg-card text-left hover:bg-muted/40 transition-colors"
              >
                <div className="min-w-0">
                  <p className="font-medium truncate">{e.subject || t("noSubject")}</p>
                  <p className="text-xs text-muted-foreground truncate">{e.from}</p>
                </div>
                <span className="text-xs text-muted-foreground shrink-0 ml-2">{formatDate(e.receivedAt)}</span>
              </button>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
