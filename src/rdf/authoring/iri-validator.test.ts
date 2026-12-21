import { SKOS } from "../../ontologies";
import { DatasetView } from "../dataset-view";
import { Store } from "../store";
import { declarePrefixes } from "../tests/helpers";
import { IriValidator } from "./iri-validator";
import { describeResult, DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE, PREFIXES, readShapes, SHAPE_PREFIXES } from "./tests/helpers";

const SHAPES = readShapes(`${SHAPE_PREFIXES}
:ClassShape a sh:NodeShape ;
    sh:targetClass owl:Class ;
    mint:iri [ a mint:IriShape ; mint:localPart "{rdfs:label|pascal}" ] .

:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    mint:iri [ a mint:IriShape ; mint:localPart "C{counter|3}" ] .

:SchemeShape a sh:NodeShape ;
    sh:targetClass skos:ConceptScheme ;
    mint:iri [ a mint:IriShape ; mint:localPart "{rdfs:label|kebab}" ] .

:CollectionShape a sh:NodeShape ;
    sh:targetClass skos:ConceptScheme ;
    mint:iri [ a mint:IriShape ; mint:localPart "{rdfs:label|snake}" ] .
`).shapes;

/**
 * Validate a document in Turtle and describe its results in short.
 * @param body The statements, after the prefixes of the test documents.
 * @param validator The validator.
 * @returns The results as code, local name, expected local name and severity.
 */
function validate(body: string, validator = new IriValidator(SHAPES)): string[] {
    return validator.validate(parseTurtle(DOCUMENT_PREFIXES + body)).map(describeResult);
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
            'NonconformingIri :Pump_Station :PumpStation sh:Warning',
            'NonconformingIri :Concept1 - sh:Warning'
        ]);
    });

    it('reports the IRI a resource should have as a collision when it is taken here or in the workspace graph', () => {
        const workspaceGraph = parseTurtle(`${DOCUMENT_PREFIXES}:Valve a owl:Class .`).graph;

        expect(validate(`
:Pump a owl:Class ; rdfs:label "pump" .
:Pump2 a owl:Class ; rdfs:label "pump" .
:Valve2 a owl:Class ; rdfs:label "valve" .
`, new IriValidator(SHAPES, { workspaceGraph }))).toEqual([
            'IriCollision :Pump2 :Pump sh:Violation',
            'IriCollision :Valve2 :Valve sh:Violation'
        ]);
    });

    it('still asks the deprecated isDefinedElsewhere whether an IRI is taken', () => {
        expect(validate(`
:Pump a owl:Class ; rdfs:label "pump" .
:Pump2 a owl:Class ; rdfs:label "pump" .
:Valve2 a owl:Class ; rdfs:label "valve" .
`, new IriValidator(SHAPES, { isDefinedElsewhere: iri => iri.endsWith('#Valve') }))).toEqual([
            'IriCollision :Pump2 :Pump sh:Violation',
            'IriCollision :Valve2 :Valve sh:Violation'
        ]);
    });

    it('reports resources whose IRI cannot be made yet or not at all', () => {
        expect(validate(`
:Unnamed a owl:Class .
:Twice a owl:Class ; rdfs:label "one", "two" .
:Odd a owl:Class ; rdfs:label "!!!" .
`)).toEqual([
            'PendingIri :Unnamed - sh:Warning',
            'AmbiguousIriTemplate :Twice - sh:Warning',
            'InvalidIri :Odd - sh:Warning'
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
        const validator = new IriValidator(SHAPES, { getSuperClasses: classIri => classIri === `${PLANT_NAMESPACE}Term` ? [SKOS.Concept] : [] });

        expect(validate(':Term1 a :Term .', validator)).toEqual(['NonconformingIri :Term1 - sh:Warning']);
    });

    it('reads the class hierarchy from the workspace graph when it is given no other', () => {
        const workspaceGraph = parseTurtle(`${DOCUMENT_PREFIXES}:Term rdfs:subClassOf skos:Concept .`).graph;

        expect(validate(':Term1 a :Term .', new IriValidator(SHAPES, { workspaceGraph }))).toEqual(['NonconformingIri :Term1 - sh:Warning']);
    });

    it('reports resources that several shapes apply to equally', () => {
        expect(validate(':plant a skos:ConceptScheme ; rdfs:label "plant" .')).toEqual(['IriShapeConflict :plant - sh:Warning']);
    });

    it('reports a document without a namespace once', () => {
        const document = parseTurtle(`${declarePrefixes(PREFIXES)}
<https://example.org/A> a owl:Class ; rdfs:label "a" .
<https://example.org/B> a owl:Class ; rdfs:label "b" .
`);

        expect(new IriValidator(SHAPES).validate(document).map(describeResult)).toEqual(['MissingIriNamespace - - sh:Warning']);
    });

    it('reports a prefix the namespace reads that the document does not declare', () => {
        const validator = new IriValidator(readShapes(`${SHAPE_PREFIXES}
:ClassShape a sh:NodeShape ;
    sh:targetClass owl:Class ;
    mint:iri [ a mint:IriShape ; mint:namespace "{prefix:docs}" ; mint:localPart "{rdfs:label|pascal}" ] .
`).shapes);
        const [result] = validator.validate(parseTurtle(`${DOCUMENT_PREFIXES}:Pump a owl:Class ; rdfs:label "pump" .`));

        expect(result).toMatchObject({ code: 'UndeclaredPrefix', prefix: 'docs', message: "The IRI cannot be made: the document declares no prefix 'docs:'." });
    });

    it('validates nothing without shapes', () => {
        expect(validate(':x a owl:Class .', new IriValidator(readShapes(SHAPE_PREFIXES).shapes))).toEqual([]);
    });

    it('validates the graph of a document in a store as it validates its statements', () => {
        const text = `${DOCUMENT_PREFIXES}:Pump_Station a owl:Class ; rdfs:label "pump station" .\n:Unnamed a owl:Class .`;
        const parsed = parseTurtle(text);
        const store = new Store().loadTurtle(text, 'urn:document', false);
        const graph = new DatasetView(store, { graphUris: ['urn:document'], includeInferred: false });

        expect(new IriValidator(SHAPES).validate({ ...parsed, graph }).map(describeResult)).toEqual(new IriValidator(SHAPES).validate(parsed).map(describeResult));
        expect(new IriValidator(SHAPES).validate({ ...parsed, graph }).map(describeResult)).toEqual(['NonconformingIri :Pump_Station :PumpStation sh:Warning', 'PendingIri :Unnamed - sh:Warning']);
    });
});

