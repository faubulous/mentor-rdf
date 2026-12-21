import { OWL, RDFS, SH, MINT, SKOS, _MINT } from "../../ontologies";
import { readShapes, SHAPE_PREFIXES, SHAPES_NAMESPACE } from "./tests/helpers";

/**
 * The example shape graph of the specification of IRI shapes.
 */
const EXAMPLE = `${SHAPE_PREFIXES}
:PascalLabelIri a mint:IriShape ;
    mint:localPart "{rdfs:label|pascal}" .

:ClassShape a sh:NodeShape ;
    sh:targetClass owl:Class, rdfs:Class ;
    mint:iri :PascalLabelIri ;
    sh:property [ sh:path rdfs:label ; sh:minCount 1 ; sh:order 1 ] .

:PropertyShape a sh:NodeShape ;
    sh:targetClass rdf:Property ;
    mint:iri [ a mint:IriShape ; mint:localPart "{rdfs:label|camel}" ] .

:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    mint:iri [
        a mint:IriShape ;
        mint:namespace "{skos:inScheme|iri}/" ;
        mint:localPart "C{counter|6}" ;
        mint:language "de"
    ] .

:PropertyShapeShape a sh:NodeShape ;
    sh:targetClass sh:PropertyShape ;
    mint:iri [ a mint:IriShape ; mint:localPart "{^sh:property}-{sh:path|camel}" ] .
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
        expect(concepts.severity).toBe(SH.Warning);
        expect(concepts.language).toBe('de');
    });

    it('merges the targets of node shapes that share an IRI shape', () => {
        const { shapes } = readShapes(`${SHAPE_PREFIXES}
:Named a mint:IriShape ; mint:localPart "{rdfs:label|pascal}" .
:A a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri :Named .
:B a sh:NodeShape ; sh:targetClass skos:ConceptScheme ; mint:iri :Named .
`);

        expect(shapes.shapes).toHaveLength(1);
        expect(shapes.shapes[0].nodeShapes).toEqual([`${SHAPES_NAMESPACE}A`, `${SHAPES_NAMESPACE}B`]);
        expect(shapes.shapes[0].targetClasses).toEqual([OWL.Class, SKOS.ConceptScheme]);
    });

    it('takes a node shape that is a class as its own target', () => {
        const { shapes } = readShapes(`${SHAPE_PREFIXES}
:Pump a sh:NodeShape, owl:Class ; mint:iri [ mint:localPart "P{counter}" ] .
`);

        expect(shapes.shapes[0].targetClasses).toEqual([`${SHAPES_NAMESPACE}Pump`]);
    });

    it('reports incomplete IRI shapes and leaves them out', () => {
        const { shapes, problems } = readShapes(`${SHAPE_PREFIXES}
