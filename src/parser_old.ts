
import './globals.d.ts';

import {assertNever, Position, WithPos, resolvePos, ErrorType, CQQError, EOF, PrefixOperator, PostfixOperator, BinaryOperator, SYMBOLS, CQQSymbol, KEYWORDS, BasicKeyword} from './base.js';
import {ByteArray, EMPTY_BYTE_ARRAY} from './memory.js';
import {t, Type, Value, SymbolToken, IdentifierToken, KeywordToken, Token, STRING_TOKEN_NAMES, tokenToString, ir} from './types.js';
import {runConstantExpression} from './runner.js';

type Identifier = ir.Identifier;
type Parameter = ir.Parameter;
type Argument = ir.Argument;
type Expression = ir.Expression;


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


export class BaseParser {

    tokens: Token[];
    pos: number;

    constructor(tokens: Token[]) {
        this.tokens = tokens;
        this.pos = 0;
    }

    canHaveHeaderTokens: boolean = false;

    getCurrentPosition(): Position {
        if (this.tokens[this.pos] === undefined) {
            return this.tokens[this.tokens.length - 1].pos;
        } else {
            return this.tokens[this.pos].pos;
        }
    }

    error(pos: WithPos | undefined, type: ErrorType, message: string): never {
        if (pos === undefined) {
            pos = this.getCurrentPosition();
        } else if ('pos' in pos) {
            pos = pos.pos;
        }
        throw new CQQError(pos, type, message);
    }

    isAtEnd(): boolean {
        return this.pos >= this.tokens.length;
    }

    peek<T extends Exclude<Matcher, EOF> = Exclude<Matcher, EOF>>(): MatcherReturnType<T> {
        let out = this.tokens[this.pos];
        if (out === undefined) {
            this.error(undefined, 'SyntaxError', `Unexpected end of input`);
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
            this.error(undefined, 'SyntaxError', `Unexpected end of input`);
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
                return token.type === 'symbol' && token.symbol === matcher;
            } else if (KEYWORDS.has(matcher as BasicKeyword)) {
                return token.type === 'keyword' && token.keyword === matcher;
            } else if (matcher === 'intn' || matcher === 'uintn') {
                return token.type === 'keyword' && Boolean(token.keyword.match(new RegExp(`^${matcher.slice(1, -1)}\\d+$`)));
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
                    this.error(undefined, 'SyntaxError', `Expected ${matcherToString(data[i])}, got ${tokenToString(token)}`);
                } else {
                    this.error(token, 'SyntaxError', `Expected ${matcherToString(data[i])}, got ${tokenToString(token)}`);
                }
            }
        }
    }

    eat<T extends NonEOFMatcher>(matcher: T): MatcherReturnType<T> {
        let token = this.advance<T>();
        if (!this._match(token, matcher)) {
            this.error(token, 'SyntaxError', `Expected ${matcherToString(matcher)}, got ${tokenToString(token)}`);
        }
        return token;
    }

}


type OpeningBracket = '(' | '[' | '{';
type ClosingBracket = ')' | ']' | '}';

const BRACKET_PAIRING: {[K in OpeningBracket]: ClosingBracket} = {
    '(': ')',
    '[': ']',
    '{': '}',
};

export class Parser extends BaseParser {

    scope: ir.Scope;

    returnStatements: ir.Return[] | undefined = undefined;
    breakStatements: ir.Break[] | undefined = undefined

