import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClassShareLinks,
  buildClassShareUrl,
  groupBooksByClassRows,
  resolveTargetClassSlug,
  // @ts-expect-error Node 24 native TS test import
} from './books-rows.ts';

test('groupBooksByClassRows orders by AcademicClass.order, handles multi-class, no-class More Books, and hides empty classes', () => {
  const books = [
    {
      id: '1',
      slug: 'book-a',
      title: 'Book A (Class 10 + 9)',
      display_order: 2,
      created_at: '2026-01-02T00:00:00Z',
      academic_classes: [
        { id: 'c10', name: 'Class 10', slug: 'class-10', order: 10 },
        { id: 'c9', name: 'Class 9', slug: 'class-9', order: 9 },
        { id: 'c9', name: 'Class 9', slug: 'class-9', order: 9 }, // duplicate class entry must not duplicate book
      ],
    },
    {
      id: '2',
      slug: 'book-b',
      title: 'Book B (Class 6)',
      display_order: 1,
      created_at: '2026-01-01T00:00:00Z',
      academic_classes: [{ id: 'c6', name: 'Class 6', slug: 'class-6', order: 6 }],
    },
    {
      id: '3',
      slug: 'book-c',
      title: 'Book C (Class 9 first)',
      display_order: 1,
      created_at: '2026-01-01T00:00:00Z',
      academic_classes: [{ id: 'c9', name: 'Class 9', slug: 'class-9', order: 9 }],
    },
    {
      id: '4',
      slug: 'book-none',
      title: 'General Book',
      display_order: 1,
      created_at: '2026-01-01T00:00:00Z',
      academic_classes: [],
    },
  ];

  const rows = groupBooksByClassRows(books);
  assert.deepEqual(
    rows.map((r) => r.slug),
    ['class-6', 'class-9', 'class-10', 'more-books']
  );

  // Class 9 has Book C (display_order 1) then Book A (display_order 2), no duplicates
  assert.deepEqual(
    rows[1].books.map((b) => b.slug),
    ['book-c', 'book-a']
  );

  // Multi-class book appears in both Class 9 and Class 10
  assert.deepEqual(
    rows[2].books.map((b) => b.slug),
    ['book-a']
  );

  // Unassigned book goes into More Books at the end
  assert.equal(rows[3].name, 'More Books');
  assert.deepEqual(
    rows[3].books.map((b) => b.slug),
    ['book-none']
  );
});

test('buildClassShareUrl and buildClassShareLinks construct valid encoded URLs', () => {
  const url = buildClassShareUrl('https://www.adepteduverse.com/', 'class-10');
  assert.equal(url, 'https://www.adepteduverse.com/books?class=class-10');

  const links = buildClassShareLinks('Class 10 Books | Adept Eduverse', url);
  assert.ok(links.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(links.whatsapp.includes(encodeURIComponent(url)));
  assert.ok(links.gmail.startsWith('https://mail.google.com/mail/?view=cm&su='));
  assert.ok(links.email.startsWith('mailto:?subject='));
  assert.ok(links.telegram.startsWith('https://t.me/share/url?url='));
  assert.ok(links.x.startsWith('https://twitter.com/intent/tweet?text='));
});

test('resolveTargetClassSlug ignores invalid ?class= values without error', () => {
  const rows = groupBooksByClassRows([
    {
      id: '1',
      slug: 'b1',
      title: 'B1',
      academic_classes: [{ id: 'c10', name: 'Class 10', slug: 'class-10', order: 10 }],
    },
  ]);

  assert.equal(resolveTargetClassSlug(rows, 'class-10'), 'class-10');
  assert.equal(resolveTargetClassSlug(rows, 'non-existent-class'), null);
  assert.equal(resolveTargetClassSlug(rows, ''), null);
  assert.equal(resolveTargetClassSlug(rows, null), null);
});
