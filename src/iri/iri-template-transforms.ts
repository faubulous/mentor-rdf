import * as rdfjs from "@rdfjs/types";
import { Uri } from "../rdf/uri";

/**
 * Letters that do not decompose into an ASCII letter and a mark, with their ASCII spelling.
 */
const ASCII_SPELLINGS: Readonly<Record<string, string>> = {
    'ß': 'ss', 'ẞ': 'SS', 'æ': 'ae', 'Æ': 'AE', 'œ': 'oe', 'Œ': 'OE', 'ø': 'o', 'Ø': 'O',
    'đ': 'd', 'Đ': 'D', 'ð': 'd', 'Ð': 'D', 'ł': 'l', 'Ł': 'L', 'þ': 'th', 'Þ': 'TH', 'ı': 'i'
};

/**
 * The transforms that turn the text of a slot value into another text, by name.
 */
const TEXT_TRANSFORMS: Readonly<Record<string, (text: string) => string>> = {
    pascal: text => _words(text).map(word => _capitalized(word)).join(''),
    camel: text => _words(text).map((word, index) => index === 0 ? word[0].toLowerCase() + word.slice(1) : _capitalized(word)).join(''),
    snake: text => _words(text).map(word => word.toLowerCase()).join('_'),
    kebab: text => _words(text).map(word => word.toLowerCase()).join('-'),
    lower: text => text.toLowerCase(),
    upper: text => text.toUpperCase(),
    ascii: text => _ascii(text)
};

/**
 * The transforms that choose which text a value gives: `iri` gives the whole IRI of a named node
 * and `namespace` its namespace. They must come first in a slot.
 */
const VALUE_TRANSFORMS: Readonly<Record<string, (term: rdfjs.Term) => string>> = {
    iri: term => term.value,
    namespace: term => term.termType === 'NamedNode' ? Uri.getNamespaceIri(term.value) : term.value
};

/**
 * The transforms of the slots of IRI templates: how a value becomes text, and how that text is
 * changed, such as `pascal` turning "pump station" into "PumpStation".
 */
export const IriTemplateTransforms = {
    /**
     * Indicate whether a name is a transform.
     * @param name The name.
     * @returns `true` for a text or a value transform.
     */
    isKnown(name: string): boolean {
        return name in TEXT_TRANSFORMS || name in VALUE_TRANSFORMS;
    },

    /**
     * Indicate whether a transform chooses the text of a value and must therefore come first.
     * @param name The name of the transform.
     * @returns `true` for `iri` and `namespace`.
     */
    isValueTransform(name: string): boolean {
        return name in VALUE_TRANSFORMS;
    },

    /**
     * Get the text of a value and apply transforms to it.
     * @param term The value: an IRI gives its local part, a literal its lexical form, unless the
     * first transform is `iri` or `namespace`.
     * @param transforms The names of the transforms, in the order they apply.
     * @returns The text.
     */
    apply(term: rdfjs.Term, transforms: readonly string[]): string {
        const first = transforms[0];
        const valueTransform = first !== undefined ? VALUE_TRANSFORMS[first] : undefined;
        let text = valueTransform ? valueTransform(term) : _textOf(term);

        for (const name of valueTransform ? transforms.slice(1) : transforms) {
            text = TEXT_TRANSFORMS[name](text);
        }

        return text;
    }
};

/**
 * Get the default text of a value.
 * @param term The value.
 * @returns The local part of an IRI, the lexical form of a literal.
 */
function _textOf(term: rdfjs.Term): string {
    return term.termType === 'NamedNode' ? Uri.getLocalPart(term.value) ?? term.value : term.value;
}

/**
 * Split a text into words: runs of letters and digits.
 * @param text The text.
 * @returns The words, none empty.
 */
function _words(text: string): string[] {
    return text.split(/[^\p{L}\p{N}]+/u).filter(word => word.length > 0);
}

/**
 * Write the first letter of a word in upper case and keep the rest as it is.
 * @param word The word, not empty.
 * @returns The word.
 */
function _capitalized(word: string): string {
    return word[0].toUpperCase() + word.slice(1);
}

/**
 * Spell a text in ASCII: letters lose their marks, a few letters get their usual ASCII spelling,
 * and characters without one are dropped.
 * @param text The text.
 * @returns The text in ASCII.
 */
function _ascii(text: string): string {
    const spelled = [...text].map(character => ASCII_SPELLINGS[character] ?? character).join('');

    return spelled.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[^\x20-\x7E]/g, '');
}
