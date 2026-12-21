import { RdfDataFactory } from "../rdf-data-factory";
import { ClassAncestry } from "./class-ancestry";

/**
 * Pump and Valve are equipment, Loop1 and Loop2 are equivalent through a cycle below equipment.
 */
const SUPER_CLASSES: Readonly<Record<string, readonly string[]>> = {
    Pump: ['Equipment'],
    Valve: ['Equipment'],
    Loop1: ['Loop2'],
    Loop2: ['Loop1', 'Equipment']
};

/**
 * Create the ancestry of the test hierarchy, counting how often a class is read.
 * @returns The ancestry and the number of reads by class.
 */
function createAncestry(): { ancestry: ClassAncestry; reads: Map<string, number> } {
    const reads = new Map<string, number>();
    const ancestry = new ClassAncestry(classIri => {
        reads.set(classIri, (reads.get(classIri) ?? 0) + 1);

        return SUPER_CLASSES[classIri] ?? [];
    });

    return { ancestry, reads };
}

describe('ClassAncestry', () => {
    it('gives the direct and indirect super classes, a class among them only through a cycle', () => {
        const { ancestry } = createAncestry();

        expect([...ancestry.getAncestors('Pump')]).toEqual(['Equipment']);
        expect([...ancestry.getAncestors('Loop1')].sort()).toEqual(['Equipment', 'Loop1', 'Loop2']);
        expect([...ancestry.getAncestors('Equipment')]).toEqual([]);
    });

    it('reads the super classes of a class once', () => {
        const { ancestry, reads } = createAncestry();

        ancestry.getAncestors('Pump');
        ancestry.getAncestors('Pump');

        expect(reads.get('Pump')).toBe(1);
    });

    it('tells whether a class falls under some classes', () => {
        const { ancestry } = createAncestry();

        expect(ancestry.fallsUnder('Pump', new Set(['Equipment']))).toBe(true);
        expect(ancestry.fallsUnder('Equipment', new Set(['Equipment']))).toBe(true);
        expect(ancestry.fallsUnder('Equipment', new Set(['Pump']))).toBe(false);
    });

    it('keeps the most specific classes; unrelated classes and classes in a cycle are equally specific', () => {
        const { ancestry } = createAncestry();

        expect(ancestry.getMostSpecific(['Equipment', 'Pump'])).toEqual(['Pump']);
        expect(ancestry.getMostSpecific(['Pump', 'Valve'])).toEqual(['Pump', 'Valve']);
        expect(ancestry.getMostSpecific(['Loop1', 'Loop2', 'Equipment'])).toEqual(['Loop1', 'Loop2']);
    });

    it('selects the most specific type under the targets of the node shapes that name a resource', () => {
        const { ancestry } = createAncestry();
        const types = (...classes: string[]) => classes.map(type => RdfDataFactory.namedNode(type));
        const values = (terms: readonly { value: string }[]) => terms.map(term => term.value);

        expect(values(ancestry.selectTypes(types('NamedIndividual', 'Equipment', 'Pump'), [['Equipment']]))).toEqual(['Pump']);
        expect(values(ancestry.selectTypes(types('Pump', 'Valve'), [['Equipment']]))).toEqual(['Pump', 'Valve']);
        expect(values(ancestry.selectTypes(types('Pump', 'Valve'), [['Pump'], ['Equipment']]))).toEqual(['Pump']);
        expect(values(ancestry.selectTypes(types('NamedIndividual'), [['Equipment']]))).toEqual([]);
    });

    it('lets every class stand for itself without a hierarchy', () => {
        expect(new ClassAncestry().getMostSpecific(['Equipment', 'Pump'])).toEqual(['Equipment', 'Pump']);
    });
});
