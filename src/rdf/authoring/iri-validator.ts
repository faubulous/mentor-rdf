import * as rdfjs from "@rdfjs/types";
import { SH } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { ClassAncestry } from "./class-ancestry";
import { IriShape } from "./iri-shape";
import { IriShapeContext } from "./iri-shape-context";
import { IriShapeSet } from "./iri-shape-set";
import { IriStatus } from "./iri-status";
import { IriValidationOptions } from "./iri-validation-options";
import { IriValidationResult } from "./iri-validation-result";

/**
 * Validates the IRIs of the resources of a document against IRI shapes. Linear in the size of the
 * document: one pass over its subjects, lookups in its graph for the paths of the templates.
 */
export class IriValidator {
    /**
     * The shapes the IRIs are validated against.
     */
    private readonly _shapes: IriShapeSet;

    /**
     * The options.
     */
    private readonly _options: IriValidationOptions;

    /**
     * Create a validator.
     * @param shapes The shapes the IRIs are validated against.
     * @param options The class hierarchy and the IRIs defined elsewhere.
     */
    constructor(shapes: IriShapeSet, options: IriValidationOptions = {}) {
        this._shapes = shapes;
        this._options = options;
    }

    /**
     * Validate the IRIs of the typed, named resources of a document.
     * @param context The graph, prefixes and base of the document; its class hierarchy, if it has
     * none, is that of the options.
     * @param validateIri Validates the IRI of a resource against the shape that names it, in the
     * context it is given, which holds the class hierarchy of this run; by default
     * {@link IriShape.validate}. An {@link IncrementalIriValidator} passes the status it kept.
     * @returns The results, in the order of the subjects; a missing namespace is reported once.
     */
    validate(context: IriShapeContext, validateIri: (subject: rdfjs.NamedNode, shape: IriShape, context: IriShapeContext) => IriStatus = (subject, shape, shapeContext) => shape.validate(subject, shapeContext)): IriValidationResult[] {
        if (this._shapes.isEmpty) {
            return [];
        }

        const classAncestry = context.classAncestry ?? new ClassAncestry(this._options.getSuperClasses);
        const shapeContext: IriShapeContext = { ...context, classAncestry };
        const match = this._shapes.createMatcher(classAncestry);
        const results: IriValidationResult[] = [];
        let namespaceReported = false;

        for (const subject of context.graph.getAllSubjects()) {
            if (subject.termType !== 'NamedNode') {
                continue;
            }

            const types = context.graph.getTypes(subject);
            const matched = types.length > 0 ? match(types) : undefined;

            if (!matched) {
                continue;
            }

            if (matched.kind === 'conflict') {
                results.push(IriValidator._getConflictResult(subject, matched.shapes));

                continue;
            }

            const result = this._getResult(subject, matched.shape, validateIri(subject, matched.shape, shapeContext), context);

            if (result?.code === 'MissingIriNamespace') {
                if (!namespaceReported) {
                    results.push(result);
                    namespaceReported = true;
                }
            } else if (result) {
                results.push(result);
            }
        }

        return results;
    }

    /**
     * Get the validation result for the status of the IRI of one resource.
     * @param focusNode The resource.
     * @param sourceShape The shape it is named by.
     * @param status How its IRI conforms to the shape.
     * @param context The graph, prefixes and base it is described in.
     * @returns A result, or `undefined` when the IRI follows the shape or is not validated.
     */
    private _getResult(focusNode: rdfjs.NamedNode, sourceShape: IriShape, status: IriStatus, context: IriShapeContext): IriValidationResult | undefined {
        switch (status.kind) {
            case 'conforming':
            case 'external':
                return undefined;
            case 'nonconforming':
                if (status.expected !== undefined && this._isDefined(status.expected, context)) {
                    return { code: 'IriCollision', focusNode, severity: SH.Violation, sourceShape, expected: status.expected, message: `The IRI should be <${status.expected}>, but that IRI is already defined.` };
                }

                return {
                    code: 'NonconformingIri',
                    focusNode,
                    severity: SH.Warning,
                    sourceShape,
                    expected: status.expected,
                    message: status.expected !== undefined ? `The IRI does not follow its IRI shape; it should be <${status.expected}>.` : `The IRI does not follow its IRI shape '${sourceShape.localPart.source}'.`
                };
            case 'pending':
                return { code: 'PendingIri', focusNode, severity: SH.Warning, sourceShape, message: `The IRI cannot be made yet: {${status.slot}} has no value.` };
            case 'ambiguous':
                return { code: 'AmbiguousIriTemplate', focusNode, severity: SH.Warning, sourceShape, message: `The IRI cannot be made: {${status.slot}} has several values (${status.values.join(', ')}).` };
            case 'invalid':
                return { code: 'InvalidIri', focusNode, severity: SH.Warning, sourceShape, message: `'${status.text}' cannot be the ${status.part === 'namespace' ? 'namespace' : 'local part'} of an IRI.` };
            case 'no-namespace':
                return { code: 'MissingIriNamespace', severity: SH.Warning, sourceShape, message: 'No IRIs can be made in this document: it declares no empty prefix and no base, and the IRI shape names no namespace.' };
        }
    }

    /**
     * Indicate whether an IRI is described in the document or elsewhere.
     * @param iri The IRI.
     * @param context The graph of the document.
     * @returns `true` when a resource of that IRI exists.
     */
    private _isDefined(iri: string, context: IriShapeContext): boolean {
        return context.graph.hasSubject(RdfDataFactory.namedNode(iri)) || (this._options.isDefinedElsewhere?.(iri) ?? false);
    }

    /**
     * Get the result for a resource that several shapes apply to equally.
     * @param focusNode The resource.
     * @param shapes The shapes.
     * @returns The result.
     */
    private static _getConflictResult(focusNode: rdfjs.NamedNode, shapes: readonly IriShape[]): IriValidationResult {
        const names = shapes.flatMap(shape => shape.nodeShapes).map(nodeShape => `<${nodeShape}>`).join(', ');

        return { code: 'IriShapeConflict', focusNode, severity: SH.Warning, message: `Several IRI shapes apply to the resource equally: ${names}.` };
    }
}
