import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildClassShareLinks,
  buildClassShareUrl,
  resolveTargetClassSlug,
  splitBooksIntoRowsAndAvailable,
  // @ts-expect-error Node 24 native TS test import
} from './books-rows.ts';

test('splitBooksIntoRowsAndAvailable orders 12 -> 6, puts unassigned in Available only, and checks counts', () => {
  const books = [
    {
      id: '1',
      slug: 'book-6',
      title: 'Class 6 Book',
      display_order: 1,
      academic_classes: [{ id: 'c6', name: 'Class 6', slug: 'class-6', order: 1 }],
    },
    {
      id: '2',
      slug: 'book-12',
      title: 'Class 12 Book',
      display_order: 1,
      academic_classes: [{ id: 'c12', name: 'Class 12', slug: 'class-12', order: 7 }],
    },
    {
      id: '3',
      slug: 'book-9-10',
      title: 'Multi Class 9 & 10',
      display_order: 2,
      academic_classes: [
        { id: 'c9', name: 'Class 9', slug: 'class-9', order: 4 },
        { id: 'c10', name: 'Class 10', slug: 'class-10', order: 5 },
      ],
    },
    {
      id: '4',
      slug: 'book-foundation',
      title: 'Foundation Book',
      display_order: 1,
      academic_classes: [{ id: 'cf', name: 'Foundation', slug: 'foundation', order: 2 }],
    },
    {
      id: '5',
      slug: 'book-unassigned',
      title: 'Unassigned Book',
      class_label: 'CBSE Class X', // must NOT be guessed from class_label
      display_order: 1,
      academic_classes: [],
    },
  ];

  const { classRows, availableBooks } = splitBooksIntoRowsAndAvailable(books);

  // Row order: 12 -> 10 -> 9 -> 6 -> Foundation (no More Books row)
  assert.deepEqual(
    classRows.map((r) => r.slug),
    ['class-12', 'class-10', 'class-9', 'class-6', 'foundation']
  );

  // Counts match
  assert.deepEqual(
    classRows.map((r) => r.books.length),
    [1, 1, 1, 1, 1]
  );

  // A book with a class appears only in its row, NOT in Available
  assert.equal(
    availableBooks.some((b) => b.slug === 'book-6' || b.slug === 'book-9-10'),
    false
  );

  // A book with no class appears only in Available
  assert.deepEqual(
    availableBooks.map((b) => b.slug),
    ['book-unassigned']
  );
});

test('buildClassShareUrl and buildClassShareLinks construct valid encoded URLs', () => {
  const url = buildClassShareUrl('https://www.adepteduverse.com/', 'class-10');
  assert.equal(url, 'https://www.adepteduverse.com/books?class=class-10');

  const links = buildClassShareLinks('Class 10 Books | Adept Eduverse', url);
  assert.ok(links.whatsapp.startsWith('https://wa.me/?text='));
  assert.ok(links.gmail.startsWith('https://mail.google.com/mail/?view=cm&su='));
  assert.ok(links.email.startsWith('mailto:?subject='));
  assert.ok(links.telegram.startsWith('https://t.me/share/url?url='));
  assert.ok(links.x.startsWith('https://twitter.com/intent/tweet?text='));
});

test('resolveTargetClassSlug ignores invalid ?class= values silently', () => {
  const { classRows } = splitBooksIntoRowsAndAvailable([
    {
      id: '1',
      slug: 'b1',
      title: 'B1',
      academic_classes: [{ id: 'c10', name: 'Class 10', slug: 'class-10', order: 5 }],
    },
  ]);

  assert.equal(resolveTargetClassSlug(classRows, 'class-10'), 'class-10');
  assert.equal(resolveTargetClassSlug(classRows, 'invalid-slug'), null);
  assert.equal(resolveTargetClassSlug(classRows, ''), null);
  assert.equal(resolveTargetClassSlug(classRows, null), null);
});
