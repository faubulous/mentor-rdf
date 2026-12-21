import * as rdfjs from "@rdfjs/types";
import { RDF } from "../../ontologies";
import { PropertyPathEvaluator } from "../property-path-evaluator";
import { escapeRegExp } from "../utils";
import { IriTemplateContext } from "./iri-template-context";
import { IriTemplateFailureReason } from "./iri-template-failure-reason";
import { IriTemplateKind } from "./iri-template-kind";
import { IriTemplatePart } from "./iri-template-part";
import { IriTemplateSyntaxError } from "./iri-template-syntax-error";
import { IriTemplateTransforms } from "./iri-template-transforms";

/**
 * A template evaluated as far as the statements allow: its text, with the counters and
 * identifiers it makes up left as parts.
 */
type ResolvedPart = { readonly kind: 'text'; readonly text: string } | { readonly kind: 'counter'; readonly width: number } | { readonly kind: 'uuid' } | { readonly kind: 'ulid' };

/**
 * The result of {@link IriTemplate.test} for a text the template gives; one object for all tests.
 */
const MATCH: { readonly kind: 'match' } = Object.freeze({ kind: 'match' });

/**
 * The result of {@link IriTemplate.test} for a text the template does not give; one object for all
 * tests.
 */
const MISMATCH: { readonly kind: 'mismatch' } = Object.freeze({ kind: 'mismatch' });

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
 * The template of the local part or the namespace of an IRI, or of the value of a property: literal
 * text with slots in braces, e.g. `{rdfs:label|pascal}`, `C{counter|6}`, `{prefix:}{skos:inScheme}/`
 * or `BFO:{$this|digits}`.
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
     * Indicate whether the template makes up a number or an identifier, so that the IRI it gives
     * cannot be told from the statements alone.
     */
    readonly isGenerative: boolean;

    /**
     * Indicate whether the template reads the resource itself, by a `{$this}` slot, so that its text
     * can only be given once the resource has its IRI.
     */
    readonly readsThis: boolean;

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
        this.isGenerative = parts.some(part => part.kind === 'counter' || part.kind === 'uuid' || part.kind === 'ulid');
        this.readsThis = parts.some(part => part.kind === 'this');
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
    evaluate(context: IriTemplateContext): { readonly kind: 'text'; readonly text: string } | IriTemplateFailureReason {
        let text = '';

        for (const part of this.parts) {
            const partText = IriTemplate._getPartText(part, context);

            if (typeof partText !== 'string') {
                return partText;
            }

            text += partText;
        }

        return { kind: 'text', text };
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
    generate(context: IriTemplateContext, prefix: string, getNextNumber: (pattern: RegExp) => number): { readonly kind: 'text'; readonly text: string } | IriTemplateFailureReason {
        const resolved = this._getResolvedParts(context);

        if (!Array.isArray(resolved)) {
            return resolved;
        }

        const text = resolved.map(part => {
            switch (part.kind) {
                case 'text':
                    return part.text;
                case 'counter':
                    return String(getNextNumber(IriTemplate._getCounterPattern(prefix, resolved))).padStart(part.width, '0');
                case 'uuid':
                    return globalThis.crypto.randomUUID();
                case 'ulid':
                    return IriTemplate._createUlid(Date.now());
            }
        }).join('');

        return { kind: 'text', text };
    }

    /**
     * Test whether a text is one the template gives for a resource. A template whose slots all give
     * text is compared as text; one with a counter or an identifier is matched by its pattern.
     * @param context What the template is evaluated against.
     * @param text The text to test, such as an IRI.
     * @param start Where in the text the part to test starts, such as after the namespace of an IRI.
     * @returns Whether the text from `start` matches, or why the template gives no text. A slot
     * without a value is reported even when the text already differs before it.
     */
    test(context: IriTemplateContext, text: string, start: number = 0): { readonly kind: 'match' } | { readonly kind: 'mismatch' } | IriTemplateFailureReason {
        if (this.isGenerative) {
            return this._testPattern(context, text.slice(start));
        }

        let position = start;
        let matches = true;

        for (const part of this.parts) {
            const partText = IriTemplate._getPartText(part, context);

            if (typeof partText !== 'string') {
                return partText;
            }

            if (matches && text.startsWith(partText, position)) {
                position += partText.length;
            } else {
                matches = false;
            }
        }

        return matches && position === text.length ? MATCH : MISMATCH;
    }

    /**
     * Test a text against the pattern of a template that makes up a number or an identifier.
     * @param context What the template is evaluated against.
     * @param text The text to test.
     * @returns Whether the text matches, or why the template gives no text.
     */
    private _testPattern(context: IriTemplateContext, text: string): { readonly kind: 'match' } | { readonly kind: 'mismatch' } | IriTemplateFailureReason {
        const resolved = this._getResolvedParts(context);

        if (!Array.isArray(resolved)) {
            return resolved;
        }

        return new RegExp(`^${IriTemplate._getPattern(resolved)}$`, 'u').test(text) ? MATCH : MISMATCH;
    }

    /**
     * Get a pattern that matches every text the template can give for the statements: its text,
     * with any number in place of a counter and any identifier in place of an identifier slot.
     * @param context What the template is evaluated against.
     * @returns The pattern, anchored at both ends, or why it cannot be given.
     */
    match(context: IriTemplateContext): { readonly kind: 'pattern'; readonly pattern: RegExp } | IriTemplateFailureReason {
        const resolved = this._getResolvedParts(context);

        if (!Array.isArray(resolved)) {
            return resolved;
        }

        return { kind: 'pattern', pattern: new RegExp(`^${IriTemplate._getPattern(resolved)}$`, 'u') };
    }

    /**
     * Get the predicates the template reads on the resource itself: the first step of each path that
     * goes forward from it.
     * @returns The IRIs of the predicates, each once.
     */
    getSubjectPredicates(): string[] {
        const predicates = new Set<string>();

        for (const part of this.parts) {
            if (part.kind === 'path' && !part.path.steps[0].inverse) {
                predicates.add(part.path.steps[0].predicate);
            }
        }

        return [...predicates];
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
    private _getResolvedParts(context: IriTemplateContext): ResolvedPart[] | IriTemplateFailureReason {
        const resolved: ResolvedPart[] = [];

        for (const part of this.parts) {
            if (part.kind === 'counter' || part.kind === 'uuid' || part.kind === 'ulid') {
                resolved.push(part);

                continue;
            }

            const text = IriTemplate._getPartText(part, context);

            if (typeof text !== 'string') {
                return text;
            }

            resolved.push({ kind: 'text', text });
        }

        return resolved;
    }

    /**
     * Get the text of a part that reads the statements or the document, or is text.
     * @param part The part; not a counter or an identifier, which give no text here.
     * @param context What the template is evaluated against.
     * @returns The text, or why the part has none.
     */
    private static _getPartText(part: IriTemplatePart, context: IriTemplateContext): string | IriTemplateFailureReason {
        switch (part.kind) {
            case 'text':
                return part.text;
            case 'prefix':
                return context.prefixes[part.prefix] ?? { kind: 'pending', slot: `prefix:${part.prefix}` };
            case 'base':
                return context.base ?? { kind: 'pending', slot: 'base' };
            case 'path':
                return IriTemplate._getPathText(part, context);
            case 'this':
                return IriTemplateTransforms.apply(context.subject, part.transforms) ?? { kind: 'pending', slot: '$this' };
            default:
                return '';
        }
    }

    /**
     * Get the text of a path slot: its one value after the language filter, transformed. A slot
     * with a language (`@de`) reads the literals in that language only. A slot without one reads
     * the literals in the default language if there are any, otherwise the literals without a
     * language and the IRIs. Blank nodes have no name and are dropped.
     * @param part The slot.
     * @param context What the template is evaluated against.
     * @returns The text, or why the slot has none.
     */
    private static _getPathText(part: Extract<IriTemplatePart, { kind: 'path' }>, context: IriTemplateContext): string | IriTemplateFailureReason {
        const reached = IriTemplate._getPathValues(part, context);

        if (reached.kind !== 'values') {
            return reached;
        }

        const values = reached.values;
        let text = IriTemplate._getValueText(values, part.transforms, part.language ?? context.language);

        if (text === undefined && part.language === undefined) {
            text = IriTemplate._getValueText(values, part.transforms, undefined);
        }

        if (text === undefined) {
            return { kind: 'pending', slot: part.source };
        }

        if (typeof text !== 'string') {
            return { kind: 'ambiguous', slot: part.source, values: text };
        }

        return text;
    }

    /**
     * Follow the path of a slot. A path that starts with `rdf:type` reads the type the type rule
     * chooses, and follows the rest of the path from it; several equally specific types make the
     * slot ambiguous.
     * @param part The slot.
     * @param context What the template is evaluated against.
     * @returns The terms at the end of the path, or why the type is ambiguous.
     */
    private static _getPathValues(part: Extract<IriTemplatePart, { kind: 'path' }>, context: IriTemplateContext): { readonly kind: 'values'; readonly values: readonly rdfjs.Term[] } | IriTemplateFailureReason {
        if (!part.readsType || !context.selectTypes) {
            return { kind: 'values', values: part.path.evaluate(context.subject, context.graph) };
        }

        const types = context.selectTypes(context.graph.getObjects(context.subject, RDF.type));

        if (types.length > 1) {
            return { kind: 'ambiguous', slot: part.source, values: types.map(type => IriTemplateTransforms.getText(type)) };
        }

        if (types.length === 0 || !part.pathAfterType) {
            return { kind: 'values', values: types };
        }

        return { kind: 'values', values: part.pathAfterType.evaluate(types[0], context.graph) };
    }

    /**
     * Get the text of the one value a slot keeps, in one pass and without an array for the common
     * case of a single value. Several values make the slot ambiguous, even when their texts are
     * equal after the transforms.
     * @param values The values at the end of the path, each once.
     * @param transforms The transforms of the slot.
     * @param language Keep the literals in this language; `undefined` keeps the literals without a
     * language and the IRIs.
     * @returns `undefined` for no value or a value the transforms give no text for, the
     * transformed text of one value, or the untransformed texts of several values.
     */
    private static _getValueText(values: readonly rdfjs.Term[], transforms: readonly string[], language: string | undefined): string | string[] | undefined {
        let kept: rdfjs.Term | undefined;
        let several: string[] | undefined;

        for (const value of values) {
            if (!IriTemplate._isKept(value, language)) {
                continue;
            }

            if (kept === undefined) {
                kept = value;
            } else {
                several ??= [IriTemplateTransforms.getText(kept)];
                several.push(IriTemplateTransforms.getText(value));
            }
        }

        if (several !== undefined) {
            return several;
        }

        return kept !== undefined ? IriTemplateTransforms.apply(kept, transforms) : undefined;
    }

    /**
     * Indicate whether a slot keeps a value.
     * @param value The value.
     * @param language The language of the literals kept, case ignored; `undefined` keeps the
     * literals without a language and the IRIs.
     * @returns `true` when the value is kept.
     */
    private static _isKept(value: rdfjs.Term, language: string | undefined): boolean {
        if (language === undefined) {
            return value.termType === 'NamedNode' || (value.termType === 'Literal' && value.language === '');
        }

        return value.termType === 'Literal' && value.language.length === language.length
            && (value.language === language || value.language.toLowerCase() === language.toLowerCase());
    }

    /**
     * Get a pattern of the IRIs a counter has numbered: the prefix and the template with the
     * counter as the first group.
     * @param prefix The text the IRI starts with before the template.
     * @param resolved The resolved parts of the template.
     * @returns The pattern.
     */
    private static _getCounterPattern(prefix: string, resolved: readonly ResolvedPart[]): RegExp {
        return new RegExp(`^${escapeRegExp(prefix)}${IriTemplate._getPattern(resolved)}$`, 'u');
    }

    /**
     * Get the pattern of resolved parts: their text escaped, a counter as a group of digits and an
     * identifier as its form.
     * @param resolved The resolved parts.
     * @returns The source of the pattern, not anchored.
     */
    private static _getPattern(resolved: readonly ResolvedPart[]): string {
        return resolved.map(part => {
            switch (part.kind) {
                case 'text':
                    return escapeRegExp(part.text);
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
     * @throws {IriTemplateSyntaxError} When the slot is empty, has options it does not take, or a
     * path or transform that cannot be parsed.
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

        if (head === '$this') {
            IriTemplate._validateTransforms(options);

            return { kind: 'this', transforms: options };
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
     * @throws {IriTemplateSyntaxError} When the options are not a single width of one or two digits.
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
     * @throws {IriTemplateSyntaxError} When the path is empty or cannot be parsed, or a transform
     * is unknown or out of place.
     */
    private static _parsePathSlot(head: string, transforms: readonly string[], prefixes: Readonly<Record<string, string>>): IriTemplatePart {
        const language = /@([a-zA-Z]+(?:-[a-zA-Z0-9]+)*)$/.exec(head);
        const pathText = language ? head.slice(0, language.index) : head;

        if (pathText.length === 0) {
            throw new IriTemplateSyntaxError('A slot is empty.');
        }

        IriTemplate._validateTransforms(transforms);

        const path = IriTemplate._parsePath(pathText, prefixes);
        const readsType = !path.steps[0].inverse && path.steps[0].predicate === RDF.type;
        const pathAfterType = readsType && path.steps.length > 1 ? new PropertyPathEvaluator(path.steps.slice(1)) : undefined;

        return { kind: 'path', source: head, path, language: language?.[1], transforms, readsType, pathAfterType };
    }

    /**
     * Make sure the transforms of a slot are known and in order.
     * @param transforms The names of the transforms.
     * @throws {IriTemplateSyntaxError} When a transform is unknown, or one that chooses the text of
     * a value does not come first.
     */
    private static _validateTransforms(transforms: readonly string[]): void {
        for (const [index, name] of transforms.entries()) {
            if (!IriTemplateTransforms.isKnown(name)) {
                throw new IriTemplateSyntaxError(`'${name}' is not a transform.`);
            }

            if (index > 0 && IriTemplateTransforms.isValueTransform(name)) {
                throw new IriTemplateSyntaxError(`The transform '${name}' must come first.`);
            }
        }
    }

    /**
     * Parse the path of a slot.
     * @param text The path.
     * @param prefixes The namespaces of the prefixes the path may use.
     * @returns The path.
     * @throws {IriTemplateSyntaxError} When the path cannot be parsed.
     */
    private static _parsePath(text: string, prefixes: Readonly<Record<string, string>>): PropertyPathEvaluator {
        try {
            return PropertyPathEvaluator.parse(text, prefixes);
        } catch (error) {
            if (error instanceof SyntaxError) {
                throw new IriTemplateSyntaxError(error.message);
            }

            throw error;
        }
    }

    /**
     * Make sure a slot without options has none.
     * @param head The name of the slot.
     * @param options The options written after it.
     * @throws {IriTemplateSyntaxError} When options are written.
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
     * @throws {IriTemplateSyntaxError} When the template is empty, has more than one counter, or a
     * slot that its kind does not allow.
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

            if (kind !== 'namespace' && (part.kind === 'prefix' || part.kind === 'base')) {
                throw new IriTemplateSyntaxError(`{${part.kind === 'prefix' ? 'prefix:…' : 'base'}} is only allowed in a namespace.`);
            }

            if (kind !== 'value' && part.kind === 'this') {
                throw new IriTemplateSyntaxError('{$this} is only allowed in the template of a value.');
            }
        }
    }

    /**
     * Make a ULID: a time stamp in milliseconds and random bits, in Crockford's base 32.
     * @param time The time stamp in milliseconds.
     * @returns The ULID, 26 characters.
     */
    private static _createUlid(time: number): string {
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
}
