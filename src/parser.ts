
import './globals.d.ts';

import {Position, WithPos, resolvePos, CQQError, EOF, PrefixOperator, PostfixOperator, BinaryOperator, SYMBOLS, CQQSymbol, KEYWORDS, BasicKeyword} from './base.js';
import {ByteArray, EMPTY_BYTE_ARRAY} from './memory.js';
import {t, Type, Value, CQQ_NULL, metatypes, SymbolToken, IdentifierToken, KeywordToken, Token, STRING_TOKEN_NAMES, tokenToString, ir} from './types.js';
import {runConstantExpression} from './runner.js';

type Identifier = ir.Identifier;
type Expression = ir.Expression;
type Argument = ir.Argument;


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

    error(pos: WithPos | undefined, message: string): never {
        if (pos === undefined) {
            pos = this.getCurrentPosition();
        } else if ('pos' in pos) {
            pos = pos.pos;
        }
        throw new CQQError(pos, message);
    }

    peek<T extends Exclude<Matcher, EOF> = Exclude<Matcher, EOF>>(): MatcherReturnType<T> {
        let out = this.tokens[this.pos];
        if (out === undefined) {
            throw new Error(`Unexpected end of input`);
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
            throw new Error(`Unexpected end of input`);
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
            this._expect(token, data[i]);
        }
    }

    isAtEnd(): boolean {
        return this.pos >= this.tokens.length;
    }

    try<T, U extends any[]>(func: (this: this, ...args: U) => T, ...args: U): T | undefined {
        try {
            return func.apply(this, args);
        } catch (error) {
            if (error instanceof CQQError) {
                return undefined;
            } else {
                throw error;
            }
        }
    }

    tryVoid<T extends any[]>(func: (this: this, ...args: T) => void, ...args: T): boolean {
        try {
            func.apply(this, args);
            return true;
        } catch (error) {
            if (error instanceof CQQError) {
                return false;
            } else {
                throw error;
            }
        }
    }

    _expect(token: Token | EOF, matcher: Matcher): void {
        if (this._match(token, matcher)) {
            return;
        }
        throw new Error(`Expected ${matcherToString(matcher)}, got ${tokenToString(token)}`);
    }

    eat<T extends NonEOFMatcher>(matcher: T): MatcherReturnType<T> {
        this.expect(matcher);
        return this.advance<T>();
    }

}


export class Parser extends BaseParser {

    scope: ir.Scope;

    constructor(tokens: Token[], scope: ir.Scope) {
        super(tokens);
        this.scope = scope;
    }

    identifier(): Identifier {
        let token = this.eat('identifier');
        return {
            pos: token.pos,
            type: 'identifier',
            name: token.name,
        };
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
                    type: 'keyword-argument',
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
        if (op !== undefined) {
            return {
                pos: resolvePos(value),
                type: 'identifier',
                name: `operator ${op}`,
            };
        } else {
            return {
                pos: resolvePos(value),
                type: 'identifier',
                name: `operator ${(value as KeywordToken | SymbolToken).value}`,
            };
        }
    }

