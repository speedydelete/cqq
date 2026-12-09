
import './globals.d.ts';

import * as path from 'node:path';


// TypeScript IntelliSense for Web is stupid sometimes
// @ts-ignore
export const BASE_INTERNAL_PATH = path.normalize(import.meta.dirname);

export function getInternalPath(...parts: string[]): string {
    return path.normalize(path.join(BASE_INTERNAL_PATH, ...parts));
}

export function assert(condition: unknown, msg?: string): asserts condition {
    if (!condition) {
        if (msg === undefined) {
            throw new Error(`Assertion failed`);
        } else {
            throw new Error(`Assertion failed: ${msg}`);
        }
    }
}

export function assertNever(value: never): never {
    throw new Error(`Unreachable code reached`);
}

export function indent(str: string): string {
    return str.split('\n').map(line => `    ${line}`).join('\n');
}

export const DEEP_COPY_SYMBOL = Symbol('DEEP_COPY_SYMBOL');

function _deepCopy(value: unknown, refs: WeakMap<object, object>): unknown {
    if (typeof value !== 'object' || value === null) {
        return value;
    }
    let reference = refs.get(value);
    if (reference !== undefined) {
        return reference;
    }
    if (Array.isArray(value)) {
        let out: unknown[] = [];
        refs.set(value, out);
        for (let x of value) {
            out.push(_deepCopy(x, refs));
        }
        return out;
    } else if (value instanceof Date || value instanceof RegExp || value instanceof ArrayBuffer || value instanceof DataView || value instanceof Int8Array || value instanceof Int16Array || value instanceof Int32Array || value instanceof BigInt64Array || value instanceof Uint8Array || value instanceof Uint16Array || value instanceof Uint32Array || value instanceof BigUint64Array) {
        return structuredClone(value);
    } else if (value instanceof Map) {
        let out = new Map();
        refs.set(value, out);
        for (let [key, x] of value) {
            out.set(key, _deepCopy(x, refs));
        }
        return out;
    } else if (value instanceof Set) {
        let out = new Set();
        refs.set(value, out);
        for (let x of value) {
            out.add(_deepCopy(x, refs));
        }
        return out;
    } else if (DEEP_COPY_SYMBOL in value) {
        return (value[DEEP_COPY_SYMBOL] as () => unknown)();
    } else {
        let out: {[key: PropertyKey]: unknown} = {};
        for (let key of Reflect.ownKeys(value)) {
            out[key] = _deepCopy((value as {[key: PropertyKey]: unknown})[key], refs);
        }
        return out;
    }
}

export function deepCopy<T>(value: T): T {
    return _deepCopy(value, new WeakMap()) as T;
}


export interface SimplePosition {
    file: string;
    line: number;
    col: number;
    func: string | undefined;
}

export interface Position extends SimplePosition {
    invokedAt: SimplePosition[] | undefined;
}

export type HasPos = {pos: Position};

export type WithPos = Position | HasPos;

export function simplePositionToString(pos: SimplePosition): string {
    let out = `at ${pos.file}:${pos.line}:${pos.col}`;
    if (pos.func !== undefined) {
        out = `at ${pos.func} ${out}`;
    }
    return out;
}

export function positionToString(pos: Position): string {
    let out = simplePositionToString(pos);
    if (pos.invokedAt) {
        for (let stackPos of pos.invokedAt) {
            out += '\n' + simplePositionToString(stackPos);
        }
    }
    return out;
}

export function resolvePos(pos: WithPos): Position {
    if ('pos' in pos) {
        return pos.pos;
    } else {
        return pos;
    }
}

export const INTRINSIC_POS: Position = {
    file: '',
    line: 0,
    col: 0,
    func: undefined,
    invokedAt: undefined,
};


export type ErrorType =
    | 'SyntaxError'
    | 'TypeError'
    | 'NameError'
;

export class CQQError extends Error {

    name: string = 'CQQError';
    [Symbol.toStringTag]: string = 'CQQError';

    type: ErrorType;
    pos: Position;

