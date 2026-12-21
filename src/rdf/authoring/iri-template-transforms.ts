import * as rdfjs from "@rdfjs/types";
import { Uri } from "../uri";

/**
 * Letters that do not decompose into an ASCII letter and a mark, with their ASCII spelling.
 */
const ASCII_SPELLINGS: Readonly<Record<string, string>> = {
    'ß': 'ss', 'ẞ': 'SS', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ø': 'o', 'Ø': 'O',
    'đ': 'd', 'Đ': 'D', 'ð': 'd', 'Ð': 'D', 'ł': 'l', 'Ł': 'L', 'þ': 'th', 'Þ': 'TH', 'ı': 'i'
};

/**
 * A letter or a digit at the position its `lastIndex` names, for the characters outside ASCII.
 */
const WORD_CHARACTER = /[\p{L}\p{N}]/uy;

/**
 * Writes the word of a text from `start` to `end`; `index` counts the words before it.
 */
type WordWriter = (text: string, start: number, end: number, index: number) => string;

/**
 * The transforms of the slots of IRI templates: how a value becomes text, and how that text is
 * changed, such as `pascal` turning "pump station" into "PumpStation".
 */
export class IriTemplateTransforms {
    /**
     * The transforms that turn the text of a slot value into another text, by name.
     */
    private static readonly _textTransforms: Readonly<Record<string, (text: string) => string | undefined>> = {
        pascal: text => IriTemplateTransforms._joinWords(text, '', IriTemplateTransforms._writeCapitalized),
        camel: text => IriTemplateTransforms._joinWords(text, '', IriTemplateTransforms._writeCamelCased),
        snake: text => IriTemplateTransforms._joinWords(text, '_', IriTemplateTransforms._writeLowerCased),
        kebab: text => IriTemplateTransforms._joinWords(text, '-', IriTemplateTransforms._writeLowerCased),
        lower: text => text.toLowerCase(),
        upper: text => text.toUpperCase(),
        ascii: text => IriTemplateTransforms._getAsciiSpelling(text),
        digits: text => IriTemplateTransforms._getLastDigits(text)
    };

    /**
     * The transforms that choose which text a value gives: `iri` gives the whole IRI of a named node
     * and `namespace` its namespace. They must come first in a slot.
     */
    private static readonly _valueTransforms: Readonly<Record<string, (term: rdfjs.Term) => string>> = {
        iri: term => term.value,
        namespace: term => term.termType === 'NamedNode' ? Uri.getNamespaceIri(term.value) : term.value
    };

    /**
     * Indicate whether a name is a transform.
     * @param name The name.
     * @returns `true` for a text or a value transform.
     */
    static isKnown(name: string): boolean {
        return name in IriTemplateTransforms._textTransforms || name in IriTemplateTransforms._valueTransforms;
    }

    /**
     * Indicate whether a transform chooses the text of a value and must therefore come first.
     * @param name The name of the transform.
     * @returns `true` for `iri` and `namespace`.
     */
    static isValueTransform(name: string): boolean {
        return name in IriTemplateTransforms._valueTransforms;
    }

    /**
     * Get the text of a value and apply transforms to it.
     * @param term The value: an IRI gives its local part, a literal its lexical form, unless the
     * first transform is `iri` or `namespace`.
     * @param transforms The names of the transforms, in the order they apply.
     * @returns The text, or `undefined` when a transform finds nothing to give, such as `digits` in
     * a text without digits.
     */
    static apply(term: rdfjs.Term, transforms: readonly string[]): string | undefined {
        const first = transforms[0];
        const valueTransform = first !== undefined ? IriTemplateTransforms._valueTransforms[first] : undefined;
        let text: string | undefined = valueTransform ? valueTransform(term) : IriTemplateTransforms.getText(term);

        for (let index = valueTransform ? 1 : 0; index < transforms.length && text !== undefined; index++) {
            text = IriTemplateTransforms._textTransforms[transforms[index]](text);
        }

        return text;
    }

