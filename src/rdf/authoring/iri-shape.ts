import * as rdfjs from "@rdfjs/types";
import { SH } from "../../ontologies";
import { ClassAncestry } from "./class-ancestry";
import { IriGenerationResult } from "./iri-generation-result";
import { IriShapeContext } from "./iri-shape-context";
import { IriShapeFailureReason } from "./iri-shape-failure-reason";
import { IriShapeNamespace } from "./iri-shape-namespace";
import { IriStatus } from "./iri-status";
import { IriTemplate } from "./iri-template";
import { IriTemplateContext } from "./iri-template-context";

/**
 * Characters that cannot be part of the local part of an IRI written in a document.
 */
const INVALID_LOCAL_PART = /[\s<>"{}|\\^`#]/u;

/**
 * An absolute IRI that ends in `#` or `/`, where a local part can follow.
 */
const VALID_NAMESPACE = /^[a-z][a-z0-9+.-]*:\S*[#/]$/i;

/**
 * The status of an IRI that follows its IRI shape; one object for all validations.
 */
const CONFORMING: IriStatus = Object.freeze({ kind: 'conforming' });

/**
 * The status of an IRI outside the namespace of its IRI shape; one object for all validations.
 */
const EXTERNAL: IriStatus = Object.freeze({ kind: 'external' });

/**
 * The failure reason of a document without a namespace; one object for all validations.
 */
const NO_NAMESPACE: IriShapeFailureReason = Object.freeze({ kind: 'no-namespace' });

/**
 * How the IRIs of the focus nodes of one or more node shapes are made: a namespace and a template
 * for the local part, read from a `mint:IriShape`.
 */
export class IriShape {
    /**
     * The IRI or blank node label of the `mint:IriShape` the shape was read from.
     */
    readonly id: string;

    /**
     * The node shapes that link to the shape by `mint:iri`.
     */
    readonly nodeShapes: readonly string[];

    /**
     * The classes whose instances the shape names, from the `sh:targetClass` of its node shapes.
     */
    readonly targetClasses: readonly string[];

    /**
     * The `sh:targetClass` values of each node shape, by node shape.
     */
    private readonly _targetClassesByNodeShape: ReadonlyMap<string, readonly string[]>;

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
     * Always `sh:Warning`.
     * @deprecated The shapes no longer set a severity: a result about an IRI that does not follow
     * the shape is a warning, and the repository configuration overrides severities. Removed in
     * the next major.
     */
    readonly severity: string;

    /**
     * Create an IRI shape.
     * @param options The parts of the shape.
     */
    constructor(options: {
        id: string;
        nodeShapes: readonly string[];
        targetClasses: readonly string[];
        /**
         * The target classes of each node shape; by default every node shape has all of them.
         */
        targetClassesByNodeShape?: ReadonlyMap<string, readonly string[]>;
        namespace?: IriShapeNamespace;
        localPart: IriTemplate;
        language?: string;
        /**
         * @deprecated Ignored; removed in the next major.
         */
        severity?: string;
    }) {
        this.id = options.id;
        this.nodeShapes = options.nodeShapes;
        this.targetClasses = options.targetClasses;
        this._targetClassesByNodeShape = options.targetClassesByNodeShape ?? new Map(options.nodeShapes.map(nodeShape => [nodeShape, options.targetClasses]));
        this.namespace = options.namespace;
        this.localPart = options.localPart;
        this.language = options.language ?? 'en';
        this.severity = SH.Warning;
    }

    /**
     * Indicate whether a text can be the namespace of the IRIs of an IRI shape: an absolute IRI that
     * ends in `#` or `/`.
     * @param text The text.
     * @returns `true` when it can.
     */
    static isValidNamespace(text: string): boolean {
        return VALID_NAMESPACE.test(text);
    }

    /**
     * Get the namespace of the IRI of a resource: that of the shape, else the document's empty
     * prefix, else its base.
     * @param subject The resource.
     * @param context The graph, prefixes and base the resource is named in.
     * @returns The namespace, or why there is none.
     */
    resolveNamespace(subject: rdfjs.Term, context: IriShapeContext): { readonly kind: 'namespace'; readonly namespace: string } | IriShapeFailureReason {
        const namespace = this._getNamespace(this._getTemplateContext(subject, context));

        return typeof namespace === 'string' ? { kind: 'namespace', namespace } : namespace;
    }

    /**
     * Make the IRI of a resource, with a new number for a counter and new identifiers.
     * @param subject The resource.
     * @param context The graph, prefixes and base the resource is named in.
     * @param getNextNumber Gives the number a counter takes for the IRIs its pattern matches; see
     * {@link IriTemplate.getNextNumber}.
     * @returns The IRI, or why it cannot be made.
     */
    generate(subject: rdfjs.Term, context: IriShapeContext, getNextNumber: (pattern: RegExp) => number = () => 1): IriGenerationResult {
        return this._generate(this._getTemplateContext(subject, context), getNextNumber);
    }

    /**
     * Validate whether the IRI of a resource follows the shape. A resource outside the namespace of
     * the shape, or outside the document's own namespace when the shape's cannot be resolved, is an
     * external declaration and is not validated.
     * @param subject The resource.
     * @param context The graph, prefixes and base the resource is described in.
     * @returns Whether it follows the shape, the IRI it should have where that is known, or why it
     * cannot be validated.
     */
    validate(subject: rdfjs.NamedNode, context: IriShapeContext): IriStatus {
        const templateContext = this._getTemplateContext(subject, context);
        const namespace = this._getNamespace(templateContext);

        if (typeof namespace !== 'string') {
            if (namespace.kind === 'no-namespace') {
                return namespace;
            }

            return this._isInDocumentNamespace(subject, context) ? namespace : EXTERNAL;
        }

        if (!subject.value.startsWith(namespace)) {
            return EXTERNAL;
        }

        const result = this.localPart.test(templateContext, subject.value, namespace.length);

        if (result.kind === 'match') {
            return CONFORMING;
        }

        if (result.kind !== 'mismatch') {
            return result;
        }

        if (this.localPart.isGenerative) {
            return { kind: 'nonconforming' };
        }

        const generated = this._generate(templateContext, () => 1);

        return generated.kind === 'iri' ? { kind: 'nonconforming', expected: generated.iri } : generated;
    }

    /**
     * Get the namespace of the IRI of a resource: that of the shape, else the document's empty
     * prefix, else its base.
     * @param context What the templates are evaluated against.
     * @returns The namespace, or why there is none.
     */
    private _getNamespace(context: IriTemplateContext): string | IriShapeFailureReason {
        if (this.namespace?.kind === 'fixed') {
            return this.namespace.iri;
        }

        if (this.namespace?.kind === 'template') {
            const result = this.namespace.template.evaluate(context);

            if (result.kind !== 'text') {
                return result;
            }

            return IriShape.isValidNamespace(result.text) ? result.text : { kind: 'invalid', part: 'namespace', text: result.text };
        }

        return context.prefixes[''] ?? context.base ?? NO_NAMESPACE;
    }

    /**
     * Make the IRI of a resource, with a new number for a counter and new identifiers.
     * @param context What the templates are evaluated against.
     * @param getNextNumber Gives the number a counter takes for the IRIs its pattern matches.
     * @returns The IRI, or why it cannot be made.
     */
    private _generate(context: IriTemplateContext, getNextNumber: (pattern: RegExp) => number): IriGenerationResult {
        const namespace = this._getNamespace(context);

        if (typeof namespace !== 'string') {
            return namespace;
        }

        const localPart = this.localPart.generate(context, namespace, getNextNumber);

        if (localPart.kind !== 'text') {
            return localPart;
        }

        if (localPart.text.length === 0 || INVALID_LOCAL_PART.test(localPart.text)) {
            return { kind: 'invalid', part: 'localPart', text: localPart.text };
        }

        return { kind: 'iri', iri: namespace + localPart.text };
    }

    /**
     * Apply the type rule to the types of a resource this shape names: types outside the targets of
     * the node shapes that named it are dropped, and of the rest the most specific are kept. The
     * node shapes that named it are those with the most specific of this shape's target classes
     * that the types fall under.
     * @param types The types of the resource.
     * @param ancestry The class hierarchy.
     * @returns The one type to read, several when they are equally specific, or none.
     */
    selectTypes(types: readonly rdfjs.Term[], ancestry: ClassAncestry): rdfjs.Term[] {
        const classes = types.filter(type => type.termType === 'NamedNode');
        const reached = this.targetClasses.filter(target => classes.some(type => type.value === target || ancestry.getAncestors(type.value).has(target)));
        const matched = new Set(ancestry.getMostSpecific(reached));
        const allowed = new Set<string>();

        for (const targets of this._targetClassesByNodeShape.values()) {
            if (targets.some(target => matched.has(target))) {
                targets.forEach(target => allowed.add(target));
            }
        }

        const kept = classes.filter(type => ancestry.fallsUnder(type.value, allowed));
        const mostSpecific = new Set(ancestry.getMostSpecific([...new Set(kept.map(type => type.value))]));

        // Each most specific type once, as the resource first states it.
        return kept.filter(type => mostSpecific.delete(type.value));
    }

    /**
     * Get what the templates of the shape are evaluated against for a resource.
     * @param subject The resource.
     * @param context The graph, prefixes, base and class hierarchy the resource is named in.
     * @returns The template context.
     */
    private _getTemplateContext(subject: rdfjs.Term, context: IriShapeContext): IriTemplateContext {
        return {
            subject,
            graph: context.graph,
            language: this.language,
            prefixes: context.prefixes,
            base: context.base,
            selectTypes: types => this.selectTypes(types, context.classAncestry ?? new ClassAncestry())
        };
    }

    /**
     * Indicate whether a resource is named in the document's own namespace: that of its empty
     * prefix or its base.
     * @param subject The resource.
     * @param context The prefixes and base of the document.
     * @returns `true` when the IRI starts with one of them.
     */
    private _isInDocumentNamespace(subject: rdfjs.NamedNode, context: IriShapeContext): boolean {
        const emptyPrefix = context.prefixes[''];

        return (emptyPrefix !== undefined && subject.value.startsWith(emptyPrefix))
            || (context.base !== undefined && subject.value.startsWith(context.base));
    }
}
