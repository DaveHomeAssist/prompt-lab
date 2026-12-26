import { describe, expect, it } from 'vitest';
import { parseImportFile } from '../lib/textImport.js';

describe('parseImportFile', () => {
  it('leaves JSON exactly as before', () => {
    expect(parseImportFile('{"library":[]}', 'backup.json')).toEqual({ library: [] });
    expect(parseImportFile('[]', '')).toEqual([]);
    expect(() => parseImportFile('{broken', 'bad.json')).toThrow();
  });

  it('turns a text file into one prompt named after the file', () => {
    expect(parseImportFile('\uFEFFWrite a poem.\r\nKeep it short.\r\n', 'My poem.TXT')).toEqual({
      library: [{ title: 'My poem', original: 'Write a poem.\nKeep it short.' }],
    });
  });

  it('names a Markdown prompt after its first heading and keeps the whole text', () => {
    expect(parseImportFile('# Release notes\n\nSummarize {{changes}}.', 'x.md').library).toEqual([
      { title: 'Release notes', original: '# Release notes\n\nSummarize {{changes}}.' },
    ]);
  });

  it('refuses an empty or binary text file', () => {
    expect(() => parseImportFile('  \n', 'a.txt')).toThrow('The file is empty.');
    expect(() => parseImportFile('PK\u0000\u0001', 'a.txt')).toThrow('not a text file');
  });

  it('reads quoted commas, quotes and line breaks in a CSV', () => {
    const csv = 'Title,Prompt,Tags,Collection,Notes\r\n"Hello, world","Say ""hi""\r\nthen stop",Code; Writing,Work,Mine\r\n\r\nSecond,Do it,,,\r\n';
    expect(parseImportFile(csv, 'p.csv')).toEqual({
      library: [
        { title: 'Hello, world', original: 'Say "hi"\nthen stop', tags: ['Code', 'Writing'], collection: 'Work', notes: 'Mine' },
        { title: 'Second', original: 'Do it' },
      ],
      collections: ['Work'],
    });
  });

  it('accepts semicolon and tab separated files, and an enhanced column', () => {
    expect(parseImportFile('name;original;enhanced\nA;raw;better', 'a.csv').library).toEqual([{ title: 'A', original: 'raw', enhanced: 'better' }]);
    expect(parseImportFile('title\ttext\nA\tone, two', 'a.tsv').library).toEqual([{ title: 'A', original: 'one, two' }]);
  });

  it('names an untitled row after the start of its prompt', () => {
    expect(parseImportFile('prompt\nTranslate this text', 'a.csv').library[0].title).toBe('Translate this text');
  });

  it('explains what is wrong with a CSV it cannot use', () => {
    expect(() => parseImportFile('a,b\n1,2', 'a.csv')).toThrow('needs a column named Prompt');
    expect(() => parseImportFile('title,prompt\nA,', 'a.csv')).toThrow('Row 2 has no prompt text');
    expect(() => parseImportFile('title,prompt\nA,"open', 'a.csv')).toThrow('quotation mark');
    expect(() => parseImportFile('title,prompt\n', 'a.csv')).toThrow('no prompts');
  });

  it('refuses other file types by name', () => {
    expect(() => parseImportFile('x', 'a.docx')).toThrow('Choose a JSON, CSV, TSV, text or Markdown file.');
  });
});
