import { DatasetView } from "../dataset-view";
import { Store } from "../store";
import { IriValidator, IriValidationResult } from "./iri-validator";
import { parseTurtle, readShapes, SHAPE_PREFIXES } from "./tests/helpers";

const SHAPES = readShapes(`${SHAPE_PREFIXES}
:ClassShape a sh:NodeShape ;
    sh:targetClass owl:Class ;
    shx:iri [ a shx:IriShape ; shx:localPart "{rdfs:label|pascal}" ] .

:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    shx:iri [ a shx:IriShape ; shx:localPart "C{counter|3}" ; shx:severity sh:Info ] .

:SchemeShape a sh:NodeShape ;
    sh:targetClass skos:ConceptScheme ;
    shx:iri [ a shx:IriShape ; shx:localPart "{rdfs:label|kebab}" ] .

:CollectionShape a sh:NodeShape ;
    sh:targetClass skos:ConceptScheme ;
    shx:iri [ a shx:IriShape ; shx:localPart "{rdfs:label|snake}" ] .
`).shapes;

const DOCUMENT_PREFIXES = `
PREFIX owl: <http://www.w3.org/2002/07/owl#>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#>
PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
`;

/**
 * Validate a document in Turtle and describe its results in short.
 * @param body The statements, after the prefixes of the test and an empty prefix of its own.
 * @param validator The validator.
 * @returns The results as code, local name, expected local name and severity.
 */
function validate(body: string, validator = new IriValidator(SHAPES)): string[] {
    const document = parseTurtle(`${DOCUMENT_PREFIXES}\nPREFIX : <https://example.org/plant#>\n${body}`);

    return validator.validate(document).map(_describe);
}

/**
 * Describe a result in short.
 * @param result The result.
 * @returns Its code, the local name of its focus node, the local name it should have and the
 * local name of its severity.
 */
function _describe(result: IriValidationResult): string {
    const local = (iri?: string) => iri?.replace('https://example.org/plant#', ':') ?? '-';

    return `${result.code} ${local(result.focusNode?.value)} ${local(result.expected)} ${result.severity.replace('http://www.w3.org/ns/shacl#', 'sh:')}`;
}

describe("IriValidator", () => {
    it('reports nothing for IRIs that follow their shapes', () => {
        expect(validate(`
:PumpStation a owl:Class ; rdfs:label "pump station" .
:C001 a skos:Concept .
`)).toEqual([]);
    });

    it('reports an IRI that does not follow its shape, with the IRI it should have', () => {
        expect(validate(`
:Pump_Station a owl:Class ; rdfs:label "pump station" .
:Concept1 a skos:Concept .
`)).toEqual([
            'iri-nonconforming :Pump_Station :PumpStation sh:Warning',
            'iri-nonconforming :Concept1 - sh:Info'
        ]);
    });

    it('reports the IRI a resource should have as a collision when it is taken', () => {
        expect(validate(`
:Pump a owl:Class ; rdfs:label "pump" .
:Pump2 a owl:Class ; rdfs:label "pump" .
:Valve2 a owl:Class ; rdfs:label "valve" .
`, new IriValidator(SHAPES, { isDefinedElsewhere: iri => iri.endsWith('#Valve') }))).toEqual([
            'iri-collision :Pump2 :Pump sh:Violation',
            'iri-collision :Valve2 :Valve sh:Violation'
        ]);
    });

    it('reports resources whose IRI cannot be made yet or not at all', () => {
        expect(validate(`
:Unnamed a owl:Class .
:Twice a owl:Class ; rdfs:label "one", "two" .
:Odd a owl:Class ; rdfs:label "!!!" .
`)).toEqual([
            'iri-pending :Unnamed - sh:Warning',
            'iri-template-ambiguous :Twice - sh:Warning',
            'iri-invalid :Odd - sh:Warning'
        ]);
    });

    it('leaves untyped resources, blank nodes and external declarations alone', () => {
        expect(validate(`
:untyped rdfs:label "untyped" .
[] a owl:Class ; rdfs:label "anonymous" .
skos:Concept a owl:Class ; rdfs:label "Concept" .
<https://other.org/pump> a owl:Class .
`)).toEqual([]);
    });

    it('names instances of subclasses by the shape of their class', () => {
        const validator = new IriValidator(SHAPES, { getSuperClasses: classIri => classIri === 'https://example.org/plant#Term' ? ['http://www.w3.org/2004/02/skos/core#Concept'] : [] });

        expect(validate(':Term1 a :Term .', validator)).toEqual(['iri-nonconforming :Term1 - sh:Info']);
    });

    it('reports resources that several shapes apply to equally', () => {
        expect(validate(':plant a skos:ConceptScheme ; rdfs:label "plant" .')).toEqual(['iri-shape-conflict :plant - sh:Warning']);
    });

    it('reports a document without a namespace once', () => {
        const document = parseTurtle(`${DOCUMENT_PREFIXES}
<https://example.org/A> a owl:Class ; rdfs:label "a" .
<https://example.org/B> a owl:Class ; rdfs:label "b" .
`);

        expect(new IriValidator(SHAPES).validate(document).map(_describe)).toEqual(['iri-no-namespace - - sh:Warning']);
    });

    it('validates nothing without shapes', () => {
        expect(validate(':x a owl:Class .', new IriValidator(readShapes(SHAPE_PREFIXES).shapes))).toEqual([]);
    });

    it('validates the graph of a document in a store as it validates its statements', () => {
        const text = `${DOCUMENT_PREFIXES}\nPREFIX : <https://example.org/plant#>\n:Pump_Station a owl:Class ; rdfs:label "pump station" .\n:Unnamed a owl:Class .`;
        const parsed = parseTurtle(text);
        const store = new Store().loadTurtle(text, 'urn:document', false);
        const graph = new DatasetView(store, { graphUris: ['urn:document'], includeInferred: false });

        expect(new IriValidator(SHAPES).validate({ ...parsed, graph }).map(_describe)).toEqual(new IriValidator(SHAPES).validate(parsed).map(_describe));
        expect(new IriValidator(SHAPES).validate({ ...parsed, graph }).map(_describe)).toEqual(['iri-nonconforming :Pump_Station :PumpStation sh:Warning', 'iri-pending :Unnamed - sh:Warning']);
    });
});
