"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

import { ConsoleButton } from "@/components/console/ui/ConsoleButton";
import { ConsoleSelect } from "@/components/console/ui/ConsoleSelect";
import { buildPageWindow, PAGE_SIZE_OPTIONS, type PaginationMeta } from "@/lib/http/pagination";

export function ConsolePagination({
  pagination,
  disabled = false,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
}: {
  pagination: PaginationMeta;
  disabled?: boolean;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
}) {
  const { page, pageSize, total, totalPages } = pagination;
  if (total === 0) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(total, page * pageSize);
  const pageItems = buildPageWindow(page, totalPages);

  return (
    <nav aria-label="列表分页导航" className="console-pagination">
      <div className="console-pagination-summary">
        <span>
          共 <strong>{total}</strong> 条，当前第 {start}–{end} 条
        </span>
      </div>

      <div className="console-pagination-controls">
        {onPageSizeChange ? (
          <div className="console-pagination-size">
            <ConsoleSelect
              ariaLabel="每页显示条数"
              disabled={disabled}
              onValueChange={(value) => {
                const parsed = Number.parseInt(value, 10);
                if (Number.isFinite(parsed) && parsed > 0) {
                  onPageSizeChange(parsed);
                }
              }}
              options={pageSizeOptions.map((size) => ({
                value: String(size),
                label: `${size} 条 / 页`,
              }))}
              value={String(pageSize)}
            />
          </div>
        ) : null}

        <div className="console-pagination-pages">
          <ConsoleButton
            aria-label="上一页"
            disabled={disabled || page <= 1}
            onClick={() => onPageChange(page - 1)}
            size="sm"
            variant="ghost"
          >
            <ChevronLeft size={14} />
            上一页
          </ConsoleButton>

          <div className="console-pagination-numbers">
            {pageItems.map((item, index) =>
              item === "ellipsis" ? (
                <span
                  aria-hidden="true"
                  className="console-pagination-ellipsis"
                  key={`ellipsis-${index < 2 ? "start" : "end"}`}
                >
                  …
                </span>
              ) : (
                <button
                  aria-current={item === page ? "page" : undefined}
                  aria-label={`第 ${item} 页`}
                  className="console-pagination-num"
                  disabled={disabled}
                  key={item}
                  onClick={() => {
                    if (item !== page) onPageChange(item);
                  }}
                  type="button"
                >
                  {item}
                </button>
              ),
            )}
          </div>

          <ConsoleButton
            aria-label="下一页"
            disabled={disabled || page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            size="sm"
            variant="ghost"
          >
            下一页
            <ChevronRight size={14} />
          </ConsoleButton>
        </div>
      </div>
    </nav>
  );
}
