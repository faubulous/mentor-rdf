import { NamedNode } from '@rdfjs/types';

/** Namespace URI of the MINT vocabulary. */
export const _MINT = 'https://w3id.org/mentor-vscode/mint#';

export const MINT = {
	'mint': 'https://w3id.org/mentor-vscode/mint',
	/** How the IRIs of the focus nodes of a node shape are made: a namespace and a template for the local part. A named IRI shape can be shared by several node shapes. */
	'IriShape': 'https://w3id.org/mentor-vscode/mint#IriShape',
	/** How the value of the path of a property shape is made from a template: a literal typed by the sh:datatype of the property shape, or an IRI when it has sh:nodeKind sh:IRI. The path must be a single property. */
	'ValueShape': 'https://w3id.org/mentor-vscode/mint#ValueShape',
	/** Links a node shape to the IRI shape its focus nodes are named by. At most one per node shape. */
	'iri': 'https://w3id.org/mentor-vscode/mint#iri',
	/** The language of the literals a slot reads when it names none. Defaults to "en". */
	'language': 'https://w3id.org/mentor-vscode/mint#language',
	/** Template for the value: the slots and transforms of mint:localPart, and {$this} for the resource itself, e.g. "BFO:{$this|digits}". */
	'lexicalForm': 'https://w3id.org/mentor-vscode/mint#lexicalForm',
	/** Template for the local part of the IRI: literal text with slots in braces. A slot reads values along a property path from the named resource, e.g. {rdfs:label|pascal} or {^sh:property}, or is one of {counter|6}, {uuid} and {ulid}; {name:} is the namespace of a prefix declared in the shape graph. Transforms follow the path after '|': pascal, camel, snake, kebab, lower, upper, ascii, digits, iri, namespace. A slot whose path starts with rdf:type reads the most specific type under the targets of the node shape. */
	'localPart': 'https://w3id.org/mentor-vscode/mint#localPart',
	/** The namespace of the IRI: an IRI when it is fixed, a string when it is a template. A namespace template takes the slots of a local part template except counters and identifiers, and {prefix:}, {prefix:name} and {base} of the document. Without a namespace, the document's empty prefix is used, then its base. */
	'namespace': 'https://w3id.org/mentor-vscode/mint#namespace',
	/** Whether no two resources may have the same value. Defaults to false; true for a template with {counter}, {uuid} or {ulid}. */
	'unique': 'https://w3id.org/mentor-vscode/mint#unique',
	/** Links a property shape to the value shape its value is made by. At most one per property shape. */
	'value': 'https://w3id.org/mentor-vscode/mint#value',
}

/** Namespace URI of the mint vocabulary. */
export const _mint = { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#' } as NamedNode;

export const mint = {
	'mint': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint' } as NamedNode,
	/** How the IRIs of the focus nodes of a node shape are made: a namespace and a template for the local part. A named IRI shape can be shared by several node shapes. */
	'IriShape': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#IriShape', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#IriShape' } as NamedNode,
	/** How the value of the path of a property shape is made from a template: a literal typed by the sh:datatype of the property shape, or an IRI when it has sh:nodeKind sh:IRI. The path must be a single property. */
	'ValueShape': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#ValueShape', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#ValueShape' } as NamedNode,
	/** Links a node shape to the IRI shape its focus nodes are named by. At most one per node shape. */
	'iri': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#iri', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#iri' } as NamedNode,
	/** The language of the literals a slot reads when it names none. Defaults to "en". */
	'language': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#language', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#language' } as NamedNode,
	/** Template for the value: the slots and transforms of mint:localPart, and {$this} for the resource itself, e.g. "BFO:{$this|digits}". */
	'lexicalForm': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#lexicalForm', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#lexicalForm' } as NamedNode,
	/** Template for the local part of the IRI: literal text with slots in braces. A slot reads values along a property path from the named resource, e.g. {rdfs:label|pascal} or {^sh:property}, or is one of {counter|6}, {uuid} and {ulid}; {name:} is the namespace of a prefix declared in the shape graph. Transforms follow the path after '|': pascal, camel, snake, kebab, lower, upper, ascii, digits, iri, namespace. A slot whose path starts with rdf:type reads the most specific type under the targets of the node shape. */
	'localPart': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#localPart', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#localPart' } as NamedNode,
	/** The namespace of the IRI: an IRI when it is fixed, a string when it is a template. A namespace template takes the slots of a local part template except counters and identifiers, and {prefix:}, {prefix:name} and {base} of the document. Without a namespace, the document's empty prefix is used, then its base. */
	'namespace': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#namespace', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#namespace' } as NamedNode,
	/** Whether no two resources may have the same value. Defaults to false; true for a template with {counter}, {uuid} or {ulid}. */
	'unique': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#unique', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#unique' } as NamedNode,
	/** Links a property shape to the value shape its value is made by. At most one per property shape. */
	'value': { termType: 'NamedNode', value: 'https://w3id.org/mentor-vscode/mint#value', equals: (other: any) => other && (other.termType === 'NamedNode' || other.type === 'NamedNode') && other.value === 'https://w3id.org/mentor-vscode/mint#value' } as NamedNode,
}