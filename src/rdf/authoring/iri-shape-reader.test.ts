import { SH } from "../../ontologies";
import { readShapes, SHAPE_PREFIXES } from "./tests/helpers";

/**
 * The example shape graph of the specification of IRI shapes.
 */
const EXAMPLE = `${SHAPE_PREFIXES}
:PascalLabelIri a shx:IriShape ;
    shx:localPart "{rdfs:label|pascal}" .

:ClassShape a sh:NodeShape ;
    sh:targetClass owl:Class, rdfs:Class ;
    shx:iri :PascalLabelIri ;
    sh:property [ sh:path rdfs:label ; sh:minCount 1 ; sh:order 1 ] .

:PropertyShape a sh:NodeShape ;
    sh:targetClass rdf:Property ;
    shx:iri [ a shx:IriShape ; shx:localPart "{rdfs:label|camel}" ] .

:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    shx:iri [
        a shx:IriShape ;
        shx:namespace "{skos:inScheme|iri}/" ;
        shx:localPart "C{counter|6}" ;
        shx:severity sh:Violation ;
        shx:language "de"
    ] .

:PropertyShapeShape a sh:NodeShape ;
    sh:targetClass sh:PropertyShape ;
    shx:iri [ a shx:IriShape ; shx:localPart "{^sh:property}-{sh:path|camel}" ] .
`;

describe("IriShapeReader", () => {
    it('reads the IRI shapes of the example', () => {
        const { shapes, problems } = readShapes(EXAMPLE);

        expect(problems).toEqual([]);
        expect(shapes.shapes.map(shape => shape.localPart.source)).toEqual(['{rdfs:label|pascal}', '{rdfs:label|camel}', 'C{counter|6}', '{^sh:property}-{sh:path|camel}']);

        const [classes, , concepts] = shapes.shapes;

        expect(classes.id).toBe('https://example.org/shapes#PascalLabelIri');
        expect(classes.nodeShapes).toEqual(['https://example.org/shapes#ClassShape']);
        expect(classes.targetClasses).toEqual(['http://www.w3.org/2002/07/owl#Class', 'http://www.w3.org/2000/01/rdf-schema#Class']);
        expect(classes.namespace).toBeUndefined();
        expect(concepts.namespace?.kind).toBe('template');
        expect(concepts.severity).toBe(SH.Violation);
        expect(concepts.language).toBe('de');
    });

    it('merges the targets of node shapes that share an IRI shape', () => {
        const { shapes } = readShapes(`${SHAPE_PREFIXES}
:Named a shx:IriShape ; shx:localPart "{rdfs:label|pascal}" .
:A a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri :Named .
:B a sh:NodeShape ; sh:targetClass skos:ConceptScheme ; shx:iri :Named .
`);

        expect(shapes.shapes).toHaveLength(1);
        expect(shapes.shapes[0].nodeShapes).toEqual(['https://example.org/shapes#A', 'https://example.org/shapes#B']);
        expect(shapes.shapes[0].targetClasses).toEqual(['http://www.w3.org/2002/07/owl#Class', 'http://www.w3.org/2004/02/skos/core#ConceptScheme']);
    });

    it('takes a node shape that is a class as its own target', () => {
        const { shapes } = readShapes(`${SHAPE_PREFIXES}
:Pump a sh:NodeShape, owl:Class ; shx:iri [ shx:localPart "P{counter}" ] .
`);

        expect(shapes.shapes[0].targetClasses).toEqual(['https://example.org/shapes#Pump']);
    });

    it('reports incomplete IRI shapes and leaves them out', () => {
        const { shapes, problems } = readShapes(`${SHAPE_PREFIXES}
:TwoLinks a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri [ shx:localPart "a" ], [ shx:localPart "b" ] .
:NoLocalPart a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri [ shx:namespace <https://example.org/> ] .
:NoTarget a sh:NodeShape ; shx:iri [ shx:localPart "{rdfs:label}" ] .
:BadTemplate a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri [ shx:localPart "{rdfs:label|title}" ] .
:BadNamespace a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri [ shx:localPart "x" ; shx:namespace "{counter}" ] .
`);

        expect(shapes.isEmpty).toBe(true);
        expect(problems.map(problem => [problem.code, problem.focusNode.replace('https://example.org/shapes#', '')])).toEqual([
            ['iri-shape-invalid', 'TwoLinks'],
            ['iri-shape-invalid', 'NoLocalPart'],
            ['iri-shape-invalid', 'NoTarget'],
            ['iri-template-invalid', 'BadTemplate'],
            ['iri-template-invalid', 'BadNamespace']
        ]);
    });

    it('reports terms of versions it does not support', () => {
        const { problems } = readShapes(`${SHAPE_PREFIXES}
PREFIX shx11: <https://w3id.org/mentor-vscode/shacl/1.1#>
:Shape a sh:NodeShape ; sh:targetClass owl:Class ; shx11:iri [ shx11:localPart "x" ] .
`);

        expect(problems).toEqual([expect.objectContaining({ code: 'iri-unsupported', focusNode: 'https://w3id.org/mentor-vscode/shacl/1.1#' })]);
    });
});
