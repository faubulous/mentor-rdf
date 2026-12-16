import * as rdfjs from "@rdfjs/types";
import { IriTemplate, IriTemplateContext, IriTemplateGap } from "./iri-template";
import { QuadIndex } from "./quad-index";

/**
 * How serious a report about an IRI that does not follow its IRI shape is.
 */
export type IriSeverity = 'error' | 'warning' | 'info';

/**
 * The document a resource is named in: its statements, prefixes and base.
 */
export interface IriDocument {
    /**
     * The statements of the document.
     */
    readonly graph: QuadIndex;

    /**
     * The namespaces of the prefixes the document declares, by prefix; the empty prefix is `''`.
     */
    readonly prefixes: Readonly<Record<string, string>>;

    /**
     * The base IRI the document declares, if any.
     */
    readonly base?: string;
}

/**
 * The namespace of an IRI shape: fixed, or made by a template.
 */
export type IriShapeNamespace = { readonly kind: 'fixed'; readonly iri: string } | { readonly kind: 'template'; readonly template: IriTemplate };

/**
 * Why no IRI can be made or checked: a gap in the statements, no namespace at all, or a text that
 * cannot be part of an IRI.
 */
export type IriShapeGap =
    | IriTemplateGap
    | { readonly kind: 'no-namespace' }
    | { readonly kind: 'invalid'; readonly part: 'namespace' | 'localPart'; readonly text: string };

/**
 * The result of making the IRI of a resource.
 */
export type IriGenerationResult = { readonly kind: 'iri'; readonly iri: string } | IriShapeGap;

/**
 * The result of checking the IRI of a resource against its IRI shape.
 */
export type IriCheckResult =
    | { readonly kind: 'conforming' }
    | { readonly kind: 'nonconforming'; readonly expected?: string }
    | { readonly kind: 'external' }
    | IriShapeGap;

/**
 * Characters that cannot be part of the local part of an IRI written in a document.
 */
