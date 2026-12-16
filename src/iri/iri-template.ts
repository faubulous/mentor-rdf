import * as rdfjs from "@rdfjs/types";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";
import { IriTemplateTransforms } from "./iri-template-transforms";
import { QuadIndex } from "./quad-index";
import { RdfPath } from "./rdf-path";

/**
 * What a template makes: the local part of an IRI or its namespace. They allow different slots.
 */
export type IriTemplateKind = 'localPart' | 'namespace';

/**
 * A part of a template: literal text or a slot.
 */
export type IriTemplatePart =
    | { readonly kind: 'text'; readonly text: string }
    | { readonly kind: 'path'; readonly source: string; readonly path: RdfPath; readonly language?: string; readonly transforms: readonly string[] }
    | { readonly kind: 'counter'; readonly width: number }
    | { readonly kind: 'uuid' }
    | { readonly kind: 'ulid' }
    | { readonly kind: 'prefix'; readonly prefix: string }
    | { readonly kind: 'base' };

/**
 * What a template is evaluated against.
 */
export interface IriTemplateContext {
    /**
     * The resource being named; the paths of the slots start at it.
     */
    readonly subject: rdfjs.Term;

    /**
     * The statements the paths are followed in.
     */
    readonly graph: QuadIndex;

    /**
     * The language of the literals a slot reads when it names none.
     */
    readonly language: string;

    /**
     * The namespaces of the prefixes the document declares, by prefix.
     */
    readonly prefixes: Readonly<Record<string, string>>;

    /**
     * The base IRI of the document, if it declares one.
     */
    readonly base?: string;
}

/**
 * Why a template could not be evaluated: a slot without a value, or with several.
 */
export type IriTemplateGap =
    | { readonly kind: 'pending'; readonly slot: string }
    | { readonly kind: 'ambiguous'; readonly slot: string; readonly values: readonly string[] };

/**
 * A template evaluated as far as the statements allow: its text, with the counters and
 * identifiers it makes up left as parts.
 */
type ResolvedPart = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'counter'; readonly width: number } | { readonly kind: 'uuid' } | { readonly kind: 'ulid' };

/**
 * The characters of Crockford's base 32, which ULIDs are written in.
 */
const ULID_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * A pattern matching any UUID.
 */
const UUID_PATTERN = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * A pattern matching any ULID.
 */
const ULID_PATTERN = '[0-9A-HJKMNP-TV-Z]{26}';

/**
 * The template of the local part or the namespace of an IRI: literal text with slots in braces,
 * e.g. `{rdfs:label|pascal}`, `C{counter|6}` or `{prefix:}{skos:inScheme}/`.
 */
export class IriTemplate {
    /**
     * The text the template was parsed from.
     */
    readonly source: string;

    /**
     * What the template makes.
     */
    readonly kind: IriTemplateKind;

    /**
     * The parts of the template, in order.
     */
    readonly parts: readonly IriTemplatePart[];

    /**
     * Create a template from its parts.
     * @param source The text the template was parsed from.
     * @param kind What the template makes.
     * @param parts The parts, in order.
     */
    private constructor(source: string, kind: IriTemplateKind, parts: readonly IriTemplatePart[]) {
        this.source = source;
        this.kind = kind;
        this.parts = parts;
    }

    /**
     * Indicate whether the template makes up a number or an identifier, so that the IRI it gives
     * cannot be told from the statements alone.
     */
    get isGenerative(): boolean {
        return this.parts.some(part => part.kind === 'counter' || part.kind === 'uuid' || part.kind === 'ulid');
    }

    /**
     * Parse a template.
     * @param source The text of the template.
     * @param kind What the template makes.
     * @param prefixes The namespaces of the prefixes the paths may use, by prefix: those declared
     * where the template is written.
     * @returns The template.
     * @throws {IriTemplateSyntaxError} When the text is not a valid template of the kind.
     */
    static parse(source: string, kind: IriTemplateKind, prefixes: Readonly<Record<string, string>>): IriTemplate {
        const parts: IriTemplatePart[] = [];
        let text = '';
        let index = 0;

        while (index < source.length) {
            const character = source[index];

            if (character === '}') {
                throw new IriTemplateSyntaxError(`The '}' at position ${index + 1} closes no slot.`);
            }

            if (character !== '{') {
                text += character;
                index++;

                continue;
            }

            const end = source.indexOf('}', index);
            const nested = source.indexOf('{', index + 1);

            if (end < 0 || (nested >= 0 && nested < end)) {
                throw new IriTemplateSyntaxError(`The slot at position ${index + 1} is not closed.`);
            }

            if (text.length > 0) {
                parts.push({ kind: 'text', text });
                text = '';
            }

            parts.push(IriTemplate._parseSlot(source.slice(index + 1, end), kind, prefixes));
            index = end + 1;
        }

        if (text.length > 0) {
            parts.push({ kind: 'text', text });
        }

        IriTemplate._validate(parts, kind);

        return new IriTemplate(source, kind, parts);
    }

