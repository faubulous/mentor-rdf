import { IriShape } from "./iri-shape";
import { IriShapeSet } from "./iri-shape-set";
import { IriTemplate } from "./iri-template";

const EX = 'https://example.org/';

/**
 * The super classes of the test hierarchy: Pump ⊑ Equipment ⊑ Thing, Valve ⊑ Equipment,
 * Sensor ⊑ Device, and a cycle A ⊑ B ⊑ A.
 */
const SUPER_CLASSES: Readonly<Record<string, string[]>> = {
    [`${EX}Pump`]: [`${EX}Equipment`],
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
function createShape(name: string, ...targets: string[]): IriShape {
    return new IriShape({ id: name, nodeShapes: [name], targetClasses: targets.map(target => EX + target), localPart: IriTemplate.parse(name, 'localPart', {}) });
}

const EQUIPMENT = createShape('equipment', 'Equipment');
const THING = createShape('thing', 'Thing');
const DEVICE = createShape('device', 'Device');
const PUMP = createShape('pump', 'Pump');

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

    it('prefers the shape whose target is nearest', () => {
        expect(match([THING, EQUIPMENT, PUMP], 'Pump')).toEqual(['pump']);
        expect(match([THING, EQUIPMENT], 'Valve')).toEqual(['equipment']);
        expect(match([THING, DEVICE], 'Valve', 'Sensor')).toEqual(['device']);
    });

    it('reports shapes that apply equally', () => {
        expect(match([EQUIPMENT, DEVICE], 'Pump', 'Sensor')).toEqual(['equipment', 'device']);
        expect(match([EQUIPMENT, createShape('other', 'Equipment')], 'Pump')).toEqual(['equipment', 'other']);
    });

    it('stops at cycles in the hierarchy', () => {
        expect(match([THING], 'A')).toBeUndefined();
    });

    it('is empty without shapes', () => {
        expect(new IriShapeSet([]).isEmpty).toBe(true);
    });

    describe('predicates', () => {
        it('lists rdf:type and the predicates of every step of the paths in the templates', () => {
            const prefixes = { rdfs: 'http://www.w3.org/2000/01/rdf-schema#', skos: 'http://www.w3.org/2004/02/skos/core#', sh: 'http://www.w3.org/ns/shacl#' };
            const shape = new IriShape({
                id: 'concept',
                nodeShapes: ['concept'],
                targetClasses: [EX + 'Concept'],
                namespace: { kind: 'template', template: IriTemplate.parse('{skos:inScheme|iri}/', 'namespace', prefixes) },
                localPart: IriTemplate.parse('{^sh:property/rdfs:label|pascal}-{counter}', 'localPart', prefixes)
            });

            expect([...new IriShapeSet([shape]).predicates]).toEqual([
                'http://www.w3.org/1999/02/22-rdf-syntax-ns#type',
                'http://www.w3.org/ns/shacl#property',
                'http://www.w3.org/2000/01/rdf-schema#label',
                'http://www.w3.org/2004/02/skos/core#inScheme'
            ]);
        });
    });
});
