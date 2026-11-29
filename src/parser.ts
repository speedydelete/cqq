
import {Position, HasPos, CQQError, EOF, PrefixOperator, PostfixOperator, BinaryOperator, SYMBOLS, CQQSymbol, KEYWORDS, BasicKeyword} from './base.js';
import {ByteArray} from './memory.js';
import {t, Type, Value, SymbolToken, IdentifierToken, KeywordToken, Token, STRING_TOKEN_NAMES, tokenToString, AnyVariableData, TemplateFunctionData, AnyFunctionData, Scope, a, runConstantExpression} from './types.js';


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

    error(pos: Position | {pos: Position} | undefined, message: string): never {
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

    scope: Scope;

    constructor(tokens: Token[], scope: Scope) {
        super(tokens);
        this.scope = scope;
    }

    identifier(): a.Identifier {
        let token = this.eat('identifier');
        return {
            pos: token.pos,
            type: 'identifier',
            name: token.name,
        };
    }

    argumentList(end: NonEOFMatcher): a.Argument[] {
        let out: a.Argument[] = [];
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

    operator(token: KeywordToken | SymbolToken): a.Identifier;
    operator(pos: HasPos, op: string): a.Identifier;
    operator(value: KeywordToken | SymbolToken | HasPos, op?: string): a.Identifier {
        if (op !== undefined) {
            return {
                pos: value.pos,
                type: 'identifier',
                name: `operator ${op}`,
            };
        } else {
            return {
                pos: value.pos,
                type: 'identifier',
                name: `operator ${(value as KeywordToken | SymbolToken).value}`,
            };
        }
    }

    implicitCast(expr: a.Expression, type: Type): a.Expression {
        // todo: implicit casting logic
    }

    validateCall(pos: HasPos, params: a.Parameter[], args: a.Argument[]): (a.Expression | undefined)[] {
        // sparse array is used internally, it returns a non-sparse array though
        let out: a.Expression[] = [];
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
                    if (param.name.name === arg.name.name) {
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
        let realOut: (a.Expression | undefined)[] = [];
        for (let i = 0; i < out.length; i++) {
            realOut.push(out[i]);
        }
        return realOut;
    }

    call(pos: HasPos, funcValue: a.Expression, args: a.Argument[]): a.CallExpression {
        let func = funcValue.exprType;
        if (func.type !== 'function') {
            throw new Error(`Overload is not a function`);
        }
        if (func.params.length < args.length) {
            this.error(pos, `Too many arguments for function call (expected no more than ${func.params.length}, got ${args.length})`);
        }
        let outArgs = this.validateCall(pos, func.params, args);
        return {
            pos: pos.pos,
            type: 'call-expression',
            exprType: func.returnType,
            func: funcValue,
            args: outArgs,
        };
    }

    callTemplate(pos: HasPos, data: TemplateFunctionData) {

    }

    callName(pos: HasPos, func: a.Identifier, args: a.Argument[]) {
        let overloads = this.scope.get(func.name);
        if (overloads === undefined) {
            this.error(func, `Function '${func.name}' is not defined`);
        }
        if (!Array.isArray(overloads)) {
            this.error(func, `Identifier '${func.name}' is not a function`);
        }
        for (let value of overloads) {
            try {
                let funcValue: a.Expression = {
                    pos: func.pos,
                    type: 'identifier-expression',
                    exprType: value.type,
                    name: func.name,
                };
                return this.call(pos, funcValue, args);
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
                return `${arg.name} = ${t.typeToString(arg.value.exprType)}`;
            } else {
                return t.typeToString(arg.exprType);
            }
        }).join(', ')}`);
    }

    functionIdentifierExpression(token: IdentifierToken, data: AnyFunctionData[]): a.Expression {

    }

    variableIdentifierExpression(token: IdentifierToken, data: AnyVariableData[]): a.Expression {
        let nonTemplate: a.Expression | undefined = undefined;
        for (let value of data) {
            if (!value.template) {
                nonTemplate = {
                    pos: token.pos,
                    type: 'identifier-expression',
                    exprType: t.reference(value.type),
                    name: token.name,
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
                if (!value.template) {
                    continue;
                }
                try {
                    let data = this.validateCall(lessThanSignToken, value.templateParams, args).map(arg => arg === undefined ? undefined : runConstantExpression(arg));
                    let templateName = `${value.name}<${data.map(arg => arg === undefined ? '' : arg.value.toString()).join(', ')}>`;
                    let possibleOut = value.scope.getDoneTemplateVariable(templateName);
                    if (possibleOut !== undefined) {
                        return {
                            pos: token.pos,
                            type: 'identifier-expression',
                            exprType: t.reference(possibleOut.type),
                            name: templateName,
                        };
                    }
                    let scope = new Scope(value.scope);
                    let valueExpr = runConstantExpression((new Parser(value.value, scope)).nonMutVolatilePrefixExpression());
                    let parser = new Parser(value.type, scope);
                    // insert code to check for auto here
                    let typeExpr = parser.nonMutVolatilePrefixExpression();
                    let type = runConstantExpression(typeExpr).type;
                    if (!t.isObject(type)) {
                        this.error(typeExpr, `Variable type must be an object, not '${t.getKey(type)}'`);
                    }
                    value.scope.addDoneTemplateVariable(value.name, {
                        pos: value.pos,
                        name: value.name,
                        function: false,
                        template: false,
                        type,
                        value: valueExpr.value,
                        attributes: value.attributes,
                    });
                    return {
                        pos: token.pos,
                        type: 'identifier-expression',
                        exprType: t.reference(type),
                        name: templateName,
                    }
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

    identifierExpression(): a.Expression {
        let token = this.eat('identifier');
        let data = this.scope.get(token.name);
        if (data === undefined) {
            this.error(token, `Variable '${token.name}' is not defined`);
        }
        if (data[0].function) {
            return this.functionIdentifierExpression(token, data as AnyFunctionData[]);
        } else {
            return this.variableIdentifierExpression(token, data as AnyVariableData[]);
        }
    }

    numberLiteralExpression(): a.ValueExpression {
        let token = this.eat('number-literal');
        return {
            pos: token.pos,
            type: 'value-expression',
            exprType: t.comptimeNumber,
            value: ByteArray.fromDecimal(token.value),
        };
    }

    stringLiteralExpression(): a.ValueExpression {
        let token = this.eat('string-literal');
        return {
            pos: token.pos,
            type: 'value-expression',
            exprType: t.slice(t.char),
            value: token.value,
        };
    }

    primaryExpression(): a.Expression {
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

    callIndexMemberExpression(): a.Expression {
        let out = this.primaryExpression();
        while (true) {
            if (this.match('[')) {
                // index expression
                let op = this.advance();
                let args: a.Expression[] = [out];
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
                out = this.call(op, out, args);
            } else if (this.match(['.', '->', '::'])) {
                let op = this.advance<BinaryOperator>();
                let right = this.primaryExpression();
                out = this.callName(op, this.operator(op), [out, right]);
            } else {
                break;
            }
        }
        return out;
    }

    mutVolatilePrefixExpression(): a.Expression {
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

    postfixExpression(): a.Expression {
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

    nonMutVolatilePrefixExpression(): a.Expression {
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

    rangeBinaryExpression(): a.Expression {
        let left = this.nonMutVolatilePrefixExpression();
        while (this.match(['..<', '..='])) {
            let op = this.advance<BinaryOperator>();
            let right = this.nonMutVolatilePrefixExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    mulDivModBinaryExpression(): a.Expression {
        let left = this.rangeBinaryExpression();
        while (this.match(['*', '/', '%'])) {
            let op = this.advance<BinaryOperator>();
            let right = this.rangeBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    addSubBinaryExpression(): a.Expression {
        let left = this.mulDivModBinaryExpression();
        while (this.match(['+', '-'])) {
            let op = this.advance<BinaryOperator>();
            let right = this.mulDivModBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    shiftBinaryExpression(): a.Expression {
        let left = this.addSubBinaryExpression();
        while (this.match(['<<', '>>'])) {
            let op = this.advance<BinaryOperator>();
            let right = this.addSubBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    relationalBinaryExpression(): a.Expression {
        let left = this.shiftBinaryExpression();
        while (this.match(['<', '<=', '>', '>='])) {
            let op = this.advance<BinaryOperator>();
            let right = this.shiftBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    equalityBinaryExpression(): a.Expression {
        let left = this.relationalBinaryExpression();
        while (this.match(['==', '!=', '~=', '~!='])) {
            let op = this.advance<BinaryOperator>();
            let right = this.relationalBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseANDBinaryExpression(): a.Expression {
        let left = this.equalityBinaryExpression();
        while (this.match('&')) {
            let op = this.advance<BinaryOperator>();
            let right = this.equalityBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseXORBinaryExpression(): a.Expression {
        let left = this.bitwiseANDBinaryExpression();
        while (this.match('^')) {
            let op = this.advance<BinaryOperator>();
            let right = this.bitwiseANDBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    bitwiseORBinaryExpression(): a.Expression {
        let left = this.bitwiseXORBinaryExpression();
        while (this.match('|')) {
            let op = this.advance<BinaryOperator>();
            let right = this.bitwiseXORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalANDBinaryExpression(): a.Expression {
        let left = this.bitwiseORBinaryExpression();
        while (this.match('&&')) {
            let op = this.advance<BinaryOperator>();
            let right = this.bitwiseORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalXORBinaryExpression(): a.Expression {
        let left = this.logicalANDBinaryExpression();
        while (this.match('^^')) {
            let op = this.advance<BinaryOperator>();
            let right = this.logicalANDBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    logicalORBinaryExpression(): a.Expression {
        let left = this.logicalXORBinaryExpression();
        while (this.match('||')) {
            let op = this.advance<BinaryOperator>();
            let right = this.logicalXORBinaryExpression();
            left = this.callName(op, this.operator(op), [left, right]);
        }
        return left;
    }

    conditionalExpression(): a.Expression {
        let condition = this.logicalORBinaryExpression();
        if (!this.match('?')) {
            return condition;
        }
        let op = this.advance();
        let ifTrue = this.expression();
        this.eat(':');
        let ifFalse = this.expression();
        return this.callName(op, this.operator(op, '?:'), [condition, ifTrue, ifFalse]);
    }

    expression(): a.Expression {
        let left = this.conditionalExpression();
        if (!this.match(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='])) {
            return left;
        }
        let op = this.advance<BinaryOperator>();
        let right = this.expression();
        return this.callName(op, this.operator(op, '?:'), [left, right]);
    }

}