    constructor(tokens: Token[], scope: ir.Scope) {
        super(tokens);
        this.scope = scope;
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
                stack.push(token.symbol);
                out.push(token);
            } else if (this.match([')', ']', '}'])) {
                let token = this.advance<ClosingBracket>();
                let prev = stack.pop();
                if (prev === undefined || token.symbol !== BRACKET_PAIRING[prev]) {
                    this.error(token, 'SyntaxError', `Unmatched '${token.symbol}'`);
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

    operator(token: KeywordToken | SymbolToken): Identifier;
    operator(pos: WithPos, op: string): Identifier;
    operator(value: KeywordToken | SymbolToken | WithPos, op?: string): Identifier {
        if (op === undefined) {
            let token = value as KeywordToken | SymbolToken;
            op = token.type === 'symbol' ? token.symbol : token.keyword;
        }
        if (op.match(/^[a-zA-Z0-9]+$/)) {
            op = ` ${op}`;
        }
        return {
            pos: resolvePos(value),
            kind: 'identifier',
            name: `operator${op}`,
        };
    }

    validateArguments(pos: WithPos, params: Parameter[], args: Argument[]): (Expression | undefined)[] {
        // sparse array is used internally, it returns a non-sparse array though
        let out: Expression[] = [];
        let posArgCount = 0;
        if (args.length > params.length) {
            this.error(pos, 'TypeError', `Too many arguments provided`);
        }
        for (let arg of args) {
            if (arg.kind === 'keyword-argument') {
                if (arg.name.name in out) {
                    this.error(arg, 'SyntaxError', `Parameter ${arg.name.name} was provided twice`);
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
                    this.error(arg, 'TypeError', `Nonexistent parameter '${arg.name.name}'`);
                }
            } else {
                if (posArgCount >= params.length) {
                    this.error(arg, 'TypeError', `Too many arguments for function call`);
                }
                if (posArgCount in out) {
                    let param = params[posArgCount];
                    this.error(arg, 'SyntaxError', `Parameter ${param.name !== undefined ? `'${param.name}'` : posArgCount} was provided twice`);
                }
                out[posArgCount] = arg;
                posArgCount++;
            }
        }
        let realOut: (Expression | undefined)[] = [];
        for (let i = 0; i < out.length; i++) {
            realOut.push(out[i]);
        }
        return realOut;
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
                        this.error(pos, 'TypeError', `Declaration types of variables with function types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'struct':
                if (real.type !== 'struct') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        this.error(pos, 'TypeError', `Declaration types of variables with structure types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'union':
                if (real.type !== 'union') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        this.error(pos, 'TypeError', `Declaration types of variables with union types must be specified exactly (may be subject to change in the future)`);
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
                        this.error(pos, 'TypeError', `Declaration types of variables with sum types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'template':
                if (real.type !== 'template') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        this.error(pos, 'TypeError', `Declaration types of variables with template types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            case 'template-function':
                if (real.type !== 'template-function') {
                    return decl;
                } else {
                    if (!t.eq(decl, real)) {
                        this.error(pos, 'TypeError', `Declaration types of variables with template function types must be specified exactly (may be subject to change in the future)`);
                    }
                    return decl;
                }
            default:
                assertNever(decl);
        }
    }

    inferAndFixDeclarationType(pos: WithPos, type: Type, valueExpr: Expression): {type: Type, value: Expression} {
        type = this.inferDeclarationType(pos, type, valueExpr.type);
        let value = this.implicitCast(resolvePos(pos), valueExpr, type);
        return {type, value};
    }

    // instantiateVariableTemplate(pos: Position, value: ir.TemplateVariableDeclaration, templateArgs: Argument[]): ir.VariableDeclaration {
    //     let data = this.validateArguments(pos, value.templateParams, templateArgs).map(arg => arg === undefined ? undefined : runConstantExpression(arg));
    //     let templateName = `${value.name}<${data.map(arg => arg === undefined ? '' : arg.value.toString()).join(', ')}>`;
    //     let possibleOut = value.scope.getDoneTemplateVariable(templateName);
    //     if (possibleOut !== undefined) {
    //         return possibleOut;
    //     }
    //     let valueExpr: Expression | undefined = undefined;
    //     if (value.varValue !== undefined) {
    //         valueExpr = (new Parser(value.varValue, value.scope)).declarationExpression();
    //     }
    //     let typeExpr = (new Parser(value.varType, value.scope)).prefixExpression();
    //     let type = meta.readType(runConstantExpression(this.implicitCast(value.name.pos, typeExpr, meta.type)) as Value<typeof meta.type>);
    //     let fixed = this.inferAndFixDeclarationType(pos, type, value);
    //     if (!t.isObject(fixed.type)) {
    //         this.error(typeExpr, 'TypeError', `Variable type must be an object, not '${t.getKey(type)}'`);
    //     }
    //     let out: ir.VariableDeclaration = {
    //         pos: value.pos,
    //         kind: 'variable-declaration',
    //         type: fixed.type,
    //         scope: value.scope,
    //         name: value.name,
    //         value: fixed.value,
    //         attributes: value.attributes,
    //     };
    //     value.scope.addDoneTemplateVariable(value.name.name, out);
    //     return out;
    // }

    // instantiateFunctionTemplate(pos: Position, func: ir.TemplateFunctionDeclaration, templateArgs: Argument[], args: Argument[] | undefined): ir.FunctionDeclaration {
    //     throw new Error(`Cannot instantiate function templates yet`);
    // }

    callExpression(pos: WithPos, funcValue: Expression, args: Argument[]): ir.Call {
        let func = funcValue.type;
        if (func.type !== 'function') {
            this.error(pos, 'TypeError', `Cannot call value of non-function type`);
        }
        if (func.params.length < args.length) {
            this.error(pos, 'TypeError', `Too many arguments for function call (expected no more than ${func.params.length}, got ${args.length})`);
        }
        let outArgs = this.validateArguments(pos, func.params, args);
        return {
            pos: resolvePos(pos),
            kind: 'call',
            type: func.returnType,
            func: funcValue,
            args: outArgs,
        };
    }

    call(pos: Position, func: ir.AnyFunctionDeclaration, args: Argument[], templateArgs: Argument[]): ir.Call {
        if (func.kind === 'template-function-declaration') {
            func = this.instantiateFunctionTemplate(pos, func, templateArgs, args);
        }
        let funcValue: Expression = {
            pos,
            kind: 'reference',
            type: t.reference(func.type),
            value: func,
        };
        return this.callExpression(pos, funcValue, args);
    }

    callName(pos: WithPos, func: Identifier, args: Argument[]): ir.Call {
        pos = resolvePos(pos);
        let overloads = this.scope.get(func.name);
        if (overloads === undefined) {
            this.error(func, 'NameError', `Function '${func.name}' is not defined`);
        }
        for (let value of overloads) {
            if (!(value.kind === 'function-declaration' || value.kind === 'template-function-declaration')) {
                this.error(func, 'TypeError', `Identifier '${func.name}' is not a function`);
            }
            try {
                return this.call(pos, value, args, []);
            } catch (error) {
                if (!(error instanceof CQQError)) {
                    throw error;
                }
                continue;
            }
        }
        this.error(pos, 'TypeError', `No overload found for function '${func.name}' with arguments ${args.map(arg => {
            if (arg.kind === 'keyword-argument') {
                return `${arg.name} = ${t.toString(arg.value.type)}`;
            } else {
                return t.toString(arg.type);
            }
        }).join(', ')}`);
    }

    implicitCast(pos: Position, expr: Expression, to: Type): Expression {
        for (let method of t.getMethods(to)) {
            if (method.name.name === 'this') {
                return this.call(pos, method, [expr], []);
            }
        }
        this.error(pos, 'TypeError', `Cannot implicitly cast value of type '${t.toString(expr.type)}' to type '${t.toString(to)}`);
    }

    variableIdentifierExpression(token: IdentifierToken, data: ir.AnyVariableDeclaration[]): Expression {
        let nonTemplate: Expression | undefined = undefined;
        for (let value of data) {
            if (value.kind !== 'template-variable-declaration') {
                nonTemplate = {
                    pos: token.pos,
                    kind: 'reference',
                    type: t.reference(value.type),
                    value: value,
                };
            }
        }
        if (!this.match('<')) {
            if (nonTemplate === undefined) {
                this.error(token, 'TypeError', `Variable '${token.name}' must be used as a template`);
            }
            return nonTemplate;
        }
        try {
            let startPos = this.pos;
            let lessThanSignToken = this.advance();
            let args = this.argumentList('>');
            for (let value of data) {
                if (value.kind !== 'template-variable-declaration') {
                    continue;
                }
                try {
                    let declaration = this.instantiateVariableTemplate(lessThanSignToken.pos, value, args);
                    return {
                        pos: token.pos,
                        kind: 'reference',
                        type: t.reference(declaration.type),
                        value: declaration,
                    };
                } catch (error) {
                    if (error instanceof CQQError) {
                        continue;
                    } else {
                        throw error;
                    }
                }
            }
            this.pos = startPos;
        } catch (error) {
            if (error instanceof CQQError) {
                if (nonTemplate !== undefined) {
                    return nonTemplate;
                } else {
                    throw error;
                }
            } else {
                throw error;
            }
        }
        if (nonTemplate === undefined) {
            this.error(token, 'TypeError', `No template found that is compatible with the given arguments`);
        } else {
            return nonTemplate;
        }
    }

    functionIdentifierExpression(funcToken: IdentifierToken, overloads: ir.AnyFunctionDeclaration[]): Expression {
        let templateArgs: Argument[] = [];
        if (this.match('<')) {
            this.advance();
            templateArgs = this.argumentList('>');
            this.eat('>');
        }
        if (!this.match('(')) {
            if (overloads.length === 1) {
                let func = overloads[0];
                if (func.kind === 'template-function-declaration') {
                    func = this.instantiateFunctionTemplate(funcToken.pos, func, templateArgs, undefined);
                }
                return {
                    pos: funcToken.pos,
                    kind: 'reference',
                    type: t.reference(func.type),
                    value: func,
                };
            } else {
                let andSign = this.eat('&');
                this.eat('(');
                let args = this.argumentList(')').map((arg): Argument => {
                    if (arg.kind === 'keyword-argument') {
                        return {
                            pos: arg.pos,
                            kind: 'keyword-argument',
                            name: arg.name,
                            value: {
                                pos: arg.value.pos,
                                kind: 'value',
                                type: meta.type,
                                value: meta.writeType(arg.value.type),
                            },
                        };
                    } else {
                        return {
                            pos: arg.pos,
                            kind: 'value',
                            type: meta.type,
                            value: meta.writeType(arg.type),
                        };
                    }
                });
                this.eat(')');
                for (let overload of overloads) {
                    try {
                        if (overload.kind === 'template-function-declaration') {
                            let value = this.instantiateFunctionTemplate(andSign.pos, overload, templateArgs, args);
                            return {
                                pos: andSign.pos,
                                kind: 'reference',
                                type: t.reference(value.type),
                                value,
                            };
                        } else {
                            this.validateArguments(andSign.pos, overload.params, args);
                            return {
                                pos: andSign.pos,
                                kind: 'reference',
                                type: t.reference(overload.type),
                                value: overload,
                            };
                        }
                    } catch (error) {
                        if (error instanceof CQQError) {
                            continue;
                        } else {
                            throw error;
                        }
                    }
                }
                this.error(andSign, 'TypeError', `No matching overload for function '${funcToken.name}'`);
            }
        } else {
            let openParen = this.advance();
            let args = this.argumentList(')');
            this.eat(')');
            for (let value of overloads) {
                try {
                    return this.call(openParen.pos, value, args, templateArgs);
                } catch (error) {
                    if (error instanceof CQQError) {
                        continue;
                    } else {
                        throw error;
                    }
                }
            }
            this.error(openParen, 'TypeError', `No overload found for function '${funcToken.name}' with arguments ${args.map(arg => {
                if (arg.kind === 'keyword-argument') {
                    return `${arg.name} = ${t.toString(arg.value.type)}`;
                } else {
                    return t.toString(arg.type);
                }
            }).join(', ')}`);
        }
    }

    identifierExpression(): Expression {
        let token = this.eat('identifier');
        let data = this.scope.get(token.name);
        if (data === undefined) {
            this.error(token, 'NameError', `Variable '${token.name}' is not defined`);
        }
        if (data[0].kind === 'function-declaration' || data[0].kind === 'template-function-declaration') {
            return this.functionIdentifierExpression(token, data as ir.AnyFunctionDeclaration[]);
        } else {
            return this.variableIdentifierExpression(token, data as ir.AnyVariableDeclaration[]);
        }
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
        this.scope = new ir.Scope(this.scope);
        let pos = this.getCurrentPosition();
        let data = this.block();
        let type: Type;
        if (data.length === 0) {
            type = t.void_;
        } else {
            type = data[data.length - 1].type;
        }
        let out: ir.Block = {
            pos,
            kind: 'block',
            type,
            scope: this.scope,
            data,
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
        let oldBreakStatements = this.breakStatements;
        this.breakStatements = [];
        let token = this.eat('loop');
        let data = this.blockExpression();
        let type = t.add(this.breakStatements.map(x => x.value === undefined ? t.void_ : x.value.type));
        let out: ir.Loop = {
            pos: token.pos,
            kind: 'loop',
            type,
            data,
        };
        this.breakStatements = oldBreakStatements;
        return out;
    }

    whileExpression(): ir.While {
        let token = this.eat('while');
        let condition = this.expression();
        let oldBreakStatements = this.breakStatements;
        this.breakStatements = [];
        let data = this.blockExpression();
        let out: ir.While = {
            pos: token.pos,
            kind: 'while',
            type: t.never,
            condition,
            data,
        };
        this.breakStatements = oldBreakStatements;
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
            return this.identifierExpression();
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
            this.error(undefined, 'SyntaxError', `Invalid primary expression`);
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
        return this.callName(op, this.operator(op, '[]'), [value, ...args]);
    }

    parseCallExpression(func: Expression): Expression {
        this.eat('(');
        let op = this.advance();
        let args = this.argumentList(')');
        this.eat(')');
        return this.callExpression(op, func, args);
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
            case 'reference':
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
            this.error(op, 'TypeError', `Value of type '${t.toString(value.type)}' does not have member '${member.name}'`);
        } else if (type === 'never') {
            this.error(op, 'TypeError', `Value of type '${t.toString(value.type)}' does not have members`);
        }
        return {
            pos: op.pos,
            kind: 'member',
            op: op.symbol,
            type,
            value,
            member,
        }
    }

    indexCallMemberExpression(): Expression {
        let out = this.primaryExpression();
        while (true) {
            if (this.match('[')) {
                out = this.indexExpression(out);
            } else if (this.match('(')) {
                out = this.parseCallExpression(out);
            } else if (this.match(['.', '::'])) {
                out = this.memberExpression(out);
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
            return this.callName(op, this.operator(op), [arg]);
        } else {
            return this.indexCallMemberExpression();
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
            out = this.callName(op, this.operator(op), [out]);
        }
        return out;
    }

    prefixExpression(): Expression {
        if (this.match(['+', '-', '~', '*', '&', '!', 'mut', 'volatile', 'decltype', 'typeof'])) {
            let op = this.advance<PrefixOperator>();
            let arg = this.prefixExpression();
            return this.callName(op, this.operator(op), [arg]);
        } else {
            return this.postfixExpression();
        }
    }

    mulDivModBinaryExpression(): Expression {
        let left = this.prefixExpression();
        while (this.match(['*', '/', '%'])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.prefixExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    addSubBinaryExpression(): Expression {
        let left = this.mulDivModBinaryExpression();
        while (this.match(['+', '-'])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.mulDivModBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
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
            left = this.callName(opToken, this.operator(opToken, op), [left, right]);
        }
        return left;
    }

    relationalBinaryExpression(): Expression {
        let left = this.shiftBinaryExpression();
        while (this.match(['<', '<=', '>', '>='])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.shiftBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    equalityBinaryExpression(): Expression {
        let left = this.relationalBinaryExpression();
        while (this.match(['==', '!=', '~=', '~!='])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.relationalBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseANDBinaryExpression(): Expression {
        let left = this.equalityBinaryExpression();
        while (this.match('&')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.equalityBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseXORBinaryExpression(): Expression {
        let left = this.bitwiseANDBinaryExpression();
        while (this.match('^')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.bitwiseANDBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseORBinaryExpression(): Expression {
        let left = this.bitwiseXORBinaryExpression();
        while (this.match('|')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.bitwiseXORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalANDBinaryExpression(): Expression {
        let left = this.bitwiseORBinaryExpression();
        while (this.match('&&')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.bitwiseORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalXORBinaryExpression(): Expression {
        let left = this.logicalANDBinaryExpression();
        while (this.match('^^')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.logicalANDBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalORBinaryExpression(): Expression {
        let left = this.logicalXORBinaryExpression();
        while (this.match('||')) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.logicalXORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    rangeExpression(): Expression {
        let left = this.logicalORBinaryExpression();
        while (this.match(['..<', '..='])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.logicalORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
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
        return this.callName(op, this.operator(op), [left, right]);
    }

    parameterList(end: NonEOFMatcher): Parameter[] {
        let out: Parameter[] = [];
        while (true) {
            if (this.match(end)) {
                this.advance();
                break;
            }
            let pos = this.getCurrentPosition();
            let typeExpr = this.prefixExpression();
            let type = meta.readType(runConstantExpression(this.implicitCast(typeExpr.pos, typeExpr, meta.type)) as Value<typeof meta.type>);
            if (!t.isObject(type)) {
                this.error(typeExpr, `TypeError`, `Parameter type must be an object`);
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

    attributeList(): ir.AttributeData {
        let out = ir.DEFAULT_ATTRIBUTES;
        while (true) {
            if (this.match('const')) {
                out.const = true;
            } else if (this.match('[')) {
                let openingBracketToken = this.advance();
                let nameToken = this.eat(['identifier', 'keyword']);
                let name = nameToken.type === 'identifier' ? nameToken.name : nameToken.value;
                if (name === 'const') {
                    out.const = true;
                } else {
                    this.error(nameToken, 'SyntaxError', `Invalid attribute: '${name}'`);
                }
            } else {
                break;
            }
        }
        return out;
    }

    templateDeclaration(): ir.TemplateDeclaration {
        throw new Error(`Template declarations are not supported yet`);
    }

    nonTemplateDeclaration(): ir.Declaration {
        let attributes = this.attributeList();
        let typeExpr = this.prefixExpression();
        let name = this.identifier();
        let type = meta.readType(runConstantExpression(this.implicitCast(name.pos, typeExpr, meta.type)) as Value<typeof meta.type>);
        if (this.match('(')) {
            let openParen = this.advance();
            let prevScope = this.scope;
            this.scope = new ir.Scope(this.scope);
            let params = this.parameterList(')');
            let oldReturnStatements = this.returnStatements;
            this.returnStatements = [];
            let data = this.block();
            let literalReturnType = t.add(this.returnStatements.map(x => x.value === undefined ? t.void_ : x.value.type));
            let returnType = this.inferDeclarationType(openParen, type, literalReturnType);
            if (!(t.isObject(returnType) || returnType.type === 'never')) {
                this.error(openParen, 'TypeError', `Type '${t.toString(returnType)}' cannot be returned from a function`);
            }
            let funcType = t.function_(returnType, params);
            let out: ir.FunctionDeclaration = {
                pos: openParen.pos,
                kind: 'function-declaration',
                type: funcType,
                scope: this.scope,
                name,
                attributes,
                returnType,
                params,
                data,
            };
            this.scope = prevScope;
            this.returnStatements = oldReturnStatements;
            return out;
        } else {
            let value: Expression | undefined = undefined;
            if (this.match('=')) {
                let equalsSign = this.advance();
                value = this.declarationExpression();
                let data = this.inferAndFixDeclarationType(equalsSign, type, value);
                type = data.type;
                value = data.value;
            }
            if (!t.isObject(type)) {
                this.error(typeExpr, 'TypeError', `Variable declaration type be an object`);
            }
            return {
                attributes,
                pos: name.pos,
                kind: 'variable-declaration',
                type,
                scope: this.scope,
                name,
                value,
            };
        }
    }

    declarationExpression(): Expression {
        try {
            if (this.match('template')) {
                return this.templateDeclaration();
            } else {
                return this.nonTemplateDeclaration();
            }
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
                this.error(value, 'TypeError', `Invalid function return type: '${t.toString(value.type)}'`);
            }
        }
        let out: ir.Return = {
            pos: token.pos,
            kind: 'return',
            type: t.never,
            value: value as ir.Return['value'],
        };
        if (this.returnStatements === undefined) {
            this.error(token, 'SyntaxError', `Return statement outside of function`);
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
        if (this.breakStatements === undefined) {
            this.error(token, 'SyntaxError', `Cannot use break outside of a loop`);
        }
        this.breakStatements.push(out);
        return out;
    }

    expression(): Expression {
        if (this.match('return')) {
            return this.returnExpression();
        } else if (this.match('break')) {
            return this.breakExpression();
        } else if (this.match('continue')) {
            let token = this.advance();
            if (this.breakStatements === undefined) {
                this.error(token, 'SyntaxError', `Cannot use continue outside of a loop`);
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
                this.error(undefined, 'SyntaxError', `Expected semicolon or closing brace`);
            }
        }
        return out;
    }

    program(): Expression[] {
        let out: Expression[] = [];
        while (true) {
            out.push(this.expression());
            if (this.match(';')) {
                while (this.match(';')) {
                    this.advance();
                }
                continue;
            } else if (this.match(EOF)) {
                break;
            } else {
                this.error(undefined, 'SyntaxError', `Expected semicolon or EOF`);
            }
        }
        return out;
    }

}
