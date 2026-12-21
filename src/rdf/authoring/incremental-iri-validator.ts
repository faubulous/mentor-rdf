import * as rdfjs from "@rdfjs/types";
import { GraphChange } from "../graph-change";
import { QuadIndex } from "../quad-index";
import { IriShape } from "./iri-shape";
import { IriShapeContext } from "./iri-shape-context";
import { IriShapeSet } from "./iri-shape-set";
import { IriStatus } from "./iri-status";
import { IriValidationOptions } from "./iri-validation-options";
import { IriValidationResult } from "./iri-validation-result";
import { IriValidator } from "./iri-validator";

/**
 * The validation of the IRI of one focus node: the shape it was validated against, its status, and
 * the terms whose statements the status was read from.
 */
interface FocusNodeValidation {
    /**
     * The shape the focus node was validated against.
     */
    readonly shape: IriShape;

    /**
     * The status of its IRI.
     */
    readonly status: IriStatus;

    /**
     * The keys of the other terms whose statements the status was read from, see
     * {@link QuadIndex.getTermKey}.
     */
    readonly dependencyKeys: readonly string[];
}

/**
 * Validates the IRIs of one document as it is edited. It holds an index of the document and the
 * validation of each focus node, and after an edit evaluates the templates again only for the
 * focus nodes whose status read a statement the edit changed. The shapes are matched to every
 * resource on each validation, so that a change of the class hierarchy, wherever it is stated, is
 * never missed.
 */
export class IncrementalIriValidator {
    /**
     * The context of the document, with the index that edits are applied to.
     */
    readonly context: IriShapeContext & { readonly graph: QuadIndex };

    /**
     * Matches the shapes and turns the status of focus nodes into results.
     */
    private readonly _validator: IriValidator;

    /**
     * The predicates the templates of the shapes read; statements of other predicates are not
     * indexed.
     */
    private readonly _predicates: ReadonlySet<string>;

    /**
     * The validations of the last call of {@link validate}, by the IRI of their focus node.
     */
    private _validationsByFocusNode = new Map<string, FocusNodeValidation>();

    /**
     * The IRIs of the focus nodes whose status read the statements of a term, by the key of the term.
     */
    private readonly _dependentFocusNodes = new Map<string, Set<string>>();

    /**
     * The keys of the terms whose statements changed since the last validation.
     */
    private readonly _changedKeys = new Set<string>();

    /**
     * Create a validator for a document.
     * @param shapes The shapes the IRIs are validated against.
     * @param options The class hierarchy and the IRIs defined elsewhere.
     * @param quads The statements of the document; only those the shapes read are kept.
     * @param prefixes The namespaces of the prefixes the document declares.
     * @param base The base IRI of the document, if any.
     */
    constructor(shapes: IriShapeSet, options: IriValidationOptions, quads: Iterable<rdfjs.Quad>, prefixes: Readonly<Record<string, string>>, base?: string) {
        this._validator = new IriValidator(shapes, options);
        this._predicates = shapes.predicates;
        this.context = { graph: new QuadIndex(this._getReadStatements(quads)), prefixes, base };
    }

    /**
     * Apply an edit of the document. The statuses it may change are evaluated again on the next
     * {@link validate}.
     * @param change The statements the edit added and deleted.
     */
    update(change: GraphChange): void {
        for (const quad of this._getReadStatements(change.deleted)) {
            this.context.graph.delete(quad);
            this._markChanged(quad);
        }

        for (const quad of this._getReadStatements(change.added)) {
            this.context.graph.add(quad);
            this._markChanged(quad);
        }
    }

    /**
     * Validate the IRIs of the document.
     * @returns The results, as {@link IriValidator.validate} gives them.
     */
    validate(): IriValidationResult[] {
        const previousValidations = this._validationsByFocusNode;
        const staleFocusNodes = this._getStaleFocusNodes();

        this._validationsByFocusNode = new Map();

        const results = this._validator.validate(this.context, (subject, shape, shapeContext) => this._getStatus(subject, shape, shapeContext, previousValidations.get(subject.value), staleFocusNodes.has(subject.value)));

        // The focus nodes that are no longer named by a shape.
        for (const [iri, validation] of previousValidations) {
            if (!this._validationsByFocusNode.has(iri)) {
                this._removeDependencies(iri, validation);
            }
        }

        this._changedKeys.clear();

        return results;
    }

    /**
     * Get the status of the IRI of a focus node: that of its previous validation if it was
     * validated against the same shape and nothing it read has changed, otherwise a new one.
     * @param subject The focus node.
     * @param shape The shape that names it.
     * @param shapeContext The document with the class hierarchy of this run.
     * @param previous The previous validation of the focus node, if any.
     * @param isStale Whether a statement the previous validation read has changed.
     * @returns The status.
     */
    private _getStatus(subject: rdfjs.NamedNode, shape: IriShape, shapeContext: IriShapeContext, previous: FocusNodeValidation | undefined, isStale: boolean): IriStatus {
        if (previous?.shape === shape && !isStale) {
            this._validationsByFocusNode.set(subject.value, previous);

            return previous.status;
        }

        if (previous) {
            this._removeDependencies(subject.value, previous);
        }

        const { result: status, reads: dependencyKeys } = this.context.graph.recordReads(() => shape.validate(subject, shapeContext), subject.value);

        for (const key of dependencyKeys) {
            let dependents = this._dependentFocusNodes.get(key);

            if (!dependents) {
                dependents = new Set();
                this._dependentFocusNodes.set(key, dependents);
            }

            dependents.add(subject.value);
        }

        this._validationsByFocusNode.set(subject.value, { shape, status, dependencyKeys });

        return status;
    }

    /**
     * Get the focus nodes whose previous status may have changed: those whose statements changed
     * and those whose status read the statements of a changed term.
     * @returns The IRIs of the focus nodes.
     */
    private _getStaleFocusNodes(): Set<string> {
        const stale = new Set<string>();

        for (const key of this._changedKeys) {
            stale.add(key);
            this._dependentFocusNodes.get(key)?.forEach(dependent => stale.add(dependent));
        }

        return stale;
    }

    /**
     * Remove a validation that is no longer current from the dependencies.
     * @param iri The IRI of its focus node.
     * @param validation The validation.
     */
    private _removeDependencies(iri: string, validation: FocusNodeValidation): void {
        for (const key of validation.dependencyKeys) {
            const dependents = this._dependentFocusNodes.get(key);

            dependents?.delete(iri);

            if (dependents?.size === 0) {
                this._dependentFocusNodes.delete(key);
            }
        }
    }

    /**
     * Take note that the statements of the subject and the object of a quad changed: the subject
     * may have other types or values, and the object other subjects pointing to it.
     * @param quad The added or deleted quad.
     */
    private _markChanged(quad: rdfjs.Quad): void {
        this._changedKeys.add(QuadIndex.getTermKey(quad.subject));
        this._changedKeys.add(QuadIndex.getTermKey(quad.object));
    }

    /**
     * Get the statements of the predicates the shapes read.
     * @param quads The statements.
     * @returns Those of the predicates the shapes read.
     */
    private *_getReadStatements(quads: Iterable<rdfjs.Quad>): Generator<rdfjs.Quad> {
        for (const quad of quads) {
            if (this._predicates.has(quad.predicate.value)) {
                yield quad;
            }
        }
    }
}