    /**
     * Get the default text of a value, before any transform.
     * @param term The value.
     * @returns The local part of an IRI, the lexical form of a literal.
     */
    static getText(term: rdfjs.Term): string {
        return term.termType === 'NamedNode' ? Uri.getLocalPart(term.value) ?? term.value : term.value;
    }

    /**
     * Join the words of a text, the runs of letters and digits, each written by a function. The text
     * is scanned once, without splitting it into an array of words.
     * @param text The text.
     * @param separator The text between two words.
     * @param writeWord Writes a word.
     * @returns The words, written and joined.
     */
    private static _joinWords(text: string, separator: string, writeWord: WordWriter): string {
        let result = '';
        let wordCount = 0;
        let wordStart = -1;
        let position = 0;

        while (position < text.length) {
            const size = IriTemplateTransforms._getWordCharacterSize(text, position);

            if (size > 0) {
                if (wordStart < 0) {
                    wordStart = position;
                }

                position += size;
            } else {
                if (wordStart >= 0) {
                    result += (wordCount > 0 ? separator : '') + writeWord(text, wordStart, position, wordCount++);
                    wordStart = -1;
                }

                position += (text.codePointAt(position) ?? 0) > 0xFFFF ? 2 : 1;
            }
        }

        if (wordStart >= 0) {
            result += (wordCount > 0 ? separator : '') + writeWord(text, wordStart, position, wordCount);
        }

        return result;
    }

    /**
     * Get the length of the letter or digit at a position of a text.
     * @param text The text.
     * @param position The position.
     * @returns The number of code units of the character, or 0 when it is no letter or digit.
     */
    private static _getWordCharacterSize(text: string, position: number): number {
        const code = text.charCodeAt(position);

        if (code < 0x80) {
            const lower = code | 0x20;

            return (code >= 0x30 && code <= 0x39) || (lower >= 0x61 && lower <= 0x7A) ? 1 : 0;
        }

        WORD_CHARACTER.lastIndex = position;

        return WORD_CHARACTER.test(text) ? WORD_CHARACTER.lastIndex - position : 0;
    }

    /**
     * Write a word with its first letter in upper case and the rest as it is.
     * @param text The text the word is in.
     * @param start The start of the word.
     * @param end The end of the word.
     * @returns The word.
     */
    private static _writeCapitalized(text: string, start: number, end: number): string {
        return text[start].toUpperCase() + text.slice(start + 1, end);
    }

    /**
     * Write a word as in camelCase: the first word with its first letter in lower case, the others
     * with their first letter in upper case.
     * @param text The text the word is in.
     * @param start The start of the word.
     * @param end The end of the word.
     * @param index The number of words before it.
     * @returns The word.
     */
    private static _writeCamelCased(text: string, start: number, end: number, index: number): string {
        return index === 0 ? text[start].toLowerCase() + text.slice(start + 1, end) : IriTemplateTransforms._writeCapitalized(text, start, end);
    }

    /**
     * Write a word in lower case.
     * @param text The text the word is in.
     * @param start The start of the word.
     * @param end The end of the word.
     * @returns The word.
     */
    private static _writeLowerCased(text: string, start: number, end: number): string {
        return text.slice(start, end).toLowerCase();
    }

    /**
     * Get the last run of digits in a text, as written: `0000025` in `BFO_0000025`.
     * @param text The text.
     * @returns The digits, or `undefined` when the text has none.
     */
    private static _getLastDigits(text: string): string | undefined {
        const runs = text.match(/[0-9]+/g);

        return runs ? runs[runs.length - 1] : undefined;
    }

    /**
     * Spell a text in ASCII: letters lose their marks, a few letters get their usual ASCII spelling,
     * and characters without one are dropped.
     * @param text The text.
     * @returns The text in ASCII.
     */
    private static _getAsciiSpelling(text: string): string {
        const spelled = [...text].map(character => ASCII_SPELLINGS[character] ?? character).join('');

        return spelled.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7E]/g, '');
    }
}