const INVALID_LOCAL_PART = /[\s<>"{}|\\^`#]/u;

/**
 * An absolute IRI that ends where a local part can follow.
 */
const VALID_NAMESPACE = /^[a-z][a-z0-9+.-]*:\S*[#/:]$/i;

/**
 * The rule the IRIs of the focus nodes of one or more node shapes follow: a namespace and a template
 * for the local part, read from a `shx:IriShape`.
 */
export class IriShape {
    /**
     * The IRI or blank node label of the `shx:IriShape` the rule was read from.
     */
    readonly id: string;

    /**
     * The node shapes that link to the rule by `shx:iri`.
     */
    readonly nodeShapes: readonly string[];

    /**
     * The classes whose instances the rule names, from the `sh:targetClass` of its node shapes.
     */
    readonly targetClasses: readonly string[];

    /**
     * The namespace of the IRIs; without one, the document's empty prefix and then its base apply.
     */
    readonly namespace: IriShapeNamespace | undefined;

    /**
     * The template of the local part.
     */
    readonly localPart: IriTemplate;

    /**
     * The language of the literals a slot reads when it names none.
     */
    readonly language: string;

    /**
     * How serious a report about an IRI that does not follow the rule is.
     */
    readonly severity: IriSeverity;

    /**
     * Create a rule.
     * @param options The parts of the rule.
     */
    constructor(options: { id: string; nodeShapes: readonly string[]; targetClasses: readonly string[]; namespace?: IriShapeNamespace; localPart: IriTemplate; language?: string; severity?: IriSeverity }) {
        this.id = options.id;
        this.nodeShapes = options.nodeShapes;
        this.targetClasses = options.targetClasses;
        this.namespace = options.namespace;
        this.localPart = options.localPart;
        this.language = options.language ?? 'en';
        this.severity = options.severity ?? 'warning';
    }

    /**
     * Get the namespace of the IRI of a resource: that of the rule, else the document's empty
     * prefix, else its base.
     * @param subject The resource.
     * @param document The document it is named in.
     * @returns The namespace, or why there is none.
     */
    resolveNamespace(subject: rdfjs.Term, document: IriDocument): { readonly kind: 'namespace'; readonly namespace: string } | IriShapeGap {
        if (this.namespace?.kind === 'fixed') {
            return { kind: 'namespace', namespace: this.namespace.iri };
        }

        if (this.namespace?.kind === 'template') {
            const result = this.namespace.template.evaluate(this._contextOf(subject, document));

            if (result.kind !== 'text') {
                return result;
            }

            if (!VALID_NAMESPACE.test(result.text)) {
                return { kind: 'invalid', part: 'namespace', text: result.text };
            }

            return { kind: 'namespace', namespace: result.text };
        }

        const namespace = document.prefixes[''] ?? document.base;

        return namespace !== undefined ? { kind: 'namespace', namespace } : { kind: 'no-namespace' };
    }

    /**
     * Make the IRI of a resource, with a new number for a counter and new identifiers.
     * @param subject The resource.
     * @param document The document it is named in.
     * @param getNextNumber Gives the number a counter takes for the IRIs its pattern matches; see
     * {@link IriTemplate.getNextNumber}.
     * @returns The IRI, or why it cannot be made.
     */
    generate(subject: rdfjs.Term, document: IriDocument, getNextNumber: (pattern: RegExp) => number = () => 1): IriGenerationResult {
        const namespace = this.resolveNamespace(subject, document);

        if (namespace.kind !== 'namespace') {
            return namespace;
        }

        const localPart = this.localPart.generate(this._contextOf(subject, document), namespace.namespace, getNextNumber);

        if (localPart.kind !== 'text') {
            return localPart;
        }

        if (localPart.text.length === 0 || INVALID_LOCAL_PART.test(localPart.text)) {
            return { kind: 'invalid', part: 'localPart', text: localPart.text };
        }

        return { kind: 'iri', iri: namespace.namespace + localPart.text };
    }

    /**
     * Check whether the IRI of a resource follows the rule. A resource outside the namespace of
     * the rule, or outside the document's own namespace when the rule's cannot be resolved, is an
     * external declaration and is not checked.
     * @param subject The resource.
     * @param document The document it is described in.
     * @returns Whether it follows the rule, the IRI it should have where that is known, or why it
     * cannot be checked.
     */
    check(subject: rdfjs.NamedNode, document: IriDocument): IriCheckResult {
        const namespace = this.resolveNamespace(subject, document);

        if (namespace.kind === 'no-namespace') {
            return namespace;
        }

        if (namespace.kind !== 'namespace') {
            return this._isInDocumentNamespace(subject, document) ? namespace : { kind: 'external' };
        }

        if (!subject.value.startsWith(namespace.namespace)) {
            return { kind: 'external' };
        }

        const context = this._contextOf(subject, document);
        const pattern = this.localPart.match(context);

        if (pattern.kind !== 'pattern') {
            return pattern;
        }

        if (pattern.pattern.test(subject.value.slice(namespace.namespace.length))) {
            return { kind: 'conforming' };
        }

        if (this.localPart.isGenerative) {
            return { kind: 'nonconforming' };
        }

        const generated = this.generate(subject, document);

        return generated.kind === 'iri' ? { kind: 'nonconforming', expected: generated.iri } : generated;
    }

    /**
     * Get what the templates of the rule are evaluated against for a resource.
     * @param subject The resource.
     * @param document The document it is named in.
     * @returns The context.
     */
    private _contextOf(subject: rdfjs.Term, document: IriDocument): IriTemplateContext {
        return { subject, graph: document.graph, language: this.language, prefixes: document.prefixes, base: document.base };
    }

    /**
     * Indicate whether a resource is named in the document's own namespace: that of its empty
     * prefix or its base.
     * @param subject The resource.
     * @param document The document.
     * @returns `true` when the IRI starts with one of them.
     */
    private _isInDocumentNamespace(subject: rdfjs.NamedNode, document: IriDocument): boolean {
        const own = [document.prefixes[''], document.base].filter((namespace): namespace is string => namespace !== undefined);

        return own.some(namespace => subject.value.startsWith(namespace));
    }
}
