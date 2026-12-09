
import {assertNever, INTRINSIC_POS} from './base.js';
import {intrinsics} from './intrinsics.js';
import {t, ir} from './types.js';

type Expression = ir.Expression;
type Scope = ir.Scope;


class CodeGenerator {

    scope: Scope = intrinsics.scope;

    out: string[] = [];
    currentFunction: string[] = [];

    emit(instruction: string): void {
        this.currentFunction.push(instruction);
    }

    registerCount: number = 0;
    getNewReg(): string {
        let out = `%${this.registerCount}`;
        this.registerCount++;
        return out;
    }

    labelCounter: number = 0;
    getNewLabel(prefix: string = `L`): string {
        let out = `${prefix}${this.registerCount}`;
        this.registerCount++;
        return out;
    }

    getLLVMType(type: t.Object): string {
        switch (type.type) {
            case 'void':
                return `{}`;
            case 'bool':
                return `i1`;
            case 'int':
            case 'uint':
                return `i${type.bits}`;
            case 'float16':
                return `half`;
            case 'float32':
                return `float`;
            case 'float64':
                return `double`;
            case 'auto':
                throw new Error('auto encountered in codegen');
            case 'pointer':
            case 'reference':
                return `ptr`;
            case 'array':
                return `[${type.len} x ${this.getLLVMType(type.items)}]`;
            case 'struct':
            case 'union':
            case 'slice':
            case 'sum':
                return `[${type.size} x i8]`;
            default:
                assertNever(type);
        }
    }

    expression(expr: Expression): void {

    }

    function(decl: ir.FunctionDeclaration): void {
        this.currentFunction = [];
        let oldScope = this.scope;
        for (let expr of decl.body) {
            this.expression(expr);
        }
        this.scope = oldScope;
        this.out.push(`define ${this.getLLVMType(decl.returnType)} `);
        for (let line of this.currentFunction) {
            this.out.push(`    ${line}`);
        }
    }

    program(scope: Scope, body: Expression[]): void {
        this.scope = scope;
        let main: Expression[] = [];
        for (let expr of body) {
            switch (expr.kind) {
                case 'variable-declaration':
                    this.out.push(`@${ir.declIdentifierToString(expr.name)} = `);
                    break;
                case 'function-declaration':
                    this.function(expr);
                    break;
                default:
                    main.push(expr);
            }
        }
        let int = this.getLLVMType(t.int_);
        this.currentFunction = [];
        for (let expr of main) {
            this.expression(expr);
        }
        this.out.push(
            `define ${int} @main(${int} argc, ptr argv) {`,
            ...this.currentFunction,
        );
    }

}
