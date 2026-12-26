// Reads the file types Import accepts and returns the same shape as a JSON
// export, so text and CSV use the existing preview, conflict and retry steps.

export const IMPORT_ACCEPT = '.json,.csv,.tsv,.txt,.md,application/json,text/csv,text/tab-separated-values,text/plain,text/markdown';

const COLUMNS = Object.freeze({
  title: ['title', 'name'],
  original: ['prompt', 'original', 'text', 'content', 'body'],
  enhanced: ['enhanced'],
  tags: ['tags', 'tag'],
  collection: ['collection', 'folder'],
  notes: ['notes', 'note'],
});

function parseRows(text, separator) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const endCell = () => { row.push(cell); cell = ''; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (char === '"' && !cell.trim()) { cell = ''; quoted = true; }
    else if (char === separator) endCell();
    else if (char === '\n') endRow();
    else cell += char;
  }
  if (quoted) throw new Error('A quotation mark is never closed in this file.');
  if (cell || row.length) endRow();
  return rows;
}

function detectSeparator(text) {
  const header = text.split('\n', 1)[0];
  return [',', ';', '\t'].map((mark) => [mark, header.split(mark).length])
    .reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

function shortTitle(text) {
  const line = text.split('\n').find((value) => value.trim()).trim();
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}

function parseTable(text, separator) {
  const [header = [], ...rows] = parseRows(text, separator);
  const names = header.map((name) => name.trim().toLowerCase());
  const column = Object.fromEntries(Object.entries(COLUMNS).map(([field, aliases]) => (
    [field, aliases.map((alias) => names.indexOf(alias)).find((index) => index >= 0) ?? -1])));
  if (column.original < 0) throw new Error('The file needs a column named Prompt. Title, Tags, Collection and Notes are optional.');
  const library = [];
  rows.forEach((row, index) => {
    if (!row.some((value) => value.trim())) return;
    const read = (field) => (row[column[field]] || '').trim();
    const original = read('original');
    if (!original) throw new Error(`Row ${index + 2} has no prompt text.`);
    const entry = { title: read('title') || shortTitle(original), original };
    const tags = read('tags').split(/[;,|]/).map((tag) => tag.trim()).filter(Boolean);
    if (tags.length) entry.tags = tags;
    for (const field of ['enhanced', 'collection', 'notes']) if (read(field)) entry[field] = read(field);
    library.push(entry);
  });
  if (!library.length) throw new Error('The file has a header but no prompts.');
  const collections = [...new Set(library.map((entry) => entry.collection).filter(Boolean))];
  return collections.length ? { library, collections } : { library };
}

/** Parse one chosen file. JSON is returned untouched for the workspace importer. */
export function parseImportFile(contents, fileName = '') {
  const name = String(fileName || '');
  const extension = /\.([^.]+)$/.exec(name)?.[1].toLowerCase() || 'json';
  if (extension === 'json') return JSON.parse(contents);
  if (!['csv', 'tsv', 'txt', 'md', 'markdown'].includes(extension)) {
    throw new Error('Choose a JSON, CSV, TSV, text or Markdown file.');
  }
  const text = String(contents).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if (!text.trim()) throw new Error('The file is empty.');
  if (text.includes('\u0000')) throw new Error('This is not a text file.');
  if (extension === 'csv' || extension === 'tsv') return parseTable(text, extension === 'tsv' ? '\t' : detectSeparator(text));
  const original = text.trim();
  const heading = extension === 'txt' ? '' : /^#{1,6}\s+(.+)$/m.exec(original)?.[1].trim();
  return { library: [{ title: heading || name.replace(/\.[^.]+$/, '').trim() || shortTitle(original), original }] };
}
