import { describe, expect, it } from 'vitest';
import {
  classifyContent,
  containsNumber,
  containsOrdinalProvision,
  extractNumbers,
  numberToWords,
  referencedOrdinals,
  splitSentences,
  stripRunningHeaders,
} from '../src/services/textStructure.js';

describe('classifyContent', () => {
  it('flags dotted index entries as index', () => {
    const text =
      'Habeas corpus. The privilege of the writ shall not be suspended. [Amendments] ........ 1 9 2 ' +
      'Impeachment. The House has the sole power of. ................ 1 2 5 ' +
      'Judgment in cases of. ........................................ 1 3 7';
    expect(classifyContent(text)).toBe('index');
  });

  it('keeps ordinary prose as primary', () => {
    const text =
      'The Senate of the United States shall be composed of two Senators from each State. ' +
      'Each Senator shall have one Vote. They shall be divided equally into three Classes.';
    expect(classifyContent(text)).toBe('primary');
  });

  it('treats short non-sentence fragments as front matter', () => {
    expect(classifyContent('HOUSE OF REPRESENTATIVES\nDOCUMENT No. 110-50\nThe Constitution of the United States')).toBe('frontmatter');
  });
});

describe('stripRunningHeaders', () => {
  it('removes page furniture repeated across pages but keeps content', () => {
    const pages = [
      'VerDate Aug 31 2005 11:19 Dec 10, 2007 Jkt 036932 Frm 00007\nCONSTITUTION OF THE UNITED STATES 2\nARTICLE I. Section one text here.',
      'VerDate Aug 31 2005 11:20 Dec 10, 2007 Jkt 036932 Frm 00008\nCONSTITUTION OF THE UNITED STATES 3\nSection two continues with different words.',
      'VerDate Aug 31 2005 11:21 Dec 10, 2007 Jkt 036932 Frm 00009\nCONSTITUTION OF THE UNITED STATES 4\nSection three ends the page.',
    ];
    const cleaned = stripRunningHeaders(pages);
    for (const page of cleaned) {
      expect(page).not.toMatch(/VerDate/);
      expect(page).not.toMatch(/CONSTITUTION OF THE UNITED STATES/);
    }
    expect(cleaned[0]).toContain('ARTICLE I. Section one text here.');
    expect(cleaned[2]).toContain('Section three ends the page.');
  });

  it('leaves documents with fewer than three pages untouched', () => {
    const pages = ['same header\nbody one', 'same header\nbody two'];
    expect(stripRunningHeaders(pages)).toEqual(pages);
  });
});

describe('ordinal references', () => {
  it('maps amendment ordinals to roman numerals', () => {
    expect(referencedOrdinals('What does the Eighth Amendment prohibit?')).toEqual(['VIII']);
    expect(referencedOrdinals('Under the 14th amendment, who counts?')).toEqual(['XIV']);
    expect(referencedOrdinals('What does Article V require?')).toEqual(['V']);
    expect(referencedOrdinals('How long is a Senator term?')).toEqual([]);
  });

  it('detects provision headings with the referenced numeral', () => {
    expect(containsOrdinalProvision('ARTICLE [VIII.] Excessive bail shall not be required.', ['VIII'])).toBe(true);
    expect(containsOrdinalProvision('ARTICLE [V.] The Congress shall propose Amendments.', ['VIII'])).toBe(false);
  });
});

describe('helpers', () => {
  it('extracts numbers but ignores citation markers and list ordinals', () => {
    expect(extractNumbers('The fee [1] is 2500 pounds [2], due in 1995.')).toEqual(['2500', '1995']);
    expect(extractNumbers('Two modes: (1) legislatures, (2) conventions.')).toEqual([]);
  });

  it('matches figures written as words or digits, with word boundaries', () => {
    expect(numberToWords(25)).toBe('twenty five');
    expect(numberToWords(35)).toBe('thirty five');
    expect(containsNumber('attained to the Age of twenty five Years', '25')).toBe(true);
    expect(containsNumber('the fee is 2500 pounds', '2500')).toBe(true);
    // "25" must not match inside "2500".
    expect(containsNumber('the fee is 2500 pounds', '25')).toBe(false);
    expect(containsNumber('fourteen Years a Resident', '14')).toBe(true);
  });

  it('splits paragraphs before sentences', () => {
    const parts = splitSentences('First fact. Second fact.\n\n_(A note about the answer.)_');
    expect(parts).toEqual(['First fact.', 'Second fact.', '_(A note about the answer.)_']);
  });
});
