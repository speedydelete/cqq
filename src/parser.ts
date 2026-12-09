
import {resolve} from 'node:path';
import * as fs from 'node:fs';
import {execSync} from 'node:child_process';

import {encode, decode} from 'cbor-x';

import {getInternalPath, assertNever, Position, WithPos, resolvePos, ErrorType, CQQError, error, EOF, PrefixOperator, PostfixOperator, BinaryOperator, SYMBOLS, CQQSymbol, KEYWORDS, BasicKeyword, Keyword} from './base.js';
import {dataLayout, ByteArray, EMPTY_BYTE_ARRAY} from './memory.js';
import {t, Type, Value, SymbolToken, IdentifierToken, KeywordToken, Token, STRING_TOKEN_NAMES, tokenToString, ir} from './types.js';
import {metatypes, globalScope} from './intrinsics.js';
import {runExpression} from './runner.js';

type Identifier = ir.Identifier;
type Parameter = ir.Parameter;
type Argument = ir.Argument;
type Expression = ir.Expression;
type Scope = ir.Scope;
const Scope = ir.Scope;


const IDENTIFIER_REGEX = /^\p{XID_Start}\p{XID_Continue}*$/u;

const NUMBER_REGEX = /^(\.?[0-9](\p{XID_Continue}|'[0-9]|'[_a-zA-Z]|[eEpP][+-]|\.)*)$/u;

