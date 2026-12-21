import { SKOS, XSD } from "../../ontologies";
import { IriShapeReport } from "./iri-shape-report";
import { readShapes, SHAPE_PREFIXES, SHAPES_NAMESPACE } from "./tests/helpers";

/**
 * Describe the problems of a report in short.
 * @param report The report.
 * @returns The code and the local name of the focus node of each problem.
 */
function describeProblems(report: IriShapeReport): string[][] {
    return report.problems.map(problem => [problem.code, problem.focusNode.replace(SHAPES_NAMESPACE, '')]);
}

describe("ValueShapeReader", () => {
    it('reads a value shape from a property shape of a node shape', () => {
        const report = readShapes(`${SHAPE_PREFIXES}
:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    sh:property :ConceptShape-notation .

:ConceptShape-notation a sh:PropertyShape ;
    sh:path skos:notation ;
    sh:datatype xsd:token ;
    mint:value [ a mint:ValueShape ; mint:lexicalForm "PLANT:{$this|digits}" ; mint:language "de" ] .
`);

        expect(report.problems).toEqual([]);
        expect(report.shapes.shapes).toEqual([]);
        expect(report.shapes.isEmpty).toBe(false);

        const [shape] = report.shapes.valueShapes;

        expect(shape).toMatchObject({
            propertyShape: `${SHAPES_NAMESPACE}ConceptShape-notation`,
            nodeShapes: [`${SHAPES_NAMESPACE}ConceptShape`],
            targetClasses: [SKOS.Concept],
            path: SKOS.notation,
            datatype: XSD.token,
            makesIri: false,
            unique: false,
            reportsPending: true,
            language: 'de'
        });
        expect(shape.lexicalForm.source).toBe('PLANT:{$this|digits}');
        expect(report.shapes.predicates.has(SKOS.notation)).toBe(true);
    });

    it('reads the kind of value, its uniqueness and whether SHACL reports it missing', () => {
        const report = readShapes(`${SHAPE_PREFIXES}
:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    sh:property [ sh:path skos:exactMatch ; sh:nodeKind sh:IRI ; mint:value [ mint:lexicalForm "{$this|iri}" ] ] ;
    sh:property [ sh:path skos:notation ; sh:minCount 1 ; mint:value [ mint:lexicalForm "{rdfs:label}" ; mint:unique true ] ] ;
    sh:property [ sh:path rdfs:comment ; mint:value [ mint:lexicalForm "{uuid}" ] ] .
`);
        const shapes = report.shapes.valueShapes;

        expect(shapes.map(shape => [shape.makesIri, shape.datatype, shape.unique, shape.reportsPending])).toEqual([
            [true, XSD.string, false, true],
            [false, XSD.string, true, false],
            [false, XSD.string, true, true]
        ]);
    });

    it('reports incomplete value shapes and paths that cannot be given a value, and leaves them out', () => {
        const report = readShapes(`${SHAPE_PREFIXES}
:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    sh:property :TwoLinks, :NoLexicalForm, :Inverse, :Sequence, :BadTemplate .

:TwoLinks sh:path skos:notation ; mint:value [ mint:lexicalForm "a" ], [ mint:lexicalForm "b" ] .
:NoLexicalForm sh:path skos:notation ; mint:value [ a mint:ValueShape ] .
:Inverse sh:path [ sh:inversePath skos:member ] ; mint:value [ mint:lexicalForm "a" ] .
:Sequence sh:path ( skos:inScheme rdfs:label ) ; mint:value [ mint:lexicalForm "a" ] .
:BadTemplate sh:path skos:notation ; mint:value [ mint:lexicalForm "{prefix:}{$this}" ] .
:Unheld sh:path skos:notation ; mint:value [ mint:lexicalForm "a" ] .
`);

        expect(report.shapes.isEmpty).toBe(true);
        expect(describeProblems(report)).toEqual([
            ['InvalidIriShape', 'TwoLinks'],
            ['InvalidIriShape', 'NoLexicalForm'],
            ['InvalidIriTemplate', 'Inverse'],
            ['InvalidIriTemplate', 'Sequence'],
            ['InvalidIriTemplate', 'BadTemplate'],
            ['InvalidIriShape', 'Unheld']
        ]);
    });

    it('reports value shapes that make the same path of the same class on each of their property shapes', () => {
        const report = readShapes(`${SHAPE_PREFIXES}
:A a sh:NodeShape ; sh:targetClass skos:Concept ; sh:property :A-notation .
:B a sh:NodeShape ; sh:targetClass skos:Concept ; sh:property :B-notation, :B-label .
:C a sh:NodeShape ; sh:targetClass skos:ConceptScheme ; sh:property :C-notation .

:A-notation sh:path skos:notation ; mint:value [ mint:lexicalForm "a" ] .
:B-notation sh:path skos:notation ; mint:value [ mint:lexicalForm "b" ] .
:B-label sh:path rdfs:label ; mint:value [ mint:lexicalForm "b" ] .
:C-notation sh:path skos:notation ; mint:value [ mint:lexicalForm "c" ] .
`);

        expect(report.shapes.valueShapes).toHaveLength(4);
        expect(describeProblems(report)).toEqual([
            ['ValueShapeConflict', 'A-notation'],
            ['ValueShapeConflict', 'B-notation']
        ]);
        expect(report.problems[0].message).toContain(`<${SKOS.Concept}>`);
    });

    it('reports the templates of a node shape that read each other, and leaves those value shapes out', () => {
        const report = readShapes(`${SHAPE_PREFIXES}
:Self a sh:NodeShape ; sh:targetClass skos:Concept ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{skos:notation}" ] ] .

:Pair a sh:NodeShape ; sh:targetClass skos:Collection ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{rdfs:label}" ] ] ;
    sh:property [ sh:path rdfs:label ; mint:value [ mint:lexicalForm "{skos:notation}" ] ] ;
    sh:property [ sh:path rdfs:comment ; mint:value [ mint:lexicalForm "{skos:notation}" ] ] .

:WithIri a sh:NodeShape ; sh:targetClass skos:ConceptScheme ;
    mint:iri [ mint:localPart "{skos:notation}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{$this|iri}" ] ] .
`);

        expect(describeProblems(report)).toEqual([
            ['IriTemplateCycle', 'Self'],
            ['IriTemplateCycle', 'Pair'],
            ['IriTemplateCycle', 'WithIri']
        ]);
        expect(report.problems[2].message).toContain('the IRI');
        expect(report.shapes.shapes).toHaveLength(1);
        expect(report.shapes.valueShapes.map(shape => shape.lexicalForm.source)).toEqual(['{skos:notation}']);
        expect(report.shapes.valueShapes[0].targetClasses).toEqual([SKOS.Collection]);
    });

    it('lets a value feed the IRI, and a value read the IRI, when neither reads the other', () => {
        const report = readShapes(`${SHAPE_PREFIXES}
:AssetShape a sh:NodeShape ; sh:targetClass skos:Concept ;
    mint:iri [ mint:localPart "a-{skos:notation}" ] ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{uuid}" ] ] ;
    sh:property [ sh:path rdfs:seeAlso ; sh:nodeKind sh:IRI ; mint:value [ mint:lexicalForm "{$this|iri}" ] ] .
`);

        expect(report.problems).toEqual([]);
        expect(report.shapes.valueShapes).toHaveLength(2);
    });
});