:TwoLinks a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri [ mint:localPart "a" ], [ mint:localPart "b" ] .
:NoLocalPart a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri [ mint:namespace <https://example.org/> ] .
:NoTarget a sh:NodeShape ; mint:iri [ mint:localPart "{rdfs:label}" ] .
:BadTemplate a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri [ mint:localPart "{rdfs:label|title}" ] .
:BadNamespace a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri [ mint:localPart "x" ; mint:namespace "{counter}" ] .
`);

        expect(shapes.isEmpty).toBe(true);
        expect(problems.map(problem => [problem.code, problem.focusNode.replace(SHAPES_NAMESPACE, '')])).toEqual([
            ['InvalidIriShape', 'TwoLinks'],
            ['InvalidIriShape', 'NoLocalPart'],
            ['InvalidIriShape', 'NoTarget'],
            ['InvalidIriTemplate', 'BadTemplate'],
            ['InvalidIriTemplate', 'BadNamespace']
        ]);
    });

    it('reports a template that cannot be parsed at its value and the text that cannot be parsed', () => {
        const { problems } = readShapes(`${SHAPE_PREFIXES}
:EquipmentShape a sh:NodeShape ; sh:targetClass owl:Class ;
    mint:iri [ mint:namespace "{prefix:}{counter}/" ; mint:localPart "{rdfs:label|rascal}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "Q-{couter|4}" ] ] .
`);

        expect(problems.map(problem => [problem.path, problem.value?.value.slice(problem.start, problem.end), problem.message])).toEqual([
            [MINT.namespace, '{counter}', 'A namespace takes no {counter}.'],
            [MINT.localPart, 'rascal', "'rascal' is not a transform."],
            [MINT.lexicalForm, 'couter', "'couter' is not a slot: did you mean {counter}?"]
        ]);
    });

    it('reports each term of the minting vocabulary it does not know once, and reads the rest of the shape', () => {
        const { shapes, problems } = readShapes(`${SHAPE_PREFIXES}
mint:Rule rdfs:subClassOf mint:IriShape .
:A a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri [ mint:localPart "{rdfs:label|pascal}" ; mint:severity sh:Info ; mint:caseSensitive true ] .
:B a sh:NodeShape ; sh:targetClass skos:Concept ; mint:iri [ mint:localPart "C{counter|3}" ; mint:caseSensitive false ] .
`);

        expect(problems.map(problem => [problem.code, problem.focusNode])).toEqual([
            ['UnsupportedShapeFeature', `${_MINT}Rule`],
            ['UnsupportedShapeFeature', `${_MINT}severity`],
            ['UnsupportedShapeFeature', `${_MINT}caseSensitive`]
        ]);
        expect(problems[0].message).toBe(`<${_MINT}Rule> is not supported by this version of Mentor.`);
        expect(shapes.shapes.map(shape => shape.localPart.source)).toEqual(['{rdfs:label|pascal}', 'C{counter|3}']);
    });

    it('accepts the IRIs of its vocabulary and of its releases', () => {
        const { problems } = readShapes(`${SHAPE_PREFIXES}
<> a owl:Ontology ;
    owl:imports <${MINT.mint}>, <${MINT.mint}/1.0.0> .
`);

        expect(problems).toEqual([]);
    });

    it('reports IRI shapes that target the same class on each of their node shapes', () => {
        const { shapes, problems } = readShapes(`${SHAPE_PREFIXES}
:Shared a mint:IriShape ; mint:localPart "{rdfs:label|pascal}" .
:A a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri :Shared .
:B a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri :Shared .
:C a sh:NodeShape ; sh:targetClass owl:Class, skos:Concept ; mint:iri [ mint:localPart "{rdfs:label|camel}" ] .
:D a sh:NodeShape ; sh:targetClass skos:ConceptScheme ; mint:iri [ mint:localPart "{rdfs:label|kebab}" ] .
`);

        expect(shapes.shapes).toHaveLength(3);
        expect(problems.map(problem => [problem.code, problem.focusNode.replace(SHAPES_NAMESPACE, '')])).toEqual([
            ['IriShapeConflict', 'A'],
            ['IriShapeConflict', 'B'],
            ['IriShapeConflict', 'C']
        ]);
        expect(problems[0].message).toContain(`<${OWL.Class}>`);
    });

    it('reports namespaces an IRI shape cannot have', () => {
        const { shapes, problems } = readShapes(`${SHAPE_PREFIXES}
:BlankNamespace a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri [ mint:localPart "x" ; mint:namespace [] ] .
:NoNamespace a sh:NodeShape ; sh:targetClass owl:Class ; mint:iri [ mint:localPart "x" ; mint:namespace <https://example.org/x> ] .
`);

        expect(problems.map(problem => [problem.code, problem.focusNode.replace(SHAPES_NAMESPACE, '')])).toEqual([
            ['InvalidIriShape', 'BlankNamespace'],
            ['InvalidIriShape', 'NoNamespace']
        ]);
        expect(shapes.shapes).toEqual([]);
    });
});
