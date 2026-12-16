import { OWL, RDFS, SH, SKOS, _SHX } from "../../ontologies";
import { readShapes, SHAPE_PREFIXES, SHAPES_NAMESPACE } from "./tests/helpers";

/**
 * The namespace of a version of the Mentor SHACL extensions the reader does not support.
 */
const UNSUPPORTED_NAMESPACE = _SHX.replace('/1.0#', '/1.1#');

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

        expect(classes.id).toBe(`${SHAPES_NAMESPACE}PascalLabelIri`);
        expect(classes.nodeShapes).toEqual([`${SHAPES_NAMESPACE}ClassShape`]);
        expect(classes.targetClasses).toEqual([OWL.Class, RDFS.Class]);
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
        expect(shapes.shapes[0].nodeShapes).toEqual([`${SHAPES_NAMESPACE}A`, `${SHAPES_NAMESPACE}B`]);
        expect(shapes.shapes[0].targetClasses).toEqual([OWL.Class, SKOS.ConceptScheme]);
    });

    it('takes a node shape that is a class as its own target', () => {
        const { shapes } = readShapes(`${SHAPE_PREFIXES}
:Pump a sh:NodeShape, owl:Class ; shx:iri [ shx:localPart "P{counter}" ] .
`);

        expect(shapes.shapes[0].targetClasses).toEqual([`${SHAPES_NAMESPACE}Pump`]);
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
        expect(problems.map(problem => [problem.code, problem.focusNode.replace(SHAPES_NAMESPACE, '')])).toEqual([
            ['iri-shape-invalid', 'TwoLinks'],
            ['iri-shape-invalid', 'NoLocalPart'],
            ['iri-shape-invalid', 'NoTarget'],
            ['iri-template-invalid', 'BadTemplate'],
            ['iri-template-invalid', 'BadNamespace']
        ]);
    });

    it('reports terms of versions it does not support', () => {
        const { problems } = readShapes(`${SHAPE_PREFIXES}
PREFIX shx11: <${UNSUPPORTED_NAMESPACE}>
:Shape a sh:NodeShape ; sh:targetClass owl:Class ; shx11:iri [ shx11:localPart "x" ] .
`);

        expect(problems).toEqual([expect.objectContaining({ code: 'iri-unsupported', focusNode: UNSUPPORTED_NAMESPACE })]);
    });

    it('accepts imports of the vocabulary of its version and reports those of others', () => {
        const supported = _SHX.slice(0, -1);
        const { problems } = readShapes(`${SHAPE_PREFIXES}
<> a owl:Ontology ;
    owl:imports <${supported}>, <${supported}.0>, <${UNSUPPORTED_NAMESPACE.slice(0, -1)}.2> .
`);

        expect(problems).toEqual([expect.objectContaining({ code: 'iri-unsupported', focusNode: UNSUPPORTED_NAMESPACE })]);
    });

    it('reports IRI shapes that target the same class on each of their node shapes', () => {
        const { shapes, problems } = readShapes(`${SHAPE_PREFIXES}
:Shared a shx:IriShape ; shx:localPart "{rdfs:label|pascal}" .
:A a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri :Shared .
:B a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri :Shared .
:C a sh:NodeShape ; sh:targetClass owl:Class, skos:Concept ; shx:iri [ shx:localPart "{rdfs:label|camel}" ] .
:D a sh:NodeShape ; sh:targetClass skos:ConceptScheme ; shx:iri [ shx:localPart "{rdfs:label|kebab}" ] .
`);

        expect(shapes.shapes).toHaveLength(3);
        expect(problems.map(problem => [problem.code, problem.focusNode.replace(SHAPES_NAMESPACE, '')])).toEqual([
            ['iri-shape-conflict', 'A'],
            ['iri-shape-conflict', 'B'],
            ['iri-shape-conflict', 'C']
        ]);
        expect(problems[0].message).toContain(`<${OWL.Class}>`);
    });

    it('reports namespaces and severities an IRI shape cannot have', () => {
        const { shapes, problems } = readShapes(`${SHAPE_PREFIXES}
:BlankNamespace a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri [ shx:localPart "x" ; shx:namespace [] ] .
:NoNamespace a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri [ shx:localPart "x" ; shx:namespace <https://example.org/x> ] .
:UnknownSeverity a sh:NodeShape ; sh:targetClass owl:Class ; shx:iri [ shx:localPart "x" ; shx:severity sh:Fatal ] .
`);

        expect(problems.map(problem => [problem.code, problem.focusNode.replace(SHAPES_NAMESPACE, '')])).toEqual([
            ['iri-shape-invalid', 'BlankNamespace'],
            ['iri-shape-invalid', 'NoNamespace'],
            ['iri-shape-invalid', 'UnknownSeverity']
        ]);
        expect(shapes.shapes.map(shape => [shape.nodeShapes[0].replace(SHAPES_NAMESPACE, ''), shape.severity])).toEqual([['UnknownSeverity', SH.Warning]]);
    });
});