    constructor(pos: Position, type: ErrorType, message: string) {
        super(message);
        this.type = type;
        this.pos = pos;
    }

    toString(): string {
        return `Error: ${this.message}\n${positionToString(this.pos)}`;
    }

}

export function error(pos: WithPos, type: ErrorType, message: string): never {
    if ('pos' in pos) {
        pos = pos.pos;
    }
    throw new CQQError(pos, type, message);
}


export const EOF = Symbol();
export type EOF = typeof EOF;


export const PREFIX_OPERATORS = new Set([
    // numbers
    '+', '-', '~',
    // pointers
    '*', '&',
    // booleans
    '!',
    // types
    'mut', 'volatile',
    // general
    'decltype', 'typeof', 'declinfo',
] as const);
export type PrefixOperator = typeof PREFIX_OPERATORS extends Set<infer T> ? T : never;

export const POSTFIX_OPERATORS = new Set([
    // types
    'mut', 'volatile', '*', '&', '?',
] as const);
export type PostfixOperator = typeof POSTFIX_OPERATORS extends Set<infer T> ? T : never;

export const BINARY_OPERATORS = new Set([
    // numbers
    '+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>',
    // scalars
    '<', '<=', '>', '>=', '..<', '..=',
    // booleans
    '&&', '||', '^^',
    // general
    '==', '!=', '~=', '~!=', '??',
    // assignment
    '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=',
    // member access
    '.', '::',
] as const);
export type BinaryOperator = typeof BINARY_OPERATORS extends Set<infer T> ? T : never;

export const OPERATORS = new Set([
    // prefix unary
        // numbers
        '+', '-', '~',
        // pointers
        '*', '&',
        // booleans
        '!',
        // types
        'mut', 'volatile',
        // general
        'decltype', 'typeof', 'declinfo',
    // postfix unary
        // types
        'mut', 'volatile', '*', '&', '?',
    // binary
        // numbers
        '+', '-', '*', '/', '%', '&', '|', '^', '<<', '>>',
        // scalars
        '<', '<=', '>', '>=', '..<', '..=',
        // booleans
        '&&', '||', '^^',
        // general
        '==', '!=', '~=', '~!=', '??',
        // assignment
        '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=',
    // other
        // postfix
        '[]', '()', '<>',
] as const);

export type Operator = typeof OPERATORS extends Set<infer T> ? T : never;


export const SYMBOLS = new Set([
    // basic
    ',', ':', ';',
    // grouping
    '(', ')', '[', ']', '{', '}',
    // prefix unary operators
        // numbers
        '+', '-', '~',
        // pointers
        '*', '&',
        // booleans
        '!',
    // postfix unary operators
        // types
        '*', '&', '?',
    // binary operators
        // numbers
        '+', '-', '*', '/', '%', '&', '|', '^',
        // scalars
        '<', '<=', '>', '>=', '..<', '..=',
        // booleans
        '&&', '||', '^^',
        // general
        '==', '!=', '~=', '~!=', '??',
        // assignment
        '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=',
        // member access
        '.', '::',
] as const);

export type CQQSymbol = typeof SYMBOLS extends Set<infer T> ? T : never;

export const KEYWORDS = new Set([
    // literals
    // 'null', 'false', 'true',
    // 'never', 'void', 'bool', 'int', 'uint', 'float16', 'float32', 'float64', 'size', 'ssize', 'char', 'string', 'type', 'any', 'code',
    // operators
    'mut', 'volatile', 'decltype', 'typeof', 'declinfo',
    // declarations
    'const', 'struct', 'union', 'enum', 'class', 'namespace', 'template', 'extends', 'operator', 'global',
    // control flow
    'if', 'else', 'loop', 'while', 'for', 'break', 'continue', 'return', 'match',
    // modules
    'module', 'import', 'export',
] as const);

export type BasicKeyword = typeof KEYWORDS extends Set<infer T> ? T : never;
export type Keyword = BasicKeyword | `int${number}` | `uint${number}`;
