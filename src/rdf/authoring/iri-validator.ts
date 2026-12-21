import * as rdfjs from "@rdfjs/types";
import { RDFS, SH } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { ClassAncestry } from "./class-ancestry";
import { IriShape } from "./iri-shape";
import { IriShapeContext } from "./iri-shape-context";
import { IriShapeMatch } from "./iri-shape-match";
import { IriShapeSet } from "./iri-shape-set";
import { IriStatus } from "./iri-status";
import { IriValidationOptions } from "./iri-validation-options";
import { IriValidationResult } from "./iri-validation-result";
import { TargetClassMatch } from "./target-class-match";
import { ValueShape } from "./value-shape";
import { ValueStatus } from "./value-status";

/**
 * Validates the status of the IRI of a resource against the shape that names it.
 */
type IriStatusValidator = (subject: rdfjs.NamedNode, shape: IriShape, context: IriShapeContext) => IriStatus;

/**
 * Validates the status of a value of a resource against the value shape that makes it.
 */
type ValueStatusValidator = (subject: rdfjs.NamedNode, shape: ValueShape, context: IriShapeContext) => ValueStatus;

/**
 * Validates the IRIs of the resources of a document against IRI shapes, and the values of their
 * properties against value shapes. Linear in the size of the document: one pass over its subjects,
 * lookups in its graph for the paths of the templates.
 */
export class IriValidator {
    /**
     * The shapes the IRIs and values are validated against.
     */
    private readonly _shapes: IriShapeSet;

    /**
     * The options.
     */
    private readonly _options: IriValidationOptions;

    /**
     * Create a validator.
     * @param shapes The shapes the IRIs and values are validated against.
     * @param options The class hierarchy and the IRIs and values defined elsewhere.
     */
    constructor(shapes: IriShapeSet, options: IriValidationOptions = {}) {
        this._shapes = shapes;
        this._options = options;
    }

    /**
     * Validate the IRIs and generated values of the typed, named resources of a document.
     * @param context The graph, prefixes and base of the document; its class hierarchy, if it has
     * none, is that of the options.
     * @param validateIri Validates the IRI of a resource against the shape that names it, in the
     * context it is given, which holds the class hierarchy of this run; by default
     * {@link IriShape.validate}. An {@link IncrementalIriValidator} passes the status it kept.
     * @param validateValue Validates a value of a resource against the value shape that makes it;
     * by default {@link ValueShape.validate}.
     * @returns The results, in the order of the subjects, each with the result about its IRI first;
     * a missing namespace is reported once.
     */
    validate(context: IriShapeContext, validateIri: IriStatusValidator = (subject, shape, shapeContext) => shape.validate(subject, shapeContext), validateValue: ValueStatusValidator = (subject, shape, shapeContext) => shape.validate(subject, shapeContext)): IriValidationResult[] {
        if (this._shapes.isEmpty) {
            return [];
        }

        const classAncestry = context.classAncestry ?? new ClassAncestry(this._getSuperClassesFunction());
        const shapeContext: IriShapeContext = { ...context, classAncestry };
        const match = this._shapes.createMatcher(classAncestry);
        const matchValues = this._shapes.createValueMatcher(classAncestry);
        const results: IriValidationResult[] = [];
        let namespaceReported = false;

        for (const subject of context.graph.getAllSubjects()) {
            if (subject.termType !== 'NamedNode') {
                continue;
            }

            const types = context.graph.getTypes(subject);

            if (types.length === 0) {
                continue;
            }

            const result = this._validateIri(subject, match(types), shapeContext, validateIri);

            if (result?.code === 'MissingIriNamespace') {
                if (!namespaceReported) {
                    results.push(result);
                    namespaceReported = true;
                }
            } else if (result) {
                results.push(result);
            }

            for (const valueMatch of matchValues(types)) {
                results.push(...this._validateValue(subject, valueMatch, shapeContext, validateValue));
            }
        }

        return results;
    }

