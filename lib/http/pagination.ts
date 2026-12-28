export type PaginationMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

export function hasPaginationQuery(searchParams: URLSearchParams): boolean {
  return searchParams.has("page") || searchParams.has("pageSize");
}

export function parsePaginationParams(
  searchParams: URLSearchParams,
  options?: { defaultPageSize?: number; maxPageSize?: number },
): { page: number; pageSize: number } {
  const defaultSize = options?.defaultPageSize ?? DEFAULT_PAGE_SIZE;
  const maxSize = options?.maxPageSize ?? MAX_PAGE_SIZE;

  const rawPage = Number.parseInt(searchParams.get("page") ?? "", 10);
  const rawPageSize = Number.parseInt(searchParams.get("pageSize") ?? "", 10);

  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
  const pageSize =
    Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(rawPageSize, maxSize) : defaultSize;

  return { page, pageSize };
}

export function buildPaginationMeta(total: number, page: number, pageSize: number): PaginationMeta {
  const safeTotal = Math.max(0, total);
  const safePageSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(safeTotal / safePageSize));
  const clampedPage = Math.min(Math.max(1, page), totalPages);

  return {
    page: clampedPage,
    pageSize: safePageSize,
    total: safeTotal,
    totalPages,
  };
}

export function buildPageWindow(
  currentPage: number,
  totalPages: number,
): Array<number | "ellipsis"> {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const clamped = Math.min(Math.max(1, currentPage), totalPages);
  const items: Array<number | "ellipsis"> = [1];

  const start = Math.max(2, clamped - 1);
  const end = Math.min(totalPages - 1, clamped + 1);

  if (start > 2) {
    items.push("ellipsis");
  }
  for (let page = start; page <= end; page += 1) {
    items.push(page);
  }
  if (end < totalPages - 1) {
    items.push("ellipsis");
  }

  items.push(totalPages);
  return items;
}
