
import {assert, assertNever, deepCopy, WithPos, error} from './base.js';
import {t, Type, JSValueOfType, WriteJSValueOfType, Value, NULL_VALUE, ir} from './types.js';

type Expression = ir.Expression;
type Scope = ir.Scope;
const Scope = ir.Scope;


function bug(): never {
    throw new Error(`This error should not occur (assertion failed while running)`);
}


type RunnableFunctionDeclaration = ir.FunctionDeclaration | ir.IntrinsicFunctionDeclaration;

interface RunFunctionValue {
    kind: 'function';
    type: t.Function;
    decl: RunnableFunctionDeclaration;
}

type RunValue = Value | RunFunctionValue;

class ReturnException {
    value: RunValue;
    constructor(value: RunValue)  {
        this.value = value;
    }
}

class BreakException {
    value: RunValue;
    constructor(value: RunValue) {
        this.value = value;
    }
}

class ContinueException {
    // empty
}


export class Runner {

    scope: Scope;

    constructor(scope: Scope) {
        this.scope = scope;
    }

    runFunction(pos: WithPos, decl: RunnableFunctionDeclaration, args: (RunValue | undefined)[]): RunValue {
        if (decl.kind === 'function-declaration') {
            let oldScope = this.scope;
            this.scope = new Scope(decl.scope);
            for (let i = 0; i < decl.params.length; i++) {
                let param = decl.params[i];
                let arg = args[i];
                if (arg === undefined) {
                    arg = this.run(param.defaultValue as ir.Expression);
                }
                assert(arg instanceof Value);
                if (param.name !== undefined) {
                    this.scope.add({
                        pos: param.pos,
                        kind: 'variable-declaration',
                        type: arg.type,
                        scope: this.scope,
                        name: {
                            pos: param.pos,
                            kind: 'identifier',
                            name: param.name,
                        },
                        attributes: param.attributes,
                        members: param.members,
                        value: {
                            pos: param.pos,
                            kind: 'value',
                            type: arg.type,
                            value: arg,
                        },
                    });
                }
            }
            let out: RunValue = NULL_VALUE;
            try {
                for (let i = 0; i < decl.body.length; i++) {
                    let value = this.run(decl.body[i]);
                    if (i === decl.body.length - 1) {
                        assert(value instanceof Value);
                        out = value;
                    }
                }
            } catch (error) {
                if (!(error instanceof ReturnException)) {
                    throw error;
                }
                out = error.value;
            }
            return out;
        } else {
            if (decl.jsFunc === undefined) {
                error(pos, 'TypeError', `Cannot invoke intrinsic function '${ir.declIdentifierToString(decl.name)}' at compile time`);
            }
            let params: JSValueOfType<t.Object>[] = [];
            for (let i = 0; i < decl.params.length; i++) {
                let param = decl.params[i];
                let arg = args[i];
                if (arg === undefined) {
                    arg = this.run(param.defaultValue as ir.Expression);
                }
                if (arg === undefined) {
                    params.push(undefined);
                } else {
                    assert(arg instanceof Value);
                    params.push(arg.read());
                }
            }
            let out = (decl.jsFunc as (...params: JSValueOfType<t.Object>[]) => Value | WriteJSValueOfType<t.Object>).apply(decl, params);
            if (out instanceof Value && t.eq(out.type, decl.returnType)) {
                return out;
            } else {
                return Value.create(decl.returnType as t.Object, out as WriteJSValueOfType<t.Object>);
            }
        }
    }

    run(expr: Expression): RunValue {
        switch (expr.kind) {
            case 'reference':
                assert(expr.decls.length === 1);
                let decl = expr.decls[0];
                if (decl.kind === 'variable-declaration') {
                    assert(decl.value && decl.value.kind === 'value');
                    return decl.value.value.getReferenceTo();
                } else if (decl.kind === 'function-declaration' || decl.kind === 'intrinsic-function-declaration') {
                    return {
                        kind: 'function',
                        type: decl.type,
                        decl,
                    };
                } else {
                    bug();
                }
            case 'value':
                return expr.value;
            case 'member':
                error(expr, 'TypeError', `Cannot get members at compile time yet`);
            case 'call': {
                let func = this.run(expr.func);
                let args = expr.args.map(arg => arg === undefined ? undefined : this.run(arg));
                assert(!(func instanceof Value));
                let decl = func.decl;
                return this.runFunction(expr.func, decl, args);
            }
            case 'block': {
                let oldScope = this.scope;
                this.scope = new Scope(oldScope);
                let out: RunValue = NULL_VALUE;
                for (let i = 0; i < expr.body.length; i++) {
                    let value = this.run(expr.body[i]);
                    if (i === expr.body.length - 1) {
                        out = value;
                    }
                }
                this.scope = oldScope;
                return out;
            }
            case 'variable-declaration':
                if (expr.value !== undefined) {
                    let value = this.run(expr.value);
                    assert(value instanceof Value);
                    expr.value = {
                        pos: expr.value.pos,
                        kind: 'value',
                        type: value.type,
                        value,
                    };
                }
            case 'template-variable-declaration':
            case 'function-declaration':
            case 'template-function-declaration':
            case 'intrinsic-function-declaration':
                return NULL_VALUE;
            case 'if': {
                let condition = this.run(expr.condition);
                assert(condition instanceof Value && condition.type.type === 'bool');
                if ((condition as Value<t.Bool>).read()) {
                    return this.run(expr.ifTrue);
                } else {
                    if (expr.ifFalse !== undefined) {
                        return this.run(expr.ifFalse);
                    } else {
                        return NULL_VALUE;
                    }
                }
            }
            case 'loop':
                while (true) {
                    try {
                        this.run(expr.body);
                    } catch (error) {
                        if (error instanceof BreakException) {
                            return error.value;
                        } else if (error instanceof ContinueException) {
                            continue;
                        } else {
                            throw error;
                        }
                    }
                }
            case 'while':
                while (true) {
                    let condition = this.run(expr.condition);
                    assert(condition instanceof Value && condition.type.type === 'bool');
                    if (!(condition as Value<t.Bool>).read()) {
                        break;
                    }
                    this.run(expr.body);
                }
            case 'for-in':
                error(expr, 'SyntaxError', `Cannot run for/in statements at compile time yet`);
            case 'break':
                if (expr.value !== undefined) {
                    throw new BreakException(this.run(expr.value));
                } else {
                    throw new BreakException(NULL_VALUE);
                }
            case 'continue':
                throw new ContinueException();
            case 'return':
                if (expr.value !== undefined) {
                    throw new ReturnException(this.run(expr.value));
                } else {
                    throw new ReturnException(NULL_VALUE);
                }
            default:
                assertNever(expr);
        }
    }

}


export function runExpression(baseScope: Scope, expr: Expression): Value {
    let scope = deepCopy(baseScope);
    let runner = new Runner(scope);
    let out = runner.run(expr);
    assert(out instanceof Value);
    return out;
}