describe("IriValidator, type rule", () => {
    const equipment = `<${PLANT_NAMESPACE}Equipment>`;

    const pump = `<${PLANT_NAMESPACE}Pump>`;

    const superClasses: Readonly<Record<string, readonly string[]>> = {
        [`${PLANT_NAMESPACE}Pump`]: [`${PLANT_NAMESPACE}Equipment`],
        [`${PLANT_NAMESPACE}Valve`]: [`${PLANT_NAMESPACE}Equipment`],
        [`${PLANT_NAMESPACE}Loop1`]: [`${PLANT_NAMESPACE}Loop2`],
        [`${PLANT_NAMESPACE}Loop2`]: [`${PLANT_NAMESPACE}Loop1`, `${PLANT_NAMESPACE}Equipment`]
    };

    /**
     * Create a validator for shapes, with the hierarchy of the plant classes.
     * @param shapes The shapes, after the prefixes of the shape graphs.
     * @returns The validator.
     */
    function createValidator(shapes: string): IriValidator {
        return new IriValidator(readShapes(SHAPE_PREFIXES + shapes).shapes, { getSuperClasses: classIri => superClasses[classIri] ?? [] });
    }

    const typeAndLabel = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass ${equipment} ;
    mint:iri [ mint:localPart "{rdf:type}_{rdfs:label|pascal}" ] .
`);

    it('reads the type under the targets of the shape, dropping the others', () => {
        expect(validate(':Pump_Main a owl:NamedIndividual, :Pump ; rdfs:label "main" .', typeAndLabel)).toEqual([]);
    });

    it('reads the most specific of the types under the targets', () => {
        expect(validate(':Pump_Spare a :Pump, :Equipment ; rdfs:label "spare" .', typeAndLabel)).toEqual([]);
        expect(validate(':Spare a :Equipment, :Pump ; rdfs:label "spare" .', typeAndLabel)).toEqual(['NonconformingIri :Spare :Pump_Spare sh:Warning']);
    });

    it('reports unrelated types and types in a cycle as ambiguous', () => {
        expect(validate(`
:Twin a :Pump, :Valve ; rdfs:label "twin" .
:Loop a :Loop1, :Loop2 ; rdfs:label "loop" .
`, typeAndLabel)).toEqual([
            'AmbiguousIriTemplate :Twin - sh:Warning',
            'AmbiguousIriTemplate :Loop - sh:Warning'
        ]);
    });

    it('applies the rule to the first step of a longer path', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass ${equipment} ;
    mint:iri [ mint:localPart "{rdf:type/skos:notation}-{rdfs:label|kebab}" ] .
`);

        expect(validate(`
:Pump skos:notation "P" .
:Equipment skos:notation "E" .
:P-main a :Pump, :Equipment ; rdfs:label "main" .
`, validator)).toEqual([]);
    });

    it('takes the targets of the node shape that named the resource when node shapes share an IRI shape', () => {
        const validator = createValidator(`
:Shared a mint:IriShape ; mint:localPart "{rdf:type}_{rdfs:label|pascal}" .
:PumpShape a sh:NodeShape ; sh:targetClass ${pump} ; mint:iri :Shared .
:EquipmentShape a sh:NodeShape ; sh:targetClass ${equipment} ; mint:iri :Shared .
`);

        expect(validate(':Pump_Twin a :Pump, :Valve ; rdfs:label "twin" .', validator)).toEqual([]);
    });

    it('makes a slot without digits pending', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass ${equipment} ;
    mint:iri [ mint:localPart "E{skos:notation|digits}" ] .
`);

        expect(validate(`
:E042 a :Equipment ; skos:notation "EQ-042" .
:Unnumbered a :Equipment ; skos:notation "EQ" .
`, validator)).toEqual(['PendingIri :Unnumbered - sh:Warning']);
    });
});

describe("IriValidator, value shapes", () => {
    const superClasses: Readonly<Record<string, readonly string[]>> = {
        [`${PLANT_NAMESPACE}Pump`]: [`${PLANT_NAMESPACE}Equipment`]
    };

    /**
     * Create a validator for shapes, with the hierarchy of the plant classes.
     * @param shapes The shapes, after the prefixes of the shape graphs.
     * @param workspaceGraph The statements of the workspace graph, after the prefixes of the documents.
     * @returns The validator.
     */
    function createValidator(shapes: string, workspaceGraph?: string): IriValidator {
        return new IriValidator(readShapes(SHAPE_PREFIXES + shapes).shapes, {
            getSuperClasses: classIri => superClasses[classIri] ?? [],
            workspaceGraph: workspaceGraph !== undefined ? parseTurtle(DOCUMENT_PREFIXES + workspaceGraph).graph : undefined
        });
    }

    const notation = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "EQ-{$this|digits}" ] ] .
`);

    it('reports a missing value with the value it should have, and a value that differs', () => {
        expect(validate(`
:E1 a :Equipment ; skos:notation "EQ-1" .
:E2 a :Equipment .
:E3 a :Equipment ; skos:notation "EQ-03" .
:E4 a :Equipment ; skos:notation "EQ-4", "EQ-04" .
:Unnumbered a :Equipment .
`, notation)).toEqual([
            'PendingValue :E2 "EQ-2" sh:Warning',
            'NonconformingValue :E3 "EQ-3" sh:Warning',
            'NonconformingValue :E4 "EQ-4" sh:Warning',
            'PendingValue :Unnumbered - sh:Warning'
        ]);
    });

    it('makes a value in the namespace of a prefix of the shape graph', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path rdfs:seeAlso ; sh:nodeKind sh:IRI ; mint:value [ mint:lexicalForm "{:}docs/{$this|digits}" ] ] .
