import { SKOS, XSD } from "../../ontologies";
import { RdfDataFactory } from "../rdf-data-factory";
import { IriTemplate } from "./iri-template";
import { DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE, PREFIXES } from "./tests/helpers";
import { ValueShape } from "./value-shape";

const { literal, namedNode } = RdfDataFactory;

const DOCUMENT = parseTurtle(`${DOCUMENT_PREFIXES}
:C0025 skos:notation "PLANT:0025"^^xsd:token ; rdfs:label "pump" .
:C0026 skos:notation "PLANT:0099"^^xsd:token .
:C0027 rdfs:label "valve" .
:C0028 skos:notation "PLANT:0028"^^xsd:token, "PLANT:28"^^xsd:token .
:C0029 skos:notation "PLANT:0029" .
:Asset1 skos:notation "0f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90" .
:Asset2 skos:notation "0F8C2D4E-5B1A-4C3E-9D7F-2A6B8E1C4F90" .
:Labelled rdfs:label "one"@en, "two"@en .
`);

/**
 * Create a value shape for `skos:notation` of concepts.
 * @param lexicalForm The template of the value.
 * @param options The datatype and kind of the value.
 * @returns The shape.
 */
function createValueShape(lexicalForm: string, options: { datatype?: string; makesIri?: boolean } = {}): ValueShape {
    return new ValueShape({
        id: '_:value',
        propertyShape: '_:property',
        targetClassesByNodeShape: new Map([['_:node', [SKOS.Concept]]]),
        path: SKOS.notation,
        lexicalForm: IriTemplate.parse(lexicalForm, 'value', PREFIXES),
        ...options
    });
}

/**
 * Get a resource of the test document.
 * @param localName Its local name in the test namespace.
 * @returns The resource.
 */
function resource(localName: string) {
    return namedNode(PLANT_NAMESPACE + localName);
}

describe("ValueShape", () => {
    describe("generate", () => {
        it('makes a literal of the datatype of the property shape', () => {
            const shape = createValueShape('PLANT:{$this|digits}', { datatype: XSD.token });

            expect(shape.generate(resource('C0027'), DOCUMENT)).toEqual({ kind: 'value', value: literal('PLANT:0027', namedNode(XSD.token)) });
        });

        it('makes a string without a datatype and an IRI for sh:nodeKind sh:IRI', () => {
            expect(createValueShape('{rdfs:label}').generate(resource('C0027'), DOCUMENT)).toEqual({ kind: 'value', value: literal('valve') });
            expect(createValueShape('{$this|iri}', { makesIri: true }).generate(resource('C0027'), DOCUMENT)).toEqual({ kind: 'value', value: resource('C0027') });
        });

        it('refuses an IRI that is not absolute', () => {
            expect(createValueShape('{rdfs:label}', { makesIri: true }).generate(resource('C0027'), DOCUMENT)).toEqual({ kind: 'invalid', text: 'valve' });
        });

        it('numbers a counter and tells why a value cannot be made', () => {
            expect(createValueShape('{counter|3}-BFO').generate(resource('C0027'), DOCUMENT, () => 36)).toEqual({ kind: 'value', value: literal('036-BFO') });
            expect(createValueShape('{skos:prefLabel}').generate(resource('C0027'), DOCUMENT)).toEqual({ kind: 'pending', slot: 'skos:prefLabel' });
        });
    });

    describe("validate", () => {
        const shape = createValueShape('PLANT:{$this|digits}', { datatype: XSD.token });

        it('accepts the one generated value', () => {
            expect(shape.validate(resource('C0025'), DOCUMENT)).toEqual({ kind: 'conforming', value: literal('PLANT:0025', namedNode(XSD.token)) });
        });

        it('tells the value a property should have when it has none or another', () => {
            expect(shape.validate(resource('C0027'), DOCUMENT)).toEqual({ kind: 'missing', expected: literal('PLANT:0027', namedNode(XSD.token)) });
            expect(shape.validate(resource('C0026'), DOCUMENT)).toEqual({ kind: 'nonconforming', expected: literal('PLANT:0026', namedNode(XSD.token)) });
            expect(shape.validate(resource('C0029'), DOCUMENT)).toEqual({ kind: 'nonconforming', expected: literal('PLANT:0029', namedNode(XSD.token)) });
        });

        it('does not accept several values, even when one of them is the generated one', () => {
            expect(shape.validate(resource('C0028'), DOCUMENT)).toMatchObject({ kind: 'nonconforming' });
        });

        it('tells why the value cannot be validated', () => {
            expect(createValueShape('{rdfs:label}').validate(resource('Labelled'), DOCUMENT)).toEqual({ kind: 'ambiguous', slot: 'rdfs:label', values: ['one', 'two'] });
            expect(createValueShape('{skos:prefLabel}').validate(resource('C0025'), DOCUMENT)).toEqual({ kind: 'pending', slot: 'skos:prefLabel' });
        });

        it('accepts a value that fits the pattern of a template that makes up an identifier', () => {
            const uuid = createValueShape('{uuid}');

            expect(uuid.validate(resource('Asset1'), DOCUMENT)).toMatchObject({ kind: 'conforming' });
            expect(uuid.validate(resource('Asset2'), DOCUMENT)).toEqual({ kind: 'nonconforming' });
            expect(uuid.validate(resource('C0027'), DOCUMENT)).toEqual({ kind: 'missing' });
            expect(createValueShape('{uuid}', { datatype: XSD.token }).validate(resource('Asset1'), DOCUMENT)).toEqual({ kind: 'nonconforming' });
        });
    });
});
