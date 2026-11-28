
import {Position} from './base.js';
import {t, Scope} from './types.js';


export let intrinsics = new Scope();

const INTRINSIC_POS: Position = {
    file: '__intrinsic__',
    line: 0,
    col: 0,
};

function addConcreteVariable<T extends t.Object>(name: string, type: T, value: t.JSValueOfType<T>): void {
    intrinsics.addVariable(name, {
        pos: INTRINSIC_POS,
        name,
        function: false,
        template: false,
        type,
        value: t.value(type, value).value,
        attributes: {
            constexpr: true,
        },
    });
}


addConcreteVariable('null', t.void_, undefined);
addConcreteVariable('false', t.bool, false);
addConcreteVariable('true', t.bool, true);
