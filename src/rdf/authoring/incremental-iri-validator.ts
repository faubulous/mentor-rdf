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
import { ValueShape } from "./value-shape";
import { ValueStatus } from "./value-status";

/**
 * The validation of the IRI of one focus node, or of one of its values: the shape it was validated
 * against, its status, and the terms whose statements the status was read from.
 */
interface FocusNodeValidation {
    /**
     * The shape the focus node was validated against.
     */
    readonly shape: IriShape | ValueShape;

    /**
     * The status of its IRI or value.
     */
    readonly status: IriStatus | ValueStatus;

    /**
     * The keys of the other terms whose statements the status was read from, see
     * {@link QuadIndex.getTermKey}.
     */
    readonly dependencyKeys: readonly string[];
}

/**
 * Validates the IRIs and generated values of one document as it is edited. It holds an index of the
 * document and the validations of each focus node, and after an edit evaluates the templates again
 * only for the focus nodes whose status read a statement the edit changed. The shapes are matched to every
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
     * The validations of the last call of {@link validate}, by their key: the IRI of the focus node
     * for its IRI, followed by the path for a value.
     */
    private _validationsByKey = new Map<string, FocusNodeValidation>();

    /**
     * The keys of the validations whose status read the statements of a term, by the key of the
     * term.
     */
    private readonly _dependentValidations = new Map<string, Set<string>>();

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
        const previousValidations = this._validationsByKey;
        const stale = this._getStaleValidations();

        this._validationsByKey = new Map();

        const getStatus = <TStatus extends IriStatus | ValueStatus>(subject: rdfjs.NamedNode, key: string, shape: IriShape | ValueShape, validate: () => TStatus) => {
            const isStale = stale.has(subject.value) || stale.has(key);

            return this._getStatus(subject, key, shape, previousValidations.get(key), isStale, validate);
        };

        const results = this._validator.validate(
            this.context,
            (subject, shape, shapeContext) => getStatus(subject, subject.value, shape, () => shape.validate(subject, shapeContext)),
            (subject, shape, shapeContext) => getStatus(subject, `${subject.value} ${shape.path}`, shape, () => shape.validate(subject, shapeContext))
        );

        // The validations of focus nodes that are no longer named or given a value by a shape.
        for (const [key, validation] of previousValidations) {
            if (!this._validationsByKey.has(key)) {
                this._removeDependencies(key, validation);
            }
        }

        this._changedKeys.clear();

        return results;
    }

    /**
     * Get the status of the IRI or a value of a focus node: that of its previous validation if it
     * was validated against the same shape and nothing it read has changed, otherwise a new one.
     * @param subject The focus node.
     * @param key The key of the validation.
     * @param shape The shape that names it or makes the value.
     * @param previous The previous validation, if any.
     * @param isStale Whether a statement the previous validation read has changed.
     * @param validate Validates the IRI or value against the shape.
     * @returns The status.
     */
    private _getStatus<TStatus extends IriStatus | ValueStatus>(subject: rdfjs.NamedNode, key: string, shape: IriShape | ValueShape, previous: FocusNodeValidation | undefined, isStale: boolean, validate: () => TStatus): TStatus {
        if (previous?.shape === shape && !isStale) {
            this._validationsByKey.set(key, previous);

            return previous.status as TStatus;
        }

        if (previous) {
            this._removeDependencies(key, previous);
        }

        const { result: status, reads: dependencyKeys } = this.context.graph.recordReads(validate, subject.value);

        for (const dependencyKey of dependencyKeys) {
            let dependents = this._dependentValidations.get(dependencyKey);

            if (!dependents) {
                dependents = new Set();
                this._dependentValidations.set(dependencyKey, dependents);
            }

            dependents.add(key);
        }

        this._validationsByKey.set(key, { shape, status, dependencyKeys });

        return status;
    }

    /**
     * Get the validations whose previous status may have changed: the keys of the terms whose
     * statements changed, which stand for the validations of those focus nodes, and the keys of the
     * validations that read the statements of a changed term.
     * @returns The keys.
     */
    private _getStaleValidations(): Set<string> {
        const stale = new Set<string>();

        for (const key of this._changedKeys) {
            stale.add(key);
            this._dependentValidations.get(key)?.forEach(dependent => stale.add(dependent));
        }

        return stale;
    }

    /**
     * Remove a validation that is no longer current from the dependencies.
     * @param key The key of the validation.
     * @param validation The validation.
     */
    private _removeDependencies(key: string, validation: FocusNodeValidation): void {
        for (const dependencyKey of validation.dependencyKeys) {
            const dependents = this._dependentValidations.get(dependencyKey);

            dependents?.delete(key);

            if (dependents?.size === 0) {
                this._dependentValidations.delete(dependencyKey);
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