    /**
     * Evaluate the template from the statements. A template that makes up a number or an
     * identifier gives its text only through {@link generate}.
     * @param context What the template is evaluated against.
     * @returns The text, or why it cannot be given.
     */
    evaluate(context: IriTemplateContext): { readonly kind: 'text'; readonly text: string } | IriTemplateGap {
        const resolved = this._resolve(context);

        if (!Array.isArray(resolved)) {
            return resolved;
        }

        return { kind: 'text', text: resolved.map(part => part.kind === 'text' ? part.text : '').join('') };
    }

    /**
     * Make the text of the template, with a new number for a counter and new identifiers.
     * @param context What the template is evaluated against.
     * @param prefix The text the IRI starts with before this template, i.e. the namespace of a
     * local part, so that a counter counts the IRIs of the same namespace.
     * @param getNextNumber Gives the number a counter takes: one more than the highest number of
     * the existing IRIs the pattern matches, whose first group is the number.
     * @returns The text, or why it cannot be made.
     */
    generate(context: IriTemplateContext, prefix: string, getNextNumber: (pattern: RegExp) => number): { readonly kind: 'text'; readonly text: string } | IriTemplateGap {
        const resolved = this._resolve(context);

        if (!Array.isArray(resolved)) {
            return resolved;
        }

        const text = resolved.map(part => {
            switch (part.kind) {
                case 'text':
                    return part.text;
                case 'counter':
                    return String(getNextNumber(IriTemplate._counterPattern(prefix, resolved))).padStart(part.width, '0');
                case 'uuid':
                    return globalThis.crypto.randomUUID();
                case 'ulid':
                    return _ulid(Date.now());
            }
        }).join('');

        return { kind: 'text', text };
    }

    /**
     * Test whether a text is one the template gives for a resource. A template whose slots all give
     * text is compared as text; one with a counter or an identifier is matched by its pattern.
     * @param context What the template is evaluated against.
     * @param text The text to test, such as the local part of an IRI.
     * @returns Whether the text matches, or why the template gives no text.
     */
    test(context: IriTemplateContext, text: string): { readonly kind: 'match' } | { readonly kind: 'mismatch' } | IriTemplateGap {
        const resolved = this._resolve(context);

        if (!Array.isArray(resolved)) {
            return resolved;
        }

        const matches = resolved.every(part => part.kind === 'text')
            ? resolved.map(part => part.text).join('') === text
            : new RegExp(`^${IriTemplate._patternOf(resolved)}$`, 'u').test(text);

        return matches ? { kind: 'match' } : { kind: 'mismatch' };
    }

    /**
     * Get a pattern that matches every text the template can give for the statements: its text,
     * with any number in place of a counter and any identifier in place of an identifier slot.
     * @param context What the template is evaluated against.
     * @returns The pattern, anchored at both ends, or why it cannot be given.
     */
    match(context: IriTemplateContext): { readonly kind: 'pattern'; readonly pattern: RegExp } | IriTemplateGap {
        const resolved = this._resolve(context);

        if (!Array.isArray(resolved)) {
            return resolved;
        }

        return { kind: 'pattern', pattern: new RegExp(`^${IriTemplate._patternOf(resolved)}$`, 'u') };
    }

    /**
     * Get the highest number a counter has given among IRIs, plus one.
     * @param iris The existing IRIs.
     * @param pattern The pattern of the counter, whose first group is the number.
     * @returns One more than the highest number found, or 1 when none is.
     */
    static getNextNumber(iris: Iterable<string>, pattern: RegExp): number {
        let highest = 0;

        for (const iri of iris) {
            const match = pattern.exec(iri);

            if (match) {
                highest = Math.max(highest, Number.parseInt(match[1], 10));
            }
        }

        return highest + 1;
    }

