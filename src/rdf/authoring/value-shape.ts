import * as rdfjs from "@rdfjs/types";
import { XSD } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { ClassAncestry } from "./class-ancestry";
import { IriShapeContext } from "./iri-shape-context";
import { IriTemplate } from "./iri-template";
import { IriTemplateContext } from "./iri-template-context";
import { ValueGenerationResult } from "./value-generation-result";
import { ValueStatus } from "./value-status";

/**
 * An absolute IRI: a scheme and characters that can be written between `<` and `>`.
 */
const ABSOLUTE_IRI = /^[a-z][a-z0-9+.-]*:[^\s<>"{}|\\^`]*$/i;

/**
 * How the value of a property of the focus nodes of one or more node shapes is made: a template
 * for its lexical form, read from the `mint:ValueShape` of a property shape.
 */
export class ValueShape {
    /**
     * The IRI or blank node label of the `mint:ValueShape` the shape was read from.
     */
    readonly id: string;

    /**
     * The IRI or blank node label of the property shape that links to the shape by `mint:value`.
     */
    readonly propertyShape: string;

    /**
     * The node shapes that hold the property shape by `sh:property`.
     */
    readonly nodeShapes: readonly string[];

    /**
     * The classes whose instances get the value, from the `sh:targetClass` of the node shapes.
     */
    readonly targetClasses: readonly string[];

    /**
     * The `sh:targetClass` values of each node shape, by node shape.
     */
    private readonly _targetClassesByNodeShape: ReadonlyMap<string, readonly string[]>;

    /**
     * The predicate of the property, the one step of the `sh:path` of the property shape.
     */
    readonly path: string;

    /**
     * The template of the lexical form of the value, or of its IRI.
     */
    readonly lexicalForm: IriTemplate;

    /**
     * Whether the value is an IRI, by `sh:nodeKind sh:IRI`; otherwise it is a literal.
     */
    readonly makesIri: boolean;

    /**
     * The datatype of a literal value: the `sh:datatype` of the property shape, else `xsd:string`.
     */
    readonly datatype: string;

    /**
     * Whether no two resources may have the same value: by `mint:unique true`, or because the
     * template makes up a number or an identifier.
     */
    readonly unique: boolean;

    /**
     * Whether a missing value is reported; not when the property shape requires a value by
     * `sh:minCount`, since SHACL reports it then.
     */
    readonly reportsPending: boolean;

    /**
     * The language of the literals a slot reads when it names none.
     */
    readonly language: string;

    /**
     * Create a value shape.
     * @param options The parts of the shape.
     */
    constructor(options: {
        id: string;
        propertyShape: string;
        /**
         * The target classes of each node shape that holds the property shape.
         */
        targetClassesByNodeShape: ReadonlyMap<string, readonly string[]>;
        path: string;
        lexicalForm: IriTemplate;
        makesIri?: boolean;
        datatype?: string;
        unique?: boolean;
        reportsPending?: boolean;
        language?: string;
    }) {
        this.id = options.id;
        this.propertyShape = options.propertyShape;
        this.nodeShapes = [...options.targetClassesByNodeShape.keys()];
        this.targetClasses = [...new Set([...options.targetClassesByNodeShape.values()].flat())];
        this._targetClassesByNodeShape = options.targetClassesByNodeShape;
        this.path = options.path;
        this.lexicalForm = options.lexicalForm;
        this.makesIri = options.makesIri ?? false;
        this.datatype = options.datatype ?? XSD.string;
        this.unique = (options.unique ?? false) || options.lexicalForm.isGenerative;
        this.reportsPending = options.reportsPending ?? true;
        this.language = options.language ?? 'en';
    }

    /**
     * Indicate whether the template reads the resource itself, so that the value can only be made
     * once the resource has its IRI.
     */
    get readsThis(): boolean {
        return this.lexicalForm.readsThis;
    }

    /**
     * Make the value of the property of a resource, with a new number for a counter and new
     * identifiers.
     * @param subject The resource.
     * @param context The graph, prefixes and base the resource is described in.
     * @param getNextNumber Gives the number a counter takes for the values its pattern matches; see
     * {@link IriTemplate.getNextNumber}.
     * @returns The value, or why it cannot be made.
     */
    generate(subject: rdfjs.Term, context: IriShapeContext, getNextNumber: (pattern: RegExp) => number = () => 1): ValueGenerationResult {
        const text = this.lexicalForm.generate(this._getTemplateContext(subject, context), '', getNextNumber);

        return text.kind === 'text' ? this._createValue(text.text) : text;
    }

    /**
     * Validate whether the property of a resource has the value the shape makes: exactly one value,
     * the generated one, or for a template that makes up a number or an identifier, one that fits
     * its pattern.
     * @param subject The resource.
     * @param context The graph, prefixes and base the resource is described in.
     * @returns Whether the value conforms, the value it should be where that is known, or why it
     * cannot be validated.
     */
    validate(subject: rdfjs.Term, context: IriShapeContext): ValueStatus {
        const templateContext = this._getTemplateContext(subject, context);
        const values = context.graph.getObjects(subject, this.path);

        if (this.lexicalForm.isGenerative) {
            return this._validatePattern(templateContext, values);
        }

        const text = this.lexicalForm.evaluate(templateContext);

        if (text.kind !== 'text') {
            return text;
        }

        const expected = this._createValue(text.text);

        if (expected.kind !== 'value') {
            return expected;
        }

        if (values.length === 0) {
            return { kind: 'missing', expected: expected.value };
        }

        return values.length === 1 && values[0].equals(expected.value) ? { kind: 'conforming', value: values[0] } : { kind: 'nonconforming', expected: expected.value };
    }

    /**
     * Apply the type rule to the types of a resource this shape gives a value; see
     * {@link ClassAncestry.selectTypes}.
     * @param types The types of the resource.
     * @param ancestry The class hierarchy.
     * @returns The one type to read, several when they are equally specific, or none.
     */
    selectTypes(types: readonly rdfjs.Term[], ancestry: ClassAncestry): rdfjs.Term[] {
        return ancestry.selectTypes(types, this._targetClassesByNodeShape.values());
    }

    /**
     * Validate the values of a template that makes up a number or an identifier: the one value must
     * fit its pattern.
     * @param context What the template is evaluated against.
     * @param values The values of the property.
     * @returns The status.
     */
    private _validatePattern(context: IriTemplateContext, values: readonly rdfjs.Term[]): ValueStatus {
        const pattern = this.lexicalForm.match(context);

        if (pattern.kind !== 'pattern') {
            return pattern;
        }

        if (values.length === 0) {
            return { kind: 'missing' };
        }

        const value = values[0];

        return values.length === 1 && this._hasKind(value) && pattern.pattern.test(value.value) ? { kind: 'conforming', value } : { kind: 'nonconforming' };
    }

    /**
     * Indicate whether a value is of the kind the shape makes: an IRI, or a literal of its datatype
     * without a language.
     * @param value The value.
     * @returns `true` when it is.
     */
    private _hasKind(value: rdfjs.Term): boolean {
        if (this.makesIri) {
            return value.termType === 'NamedNode';
        }

        return value.termType === 'Literal' && value.language === '' && value.datatype.value === this.datatype;
    }

    /**
     * Create the value for a generated text: an IRI, which must be absolute, or a literal of the
     * datatype.
     * @param text The text.
     * @returns The value, or the text when it cannot be an IRI.
     */
    private _createValue(text: string): ValueGenerationResult {
        if (!this.makesIri) {
            return { kind: 'value', value: RdfDataFactory.literal(text, RdfDataFactory.namedNode(this.datatype)) };
        }

        return ABSOLUTE_IRI.test(text) ? { kind: 'value', value: RdfDataFactory.namedNode(text) } : { kind: 'invalid', text };
    }

    /**
     * Get what the template of the shape is evaluated against for a resource.
     * @param subject The resource.
     * @param context The graph, prefixes, base and class hierarchy the resource is described in.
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
}