const CHARACTER_LITERAL_REGEX = /^('([^'\\]|((\\)(['"?\\abfnrtv0]|[0-7]{1,3}|o\{[0-7]{1,3}\}|x[0-9a-fA-F]+|x\{[0-9a-fA-F]+\})))+')$/u;

const ESCAPE_SEQUENCE_REGEX = /^((\\)(['"?\\abfnrtv]|[0-7]{1,3}|o\{[0-7]{1,3}\}|x[0-9a-fA-F]+|x\{[0-9a-fA-F]+\}))/u;

function parseEscapeSequence(value: string): string {
    value = value.slice(1);
    if (value === `'` || value === '"' || value === '?' || value === '\\') {
        return value;
    } else if (value === 'a') {
        return '\x07';
    } else if (value === 'b') {
        return '\b';
    } else if (value === 'f') {
        return '\f';
    } else if (value === 'n') {
        return '\n';
    } else if (value === 'r') {
        return '\r';
    } else if (value === 't') {
        return '\t';
    } else if (value === 'v') {
        return '\v';
    } else if (value === '0') {
        return '\0';
    } else if (value.startsWith('o')) {
        value = value.slice(1);
        if (value.startsWith('{')) {
            value = value.slice(1, -1);
        }
        return String.fromCodePoint(parseInt(value, 16));
    } else if (value.startsWith('x')) {
        value = value.slice(1);
        if (value.startsWith('{')) {
            value = value.slice(1, -1);
        }
        return String.fromCodePoint(parseInt(value, 8));
    } else {
        return String.fromCodePoint(parseInt(value, 8));
    }
}

function parseStringLiteral(value: string): ByteArray | false {
    if (!(value.startsWith('"') && value.endsWith('"'))) {
        return false;
    }
    let out = '';
    // call Array.from here to use real Unicode characters
    let chars = Array.from(value.slice(1, -1));
    for (let i = 0; i < chars.length; i++) {
        let char = chars[i];
        if (char === '"') {
            return false;
        } else if (char === '\\') {
            let match = chars.slice(i).join('').match(ESCAPE_SEQUENCE_REGEX);
            if (!match) {
                return false;
            }
            i += Array.from(match[0]).length - 1;
            out += parseEscapeSequence(match[0]);
        } else {
            out += char;
        }
    }
    return ByteArray.fromString(out);
}

let i8 = dataLayout.getIntegerType(8);

function tryToConvertToSingleToken(pos: Position, text: string): Token | 'whitespace' | false {
    pos = structuredClone(pos);
    let string = parseStringLiteral(text);
    if (string !== false) {
        return {
            pos,
            type: 'string-literal',
            string: new Value(t.string, string),
            raw: text,
        };
    }
    if (text === ' ' || text === '\n' || text === '\t' || text === '\v' || text === '\f') {
        return 'whitespace';
    } else if (text.match(IDENTIFIER_REGEX)) {
        if (KEYWORDS.has(text as BasicKeyword) || text.match(/^((int|uint|float)\d+)$/)) {
            return {
                pos,
                type: 'keyword',
                value: text as Keyword,
            };
        } else {
            return {
                pos,
                type: 'identifier',
                name: text,
            };
        }
    } else if (text.match(NUMBER_REGEX)) {
        let raw = text;
        let type: t.Number;
        let match = text.match(/^(int|uint|float)(\d+)$/);
        if (match) {
            text = text.slice(0, -match[0].length);
            let bits = Number(match[2]);
            if (match[1] === 'int') {
                type = t.int(bits);
            } else if (match[1] === 'uint') {
                type = t.uint(bits);
            } else {
                if (bits === 16) {
                    type = t.float16;
                } else if (bits === 32) {
                    type = t.float32;
                } else if (bits === 64) {
                    type = t.float64;
                } else {
                    throw new Error(`Invalid number literal: '${raw}'`);
                }
            }
        } else if (text.endsWith('size')) {
            text = text.slice(0, -'size'.length);
            type = t.size;
        } else if (text.endsWith('ssize')) {
            text = text.slice(0, -'ssize'.length);
            type = t.ssize;
        } else {
            type = text.includes('.') ? t.float64 : t.int_;
        }
        let number: Value<t.Number>;
        if (t.isFloating(type)) {
            let num = Number(text);
            if (Number.isNaN(num)) {
                throw new Error(`Invalid number literal: '${raw}'`);
            }
            number = Value.create(type, num);
        } else {
            let num: bigint;
            try {
                num = BigInt(text);
            } catch (error) {
                if (error instanceof SyntaxError) {
                    throw new Error(`Invalid number literal: '${raw}'`);
                } else {
                    throw error;
                }
            }
            number = Value.create(type, num);
        }
        return {
            pos,
            type: 'number-literal',
            number,
            raw,
        };
    } else if (text.match(CHARACTER_LITERAL_REGEX)) {
        text = text.slice(1, -1);
        let value: number;
        if (text[0] === '\\') {
            value = parseEscapeSequence(text).charCodeAt(0);
        } else {
            if (text.length !== 1) {
                error(pos, 'SyntaxError', `Invalid character literal: ${text} (more than one character)`);
            }
            value = text.charCodeAt(0);
        }
        if (value > (1n ** BigInt(i8.bits))) {
            error(pos, 'SyntaxError', `Invalid character literal: ${text} (resolves to ${value} which is out of range of char)`);
        }
        return {
            pos,
            type: 'number-literal',
            number: Value.create(t.char, value),
            raw: text,
        };
    } else if (SYMBOLS.has(text as CQQSymbol)) {
        return {
            pos,
            type: 'symbol',
            value: text as CQQSymbol,
        };
    } else {
        return false;
    }
}

export function tokenize(filePath: string, code: string): Token[] {
    let lines = code.split('\n');
    let out: Token[] = [];
    let multiLineComment: false | Position = false;
    for (let lineNumber = 1; lineNumber < lines.length + 1; lineNumber++) {
        // call Array.from here to use real Unicode characters
        let line = Array.from(lines[lineNumber]);
        let col = 0;
        while (line.length > 0) {
            let pos: Position = {
                file: filePath,
                line: lineNumber,
                col,
                func: undefined,
                invokedAt: undefined,
            };
            let char = line[0];
            if (multiLineComment) {
                if (char === '*' && line[1] === '/') {
                    multiLineComment = false;
                    line.shift();
                    line.shift();
                    col += 2;
                    continue;
                } else {
                    line.shift();
                    col += 1;
                    continue;
                }
            }
            if (char === '/' && line[1] === '/') {
                // single-line comment
                break;
            } else if (char === '/' && line[1] === '*') {
                multiLineComment = structuredClone(pos);
                line.shift();
                line.shift();
                col += 2;
                continue;
            }
            // get the largest possible token
            let found = false;
            for (let i = line.length; i > 0; i--) {
                let value = line.slice(0, i).join('');
                let token = tryToConvertToSingleToken(pos, value);
                if (token === false) {
                    continue;
                } else if (token === 'whitespace') {
                    line.shift();
                    continue;
                } else {
                    out.push(token);
                    found = true;
                    for (let j = 0; j < i; j++) {
                        line.shift();
                    }
                    col += i;
                    break;
                }
            }
            if (!found) {
                error(pos, 'SyntaxError', `Invalid token`);
            }
        }
    }
    if (multiLineComment) {
        error(multiLineComment, 'SyntaxError', `Unterminated multi-line comment`);
    }
    return out;
}


type Matcher = 
    | EOF
    | Token['type']
    | BasicKeyword | 'intn' | 'uintn'
    | CQQSymbol
    | `identifier ${string}`
    | Matcher[]
;

type NonEOFMatcher = Exclude<Matcher, EOF>;

type MatcherReturnType<T extends Matcher> =
    T extends EOF ? EOF :
    T extends Token['type'] ? Extract<Token, {type: T}> :
    T extends BasicKeyword ? KeywordToken<T> :
    T extends 'intn' | 'uintn' ? (T extends `${infer T extends 'int' | 'uint'}n` ? KeywordToken<`${T}${number}`> : never) :
    T extends CQQSymbol ? SymbolToken<T> :
    T extends `identifier ${string}` ? IdentifierToken :
    // T extends (infer U)[] ? MatcherReturnType<U> :
    T extends any[] ? Token :
    never
;

type PrefixOperatorToken = MatcherReturnType<PrefixOperator>;
type MatcherBinaryOperator = Extract<BinaryOperator, Matcher>;

function matcherToString(matcher: Matcher): string {
    if (matcher === EOF) {
        return `end of file`;
    } else if (typeof matcher === 'string') {
        if (KEYWORDS.has(matcher as BasicKeyword)) {
            return `keyword '${matcher}'`;
        } else if (SYMBOLS.has(matcher as CQQSymbol)) {
            return `symbol '${matcher}'`;
        } else if (matcher.startsWith('identifier ')) {
            return `identifier '${matcher.slice('identifier '.length)}'`;
        } else {
            return STRING_TOKEN_NAMES[matcher as Token['type']];
        }
    } else {
        let out = matcher.map(matcherToString);
        if (out.length === 0) {
            return `nothing`;
        } else if (out.length === 1) {
            return out[0];
        } else if (out.length === 2) {
            return `${out[0]} or ${out[1]}`;
        } else {
            return `${out.slice(0, -1).join(', ')}, or ${out[out.length - 1]}`;
        }
    }
}


type OpeningBracket = '(' | '[' | '{';
type ClosingBracket = ')' | ']' | '}';

const BRACKET_PAIRING: {[K in OpeningBracket]: ClosingBracket} = {
    '(': ')',
    '[': ']',
    '{': '}',
};


function _callDataFuncSorter(x: Expression, y: Expression): 'x' | 'y' | 'tie' {
    if (x.kind !== 'reference') {
        if (y.kind !== 'reference') {
            return 'tie';
        } else {
            return 'y';
        }
    } else if (y.kind !== 'reference') {
        return 'tie';
    }
    let xDecl = x.decls[0] as ir.AnyFunctionDeclaration;
    let yDecl = y.decls[0] as ir.AnyFunctionDeclaration;
    if (xDecl.kind === 'intrinsic-function-declaration') {
        if (yDecl.kind === 'intrinsic-function-declaration') {
            return 'tie';
        } else {
            return 'x';
        }
    } else if (yDecl.kind === 'intrinsic-function-declaration') {
        return 'y';
    } else if (xDecl.kind === 'function-declaration') {
        if (yDecl.kind === 'function-declaration') {
            return 'tie';
        } else {
            return 'x';
        }
    } else if (yDecl.kind === 'function-declaration') {
        return 'y';
    } else {
        return 'tie';
    }
}

function callDataSorter(x: ir.Call, y: ir.Call): number {
    let xIsAtLeastAsGood = true;
    let xIsBetter = false;
    let yIsAtLeastAsGood = true;
    let yIsBetter = false;
    for (let i = 0; i < x.casts.length; i++) {
        let xCast = x.casts[i];
        let yCast = y.casts[i];
        let out: 'x' | 'y' | 'tie';
        if (xCast === undefined) {
            if (yCast === undefined) {
                out = 'tie';
            } else {
                out = 'y';
            }
        } else {
            if (yCast === undefined) {
                out = 'x';
            } else {
                out = _callDataFuncSorter(x, y);
            }
        }
        if (out === 'x') {
            xIsBetter = true;
            yIsAtLeastAsGood = false;
        } else {
            yIsBetter = true;
            xIsAtLeastAsGood = false;
        }
    }
    let out: 'x' | 'y' | 'tie';
    if (xIsAtLeastAsGood && xIsBetter) {
        out = 'x';
    } else if (yIsAtLeastAsGood && yIsBetter) {
        out = 'y';
    } else if (x.func === undefined) {
        if (y.func === undefined) {
            out = 'tie';
        } else {
            out = 'y';
        }
    } else if (y.func === undefined) {
        out = 'x';
    } else {
        out = _callDataFuncSorter(x.func, y.func);
    }
    if (out === 'x') {
        return 1;
    } else if (out === 'y') {
        return -1;
    } else {
        return 0;
    }
}

export class Parser {

    scope: Scope;

    tokens: Token[];
    pos: number = 0;

    exports: ir.AnyDeclaration[] = [];
    returns: ir.Return[] | undefined = undefined;
    breaks: ir.Break[] | undefined = undefined

    constructor(scope: Scope, tokens: Token[] = []) {
        this.scope = scope;
        this.tokens = tokens;
    }

    getCurrentPosition(): Position {
        if (this.tokens[this.pos] === undefined) {
            return this.tokens[this.tokens.length - 1].pos;
        } else {
            return this.tokens[this.pos].pos;
        }
    }

    isAtEnd(): boolean {
        return this.pos >= this.tokens.length;
    }

    peek<T extends Exclude<Matcher, EOF> = Exclude<Matcher, EOF>>(): MatcherReturnType<T> {
        let out = this.tokens[this.pos];
        if (out === undefined) {
            error(this.getCurrentPosition(), 'SyntaxError', `Unexpected end of input`);
        } else {
            return out as MatcherReturnType<T>;
        }
    }

    peekOrEOF<T extends Matcher = Matcher>(): MatcherReturnType<T> | EOF {
        return (this.tokens[this.pos] ?? EOF) as MatcherReturnType<T> | EOF;
    }

    advance<T extends Exclude<Matcher, EOF> = Exclude<Matcher, EOF>>(): MatcherReturnType<T> {
        let out = this.tokens[this.pos];
        if (out === undefined) {
            error(this.getCurrentPosition(), 'SyntaxError', `Unexpected end of input`);
        } else {
            this.pos++;
            return out as MatcherReturnType<T>;
        }
    }

    advanceOrEOF<T extends Matcher = Matcher>(): MatcherReturnType<T> | EOF {
        let out = this.tokens[this.pos];
        if (out === undefined) {
            return EOF;
        } else {
            this.pos++;
            return out as MatcherReturnType<T>;
        }
    }

    _match(token: Token | EOF, matcher: Matcher): boolean {
        if (matcher === EOF) {
            return token === EOF;
        } else if (token === EOF) {
            return false;
        } else if (typeof matcher === 'string') {
            if (SYMBOLS.has(matcher as CQQSymbol)) {
                return token.type === 'symbol' && token.value === matcher;
            } else if (KEYWORDS.has(matcher as BasicKeyword)) {
                return token.type === 'keyword' && token.value === matcher;
            } else if (matcher === 'intn' || matcher === 'uintn') {
                return token.type === 'keyword' && Boolean(token.value.match(new RegExp(`^${matcher.slice(1, -1)}\\d+$`)));
            } else if (matcher.startsWith('identifier ')) {
                return token.type === 'identifier' && token.name === matcher.slice('identifier '.length);
            } else {
                return token.type === matcher;
            }
        } else {
            return matcher.some(value => this._match(token, value));
        }
    }

    match(...data: Matcher[]): boolean {
        for (let i = 0; i < data.length; i++) {
            let token = (this.tokens[this.pos + i] ?? EOF) as Token | EOF;
            if (!this._match(token, data[i])) {
                return false;
            }
        }
        return true;
    }

    expect(...data: Matcher[]): void {
        for (let i = 0; i < data.length; i++) {
            let token = (this.tokens[this.pos + i] ?? EOF) as Token | EOF;
            if (!this._match(token, data[i])) {
                if (token === EOF) {
                    error(this.getCurrentPosition(), 'SyntaxError', `Expected ${matcherToString(data[i])}, got ${tokenToString(token)}`);
                } else {
                    error(token, 'SyntaxError', `Expected ${matcherToString(data[i])}, got ${tokenToString(token)}`);
                }
            }
        }
    }

    eat<T extends NonEOFMatcher>(matcher: T): MatcherReturnType<T> {
        let token = this.advance<T>();
        if (!this._match(token, matcher)) {
            error(token, 'SyntaxError', `Expected ${matcherToString(matcher)}, got ${tokenToString(token)}`);
        }
        return token;
    }

    identifier(): Identifier {
        let token = this.eat('identifier');
        return {
            pos: token.pos,
            kind: 'identifier',
            name: token.name,
        };
    }

    balancedTokenSequence(end: Matcher): Token[] {
        let out: Token[] = [];
        let stack: OpeningBracket[] = [];
        while (true) {
            if (this.match(['(', '[', '{'])) {
                let token = this.advance<OpeningBracket>();
                stack.push(token.value);
                out.push(token);
            } else if (this.match([')', ']', '}'])) {
                let token = this.advance<ClosingBracket>();
                let prev = stack.pop();
                if (prev === undefined || token.value !== BRACKET_PAIRING[prev]) {
                    error(token, 'SyntaxError', `Unmatched '${token.value}'`);
                }
                out.push(token);
            } else if (stack.length === 0 && this.match(end)) {
                this.advance();
                break;
            } else {
                out.push(this.advance());
            }
        }
        return out;
    }

    argumentList(end: NonEOFMatcher): Argument[] {
        let out: Argument[] = [];
        while (true) {
            if (this.match(end)) {
                this.advance();
                break;
            }
            if (this.match('identifier', '=')) {
                let name = this.identifier();
                let token = this.advance();
                let value = this.expression();
                out.push({
                    pos: token.pos,
                    kind: 'keyword-argument',
                    name,
                    value,
                });
            } else {
                out.push(this.expression());
            }
            if (this.match(',')) {
                this.advance();
                continue;
            } else {
                this.eat(end);
                break;
            }
        }
        return out;
    }

    operator(token: KeywordToken | SymbolToken): ir.Reference;
    operator(pos: WithPos, op: string): ir.Reference;
    operator(value: KeywordToken | SymbolToken | WithPos, op?: string): ir.Reference {
        let pos = resolvePos(value);
        if (op === undefined) {
            op = (value as KeywordToken | SymbolToken).value;
        }
        if (op.match(/^[a-zA-Z0-9]/)) {
            op = ` ${op}`;
        }
        return this.identifierExpression(pos, `operator${op}`);
    }

    validateArguments(pos: Position, params: Parameter[], args: Argument[]): {args: (Expression | undefined)[], casts: (ir.Call | undefined)[]} {
        // sparse array is used internally, it returns a non-sparse array though
        let out: Expression[] = [];
        let posArgCount = 0;
        if (args.length > params.length) {
            error(pos, 'TypeError', `Too many arguments provided`);
        }
        for (let arg of args) {
            if (arg.kind === 'keyword-argument') {
                if (arg.name.name in out) {
                    error(arg, 'SyntaxError', `Parameter ${arg.name.name} was provided twice`);
                }
                let found = false;
                for (let i = 0; i < params.length; i++) {
                    let param = params[i];
                    if (param.name === arg.name.name) {
                        out[i] = arg.value;
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    error(arg, 'TypeError', `Nonexistent parameter '${arg.name.name}'`);
                }
            } else {
                if (posArgCount >= params.length) {
                    error(arg, 'TypeError', `Too many arguments for function call`);
                }
                if (posArgCount in out) {
                    let param = params[posArgCount];
                    error(arg, 'SyntaxError', `Parameter ${param.name !== undefined ? `'${param.name}'` : posArgCount} was provided twice`);
                }
                out[posArgCount] = arg;
                posArgCount++;
            }
        }
        let realOut: (Expression | undefined)[] = [];
        let casts: (ir.Call | undefined)[] = [];
        for (let i = 0; i < out.length; i++) {
            let value = out[i];
            if (value !== undefined) {
                realOut.push(undefined);
                casts.push(undefined);
            } else {
                if (!t.eq(value, params[i].type)) {
                    value = this.forcedImplicitCast(pos, value, params[i].type);
                    casts.push(value);
                } else {
                    casts.push(undefined);
                }
                realOut.push(value);
            }
        }
        return {args: realOut, casts};
    }

    inferDeclarationType(pos: WithPos, decl: Type, real: Type): Type {
        switch (decl.type) {
            case 'auto':
                let out = real;
                if (t.isObject(out)) {
                    if (decl.mut) {
                        out.mut = true;
                    }
                    if (decl.volatile) {
                        out.volatile = true;
                    }
                }
                return out;
            case 'never':
            case 'void':
            case 'bool':
            case 'int':
            case 'uint':
            case 'float16':
            case 'float32':
            case 'float64':
                return decl;
            case 'pointer':
                if (real.type !== 'pointer') {
                    return decl;
                } else {
                    return t.pointer(this.inferDeclarationType(pos, decl.to, real.to) as t.HasAddress);
                }
            case 'reference':
                if (real.type !== 'reference') {
                    return decl;
                } else {
                    return t.reference(this.inferDeclarationType(pos, decl.to, real.to) as t.Object);
                }
            case 'array':
                if (real.type !== 'array') {
                    return decl;
                } else {
                    return t.array(this.inferDeclarationType(pos, decl.items, real.items) as t.Object, decl.len);
                }
            case 'function':
                if (real.type !== 'function') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        error(pos, 'TypeError', `Declaration types of variables with function types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'struct':
                if (real.type !== 'struct') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        error(pos, 'TypeError', `Declaration types of variables with structure types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'union':
                if (real.type !== 'union') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        error(pos, 'TypeError', `Declaration types of variables with union types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'slice':
                if (real.type !== 'slice') {
                    return decl;
                } else {
                    return t.slice(this.inferDeclarationType(pos, decl.items, real.items) as t.Object);
                }
            case 'sum':
                if (real.type !== 'sum') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        error(pos, 'TypeError', `Declaration types of variables with sum types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'template':
                if (real.type !== 'template') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        error(pos, 'TypeError', `Declaration types of variables with template types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'template-function':
                if (real.type !== 'template-function') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        error(pos, 'TypeError', `Declaration types of variables with template function types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'overload':
                if (real.type !== 'overload') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        error(pos, 'TypeError', `Declaration types of variables with overload types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            default:
                assertNever(decl);
        }
    }

    inferAndFixDeclarationType(pos: WithPos, type: Type, valueExpr: Expression): Expression {
        type = this.inferDeclarationType(pos, type, valueExpr.type);
        return this.implicitCast(pos, valueExpr, type);
    }

    instantiateVariableTemplate(pos: Position, decl: ir.TemplateVariableDeclaration, templateArgs: Argument[]): ir.VariableDeclaration {
        let data = this.validateArguments(pos, decl.templateParams, templateArgs).args.map(arg => arg === undefined ? undefined : runExpression(this.scope, arg));
        let key = `${data.map(arg => arg === undefined ? '' : arg.value.toString()).join(', ')}`;
        let possibleOut = decl.instantiations.get(key);
        if (possibleOut !== undefined) {
            return possibleOut;
        }
        let valueExpr: Expression | undefined = undefined;
        if (decl.varValue !== undefined) {
            valueExpr = (new Parser(decl.scope, decl.varValue)).declarationExpression();
        }
        let typeExpr = (new Parser(decl.scope, decl.varType)).prefixExpression();
        let type = metatypes.readType(runExpression(this.scope, this.implicitCast(decl.name, typeExpr, metatypes.type)) as Value<typeof metatypes.type>);
        if (valueExpr !== undefined) {
            valueExpr = this.inferAndFixDeclarationType(pos, type, valueExpr);
            type = valueExpr.type;
        }
        if (!t.isObject(type)) {
            error(typeExpr, 'TypeError', `Variable type must be an object, not '${t.getKey(type)}'`);
        }
        let out: ir.VariableDeclaration = {
            pos: decl.pos,
            kind: 'variable-declaration',
            type,
            scope: decl.scope,
            name: decl.name,
            attributes: decl.attributes,
            members: {},
            value: valueExpr,
        };
        decl.instantiations.set(key, out);
        return out;
    }

    instantiateFunctionTemplate(pos: Position, func: ir.TemplateFunctionDeclaration, templateArgList: Argument[], argList: Argument[] | undefined): ir.FunctionDeclaration {
        throw new Error(`Cannot instantiate function templates yet`);
    }

    // if `func` is an `ir.Reference`, it should have 1 declaration in it
    _callSingle(pos: Position, funcExpr: Expression, argList: Argument[]): ir.Call {
        let func = funcExpr.type;
        if (func.type === 'template-function') {
            func = this.instantiateFunctionTemplate(pos, func.decl, [], argList).type;
        }
        if (func.type !== 'function') {
            error(pos, 'TypeError', `Cannot call value of non-function type '${t.toString(func)}'`);
        }
        let data = this.validateArguments(pos, func.params, argList);
        return {
            pos,
            kind: 'call',
            type: func.returnType,
            func: funcExpr,
            args: data.args,
            casts: data.casts,
        };

    }

    call(pos_: WithPos, func: Expression, args: Argument[]): ir.Call {
        let pos = resolvePos(pos_);
        if (func.kind !== 'reference') {
            return this._callSingle(pos, func, args);
        }
        let possible: ir.Call[] = [];
        for (let decl of func.decls) {
            let refExpr: ir.Reference = {
                pos,
                kind: 'reference',
                type: decl.type,
                decls: [decl],
            };
            try {
                possible.push(this._callSingle(pos, refExpr, args));
            } catch (error) {
                if (!(error instanceof CQQError)) {
                    throw error;
                }
                continue;
            }
        }
        if (possible.length === 0) {
            error(pos, 'TypeError', `No valid overload found`);
        } else if (possible.length === 1) {
            return possible[0];
        } else {
            possible = possible.sort(callDataSorter);
            let best = possible[possible.length - 1];
            let secondBest = possible[possible.length - 2];
            if (callDataSorter(best, secondBest) === 0) {
                error(pos, 'TypeError', `Ambiguous overload`);
            } else {
                return best;
            }
        }
    }

    forcedImplicitCast(pos: Position, expr: Expression, to: Type): ir.Call {
        let possible: ir.Call[] = [];
        for (let func of this.scope.get('operator implicit_cast') as ir.AnyFunctionDeclaration[]) {
            try {
                let data = this.call(pos, func, [expr]);
                if (t.eq(data.type, to)) {
                    possible.push(data);
                }
            } catch (error) {
                if (!(error instanceof CQQError)) {
                    throw error;
                }
                continue;
            }
        }
        if (possible.length === 0) {
            error(pos, 'TypeError', `Cannot implicitly cast value of type '${t.toString(expr.type)}' to type '${t.toString(to)} (no cast possible)`);
        } else if (possible.length === 1) {
            return possible[0];
        } else {
            possible = possible.sort(callDataSorter);
            let best = possible[possible.length - 1];
            let secondBest = possible[possible.length - 2];
            if (callDataSorter(best, secondBest) === 0) {
                error(pos, 'TypeError', `Cannot implicitly cast value of type '${t.toString(expr.type)}' to type '${t.toString(to)} (ambiguous overload)`);
            } else {
                return best;
            }
        }
    }

    implicitCast(pos: WithPos, expr: Expression, to: Type): Expression {
        if (t.eq(expr.type, to)) {
            return expr;
        } else {
            return this.forcedImplicitCast(resolvePos(pos), expr, to);
        }
    }

    identifierExpression(pos: Position, name: string): ir.Reference {
        let data = this.scope.get(name);
        if (data === undefined) {
            error(pos, 'NameError', `Variable '${name}' is not defined`);
        }
        let types: t.OverloadType[] = data.map(x => x.type);
        let type: t.Type;
        if (types.length === 1) {
            type = types[0];

        } else {
            type = t.overload(types);
        }
        return {
            pos,
            kind: 'reference',
            type,
            decls: data,
        };
    }

    operatorIdentifierExpression(): ir.Reference {
        let token = this.eat('operator');
        let out: string;
        if (this.match('[', ']')) {
            this.advance();
            this.advance();
            out = `operator[]`;
        } else if (this.match('(', ')')) {
            this.advance();
            this.advance();
            out = `operator()`; 
        } else if (this.match('<', '>')) {
            this.advance();
            this.advance();
            out = `operator<>`; 
        } else if (this.match(['+', '-', '~', '*', '&', '!'], '.')) {
            out = `operator${this.advance<'symbol'>().value}.`;
        } else if (this.match(['mut', 'volatile', 'typeof'], '.')) {
            out = `opereator ${this.advance<'keyword'>().value}.`;
        } else if (this.match('.', ['mut', 'volatile'])) {
            out = `opereator.${this.advance<'keyword'>().value}`;
        } else if (this.match('.', ['mut', 'volatile', '*', '&', '?'])) {
            this.advance();
            out = `operator.${this.advance<'symbol'>().value}`;
        } else if (this.match('<', '<') || this.match('>', '>')) {
            out = `operator${this.advance<'symbol'>().value}${this.advance<'symbol'>().value}`;
        } else if (this.match(['+', '-', '*', '/', '%', '&', '|', '^', '<', '<=', '>', '>=', '..<', '..=', '&&', '||', '^^', '==', '!=', '~=', '~!=', '??', '=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='])) {
            out = `operator${this.advance<'symbol'>().value}`;
        } else if (this.match('identifier implicit_cast')) {
            out = `operator implicit_cast`;
        } else {
            error(this.getCurrentPosition(), 'SyntaxError', `Invalid operator identifier`);
        }
        return this.identifierExpression(token.pos, out);
    }

    numberLiteralExpression(): ir.Value {
        let token = this.eat('number-literal');
        return {
            pos: token.pos,
            kind: 'value',
            type: token.number.type,
            value: token.number,
        };
    }

    stringLiteralExpression(): ir.Value {
        let token = this.eat('string-literal');
        return {
            pos: token.pos,
            kind: 'value',
            type: token.string.type,
            value: token.string,
        };
    }

    blockExpression(): ir.Block {
        let oldScope = this.scope;
        this.scope = new Scope(this.scope);
        let pos = this.getCurrentPosition();
        let body = this.block();
        let type: Type;
        if (body.length === 0) {
            type = t.void_;
        } else {
            type = body[body.length - 1].type;
        }
        let out: ir.Block = {
            pos,
            kind: 'block',
            type,
            scope: this.scope,
            body,
        };
        this.scope = oldScope;
        return out;
    }

    ifExpression(): ir.If {
        let token = this.eat('if');
        let condition = this.expression();
        let ifTrue = this.blockExpression();
        let ifFalse: ir.Block | ir.If | undefined = undefined;
        let type = ifTrue.type;
        if (this.match('else')) {
            this.advance();
            if (this.match('if')) {
                ifFalse = this.ifExpression();
            } else {
                ifFalse = this.blockExpression();
            }
            type = t.add([type, ifFalse.type]);
        }
        return {
            pos: token.pos,
            kind: 'if',
            type,
            condition,
            ifTrue,
            ifFalse,
        };
    }

    loopExpression(): ir.Loop {
        let oldBreaks = this.breaks;
        this.breaks = [];
        let token = this.eat('loop');
        let body = this.blockExpression();
        let type = t.add(this.breaks.map(x => x.value === undefined ? t.void_ : x.value.type));
        let out: ir.Loop = {
            pos: token.pos,
            kind: 'loop',
            type,
            body,
        };
        this.breaks = oldBreaks;
        return out;
    }

    whileExpression(): ir.While {
        let token = this.eat('while');
        let condition = this.expression();
        let oldBreaks = this.breaks;
        this.breaks = [];
        let body = this.blockExpression();
        let out: ir.While = {
            pos: token.pos,
            kind: 'while',
            type: t.never,
            condition,
            body,
        };
        this.breaks = oldBreaks;
        return out;
    }

    forInExpression(): ir.ForIn {
        throw new Error('For loops are not supported yet');
    }

    matchExpression(): never {
        throw new Error('Match is not supported yet');
    }

    primaryExpression(): Expression {
        if (this.match('identifier')) {
            let token = this.advance<'identifier'>();
            return this.identifierExpression(token.pos, token.name);
        } else if (this.match('operator')) {
            return this.operatorIdentifierExpression();
        } else if (this.match('number-literal')) {
            return this.numberLiteralExpression();
        } else if (this.match('string-literal')) {
            return this.stringLiteralExpression();
        } else if (this.match('(')) {
            this.advance();
            let out = this.expression();
            this.eat(')');
            return out;
        } else if (this.match('if')) {
            return this.ifExpression();
        } else if (this.match('loop')) {
            return this.loopExpression();
        } else if (this.match('while')) {
            return this.whileExpression();
        } else if (this.match('for')) {
            return this.forInExpression();
        } else if (this.match('match')) {
            return this.matchExpression();
        } else {
            error(this.getCurrentPosition(), 'SyntaxError', `Invalid primary expression`);
        }
    }

    indexExpression(value: Expression): Expression {
        this.eat('[');
        let op = this.advance();
        let args: Expression[] = [value];
        while (true) {
            if (this.match(']')) {
                break;
            }
            args.push(this.expression());
            if (this.match(',')) {
                this.advance();
                continue;
            } else {
                break;
            }
        }
        this.eat(']');
        return this.call(op, this.operator(op, '[]'), [value, ...args]);
    }

    parseCallExpression(func: Expression): Expression {
        this.eat('(');
        let op = this.advance();
        let args = this.argumentList(')');
        return this.call(op, func, args);
    }

    _getMember(type: Type, member: string): Type | 'never' | undefined {
        switch (type.type) {
            case 'never':
            case 'void':
            case 'bool':
            case 'int':
            case 'uint':
            case 'float16':
            case 'float32':
            case 'float64':
            case 'auto':
            case 'pointer':
                return 'never';
            case 'reference':
                return this._getMember(type.to, member);
            case 'function':
            case 'array':
            case 'sum':
                return 'never';
            case 'struct':
                for (let value of type.inheritsFrom) {
                    let out = this._getMember(value.type, member);
                    if (typeof out === 'object') {
                        return out;
                    }
                }
                for (let value of type.members) {
                    if (value.name === member) {
                        return value.type;
                    }
                }
                return undefined;
            case 'union':
                for (let value of type.members) {
                    if (value.name === member) {
                        return value.type;
                    }
                }
                return undefined;
            case 'slice':
                switch (member) {
                    case 'ptr':
                        return t.pointer(type.items);
                    case 'len':
                        return t.size;
                    default:
                        return undefined;
                }
            case 'template':
            case 'template-function':
            case 'overload':
                return 'never';
            default:
                assertNever(type);
        }
    }

    memberExpression(value: Expression): Expression {
        let op = this.advance<ir.MemberOperator>();
        let member = this.identifier();
        let type = this._getMember(value.type, member.name);
        if (type === undefined) {
            error(op, 'TypeError', `Value of type '${t.toString(value.type)}' does not have member '${member.name}'`);
        } else if (type === 'never') {
            error(op, 'TypeError', `Value of type '${t.toString(value.type)}' does not have members`);
        }
        return {
            pos: op.pos,
            kind: 'member',
            op: op.value,
            type,
            value,
            member,
        }
    }

    templateInstantiationExpression(value: Expression): Expression {
        let op = this.eat('<');
        let args = this.argumentList('>');
        if (value.kind === 'reference') {
            let decls = value.decls;
            if (decls.length === 1) {
                let decl = decls[0];
                if (decl.kind === 'template-variable-declaration') {
                    return this.instantiateVariableTemplate(op.pos, decl, args);
                } else if (decl.kind === 'template-function-declaration') {
                    return this.instantiateFunctionTemplate(op.pos, decl, args, []);
                } else {
                    return this.call(op, this.operator(op, '<>'), [value, ...args]);
                }
            } else {
                error(op, 'TypeError', `Cannot explicitly instantiate overloaded templates yet`);
            }
        }
        return this.call(op, this.operator(op, '<>'), [value, ...args]);
    }

    indexCallMemberTemplateExpression(): Expression {
        let out = this.primaryExpression();
        while (true) {
            if (this.match('[')) {
                out = this.indexExpression(out);
            } else if (this.match('(')) {
                out = this.parseCallExpression(out);
            } else if (this.match(['.', '::'])) {
                out = this.memberExpression(out);
            } else if (this.match('<')) {
                try {
                    out = this.templateInstantiationExpression(out);
                } catch (error) {
                    if (!(error instanceof CQQError)) {
                        throw error;
                    }
                    break;
                }
            } else {
                break;
            }
        }
        return out;
    }

    mutVolatilePrefixExpression(): Expression {
        if (this.match(['mut', 'volatile'])) {
            let op = this.advance<PrefixOperator>();
            let arg = this.mutVolatilePrefixExpression();
            return this.call(op, this.operator(op, op.value + '.'), [arg]);
        } else {
            return this.indexCallMemberTemplateExpression();
        }
    }

    postfixExpression(): Expression {
        let out = this.mutVolatilePrefixExpression();
        while (true) {
            if (!this.match(['*', '&', '?'])) {
                break;
            }
            // normal postfix operator
            let op = this.advance<PostfixOperator>();
            out = this.call(op, this.operator(op, '.' + op.value), [out]);
        }
        return out;
    }

    prefixExpression(): Expression {
        if (this.match(['+', '-', '~', '*', '&', '!', 'mut', 'volatile', 'decltype', 'typeof'])) {
            let op = this.advance<PrefixOperator>();
            let arg = this.prefixExpression();
            if (op.value === 'decltype') {
                return {
                    pos: op.pos,
                    kind: 'value',
                    type: metatypes.type,
                    value: metatypes.writeType(arg.type),
                };
            } else {
                return this.call(op, this.operator(op, op.value + '.'), [arg]);
            }
        } else if (this.match('declinfo')) {
            let op = this.advance<'declinfo'>();
            this.eat('(');
            let variable = this.eat('identifier');
            this.eat(')');
            error(op, 'SyntaxError', 'declinfo is not supported yet');
        } else {
            return this.postfixExpression();
        }
    }

    mulDivModBinaryExpression(): Expression {
        let left = this.prefixExpression();
        while (this.match(['*', '/', '%'])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.prefixExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    addSubBinaryExpression(): Expression {
        let left = this.mulDivModBinaryExpression();
        while (this.match(['+', '-'])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.mulDivModBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    shiftBinaryExpression(): Expression {
        let left = this.addSubBinaryExpression();
        while (true) {
            let op: BinaryOperator;
            if (this.match('<', '<')) {
                op = '<<';
            } else if (this.match('>', '>')) {
                op = '>>';
            } else {
                break;
            }
            let opToken = this.advance();;
            let right = this.addSubBinaryExpression();
            left = this.call(opToken, this.operator(opToken, op), [left, right]);
        }
        return left;
    }

    relationalBinaryExpression(): Expression {
        let left = this.shiftBinaryExpression();
        while (this.match(['<', '<=', '>', '>='])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.shiftBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    equalityBinaryExpression(): Expression {
        let left = this.relationalBinaryExpression();
        while (this.match(['==', '!=', '~=', '~!='])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.relationalBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseANDBinaryExpression(): Expression {
        let left = this.equalityBinaryExpression();
        while (this.match('&')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.equalityBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseXORBinaryExpression(): Expression {
        let left = this.bitwiseANDBinaryExpression();
        while (this.match('^')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.bitwiseANDBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseORBinaryExpression(): Expression {
        let left = this.bitwiseXORBinaryExpression();
        while (this.match('|')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.bitwiseXORBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalANDBinaryExpression(): Expression {
        let left = this.bitwiseORBinaryExpression();
        while (this.match('&&')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.bitwiseORBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalXORBinaryExpression(): Expression {
        let left = this.logicalANDBinaryExpression();
        while (this.match('^^')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.logicalANDBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalORBinaryExpression(): Expression {
        let left = this.logicalXORBinaryExpression();
        while (this.match('||')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.logicalXORBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    rangeExpression(): Expression {
        let left = this.logicalORBinaryExpression();
        while (this.match(['..<', '..='])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.logicalORBinaryExpression();
            left = this.call(op, this.operator(op), [left, right]);
        }
        return left;
    }

    assignmentExpression(): Expression {
        let left = this.rangeExpression();
        if (!this.match(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='])) {
            return left;
        }
        let op = this.advance<MatcherBinaryOperator>();
        let right = this.assignmentExpression();
        return this.call(op, this.operator(op), [left, right]);
    }

    attributeList(): ir.AttributeData {
        let out = ir.DEFAULT_ATTRIBUTES;
        while (true) {
            if (this.match('const')) {
                out.const = true;
            } else if (this.match('[')) {
                this.advance();
                let nameToken = this.eat(['identifier', 'keyword']) as IdentifierToken | KeywordToken;
                let name = nameToken.type === 'identifier' ? nameToken.name : nameToken.value;
                if (name === 'const') {
                    out.const = true;
                } else {
                    error(nameToken, 'SyntaxError', `Invalid attribute: '${name}'`);
                }
            } else {
                break;
            }
        }
        return out;
    }

    parameterList(end: NonEOFMatcher): Parameter[] {
        let out: Parameter[] = [];
        while (true) {
            if (this.match(end)) {
                this.advance();
                break;
            }
            let pos = this.getCurrentPosition();
            let attributes = this.attributeList();
            let typeExpr = this.prefixExpression();
            let type = metatypes.readType(runExpression(this.scope, this.implicitCast(typeExpr, typeExpr, metatypes.type)) as Value<typeof metatypes.type>);
            if (!t.isObject(type)) {
                error(typeExpr, `TypeError`, `Parameter type must be an object`);
            }
            let name: string | undefined = undefined;
            if (this.match('identifier')) {
                name = this.advance<'identifier'>().name;
            }
            let defaultValue: Expression | undefined = undefined;
            if (this.match('=')) {
                this.advance();
                defaultValue = this.assignmentExpression();
            }
            out.push({
                pos,
                kind: 'parameter',
                attributes,
                members: {},
                type,
                name,
                defaultValue,
            });
            if (this.match(',')) {
                this.advance();
                continue;
            } else {
                this.eat(end);
                break;
            }
        }
        return out;
    }

    templateDeclaration(): ir.TemplateDeclaration {
        throw new Error(`Template declarations are not supported yet`);
    }

    variableDeclaration(attributes: ir.AttributeData, name: ir.DeclarationIdentifier, typeExpr: Expression, type: Type): ir.VariableDeclaration {
        let value: Expression | undefined = undefined;
        if (this.match('=')) {
            let equalsSign = this.advance();
            value = this.declarationExpression();
            let data = this.inferAndFixDeclarationType(equalsSign, type, value);
            type = data.type;
            value = data;
        }
        if (!t.isObject(type)) {
            error(typeExpr, 'TypeError', `Variable declaration type be an object`);
        }
        return {
            pos: name.pos,
            kind: 'variable-declaration',
            type,
            scope: this.scope,
            name,
            attributes,
            members: {},
            value,
        };
    }

    functionDeclaration(attributes: ir.AttributeData, name: ir.DeclarationIdentifier, returnType: Type): ir.FunctionDeclaration {
        let openParen = this.advance();
        let prevScope = this.scope;
        this.scope = new Scope(this.scope);
        let params = this.parameterList(')');
        let oldReturns = this.returns;
        this.returns = [];
        let body = this.block();
        let literalReturnType = t.add(this.returns.map(x => x.value === undefined ? t.void_ : x.value.type));
        returnType = this.inferDeclarationType(openParen, returnType, literalReturnType);
        if (!(t.isObject(returnType) || returnType.type === 'never')) {
            error(openParen, 'TypeError', `Type '${t.toString(returnType)}' cannot be returned from a function`);
        }
        let funcType = t.function_(returnType, params);
        let out: ir.FunctionDeclaration = {
            pos: openParen.pos,
            kind: 'function-declaration',
            type: funcType,
            scope: this.scope,
            name,
            attributes,
            members: {},
            returnType,
            params,
            body,
        };
        this.scope = prevScope;
        this.returns = oldReturns;
        return out;
    }

    _declaration(): ir.AnyDeclaration {
        let export_ = false;
        if (this.match('export')) {
            this.advance();
            export_ = true;
        }
        let attributes = this.attributeList();
        let typeExpr = this.prefixExpression();
        let name = this.identifier();
        let type = metatypes.readType(runExpression(this.scope, this.implicitCast(name, typeExpr, metatypes.type)) as Value<typeof metatypes.type>);
        let out: ir.AnyDeclaration;
        if (this.match('(')) {
            out = this.functionDeclaration(attributes, name, type);
        } else {
            out = this.variableDeclaration(attributes, name, typeExpr, type);
        }
        if (export_) {
            this.exports.push(out);
        }
        return out;
    }

    declarationExpression(): Expression {
        try {
            return this._declaration();
        } catch (error) {
            if (!(error instanceof CQQError)) {
                throw error;
            }
            try {
                return this.assignmentExpression();
            } catch (error2) {
                if (!(error2 instanceof CQQError)) {
                    throw error;
                }
                // most logical choices
                if (error.type === 'SyntaxError') {
                    if (error2.type === 'SyntaxError') {
                        throw error;
                    } else {
                        throw error2;
                    }
                } else {
                    if (error2.type === 'SyntaxError') {
                        throw error;
                    } else {
                        throw error2;
                    }
                }
            }
        }
    }

    returnExpression(): ir.Return {
        let token = this.eat('return');
        let value: Expression | undefined = undefined;
        if (!this.match(';', '}')) {
            value = this.expression();
            if (!(t.isObject(value.type) || value.type.type === 'never')) {
                error(value, 'TypeError', `Invalid function return type: '${t.toString(value.type)}'`);
            }
        }
        let out: ir.Return = {
            pos: token.pos,
            kind: 'return',
            type: t.never,
            value,
        };
        if (this.returns === undefined) {
            error(token, 'SyntaxError', `Return statement outside of function`);
        }
        return out;
    }
    
    breakExpression(): ir.Break {
        let token = this.eat('return');
        let value: Expression | undefined = undefined;
        if (!this.match(';', '}')) {
            value = this.expression();
        }
        let out: ir.Break = {
            pos: token.pos,
            kind: 'break',
            type: t.never,
            value,
        };
        if (this.breaks === undefined) {
            error(token, 'SyntaxError', `Cannot use break outside of a loop`);
        }
        this.breaks.push(out);
        return out;
    }

    expression(): Expression {
        if (this.match('return')) {
            return this.returnExpression();
        } else if (this.match('break')) {
            return this.breakExpression();
        } else if (this.match('continue')) {
            let token = this.advance();
            if (this.breaks === undefined) {
                error(token, 'SyntaxError', `Cannot use continue outside of a loop`);
            }
            return {
                pos: token.pos,
                kind: 'continue',
                type: t.never,
            };
        } else {
            return this.declarationExpression();
        }
    }

    block(): Expression[] {
        this.eat('{');
        let out: Expression[] = [];
        while (true) {
            out.push(this.expression());
            if (this.match(';')) {
                while (this.match(';')) {
                    this.advance();
                }
                continue;
            } else if (this.match('}')) {
                break;
            } else {
                error(this.getCurrentPosition(), 'SyntaxError', `Expected semicolon or closing brace`);
            }
        }
        return out;
    }

    module(path: string, scope: Scope): ir.Module {
        let pos = this.getCurrentPosition();
        this.scope = scope;
        this.exports = [];
        let body: Expression[] = [];
        while (true) {
            body.push(this.expression());
            if (this.match(';')) {
                while (this.match(';')) {
                    this.advance();
                }
                continue;
            } else if (this.match(EOF)) {
                break;
            } else {
                error(this.getCurrentPosition(), 'SyntaxError', `Expected semicolon or EOF`);
            }
        }
        return {
            pos,
            kind: 'module',
            path,
            scope,
            body,
            exports: this.exports,
        };
    }

}


export let modules = new Map<string, ir.Module>();

function writeModuleToELF(path: string, module: ir.Module): void {
    let tempFilePath = getInternalPath('temp');
    fs.writeFileSync(tempFilePath, encode(module));
    execSync(`objcopy --add-section ".+cqq_module"=${tempFilePath} --set-section-flags ".+cqq_module"=exclude ${objectFilePath} ${objectFilePath}`);
}

function loadModuleFromELF(path: string): ir.Module {

}

export function getModule(path: string): ir.Module {
    path = resolve(path);
    let cached = modules.get(path);
    if (cached) {
        return cached;
    }
    let code = fs.readFileSync(path).toString();
    let tokens = tokenize(path, code);
    let scope = new Scope(globalScope);
    let parser = new Parser(scope, tokens);
    let out = parser.module(path, scope);
    modules.set(path, out);
    return out;
}