    /**
     * Evaluate the slots that read statements or the document.
     * @param context What the template is evaluated against.
     * @returns The parts with their text, or why a slot has none.
     */
    private _resolve(context: IriTemplateContext): ResolvedPart[] | IriTemplateGap {
        const resolved: ResolvedPart[] = [];

        for (const part of this.parts) {
            switch (part.kind) {
                case 'text':
                case 'counter':
                case 'uuid':
                case 'ulid':
                    resolved.push(part);
                    break;
                case 'prefix': {
                    const namespace = context.prefixes[part.prefix];

                    if (namespace === undefined) {
                        return { kind: 'pending', slot: `prefix:${part.prefix}` };
                    }

                    resolved.push({ kind: 'text', text: namespace });
                    break;
                }
                case 'base':
                    if (context.base === undefined) {
                        return { kind: 'pending', slot: 'base' };
                    }

                    resolved.push({ kind: 'text', text: context.base });
                    break;
                case 'path': {
                    const value = IriTemplate._valueOf(part, context);

                    if (value.kind !== 'text') {
                        return value;
                    }

                    resolved.push(value);
                    break;
                }
            }
        }

        return resolved;
    }

    /**
     * Get the text of a path slot: its one value after the language filter, transformed.
     * @param part The slot.
     * @param context What the template is evaluated against.
     * @returns The text, or why the slot has none.
     */
    private static _valueOf(part: Extract<IriTemplatePart, { kind: 'path' }>, context: IriTemplateContext): { kind: 'text'; text: string } | IriTemplateGap {
        const values = IriTemplate._filterByLanguage(part.path.evaluate(context.subject, context.graph), part.language ?? context.language);
        const texts = [...new Set(values.map(value => IriTemplateTransforms.apply(value, part.transforms)))];

        if (texts.length === 0) {
            return { kind: 'pending', slot: part.source };
        }

        if (texts.length > 1) {
            return { kind: 'ambiguous', slot: part.source, values: texts };
        }

        return { kind: 'text', text: texts[0] };
    }

    /**
     * Keep the values a slot reads: literals in the language if there are any, otherwise the
     * literals without a language and the IRIs. Blank nodes have no name and are dropped.
     * @param values The values at the end of the path.
     * @param language The language.
     * @returns The values kept.
     */
    private static _filterByLanguage(values: readonly rdfjs.Term[], language: string): rdfjs.Term[] {
        const wanted = language.toLowerCase();
        const inLanguage = values.filter(value => value.termType === 'Literal' && value.language.toLowerCase() === wanted);

        if (inLanguage.length > 0) {
            return inLanguage;
        }

        return values.filter(value => value.termType === 'NamedNode' || (value.termType === 'Literal' && value.language === ''));
    }

    /**
     * Get a pattern of the IRIs a counter has numbered: the prefix and the template with the
     * counter as the first group.
     * @param prefix The text the IRI starts with before the template.
     * @param resolved The resolved parts of the template.
     * @returns The pattern.
     */
    private static _counterPattern(prefix: string, resolved: readonly ResolvedPart[]): RegExp {
        return new RegExp(`^${_escape(prefix)}${IriTemplate._patternOf(resolved)}$`, 'u');
    }

    /**
     * Get the pattern of resolved parts: their text escaped, a counter as a group of digits and an
     * identifier as its form.
     * @param resolved The resolved parts.
     * @returns The source of the pattern, not anchored.
     */
    private static _patternOf(resolved: readonly ResolvedPart[]): string {
        return resolved.map(part => {
            switch (part.kind) {
                case 'text':
                    return _escape(part.text);
                case 'counter':
                    return `(\\d{${part.width},})`;
                case 'uuid':
                    return UUID_PATTERN;
                case 'ulid':
                    return ULID_PATTERN;
            }
        }).join('');
    }

