import * as rdfjs from "@rdfjs/types";
import { OWL } from "../../ontologies";
import { GraphChange } from "../graph-change";
import { QuadIndex } from "../quad-index";
import { IncrementalIriValidator } from "./incremental-iri-validator";
import { IriShape } from "./iri-shape";
import { IriValidationResult } from "./iri-validation-result";
import { IriValidator } from "./iri-validator";
import { ValueShape } from "./value-shape";
import { describeResult, DOCUMENT_PREFIXES, parseTurtle, PLANT_NAMESPACE, readShapes, SHAPE_PREFIXES } from "./tests/helpers";

const SHAPES = readShapes(`${SHAPE_PREFIXES}
:ClassShape a sh:NodeShape ;
    sh:targetClass owl:Class ;
    mint:iri [ a mint:IriShape ; mint:localPart "{rdfs:label|pascal}" ] .

:ConceptShape a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    mint:iri [ a mint:IriShape ; mint:localPart "{skos:prefLabel|kebab}" ] .

:PropertyShapeShape a sh:NodeShape ;
    sh:targetClass sh:PropertyShape ;
    mint:iri [ a mint:IriShape ; mint:localPart "{^sh:property/sh:targetClass}-{sh:path|camel}" ] .
`).shapes;

const NO_SUPER_CLASSES = { getSuperClasses: () => [] };

/**
 * Get the key of a statement by its subject, predicate and object.
 * @param quad The statement.
 * @returns The key.
 */
function tripleKey(quad: rdfjs.Quad): string {
    return [quad.subject, quad.predicate, quad.object].map(term => QuadIndex.getTermKey(term)).join(" ");
}

/**
 * Get the statements an edit adds and deletes, as the reload of a document finds them: each
 * statement once, as the graph holds it once.
 * @param before The statements before the edit.
 * @param after The statements after the edit.
 * @returns The change.
 */
function diff(before: readonly rdfjs.Quad[], after: readonly rdfjs.Quad[]): GraphChange {
    const beforeQuads = new Map(before.map(quad => [tripleKey(quad), quad]));
    const afterQuads = new Map(after.map(quad => [tripleKey(quad), quad]));

    return {
        added: [...afterQuads].filter(([key]) => !beforeQuads.has(key)).map(([, quad]) => quad),
        deleted: [...beforeQuads].filter(([key]) => !afterQuads.has(key)).map(([, quad]) => quad)
    };
}

/**
 * Describe validation results in short, in a stable order.
 * @param results The results.
 * @returns The descriptions of the results, sorted.
 */
function summarize(results: readonly IriValidationResult[]): string[] {
    return results.map(describeResult).sort();
}

/**
 * A document that is edited step by step, validated incrementally and, for comparison, in full.
 */
class EditedDocument {
    /**
     * The incremental validator.
     */
    readonly validator: IncrementalIriValidator;

    /**
     * The statements of the current text.
     */
    private _quads: rdfjs.Quad[];

    /**
     * Create the document.
     * @param body The statements of the first text, after the prefixes.
     */
    constructor(body: string) {
        const parsed = parseTurtle(DOCUMENT_PREFIXES + body);

        this._quads = parsed.quads;
        this.validator = new IncrementalIriValidator(SHAPES, NO_SUPER_CLASSES, parsed.quads, parsed.prefixes);
    }

    /**
     * Replace the text, and check that the incremental validation gives what a full validation gives.
     * @param body The statements of the new text, after the prefixes.
     * @returns The results of the incremental validation, in short.
     */
    edit(body: string): string[] {
        const parsed = parseTurtle(DOCUMENT_PREFIXES + body);
        const incremental = summarize(this.update(body));

        expect(incremental).toEqual(summarize(new IriValidator(SHAPES, NO_SUPER_CLASSES).validate(parsed)));

        return incremental;
    }

    /**
     * Replace the text and validate it incrementally only.
     * @param body The statements of the new text, after the prefixes.
     * @returns The results of the incremental validation.
     */
    update(body: string): IriValidationResult[] {
        const parsed = parseTurtle(DOCUMENT_PREFIXES + body);

        this.validator.update(diff(this._quads, parsed.quads));
        this._quads = parsed.quads;

        return this.validator.validate();
    }
}

