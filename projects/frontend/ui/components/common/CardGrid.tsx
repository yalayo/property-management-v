import React, { useState } from "react";
import { Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Input } from "../ui/input";
import { Skeleton } from "../ui/skeleton";
import { Pagination, PaginationContent, PaginationEllipsis, PaginationItem, PaginationLink, PaginationNext, PaginationPrevious } from "../ui/pagination";

const PAGE_SIZE = 9;

function getPageNumbers(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const pages: (number | "ellipsis")[] = [1];
  if (current > 3) pages.push("ellipsis");
  for (let i = Math.max(2, current - 1); i <= Math.min(total - 1, current + 1); i++) pages.push(i);
  if (current < total - 2) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

type Props = {
  items: any[];
  /** Texts the search field looks through. */
  searchIn: (item: any) => (string | null | undefined)[];
  renderCard: (item: any) => React.ReactNode;
  searchPlaceholder?: string;
  /** Shown instead of the grid when there are no items at all. */
  empty: React.ReactNode;
  /** Button to the right of the search field. */
  action?: React.ReactNode;
  isLoading?: boolean;
};

export default function CardGrid({ items, searchIn, renderCard, searchPlaceholder, empty, action, isLoading = false }: Props) {
  const { t } = useTranslation("common");
  const [requestedPage, setPage] = useState(1);
  const [filterText, setFilterText] = useState("");

  if (isLoading && items.length === 0) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[1, 2, 3].map((i) => <Skeleton key={i} className="h-28 rounded-xl" />)}
      </div>
    );
  }

  if (items.length === 0) {
    return (
      <div className="space-y-4">
        {action && <div className="flex justify-end">{action}</div>}
        {empty}
      </div>
    );
  }

  const query = filterText.trim().toLowerCase();
  const filtered = query
    ? items.filter((item) => searchIn(item).some((text) => text?.toLowerCase().includes(query)))
    : items;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);
  const goTo = (e: React.MouseEvent, target: number) => {
    e.preventDefault();
    if (target >= 1 && target <= totalPages) setPage(target);
  };
  const edgeClass = (disabled: boolean) => (disabled ? "pointer-events-none opacity-50" : "");

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
          <Input
            placeholder={searchPlaceholder ?? t("search")}
            aria-label={searchPlaceholder ?? t("search")}
            value={filterText}
            onChange={(e) => { setFilterText(e.target.value); setPage(1); }}
            className="pl-8"
          />
        </div>
        {action}
      </div>

      {filtered.length === 0 ? (
        <p className="text-center py-10 text-sm text-muted-foreground">{t("noResults")}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(renderCard)}
        </div>
      )}

      {totalPages > 1 && (
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious href="#" onClick={(e) => goTo(e, page - 1)} aria-disabled={page === 1} className={edgeClass(page === 1)} />
            </PaginationItem>
            {getPageNumbers(page, totalPages).map((p, i) => (
              <PaginationItem key={p === "ellipsis" ? `el-${i}` : p}>
                {p === "ellipsis"
                  ? <PaginationEllipsis />
                  : <PaginationLink href="#" isActive={p === page} onClick={(e) => goTo(e, p)}>{p}</PaginationLink>}
              </PaginationItem>
            ))}
            <PaginationItem>
              <PaginationNext href="#" onClick={(e) => goTo(e, page + 1)} aria-disabled={page === totalPages} className={edgeClass(page === totalPages)} />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}
    </div>
  );
}