    /**
     * Parse the text between the braces of a slot.
     * @param body The text of the slot.
     * @param kind What the template makes.
     * @param prefixes The namespaces of the prefixes the paths may use.
     * @returns The slot.
     */
    private static _parseSlot(body: string, kind: IriTemplateKind, prefixes: Readonly<Record<string, string>>): IriTemplatePart {
        const [head, ...options] = body.split('|').map(piece => piece.trim());

        if (head === 'counter') {
            return IriTemplate._parseCounter(options);
        }

        if (head === 'uuid' || head === 'ulid' || head === 'base') {
            IriTemplate._expectNoOptions(head, options);

            return { kind: head };
        }

        if (head.startsWith('prefix:')) {
            IriTemplate._expectNoOptions(head, options);

            return { kind: 'prefix', prefix: head.slice('prefix:'.length) };
        }

        return IriTemplate._parsePathSlot(head, options, prefixes);
    }

    /**
     * Parse a counter slot.
     * @param options The options after the name: at most one, the width.
     * @returns The slot.
     */
    private static _parseCounter(options: readonly string[]): IriTemplatePart {
        if (options.length > 1 || (options.length === 1 && !/^[1-9]\d?$/.test(options[0]))) {
            throw new IriTemplateSyntaxError('A counter takes one option, its width: {counter|6}.');
        }

        return { kind: 'counter', width: options.length === 1 ? Number.parseInt(options[0], 10) : 1 };
    }

    /**
     * Parse a slot that reads values along a path.
     * @param head The path, with a language after `@`.
     * @param transforms The names of the transforms.
     * @param prefixes The namespaces of the prefixes the path may use.
     * @returns The slot.
     */
    private static _parsePathSlot(head: string, transforms: readonly string[], prefixes: Readonly<Record<string, string>>): IriTemplatePart {
        const language = /@([a-zA-Z]+(?:-[a-zA-Z0-9]+)*)$/.exec(head);
        const pathText = language ? head.slice(0, language.index) : head;

        if (pathText.length === 0) {
            throw new IriTemplateSyntaxError('A slot is empty.');
        }

        for (const [index, name] of transforms.entries()) {
            if (!IriTemplateTransforms.isKnown(name)) {
                throw new IriTemplateSyntaxError(`'${name}' is not a transform.`);
            }

            if (index > 0 && IriTemplateTransforms.isValueTransform(name)) {
                throw new IriTemplateSyntaxError(`The transform '${name}' must come first.`);
            }
        }

        return { kind: 'path', source: head, path: RdfPath.parse(pathText, prefixes), language: language?.[1], transforms };
    }

    /**
     * Make sure a slot without options has none.
     * @param head The name of the slot.
     * @param options The options written after it.
     */
    private static _expectNoOptions(head: string, options: readonly string[]): void {
        if (options.length > 0) {
            throw new IriTemplateSyntaxError(`The slot {${head}} takes no options.`);
        }
    }

    /**
     * Make sure the slots of a template are allowed in its kind.
     * @param parts The parts of the template.
     * @param kind What the template makes.
     */
    private static _validate(parts: readonly IriTemplatePart[], kind: IriTemplateKind): void {
        if (parts.length === 0) {
            throw new IriTemplateSyntaxError('The template is empty.');
        }

        if (parts.filter(part => part.kind === 'counter').length > 1) {
            throw new IriTemplateSyntaxError('A template takes at most one counter.');
        }

        for (const part of parts) {
            if (kind === 'namespace' && (part.kind === 'counter' || part.kind === 'uuid' || part.kind === 'ulid')) {
                throw new IriTemplateSyntaxError(`A namespace takes no {${part.kind}}.`);
            }

            if (kind === 'localPart' && (part.kind === 'prefix' || part.kind === 'base')) {
                throw new IriTemplateSyntaxError(`{${part.kind === 'prefix' ? 'prefix:…' : 'base'}} is only allowed in a namespace.`);
            }
        }
    }
}

/**
 * Escape a text for use in a regular expression.
 * @param text The text.
 * @returns The escaped text.
 */
function _escape(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/**
 * Make a ULID: a time stamp in milliseconds and random bits, in Crockford's base 32.
 * @param time The time stamp in milliseconds.
 * @returns The ULID, 26 characters.
 */
function _ulid(time: number): string {
    let timePart = '';
    let remaining = time;

    for (let index = 0; index < 10; index++) {
        timePart = ULID_ALPHABET[remaining % 32] + timePart;
        remaining = Math.floor(remaining / 32);
    }

    const random = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const randomPart = [...random].map(byte => ULID_ALPHABET[byte % 32]).join('');

    return timePart + randomPart;
}