describe("IncrementalIriValidator", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("validates a document in full at first", () => {
        const document = new EditedDocument(':pump a owl:Class ; rdfs:label "Pump" .');

        expect(summarize(document.validator.validate())).toEqual(["NonconformingIri :pump :Pump sh:Warning"]);
    });

    it("validates a resource again when its values change", () => {
        const document = new EditedDocument(':Pump a owl:Class ; rdfs:label "Pump" .');

        document.validator.validate();

        expect(document.edit(':Pump a owl:Class ; rdfs:label "Main Pump" .')).toEqual(["NonconformingIri :Pump :MainPump sh:Warning"]);
        expect(document.edit(':Pump a owl:Class ; rdfs:label "Pump" .')).toEqual([]);
    });

    it("evaluates the templates of the resources an edit does not touch only once", () => {
        const document = new EditedDocument(':Pump a owl:Class ; rdfs:label "Pump" .\n:Valve a owl:Class ; rdfs:label "Valve" .');

        document.validator.validate();

        const validate = vi.spyOn(IriShape.prototype, "validate");

        document.update(':Pump a owl:Class ; rdfs:label "Pumps" .\n:Valve a owl:Class ; rdfs:label "Valve" .');

        expect(validate.mock.calls.map(call => call[0].value)).toEqual([`${PLANT_NAMESPACE}Pump`]);
    });

    it("validates a resource again when a resource its path passes through changes", () => {
        const before = ':PumpShape sh:targetClass :Pump ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .';

        const document = new EditedDocument(before);

        expect(document.edit(before)).toEqual([]);
        expect(document.edit(before.replace("sh:targetClass :Pump", "sh:targetClass :Valve"))).toEqual(["NonconformingIri :Pump-power :Valve-power sh:Warning"]);
    });

    it("validates a resource again when the statement that points to it changes", () => {
        const before = ':PumpShape sh:targetClass :Pump ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .';
        const document = new EditedDocument(before);

        document.validator.validate();

        expect(document.edit(before.replace(":PumpShape sh:targetClass :Pump ; sh:property :Pump-power .", ""))).toEqual(["PendingIri :Pump-power - sh:Warning"]);
    });

    it("matches the shapes again when the types of a resource change", () => {
        const document = new EditedDocument(':pump a owl:Class ; rdfs:label "Pump" ; skos:prefLabel "pump" .');

        document.validator.validate();

        expect(document.edit(':pump a skos:Concept ; rdfs:label "Pump" ; skos:prefLabel "pump" .')).toEqual([]);
        expect(document.edit(':pump rdfs:label "Pump" ; skos:prefLabel "pump" .')).toEqual([]);
        expect(document.edit(':pump a owl:Class ; rdfs:label "Pump" .')).toEqual(["NonconformingIri :pump :Pump sh:Warning"]);
    });

    it("matches the shapes again when the class hierarchy changes elsewhere", () => {
        let superClasses: string[] = [];
        const parsed = parseTurtle(DOCUMENT_PREFIXES + ':pump a :Equipment ; rdfs:label "Pump" .');
        const validator = new IncrementalIriValidator(SHAPES, { getSuperClasses: () => superClasses }, parsed.quads, parsed.prefixes);

        expect(validator.validate()).toEqual([]);

        superClasses = [OWL.Class];

        expect(summarize(validator.validate())).toEqual(["NonconformingIri :pump :Pump sh:Warning"]);
    });

    it("forgets a statement the document wrote twice when an edit deletes it", () => {
        const document = new EditedDocument(':Pump a owl:Class ; rdfs:label "Pump", "Pump" .');

        expect(document.validator.validate()).toEqual([]);
        expect(document.edit(':Pump a owl:Class ; rdfs:label "Water pump" .')).toEqual(["NonconformingIri :Pump :WaterPump sh:Warning"]);
    });

    it("applies the type rule with the class hierarchy, as a full validation does", () => {
        const shapes = readShapes(`${SHAPE_PREFIXES}
:EquipmentShape a sh:NodeShape ; sh:targetClass <${PLANT_NAMESPACE}Equipment> ;
    mint:iri [ mint:localPart "{rdf:type}_{rdfs:label|pascal}" ] .
`).shapes;
        const options = { getSuperClasses: (classIri: string) => classIri === `${PLANT_NAMESPACE}Pump` ? [`${PLANT_NAMESPACE}Equipment`] : [] };
        const parsed = parseTurtle(DOCUMENT_PREFIXES + ':Pump_Main a owl:NamedIndividual, :Pump, :Equipment ; rdfs:label "main" .\n:Spare a :Pump ; rdfs:label "spare" .');
        const results = summarize(new IncrementalIriValidator(shapes, options, parsed.quads, parsed.prefixes).validate());

        expect(results).toEqual(["NonconformingIri :Spare :Pump_Spare sh:Warning"]);
        expect(results).toEqual(summarize(new IriValidator(shapes, options).validate(parsed)));
    });

    it("validates values again when a source they read changes, as a full validation does", () => {
        const shapes = readShapes(`${SHAPE_PREFIXES}
:ConceptShape a sh:NodeShape ; sh:targetClass skos:Concept ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{skos:inScheme/skos:notation}-{$this|digits}" ; mint:unique true ] ] .
`).shapes;
        const texts = [
            ':Plant skos:notation "P" .\n:C1 a skos:Concept ; skos:inScheme :Plant ; skos:notation "P-1" .\n:C2 a skos:Concept ; skos:inScheme :Plant .',
            ':Plant skos:notation "Q" .\n:C1 a skos:Concept ; skos:inScheme :Plant ; skos:notation "P-1" .\n:C2 a skos:Concept ; skos:inScheme :Plant .',
            ':Plant skos:notation "Q" .\n:C1 a skos:Concept ; skos:inScheme :Plant ; skos:notation "Q-1" .\n:C2 a skos:Concept ; skos:inScheme :Plant ; skos:notation "Q-1" .',
            ':Plant skos:notation "Q" .\n:C1 a skos:Concept ; skos:inScheme :Plant ; skos:notation "Q-1" .\n:C2 a skos:Concept ; skos:inScheme :Plant ; skos:notation "Q-2" .',
            ':Plant skos:notation "Q" .\n:C1 skos:inScheme :Plant ; skos:notation "Q-1" .'
        ];
        const expected = [
            ['PendingValue :C2 "P-2" sh:Warning'],
            ['NonconformingValue :C1 "Q-1" sh:Warning', 'PendingValue :C2 "Q-2" sh:Warning'],
            ['NonconformingValue :C2 "Q-2" sh:Warning', 'ValueCollision :C1 - sh:Violation'],
            [],
            []
        ];
        const parsed = parseTurtle(DOCUMENT_PREFIXES + texts[0]);
        const validator = new IncrementalIriValidator(shapes, NO_SUPER_CLASSES, parsed.quads, parsed.prefixes);
        let quads = parsed.quads;

        expect(summarize(validator.validate())).toEqual(expected[0]);

        for (const [index, text] of texts.entries()) {
            const next = parseTurtle(DOCUMENT_PREFIXES + text);

            validator.update(diff(quads, next.quads));
            quads = next.quads;

            const results = summarize(validator.validate());

            expect(results, text).toEqual(expected[index]);
            expect(results, text).toEqual(summarize(new IriValidator(shapes, NO_SUPER_CLASSES).validate(next)));
        }
    });

    it("evaluates the value templates of the resources an edit does not touch only once", () => {
        const shapes = readShapes(`${SHAPE_PREFIXES}
:ConceptShape a sh:NodeShape ; sh:targetClass skos:Concept ;
    sh:property [ sh:path skos:notation ; mint:value [ mint:lexicalForm "{skos:prefLabel|upper}" ] ] .
`).shapes;
        const before = parseTurtle(DOCUMENT_PREFIXES + ':C1 a skos:Concept ; skos:prefLabel "a" .\n:C2 a skos:Concept ; skos:prefLabel "b" .');
        const after = parseTurtle(DOCUMENT_PREFIXES + ':C1 a skos:Concept ; skos:prefLabel "a" .\n:C2 a skos:Concept ; skos:prefLabel "c" .');
        const validator = new IncrementalIriValidator(shapes, NO_SUPER_CLASSES, before.quads, before.prefixes);

        validator.validate();

        const validate = vi.spyOn(ValueShape.prototype, "validate");

        validator.update(diff(before.quads, after.quads));
        validator.validate();

        expect(validate.mock.calls.map(call => call[0].value)).toEqual([`${PLANT_NAMESPACE}C2`]);
    });

    it("gives the results of a full validation over a series of edits", () => {
        const texts = [
            ':Pump a owl:Class ; rdfs:label "Pump" .\n:valve a owl:Class ; rdfs:label "Valve" .',
            ':Pump a owl:Class ; rdfs:label "Pump" .\n:valve a owl:Class ; rdfs:label "Valve" .\n:Pipe a owl:Class .',
            ':Pump a owl:Class ; rdfs:label "Pump", "Pumpe" .\n:Pipe a owl:Class ; rdfs:label "Pipe" .',
            ':Pump a owl:Class ; rdfs:label "Pump", "Pump" .\n:Pipe a owl:Class ; rdfs:label "Pipe", "Tube" .',
            ':Pump a owl:Class ; rdfs:label "Pump" .\n:Pipe a owl:Class ; rdfs:label "Pipe" .',
            ':PumpShape sh:targetClass :Pump ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .\n:Pump a owl:Class ; rdfs:label "Pump" .',
            ':PumpShape sh:targetClass :Pump, :Valve ; sh:property :Pump-power .\n:Pump-power a sh:PropertyShape ; sh:path :power .',
            ''
        ];
        const document = new EditedDocument(texts[0]);

        document.validator.validate();

        for (const text of [...texts, ...texts.reverse()]) {
            document.edit(text);
        }
    });
});
