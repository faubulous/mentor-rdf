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

    it('reports the IRI a resource should have as a collision when it is taken', () => {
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
