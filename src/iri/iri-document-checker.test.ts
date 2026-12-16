import { IriDocumentChecker, IriReport } from "./iri-document-checker";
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
 * Check a document in Turtle and describe its reports in short.
 * @param body The statements, after the prefixes of the test and an empty prefix of its own.
 * @param checker The checker.
 * @returns The reports as code, local name and expected local name.
 */
function check(body: string, checker = new IriDocumentChecker(SHAPES)): string[] {
    const document = parseTurtle(`${DOCUMENT_PREFIXES}\nPREFIX : <https://example.org/plant#>\n${body}`);

    return checker.check(document).map(_describe);
}

/**
 * Describe a report in short.
 * @param report The report.
 * @returns Its code, the local name of its subject and the local name it should have.
 */
function _describe(report: IriReport): string {
    const local = (iri?: string) => iri?.replace('https://example.org/plant#', ':') ?? '-';

    return `${report.code} ${local(report.subject?.value)} ${local(report.expected)} ${report.severity}`;
}

describe("IriDocumentChecker", () => {
    it('reports nothing for IRIs that follow their shapes', () => {
        expect(check(`
:PumpStation a owl:Class ; rdfs:label "pump station" .
:C001 a skos:Concept .
`)).toEqual([]);
    });

    it('reports an IRI that does not follow its shape, with the IRI it should have', () => {
        expect(check(`
:Pump_Station a owl:Class ; rdfs:label "pump station" .
:Concept1 a skos:Concept .
`)).toEqual([
            'iri-nonconforming :Pump_Station :PumpStation warning',
            'iri-nonconforming :Concept1 - info'
        ]);
    });

    it('reports the IRI a resource should have as a collision when it is taken', () => {
        expect(check(`
:Pump a owl:Class ; rdfs:label "pump" .
:Pump2 a owl:Class ; rdfs:label "pump" .
:Valve2 a owl:Class ; rdfs:label "valve" .
`, new IriDocumentChecker(SHAPES, { isDefinedElsewhere: iri => iri.endsWith('#Valve') }))).toEqual([
            'iri-collision :Pump2 :Pump error',
            'iri-collision :Valve2 :Valve error'
        ]);
    });

    it('reports resources whose IRI cannot be made yet or not at all', () => {
        expect(check(`
:Unnamed a owl:Class .
:Twice a owl:Class ; rdfs:label "one", "two" .
:Odd a owl:Class ; rdfs:label "!!!" .
`)).toEqual([
            'iri-pending :Unnamed - warning',
            'iri-template-ambiguous :Twice - warning',
            'iri-invalid :Odd - warning'
        ]);
    });

    it('leaves untyped resources, blank nodes and external declarations alone', () => {
        expect(check(`
:untyped rdfs:label "untyped" .
[] a owl:Class ; rdfs:label "anonymous" .
skos:Concept a owl:Class ; rdfs:label "Concept" .
<https://other.org/pump> a owl:Class .
`)).toEqual([]);
    });

    it('names instances of subclasses by the shape of their class', () => {
        const checker = new IriDocumentChecker(SHAPES, { getSuperClasses: classIri => classIri === 'https://example.org/plant#Term' ? ['http://www.w3.org/2004/02/skos/core#Concept'] : [] });

        expect(check(':Term1 a :Term .', checker)).toEqual(['iri-nonconforming :Term1 - info']);
    });

    it('reports resources that several shapes apply to equally', () => {
        expect(check(':plant a skos:ConceptScheme ; rdfs:label "plant" .')).toEqual(['iri-shape-conflict :plant - warning']);
    });

    it('reports a document without a namespace once', () => {
        const document = parseTurtle(`${DOCUMENT_PREFIXES}
<https://example.org/A> a owl:Class ; rdfs:label "a" .
<https://example.org/B> a owl:Class ; rdfs:label "b" .
`);

        expect(new IriDocumentChecker(SHAPES).check(document).map(_describe)).toEqual(['iri-no-namespace - - warning']);
    });

    it('checks nothing without shapes', () => {
        expect(check(':x a owl:Class .', new IriDocumentChecker(readShapes(SHAPE_PREFIXES).shapes))).toEqual([]);
    });
});
