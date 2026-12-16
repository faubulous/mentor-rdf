import { RDF, RDFS, SH, SKOS } from "../../ontologies";
import { IriShape } from "./iri-shape";
import { IriShapeSet } from "./iri-shape-set";
import { createShape } from "./tests/helpers";

const EX = 'https://example.org/';

/**
 * The super classes of the test hierarchy: Pump ⊑ Equipment ⊑ Thing, Valve ⊑ Equipment,
 * Motor ⊑ Equipment with a redundant Motor ⊑ Thing, Sensor ⊑ Device, and a cycle A ⊑ B ⊑ A.
 */
const SUPER_CLASSES: Readonly<Record<string, string[]>> = {
    [`${EX}Pump`]: [`${EX}Equipment`],
    [`${EX}Motor`]: [`${EX}Thing`, `${EX}Equipment`],
    [`${EX}Valve`]: [`${EX}Equipment`],
    [`${EX}Equipment`]: [`${EX}Thing`],
    [`${EX}Sensor`]: [`${EX}Device`],
    [`${EX}A`]: [`${EX}B`],
    [`${EX}B`]: [`${EX}A`]
};

/**
 * Create a shape that targets classes.
 * @param name The name of the shape, also its local part template.
 * @param targets The local names of the target classes.
 * @returns The shape.
 */
function createTargetingShape(name: string, ...targets: string[]): IriShape {
    return createShape(name, { id: name, targetClasses: targets.map(target => EX + target) });
}

const EQUIPMENT = createTargetingShape('equipment', 'Equipment');
const THING = createTargetingShape('thing', 'Thing');
const DEVICE = createTargetingShape('device', 'Device');
const PUMP = createTargetingShape('pump', 'Pump');

/**
 * Match the types of a resource in a set of shapes over the test hierarchy.
 * @param shapes The shapes.
 * @param types The local names of the types.
 * @returns The names of the shapes that match.
 */
function match(shapes: IriShape[], ...types: string[]): string[] | undefined {
    const matched = new IriShapeSet(shapes).createMatcher(classIri => SUPER_CLASSES[classIri] ?? [])(types.map(type => EX + type));

    if (!matched) {
        return undefined;
    }

    return matched.kind === 'shape' ? [matched.shape.id] : matched.shapes.map(shape => shape.id);
}

describe("IriShapeSet", () => {
    it('names instances of a target class and of its subclasses', () => {
        expect(match([EQUIPMENT], 'Equipment')).toEqual(['equipment']);
        expect(match([EQUIPMENT], 'Pump')).toEqual(['equipment']);
        expect(match([EQUIPMENT], 'Sensor')).toBeUndefined();
    });

    it('prefers the shape whose target is most specific', () => {
        expect(match([THING, EQUIPMENT, PUMP], 'Pump')).toEqual(['pump']);
        expect(match([THING, EQUIPMENT], 'Valve')).toEqual(['equipment']);
    });

    it('prefers the shape of a subclass when a resource is also typed with its super class', () => {
        expect(match([EQUIPMENT, PUMP], 'Pump', 'Equipment')).toEqual(['pump']);
        expect(match([EQUIPMENT, PUMP], 'Equipment', 'Pump')).toEqual(['pump']);
        expect(match([THING, EQUIPMENT], 'Pump', 'Thing')).toEqual(['equipment']);
    });

    it('judges specificity by the hierarchy, not by the number of steps', () => {
        expect(match([THING, EQUIPMENT], 'Motor')).toEqual(['equipment']);
    });

    it('reports shapes that apply equally', () => {
        expect(match([EQUIPMENT, DEVICE], 'Pump', 'Sensor')).toEqual(['equipment', 'device']);
        expect(match([THING, DEVICE], 'Valve', 'Sensor')).toEqual(['thing', 'device']);
        expect(match([EQUIPMENT, createTargetingShape('other', 'Equipment')], 'Pump')).toEqual(['equipment', 'other']);
    });

    it('stops at cycles in the hierarchy, and takes the classes of a cycle as equally specific', () => {
        expect(match([THING], 'A')).toBeUndefined();
        expect(match([createTargetingShape('a', 'A'), createTargetingShape('b', 'B')], 'A')).toEqual(['a', 'b']);
        expect(match([createTargetingShape('a', 'A')], 'B')).toEqual(['a']);
    });

    it('is empty without shapes', () => {
        expect(new IriShapeSet([]).isEmpty).toBe(true);
    });

    describe('predicates', () => {
        it('lists rdf:type and the predicates of every step of the paths in the templates', () => {
            const shape = createShape('{^sh:property/rdfs:label|pascal}-{counter}', { id: 'concept', targetClasses: [EX + 'Concept'], namespace: '{skos:inScheme|iri}/' });

            expect([...new IriShapeSet([shape]).predicates]).toEqual([RDF.type, SH.property, RDFS.label, SKOS.inScheme]);
        });
    });
});
