import type { BookItem } from '@/components/books/BookPurchaseModal';

export interface BookClassRow {
  slug: string;
  name: string;
  order: number;
  isMoreBooks: boolean;
  books: BookItem[];
}

export type BookSortBy = 'featured' | 'price-low' | 'price-high' | 'discount';

function sortBooksInRow(books: BookItem[], sortBy: BookSortBy): BookItem[] {
  return [...books].sort((a, b) => {
    const priceA = Number(a.digital_price ?? a.digitalPrice ?? 299);
    const priceB = Number(b.digital_price ?? b.digitalPrice ?? 299);
    const origA = Number(a.original_price ?? a.originalPrice ?? 499);
    const origB = Number(b.original_price ?? b.originalPrice ?? 499);
    const discA = origA - priceA;
    const discB = origB - priceB;

    if (sortBy === 'price-low') return priceA - priceB;
    if (sortBy === 'price-high') return priceB - priceA;
    if (sortBy === 'discount') return discB - discA;

    const orderDiff = Number(a.display_order ?? 0) - Number(b.display_order ?? 0);
    if (orderDiff !== 0) return orderDiff;

    const timeA = a.created_at ? Date.parse(a.created_at) : 0;
    const timeB = b.created_at ? Date.parse(b.created_at) : 0;
    return timeA - timeB;
  });
}

export function groupBooksByClassRows(
  books: BookItem[],
  sortBy: BookSortBy = 'featured'
): BookClassRow[] {
  const rowMap = new Map<string, BookClassRow>();
  const seenPerRow = new Map<string, Set<string>>();

  const addBookToRow = (
    slug: string,
    name: string,
    order: number,
    isMoreBooks: boolean,
    book: BookItem
  ) => {
    const bookKey = String(book.slug || book.id || book.title);
    let row = rowMap.get(slug);
    if (!row) {
      row = { slug, name, order, isMoreBooks, books: [] };
      rowMap.set(slug, row);
      seenPerRow.set(slug, new Set());
    }
    const seen = seenPerRow.get(slug)!;
    if (!seen.has(bookKey)) {
      seen.add(bookKey);
      row.books.push(book);
    }
  };

  for (const book of books) {
    const classes = Array.isArray(book.academic_classes) ? book.academic_classes : [];
    if (classes.length === 0) {
      addBookToRow('more-books', 'More Books', Number.MAX_SAFE_INTEGER, true, book);
    } else {
      for (const cls of classes) {
        if (!cls || !cls.slug) continue;
        addBookToRow(
          cls.slug,
          cls.name,
          typeof cls.order === 'number' ? cls.order : 0,
          false,
          book
        );
      }
    }
  }

  return Array.from(rowMap.values())
    .filter((row) => row.books.length > 0)
    .sort((a, b) => {
      if (a.isMoreBooks !== b.isMoreBooks) return a.isMoreBooks ? 1 : -1;
      if (a.order !== b.order) return a.order - b.order;
      return a.name.localeCompare(b.name);
    })
    .map((row) => ({
      ...row,
      books: sortBooksInRow(row.books, sortBy),
    }));
}

export function buildClassShareUrl(origin: string, classSlug: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  return `${cleanOrigin}/books?class=${encodeURIComponent(classSlug)}`;
}

export function buildClassShareLinks(title: string, shareUrl: string) {
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title} ${shareUrl}`)}`,
    gmail: `https://mail.google.com/mail/?view=cm&su=${encodeURIComponent(title)}&body=${encodeURIComponent(shareUrl)}`,
    email: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(shareUrl)}`,
    telegram: `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(title)}`,
    x: `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(shareUrl)}`,
  };
}

export function resolveTargetClassSlug(
  rows: BookClassRow[],
  rawClassParam: string | null | undefined
): string | null {
  const clean = (rawClassParam || '').trim();
  if (!clean) return null;
  const matched = rows.find((r) => r.slug === clean);
  return matched ? matched.slug : null;
}