`);

        expect(validate(':E2 a :Equipment .', validator)).toEqual(['PendingValue :E2 https://example.org/shapes#docs/2 sh:Warning']);
    });

    it('leaves a missing value to SHACL when the property shape requires one', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path skos:notation ; sh:minCount 1 ; mint:value [ mint:lexicalForm "EQ-{$this|digits}" ] ] .
`);

        expect(validate(':E2 a :Equipment .\n:Unnumbered a :Equipment .\n:E3 a :Equipment ; skos:notation "EQ-03" .', validator)).toEqual(['NonconformingValue :E3 "EQ-3" sh:Warning']);
    });

    it('reports a source with several values as ambiguous', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{rdfs:label|upper}" ] ] .
`);

        expect(validate(':Twin a :Equipment ; rdfs:label "one", "two" .', validator)).toEqual(['AmbiguousValueTemplate :Twin - sh:Warning']);
    });

    it('reports a generated IRI value that is not absolute', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path rdfs:seeAlso ; sh:nodeKind sh:IRI ; mint:value [ mint:lexicalForm "{rdfs:label}" ] ] .
`);

        expect(validate(':Pump a :Equipment ; rdfs:label "pump" .', validator)).toEqual(['InvalidIri :Pump - sh:Warning']);
    });

    it('reports a unique value another resource has, here or in the workspace graph, as a collision of the resource that has or should get it', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{rdfs:label|upper}" ; mint:unique true ] ] .
`, ':OtherValve skos:notation "VALVE" .\n:Valve skos:notation "VALVE" .\n:Elsewhere rdfs:label "PIPE" .');

        expect(validate(`
:Pump1 a :Equipment ; rdfs:label "pump" ; skos:notation "PUMP" .
:Pump2 a :Equipment ; rdfs:label "pump" .
:Valve a :Equipment ; rdfs:label "valve" ; skos:notation "VALVE" .
:Pipe a :Equipment ; rdfs:label "pipe" ; skos:notation "PIPE" .
`, validator)).toEqual([
            'ValueCollision :Pump2 "PUMP" sh:Violation',
            'ValueCollision :Valve - sh:Violation'
        ]);
    });

    it('takes a value made up of an identifier as unique, and accepts one that fits the pattern', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{uuid}" ] ] .
`);

        expect(validate(`
:A1 a :Equipment ; skos:notation "0f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90" .
:A2 a :Equipment ; skos:notation "0f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90" .
:A3 a :Equipment ; skos:notation "1f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90" .
:A4 a :Equipment ; skos:notation "no uuid" .
`, validator)).toEqual([
            'ValueCollision :A1 - sh:Violation',
            'ValueCollision :A2 - sh:Violation',
            'NonconformingValue :A4 - sh:Warning'
        ]);
    });

    it('takes the value shape of the node shape with the most specific target, and reports equally specific ones', () => {
        const validator = createValidator(`
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "E-{rdfs:label}" ] ] .
:PumpShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Pump> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "P-{rdfs:label}" ] ] .
:ValveShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Valve> ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "V-{rdfs:label}" ] ] .
`);

        expect(validate(`
:Pump a :Pump, :Equipment ; rdfs:label "main" ; skos:notation "P-main" .
:Box a :Equipment ; rdfs:label "box" ; skos:notation "E-box" .
:Twin a :Pump, :Valve ; rdfs:label "twin" ; skos:notation "P-twin" .
`, validator)).toEqual(['ValueShapeConflict :Twin - sh:Warning']);
    });

    it('validates the IRI and the identifier of the example of a UUID local part stored as an identifier', () => {
        const validator = createValidator(`
:AssetShape a sh:NodeShape ;
    sh:targetClass <${PLANT_NAMESPACE}Asset> ;
    mint:iri [ a mint:IriShape ; mint:namespace <https://example.org/asset/> ; mint:localPart "a-{skos:notation}" ] ;
    sh:property [
        sh:path skos:notation ; sh:datatype xsd:string ; sh:minCount 1 ; sh:maxCount 1 ;
        mint:value [ a mint:ValueShape ; mint:lexicalForm "{uuid}" ]
    ] .
`);

        expect(validate(`
<https://example.org/asset/a-0f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90> a :Asset ; skos:notation "0f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90" .
<https://example.org/asset/a-0f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f91> a :Asset ; skos:notation "1f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90" .
<https://example.org/asset/new> a :Asset .
`, validator)).toEqual([
            'NonconformingIri https://example.org/asset/a-0f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f91 https://example.org/asset/a-1f8c2d4e-5b1a-4c3e-9d7f-2a6b8e1c4f90 sh:Warning',
            'PendingIri https://example.org/asset/new - sh:Warning'
        ]);
    });
});