    /**
     * Validate the IRI of a resource against the shape that names it.
     * @param subject The resource.
     * @param matched The shape that names it, or the shapes that apply equally.
     * @param context The document with the class hierarchy of this run.
     * @param validateIri Validates the IRI against the shape.
     * @returns A result, or `undefined` when no shape names it or its IRI follows the shape.
     */
    private _validateIri(subject: rdfjs.NamedNode, matched: IriShapeMatch | undefined, context: IriShapeContext, validateIri: IriStatusValidator): IriValidationResult | undefined {
        if (!matched) {
            return undefined;
        }

        if (matched.kind === 'conflict') {
            return IriValidator._getConflictResult(subject, matched.shapes);
        }

        return this._getResult(subject, matched.shape, validateIri(subject, matched.shape, context), context);
    }

    /**
     * Validate a value of a resource against the value shape that makes it.
     * @param subject The resource.
     * @param matched The value shape, or the value shapes that apply equally.
     * @param context The document with the class hierarchy of this run.
     * @param validateValue Validates the value against the shape.
     * @returns The result, if any.
     */
    private _validateValue(subject: rdfjs.NamedNode, matched: TargetClassMatch<ValueShape>, context: IriShapeContext, validateValue: ValueStatusValidator): IriValidationResult[] {
        if (matched.kind === 'conflict') {
            return [IriValidator._getValueConflictResult(subject, matched.shapes)];
        }

        const result = this._getValueResult(subject, matched.shape, validateValue(subject, matched.shape, context), context);

        return result ? [result] : [];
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
            case 'undeclared-prefix':
                return { code: 'UndeclaredPrefix', focusNode, severity: SH.Warning, sourceShape, prefix: status.prefix, message: `The IRI cannot be made: the document declares no prefix '${status.prefix}:'.` };
            case 'no-namespace':
                return { code: 'MissingIriNamespace', severity: SH.Warning, sourceShape, message: 'No IRIs can be made in this document: it declares no empty prefix and no base, and the IRI shape names no namespace.' };
        }
    }

    /**
     * Get the validation result for the status of a value of one resource. A value that must be
     * unique and that another resource has, or would get, is a collision first.
     * @param focusNode The resource.
     * @param valueShape The value shape that makes the value.
     * @param status How the value conforms to the shape.
     * @param context The graph it is described in.
     * @returns A result, or `undefined` when the value follows the shape.
     */
    private _getValueResult(focusNode: rdfjs.NamedNode, valueShape: ValueShape, status: ValueStatus, context: IriShapeContext): IriValidationResult | undefined {
        const property = `<${valueShape.path}>`;
        const collision = this._findValueCollision(focusNode, valueShape, status, context);

        if (collision) {
            return collision;
        }

        switch (status.kind) {
            case 'conforming':
                return undefined;
            case 'missing':
                if (!valueShape.reportsPending) {
                    return undefined;
                }

                return { code: 'PendingValue', focusNode, severity: SH.Warning, valueShape, expectedValue: status.expected, message: status.expected ? `${property} has no value yet; it should be ${IriValidator._formatTerm(status.expected)}.` : `${property} has no value yet.` };
            case 'nonconforming':
                return { code: 'NonconformingValue', focusNode, severity: SH.Warning, valueShape, expectedValue: status.expected, message: status.expected ? `${property} does not have the value of its value shape; it should be ${IriValidator._formatTerm(status.expected)}.` : `${property} does not have one value that fits its value shape '${valueShape.lexicalForm.source}'.` };
            case 'pending':
                return valueShape.reportsPending ? { code: 'PendingValue', focusNode, severity: SH.Warning, valueShape, message: `The value of ${property} cannot be made yet: {${status.slot}} has no value.` } : undefined;
            case 'ambiguous':
                return { code: 'AmbiguousValueTemplate', focusNode, severity: SH.Warning, valueShape, message: `The value of ${property} cannot be made: {${status.slot}} has several values (${status.values.join(', ')}).` };
            case 'undeclared-prefix':
                return { code: 'UndeclaredPrefix', focusNode, severity: SH.Warning, valueShape, prefix: status.prefix, message: `The value of ${property} cannot be made: the document declares no prefix '${status.prefix}:'.` };
            case 'invalid':
                return { code: 'InvalidIri', focusNode, severity: SH.Warning, valueShape, message: `'${status.text}' cannot be the IRI of the value of ${property}: it is not an absolute IRI.` };
        }
    }

    /**
     * Find the collision of a value that must be unique: the value the resource has, or the one it
     * should get, is a value of the same property of another resource.
     * @param focusNode The resource.
     * @param valueShape The value shape that makes the value.
     * @param status How the value conforms to the shape.
     * @param context The graph it is described in.
     * @returns The result, or `undefined` when there is no collision.
     */
    private _findValueCollision(focusNode: rdfjs.NamedNode, valueShape: ValueShape, status: ValueStatus, context: IriShapeContext): IriValidationResult | undefined {
        const value = status.kind === 'conforming' ? status.value : (status.kind === 'missing' || status.kind === 'nonconforming') ? status.expected : undefined;

        if (!valueShape.unique || value === undefined) {
            return undefined;
        }

        const isTaken = [context.graph, this._options.workspaceGraph].some(graph => graph !== undefined && graph.getSubjects(valueShape.path, value).some(subject => !subject.equals(focusNode)));

        if (!isTaken) {
            return undefined;
        }

        const message = `The value ${IriValidator._formatTerm(value)} of <${valueShape.path}> must be unique, but another resource has it.`;

        return { code: 'ValueCollision', focusNode, severity: SH.Violation, valueShape, expectedValue: status.kind === 'conforming' ? undefined : value, message };
    }

    /**
     * Indicate whether an IRI is described in the document or in the workspace graph.
     * @param iri The IRI.
     * @param context The graph of the document.
     * @returns `true` when a resource of that IRI exists.
     */
    private _isDefined(iri: string, context: IriShapeContext): boolean {
        const subject = RdfDataFactory.namedNode(iri);

        return context.graph.hasSubject(subject) || (this._options.workspaceGraph?.hasSubject(subject) ?? false) || (this._options.isDefinedElsewhere?.(iri) ?? false);
    }

    /**
     * Get the function that gives the direct super classes of a class: that of the options, else
     * one that reads the `rdfs:subClassOf` statements of the workspace graph.
     * @returns The function, or `undefined` when there is no class hierarchy.
     */
    private _getSuperClassesFunction(): ((classIri: string) => Iterable<string>) | undefined {
        const workspaceGraph = this._options.workspaceGraph;

        if (this._options.getSuperClasses || !workspaceGraph) {
            return this._options.getSuperClasses;
        }

        return classIri => workspaceGraph.getObjects(RdfDataFactory.namedNode(classIri), RDFS.subClassOf).filter(superClass => superClass.termType === 'NamedNode').map(superClass => superClass.value);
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

    /**
     * Get the result for a property of a resource that several value shapes apply to equally.
     * @param focusNode The resource.
     * @param shapes The value shapes.
     * @returns The result.
     */
    private static _getValueConflictResult(focusNode: rdfjs.NamedNode, shapes: readonly ValueShape[]): IriValidationResult {
        const names = shapes.map(shape => `<${shape.propertyShape}>`).join(', ');

        return { code: 'ValueShapeConflict', focusNode, severity: SH.Warning, valueShape: shapes[0], message: `Several value shapes make <${shapes[0].path}> of the resource equally: ${names}.` };
    }

    /**
     * Write a value as in a message: an IRI in angle brackets, a literal in quotes.
     * @param term The value.
     * @returns The text.
     */
    private static _formatTerm(term: rdfjs.Term): string {
        return term.termType === 'NamedNode' ? `<${term.value}>` : `"${term.value}"`;
    }
}
