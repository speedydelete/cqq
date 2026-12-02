
import {Position} from './base.js';
import {t, WriteJSValueOfType, Value, ir} from './types.js';

type Identifier = ir.Identifier;


export let intrinsics = new ir.Scope();

const INTRINSIC_POS: Position = {
    file: '',
    line: 0,
    col: 0,
};

function identifier(name: string): Identifier {
    return {
        pos: INTRINSIC_POS,
        type: 'identifier',
        name,
    };
}

function addConcreteVariable<T extends t.Object>(name: string, type: T, value: WriteJSValueOfType<T>): void {
    intrinsics.addVariable(name, {
        pos: INTRINSIC_POS,
        type: 'variable-declaration',
        scope: intrinsics,
        name: identifier(name),
        varType: type,
        varValue: {
            pos: INTRINSIC_POS,
            type: 'value',
            exprType: type,
            value: Value.create(type, value),
        },
        attributes: {
            constexpr: true,
        },
    });
}


addConcreteVariable('null', t.void_, undefined);
addConcreteVariable('false', t.bool, false);
addConcreteVariable('true', t.bool, true);