    validateArguments(pos: WithPos, params: ir.Parameter[], args: Argument[]): (Expression | undefined)[] {
        // sparse array is used internally, it returns a non-sparse array though
        let out: Expression[] = [];
        let posArgCount = 0;
        if (args.length > params.length) {
            this.error(pos, `Too many arguments provided`);
        }
        for (let arg of args) {
            if (arg.type === 'keyword-argument') {
                if (arg.name.name in out) {
                    this.error(arg, `Parameter ${arg.name.name} was provided twice`);
                }
                let found = false;
                for (let i = 0; i < params.length; i++) {
                    let param = params[i];
                    if (param.name?.name === arg.name.name) {
                        out[i] = arg.value;
                        found = true;
                        break;
                    }
                }
                if (!found) {
                    this.error(arg, `Nonexistent parameter '${arg.name.name}'`);
                }
            } else {
                if (posArgCount >= params.length) {
                    this.error(arg, `Too many arguments for function call`);
                }
                if (posArgCount in out) {
                    let param = params[posArgCount];
                    this.error(arg, `Parameter ${param.name !== undefined ? `'${param.name}'` : posArgCount} was provided twice`);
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

    _inferDeclaration<T extends Type>(pos: WithPos, decl: T, real: T): T {
        let out: Type;
        if (decl.type === 'auto') {
            out = real;
            if (t.isObject(out)) {
                if (decl.mut) {
                    out.mut = true;
                }
                if (decl.volatile) {
                    out.volatile = true;
                }
            }
        } else if (t.isPrimitive(real)) {
            out = decl;
        } else if (real.type === 'pointer') {
            if (decl.type !== 'pointer') {
                out = decl;
            } else {
                out = t.pointer(this._inferDeclaration(pos, decl.to, real.to));
            }
        } else if (real.type === 'reference') {
            if (decl.type !== 'reference') {
                out = decl;
            } else {
                out = t.reference(this._inferDeclaration(pos, decl.to, real.to) as t.Object);
            }
        } else if (real.type === 'array') {
            if (decl.type !== 'array') {
                out = decl;
            } else {
                out = t.array(this._inferDeclaration(pos, decl.items, real.items) as t.Object, decl.len);
            }
        } else if (real.type === 'function') {
            if (decl.type !== 'function') {
                out = decl;
            } else {
                if (!t.eq(decl, real)) {
                    this.error(pos, `Declarations of variables with function types must be specified exactly (may be subject to change in the future)`);
                }
                out = decl;
            }
        } else if (real.type === 'struct') {
            if (decl.type !== 'struct') {
                out = decl;
            } else {
                if (!t.eq(decl, real)) {
                    this.error(pos, `Declarations of variables with structure types must be specified exactly (may be subject to change in the future)`);
                }
                out = decl;
            }
        } else if (real.type === 'union') {
            if (decl.type !== 'union') {
                out = decl;
            } else {
                if (!t.eq(decl, real)) {
                    this.error(pos, `Declarations of variables with union types must be specified exactly (may be subject to change in the future)`);
                }
                out = decl;
            }
        } else if (real.type === 'slice') {
            if (decl.type !== 'slice') {
                out = decl;
            } else {
                out = t.slice(this._inferDeclaration(pos, decl.items, real.items));
            }
        } else if (real.type === 'sum') {
            if (decl.type !== 'sum') {
                out = decl;
            } else {
                if (!t.eq(decl, real)) {
                    this.error(pos, `Declarations of variables with sum types must be specified exactly (may be subject to change in the future)`);
                }
                out = decl;
            }
        } else {
            throw new Error(`Invalid type: '${real satisfies never}'`);
        }
        return out as T;
    }

    inferDeclaration(pos: WithPos, typeExpr: Expression, valueExpr: Expression): {type: Type, value: Expression} {
        let type = this._inferDeclaration(pos, typeExpr.exprType, valueExpr.exprType);
        let value = this.implicitCast(resolvePos(pos), valueExpr, type);
        return {type, value};
    }

    instantiateVariableTemplate(pos: Position, value: ir.TemplateVariableDeclaration, templateArgs: Argument[]): ir.VariableDeclaration {
        let data = this.validateArguments(pos, value.templateParams, templateArgs).map(arg => arg === undefined ? undefined : runConstantExpression(arg));
        let templateName = `${value.name}<${data.map(arg => arg === undefined ? '' : arg.value.toString()).join(', ')}>`;
        let possibleOut = value.scope.getDoneTemplateVariable(templateName);
        if (possibleOut !== undefined) {
            return possibleOut;
        }
        let valueExpr: Expression | undefined = undefined;
        if (value.varValue !== undefined) {
            valueExpr = (new Parser(value.varValue, value.scope)).nonMutVolatilePrefixExpression();
        }
        let typeExpr = (new Parser(value.varType, value.scope)).nonMutVolatilePrefixExpression();
        let type = metatypes.readType(runConstantExpression(this.implicitCast(value.name.pos, typeExpr, metatypes.type)));
        if (!t.isObject(type)) {
            this.error(typeExpr, `Variable type must be an object, not '${t.getKey(type)}'`);
        }
        let out: ir.VariableDeclaration = {
            pos: value.pos,
            scope: value.scope,
            type: 'variable-declaration',
            name: value.name,
            varType: type,
            varValue: valueExpr,
            attributes: value.attributes,
        };
        value.scope.addDoneTemplateVariable(value.name.name, out);
        return out;
    }

    instantiateFunctionTemplate(pos: Position, func: ir.TemplateFunctionDeclaration, templateArgs: Argument[], args: Argument[] | undefined): ir.FunctionDeclaration {
        
    }

    callExpression(pos: WithPos, funcValue: Expression, args: Argument[]): ir.Call {
        let func = funcValue.exprType;
        if (func.type !== 'function') {
            this.error(pos, `Cannot call value of non-function type`);
        }
        if (func.params.length < args.length) {
            this.error(pos, `Too many arguments for function call (expected no more than ${func.params.length}, got ${args.length})`);
        }
        let outArgs = this.validateArguments(pos, func.params, args);
        return {
            pos: resolvePos(pos),
            type: 'call',
            exprType: func.returnType,
            func: funcValue,
            args: outArgs,
        };
    }

    call(pos: Position, func: ir.AnyFunctionDeclaration, args: Argument[], templateArgs: Argument[]): ir.Call {
        if (func.type === 'template-function-declaration') {
            func = this.instantiateFunctionTemplate(pos, func, templateArgs, args);
        }
        let funcValue: Expression = {
            pos,
            type: 'reference',
            exprType: func.funcType,
            value: func,
        };
        return this.callExpression(pos, funcValue, args);
    }

    callName(pos: WithPos, func: Identifier, args: Argument[]): ir.Call {
        pos = resolvePos(pos);
        let overloads = this.scope.get(func.name);
        if (overloads === undefined) {
            this.error(func, `Function '${func.name}' is not defined`);
        }
        for (let value of overloads) {
            if (!(value.type === 'function-declaration' || value.type === 'template-function-declaration')) {
                this.error(func, `Identifier '${func.name}' is not a function`);
            }
            try {
                return this.call(pos, value, args, []);
            } catch (error) {
                if (error instanceof CQQError) {
                    continue;
                } else {
                    throw error;
                }
            }
        }
        this.error(pos, `No overload found for function '${func.name}' with arguments ${args.map(arg => {
            if (arg.type === 'keyword-argument') {
                return `${arg.name} = ${t.toString(arg.value.exprType)}`;
            } else {
                return t.toString(arg.exprType);
            }
        }).join(', ')}`);
    }

    implicitCast(pos: Position, expr: Expression, to: Type): Expression {
        for (let method of t.getMethods(to)) {
            if (method.name.name === 'this') {
                return this.call(pos, method, [expr], []);
            }
        }
        this.error(pos, `Cannot implicitly cast value of type '${t.toString(expr.exprType)}' to type '${t.toString(to)}`);
    }

    variableIdentifierExpression(token: IdentifierToken, data: ir.AnyVariableDeclaration[]): Expression {
        let nonTemplate: Expression | undefined = undefined;
        for (let value of data) {
            if (value.type !== 'template-variable-declaration') {
                nonTemplate = {
                    pos: token.pos,
                    type: 'reference',
                    exprType: t.reference(value.varType),
                    value: value,
                };
            }
        }
        if (!this.match('<')) {
            if (nonTemplate === undefined) {
                this.error(token, `Variable '${token.name}' must be used as a template`);
            }
            return nonTemplate;
        }
        try {
            let startPos = this.pos;
            let lessThanSignToken = this.advance();
            let args = this.argumentList('>');
            for (let value of data) {
                if (value.type !== 'template-variable-declaration') {
                    continue;
                }
                try {
                    let declaration = this.instantiateVariableTemplate(lessThanSignToken.pos, value, args);
                    return {
                        pos: token.pos,
                        type: 'reference',
                        exprType: t.reference(declaration.varType),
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
            this.error(token, `No template found that is compatible with the given arguments`);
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
                if (func.type === 'template-function-declaration') {
                    func = this.instantiateFunctionTemplate(funcToken.pos, func, templateArgs, undefined);
                }
                return {
                    pos: funcToken.pos,
                    type: 'reference',
                    exprType: t.reference(func.funcType),
                    value: func,
                };
            } else {
                let andSign = this.eat('&');
                this.eat('(');
                let args = this.argumentList(')').map((arg): Argument => {
                    if (arg.type === 'keyword-argument') {
                        return {
                            pos: arg.pos,
                            type: 'keyword-argument',
                            name: arg.name,
                            value: {
                                pos: arg.value.pos,
                                type: 'value',
                                exprType: metatypes.type,
                                value: metatypes.getTypeValue(arg.value.exprType),
                            },
                        };
                    } else {
                        return {
                            pos: arg.pos,
                            type: 'value',
                            exprType: metatypes.type,
                            value: metatypes.getTypeValue(arg.exprType),
                        };
                    }
                });
                this.eat(')');
                for (let overload of overloads) {
                    try {
                        if (overload.type === 'template-function-declaration') {
                            let value = this.instantiateFunctionTemplate(andSign.pos, overload, templateArgs, args);
                            return {
                                pos: andSign.pos,
                                type: 'reference',
                                exprType: t.reference(value.funcType),
                                value,
                            };
                        } else {
                            this.validateArguments(andSign.pos, overload.funcType.params, args);
                            return {
                                pos: andSign.pos,
                                type: 'reference',
                                exprType: t.reference(overload.funcType),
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
                this.error(andSign, `No matching overload for function '${funcToken.name}'`);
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
            this.error(openParen, `No overload found for function '${funcToken.name}' with arguments ${args.map(arg => {
                if (arg.type === 'keyword-argument') {
                    return `${arg.name} = ${t.toString(arg.value.exprType)}`;
                } else {
                    return t.toString(arg.exprType);
                }
            }).join(', ')}`);
        }
    }

    identifierExpression(): Expression {
        let token = this.eat('identifier');
        let data = this.scope.get(token.name);
        if (data === undefined) {
            this.error(token, `Variable '${token.name}' is not defined`);
        }
        if (data[0].type === 'function-declaration' || data[0].type === 'template-function-declaration') {
            return this.functionIdentifierExpression(token, data as ir.AnyFunctionDeclaration[]);
        } else {
            return this.variableIdentifierExpression(token, data as ir.AnyVariableDeclaration[]);
        }
    }

    numberLiteralExpression(): ir.Value {
        let token = this.eat('number-literal');
        return {
            pos: token.pos,
            type: 'value',
            exprType: token.value.type,
            value: token.value,
        };
    }

    stringLiteralExpression(): ir.Value {
        let token = this.eat('string-literal');
        return {
            pos: token.pos,
            type: 'value',
            exprType: token.value.type,
            value: token.value,
        };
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
        } else {
            this.error(undefined, `Invalid primary expression`);
        }
    }

    callIndexMemberExpression(): Expression {
        let out = this.primaryExpression();
        while (true) {
            if (this.match('[')) {
                // index expression
                let op = this.advance();
                let args: Expression[] = [out];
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
                out = this.callName(op, this.operator(op, '[]'), [out]);
            } else if (this.match('(')) {
                // function call
                let op = this.advance();
                let args = this.argumentList(')');
                this.eat(')');
                out = this.callExpression(op, out, args);
            } else if (this.match(['.', '->', '::'])) {
                let op = this.advance<MatcherBinaryOperator>();
                let right = this.primaryExpression();
                out = this.callName(op, this.operator(op), [out, right]);
            } else {
                break;
            }
        }
        return out;
    }

    mutVolatilePrefixExpression(): Expression {
        let ops: PrefixOperatorToken[] = [];
        while (this.match(['mut', 'volatile'])) {
            ops.unshift(this.advance<PrefixOperator>());
        }
        let out = this.callIndexMemberExpression();
        for (let op of ops) {
            out = this.callName(op, this.operator(op), [out]);
        }
        return out;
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

    nonMutVolatilePrefixExpression(): Expression {
        let ops: PrefixOperatorToken[] = [];
        while (this.match(['+', '-', '~', '*', '&', '!', 'decltype', 'typeof'])) {
            ops.unshift(this.advance<PrefixOperator>());
        }
        let out = this.primaryExpression();
        for (let op of ops) {
            out = this.callName(op, this.operator(op), [out]);
        }
        return out;
    }

    mulDivModBinaryExpression(): Expression {
        let left = this.nonMutVolatilePrefixExpression();
        while (this.match(['*', '/', '%'])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.nonMutVolatilePrefixExpression();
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

    rangeBinaryExpression(): Expression {
        let left = this.logicalORBinaryExpression();
        while (this.match(['..<', '..='])) {
            let op = this.advance<MatcherBinaryOperator>();
            let right = this.logicalORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    conditionalExpression(): Expression {
        let condition = this.rangeBinaryExpression();
        if (!this.match('?')) {
            return condition;
        }
        let op = this.advance();
        let ifTrue = this.expression();
        this.eat(':');
        let ifFalse = this.expression();
        return this.callName(op, this.operator(op, '?:'), [condition, ifTrue, ifFalse]);
    }

    expression(): Expression {
        let left = this.conditionalExpression();
        if (!this.match(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='])) {
            return left;
        }
        let op = this.advance<MatcherBinaryOperator>();
        let right = this.expression();
        return this.callName(op, this.operator(op, '?:'), [left, right]);
    }

}
