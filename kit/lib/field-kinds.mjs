/**
 * Plain words for each kind of field the Wagtail admin shows, and for the formatting options of
 * its rich text fields. The guide's field tables use them, and the guide's "Field types" article
 * should use the same words.
 */
export const KIND_WORDS = {
  text: 'Short text',
  textarea: 'Text',
  richText: 'Rich text',
  blocks: 'Blocks',
  image: 'Image',
  document: 'Document',
  page: 'Link to a page',
  snippet: 'Snippet',
  integer: 'Whole number',
  number: 'Number',
  boolean: 'Tick box',
  date: 'Date',
  datetime: 'Date and time',
  time: 'Time',
  url: 'Web address',
  email: 'Email address',
  choice: 'Choice',
  tags: 'Tags',
  slug: 'Slug',
  rows: 'List of rows',
  json: 'Data (JSON)',
  file: 'File',
  // in blocks only
  struct: 'Group of fields',
  embed: 'Embedded media',
  table: 'Table',
  static: 'Nothing to fill in',
};

/** The plain words for a field from src/data/site/model.json. */
export function kindWords(field) {
  if (field.kind === 'choice' && field.multiple) return 'Choices';
  return KIND_WORDS[field.kind] ?? field.kind;
}

/** Wagtail's rich text features, in plain words. */
export const FEATURE_WORDS = {
  h1: 'Heading 1',
  h2: 'Heading 2',
  h3: 'Heading 3',
  h4: 'Heading 4',
  h5: 'Heading 5',
  h6: 'Heading 6',
  bold: 'Bold',
  italic: 'Italic',
  ol: 'Numbered list',
  ul: 'Bulleted list',
  link: 'Link',
  'document-link': 'Link to a document',
  image: 'Image',
  embed: 'Embedded media',
  hr: 'Horizontal line',
  blockquote: 'Quote',
  code: 'Code',
  superscript: 'Superscript',
  subscript: 'Subscript',
  strikethrough: 'Strikethrough',
  keyboard: 'Keyboard shortcut',
};

/** The plain words for a list of rich text features. */
export function featureWords(features = []) {
  return features.map((f) => FEATURE_WORDS[f] ?? f);
}
