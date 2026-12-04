
import {assertNever, SimplePosition, Position, INTRINSIC_POS} from './base.js';
import {ByteArray} from './memory.js';
import {t, Type, JSValueOfType, WriteJSValueOfType, Value, readString, writeString, readOptional, writeOptional, ir} from './types.js';

type Identifier = ir.Identifier;
type Parameter<Type extends t.Object = t.Object, Name extends string | undefined = string | undefined> = ir.Parameter<Type, Name>;


export namespace metatypes {

    export const name = t.setName(t.createStruct([
        ['file', t.string],
        ['name', t.string],
    ] as const), '', 'type.name');

    export const base = t.setName(t.createStruct([
        ['name', t.optional(t.reference(metatypes.name))],
    ] as const), '', 'type.base');

    export const never = t.setName(t.createStruct([
        base,
    ] as const), '', 'type.never');

    export const value = t.setName(t.slice(t.uint(8)), '', 'type.value');

    export const base_object = t.setName(t.createStruct([
        base,
        ['size', t.size],
        ['align', t.size],
        ['preferred_align', t.size],
        ['mut', t.bool],
        ['volatile', t.bool],
        ['value', t.optional(metatypes.value)],
    ] as const), '', 'type.base_object');

    export const void_ = t.setName(t.createStruct([
        base_object,
    ] as const), '', 'type.void');

    export const bool = t.setName(t.createStruct([
        base_object,
    ] as const), '', 'type.bool');

    export const int = t.setName(t.createStruct([
        base_object,
        ['signed', t.bool],
        ['bits', t.size],
    ] as const), '', 'type.int');

    export const uint = t.setName(t.createStruct([
        base_object,
        ['signed', t.bool],
        ['bits', t.size],
    ] as const), '', 'type.uint');

    export const float = t.setName(t.createStruct([
        base_object,
        ['bits', t.size],
    ] as const), '', 'type.float');

    export const auto = t.setName(t.createStruct([
        base_object,
    ] as const), '', 'type.auto');

    export const number = t.setName(t.sum([int, uint, float] as const), '', 'type.number');

    export const primitive_object = t.setName(t.sum([void_, bool, int, uint, float, auto] as const), '', 'type.primitive_object');
    export const primitive = t.setName(t.sum([never, void_, bool, int, uint, float, auto] as const), '', 'type.primitive');

    export const pointer = t.setName(t.createStruct([
        base_object,
        ['to', t.reference(t.void_)],
    ] as const), '', 'type.pointer');

    export const reference = t.setName(t.createStruct([
        base_object,
        ['to', t.reference(t.void_)],
    ] as const), '', 'type.reference');

    export const array = t.setName(t.createStruct([
        base_object,
        ['item_size', t.size],
        ['items', t.reference(t.void_)],
        ['len', t.size],
    ] as const), '', 'type.array');

    export const parameter = t.setName(t.createStruct([
        ['type', t.reference(metatypes.object)],
        ['name', t.optional(t.string)],
    ] as const), '', 'type.parameter');

    export const function_ = t.setName(t.createStruct([
        base,
        ['return_type', t.reference(metatypes.object)],
        ['params', t.slice(parameter)],
    ] as const), '', 'type.function');

    export const struct_member = t.setName(t.createStruct([
        ['type', t.reference(t.void_)],
        ['name', t.optional(t.string)],
        ['value', t.optional(metatypes.value)],
        ['offset', t.size],
    ] as const), '', 'type.struct_member');

    export const struct = t.setName(t.createStruct([
        base_object,
        ['inherits_from', t.slice(struct_member)],
        ['members', t.slice(struct_member)],
    ] as const), '', 'type.struct');

    export const union_member = t.setName(t.createStruct([
        ['name', t.string],
        ['type', t.reference(t.void_)],
    ] as const), '', 'type.union_member');

    export const union = t.setName(t.createStruct([
        base_object,
        ['members', t.slice(union_member)],
    ] as const), '', 'type.union');

    export const slice = t.setName(t.createStruct([
        base_object,
        ['items', t.reference(t.void_)],
        ['len_offset', t.size],
        ['ptr_offset', t.size],
    ] as const), '', 'type.slice');

    export const sum = t.setName(t.createStruct([
        base_object,
        ['tag_type', t.reference(metatypes.uint)],
        ['members', t.slice(t.reference(t.void_))],
        ['tag_offset', t.size],
        ['value_offset', t.size],
    ] as const), '', 'type.sum');

    export const derived_object = t.setName(t.sum([pointer, array, struct, union, slice, sum] as const), '', 'type.derived_object');

    export const derived = t.setName(t.sum([pointer, reference, array, function_, struct, union, slice, sum] as const), '', 'type.derived');

    export const type = t.setName(t.sum([never, void_, bool, int, uint, float, auto, pointer, reference, array, function_, struct, union, slice, sum] as const), '', 'type');

    export const object = t.setName(t.sum([void_, bool, int, uint, float, auto, pointer, reference, array, struct, union, slice, sum] as const), '', 'type.object');

    export const has_address = t.setName(t.sum([void_, bool, int, uint, float, auto, pointer, reference, array, function_, struct, union, slice, sum] as const), '', 'type.has_address');

    export const returnable = t.setName(t.sum([never, void_, bool, int, uint, float, auto, pointer, reference, array, struct, union, slice, sum] as const), '', 'type.returnable');

    // add in the recursive members

    Object.assign(pointer, t.setName(t.createStruct([
        base_object,
        ['to', t.reference(metatypes.has_address)],
    ] as const), '', 'type.pointer'));

    Object.assign(reference, t.setName(t.createStruct([
        base_object,
        ['to', t.reference(metatypes.has_address)],
    ] as const), '', 'type.reference'));

    Object.assign(array, t.setName(t.createStruct([
        base_object,
        ['item_size', t.size],
        ['items', t.reference(metatypes.object)],
        ['len', t.size],
    ] as const), '', 'type.array'));

    Object.assign(struct_member, t.setName(t.createStruct([
        ['type', t.reference(metatypes.object)],
        ['name', t.optional(t.string)],
        ['value', t.optional(metatypes.value)],
        ['offset', t.size],
    ] as const), '', 'type.struct_member'));

    Object.assign(union_member, t.setName(t.createStruct([
        ['name', t.string],
        ['type', t.reference(metatypes.object)],
    ] as const), '', 'type.union_member'));

    Object.assign(slice, t.setName(t.createStruct([
        base_object,
        ['items', t.reference(metatypes.object)],
        ['len_offset', t.size],
        ['ptr_offset', t.size],
    ] as const), '', 'type.slice'));

    Object.assign(sum, t.setName(t.createStruct([
        base_object,
        ['members', t.slice(t.reference(metatypes.object))],
    ] as const), '', 'type.sum'));

    function _readStructMember(x: JSValueOfType<typeof metatypes.struct_member>): t.StructMember {
        let typeValue = x.type.deref() as unknown as Value<typeof metatypes.object>;
        let type = _readType(typeValue.readAsOtherSumType(metatypes.type)) as t.Object;
        let name = readOptional(x.name, readString);
        let value = readOptional(x.value, y => new ByteArray(y));
        let offset = Number(x.offset);
        return {
            type,
            name,
            value,
            offset,
        };
    }

    function _readType(x: JSValueOfType<typeof metatypes.type>): Type {
        let out = ((): Type => {
            switch (x.tag) {
                case 0:
                    return t.never;
                case 1:
                    return t.void_;
                case 2:
                    return t.bool;
                case 3:
                    return t.int(Number(x.value.bits));
                case 4:
                    return t.uint(Number(x.value.bits));
                case 5:
                    if (x.value.bits === 16n) {
                        return t.float16;
                    } else if (x.value.bits === 32n) {
                        return t.float32;
                    } else if (x.value.bits === 64n) {
                        return t.float64;
                    } else {
                        throw new Error(`Invalid floating type`);
                    }
                case 6:
                    return t.auto;
                case 7: {
                    let to = _readType((x.value.to.deref() as unknown as Value<typeof metatypes.object>).readAsOtherSumType(metatypes.type));
                    return t.pointer(to as t.HasAddress);
                }
                case 8: {
                    let to = _readType((x.value.to.deref() as unknown as Value<typeof metatypes.has_address>).readAsOtherSumType(metatypes.type));
                    return t.reference(to as t.HasAddress);
                }
                case 9: {
                    let items = _readType((x.value.items.deref() as unknown as Value<typeof metatypes.has_address>).readAsOtherSumType(metatypes.type)) as t.Object;
                    return t.array(items, Number(x.value.len));
                }
                case 10: {
                    let returnType = _readType(x.value.return_type.deref().readAsOtherSumType(metatypes.type)) as t.Object;
                    let params = x.value.params.map((param): Parameter => {
                        let name = param.name.tag === 0 ? undefined : readString(param.name.value);
                        let type = _readType(param.type.deref().readAsOtherSumType(metatypes.type)) as t.Object;
                        return {
                            pos: INTRINSIC_POS,
                            kind: 'parameter',
                            type,
                            name,
                            defaultValue: undefined,
                        };
                    });
                    return t.function_(returnType, params);
                }
                case 11: {
                    let inheritsFrom = x.value.inherits_from.map(_readStructMember);
                    let members = x.value.members.map(_readStructMember);
                    let size = Number(x.value.size);
                    let align = Number(x.value.align);
                    let preferredAlign = Number(x.value.preferred_align);
                    let allMembers = inheritsFrom.concat(members);
                    allMembers = allMembers.sort((x, y) => x.offset - y.offset);
                    let key = `struct {${allMembers.map(member => {
                        let out = `${member.offset} (${t.getKey(member.type)})`;
                        if (member.name !== undefined) {
                            out += ` ${member.name}`;
                        }
                        return out;
                    }).join(', ')}}`;
                    return {
                        type: 'struct',
                        _key: key,
                        name: undefined,
                        size,
                        align,
                        preferredAlign,
                        mut: false,
                        volatile: false,
                        inheritsFrom: members.filter(member => member.name && member.name.startsWith('extends ')),
                        members: members.filter(member => !(member.name && member.name.startsWith('extends '))),
                    };
                }
                case 12: {
                    let members = x.value.members.map((member): t.UnionMember => {
                        let name = readString(member.name);
                        let type = _readType((member.type.deref() as unknown as Value<typeof metatypes.object>).readAsOtherSumType(metatypes.type)) as t.Object;
                        return {
                            name,
                            type,
                        };
                    });
                    let size = Number(x.value.size);
                    let align = Number(x.value.align);
                    let preferredAlign = Number(x.value.preferred_align);
                    let key = `union {${members.map(member => `(${t.getKey(member.type)}) ${member.name}`).join(', ')}}`;
                    return {
                        type: 'union',
                        _key: key,
                        name: undefined,
                        size,
                        align,
                        preferredAlign,
                        mut: false,
                        volatile: false,
                        members,
                    };
                }
                case 13: {
                    let items = _readType((x.value.items.deref() as unknown as Value<typeof metatypes.object>).readAsOtherSumType(metatypes.type)) as t.Object;
                    return t.slice(items);
                }
                case 14: {
                    let members = x.value.members.map((member): t.Object => {
                        return _readType((member.deref() as unknown as Value<typeof metatypes.object>).readAsOtherSumType(metatypes.type)) as t.Object;
                    });
                    return t.sum(members);
                }
                default:
                    assertNever(x);
            }
        })();
        if (x.value.name.tag === 1) {
            let name = x.value.name.value.deref().read();
            out.name = {
                file: readString(name.file),
                name: readString(name.name),
            };
        }
        if (t.isObject(out) && !(x.tag === 0 || x.tag === 10)) {
            if (x.value.mut) {
                out.mut = true;
            }
            if (x.value.volatile) {
                out.volatile = true;
            }
            if (x.value.value.tag === 1) {
                out.value = new ByteArray(x.value.value.value);
            }
        }
        return out;
    }

    export function readType(data: Value<typeof metatypes.type>): Type {
        return _readType(data.read());
    }

    function _writeStructMember(x: t.StructMember): WriteJSValueOfType<typeof metatypes.struct_member> {
        return {
            type: Value.createAsOtherSumType(metatypes.type, _writeType(x.type), metatypes.object).getReferenceTo() as unknown as Value<t.Reference<t.Void>>,
            name: writeOptional(t.string, x.name, writeString),
            value: writeOptional(metatypes.value, x.value, y => y.toBigIntArray()),
            offset: x.offset,
        };
    }

    function _writeType(x: Type): WriteJSValueOfType<typeof metatypes.type> {
        let name = writeOptional(t.reference(metatypes.name), x.name, name => Value.create(metatypes.name, {
            file: writeString(name.file),
            name: writeString(name.name),
        }).getReferenceTo());
        let value: WriteJSValueOfType<t.Optional<typeof metatypes.value>>;
        if (t.isObject(x) && x.value !== undefined) {
            value = {
                tag: 1,
                type: metatypes.value,
                value: x.value.toBigIntArray(),
            };
        } else {
            value = {
                tag: 0,
                type: t.void_,
                value: undefined,
            };
        }
        switch (x.type) {
            case 'never':
                return {
                    tag: 0,
                    type: metatypes.never,
                    value: {
                        name,
                    },
                };
            case 'void':
                return {
                    tag: 1,
                    type: metatypes.void_,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                    },
                };
            case 'bool':
                return {
                    tag: 2,
                    type: metatypes.bool,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                    },
                };
            case 'int':
                return {
                    tag: 3,
                    type: metatypes.int,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        signed: x.signed,
                        bits: x.bits,
                    },
                };
            case 'uint':
                return {
                    tag: 4,
                    type: metatypes.uint,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        signed: x.signed,
                        bits: x.bits,
                    },
                };
            case 'float16':
            case 'float32':
            case 'float64':
                return {
                    tag: 5,
                    type: metatypes.float,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        bits: x.bits,
                    },
                };
            case 'auto':
                return {
                    tag: 6,
                    type: metatypes.auto,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                    },
                };
            case 'pointer':
                return {
                    tag: 7,
                    type: metatypes.pointer,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        to: Value.createAsOtherSumType(metatypes.type, _writeType(x.to), metatypes.has_address).getReferenceTo() as unknown as Value<t.Reference<t.Void>>,
                    },
                };
            case 'reference':
                return {
                    tag: 8,
                    type: metatypes.reference,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        to: Value.createAsOtherSumType(metatypes.type, _writeType(x.to), metatypes.has_address).getReferenceTo() as unknown as Value<t.Reference<t.Void>>,
                    },
                };
            case 'array':
                return {
                    tag: 9,
                    type: metatypes.array,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        item_size: x.itemSize,
                        items: Value.createAsOtherSumType(metatypes.type, _writeType(x.items), metatypes.object).getReferenceTo() as unknown as Value<t.Reference<t.Void>>,
                        len: x.len,
                    },
                };
            case 'function':
                return {
                    tag: 10,
                    type: metatypes.function_,
                    value: {
                        name,
                        return_type: Value.createAsOtherSumType(metatypes.type, _writeType(x.returnType), metatypes.returnable).getReferenceTo(),
                        params: x.params.map(param => {
                            let name = writeOptional(t.string, param.name, writeString);
                            return {
                                type: Value.createAsOtherSumType(metatypes.type, _writeType(param.type), metatypes.object).getReferenceTo(),
                                name,
                            };
                        }),
                    },
                };
            case 'struct':
                return {
                    tag: 11,
                    type: metatypes.struct,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        inherits_from: x.members.map(_writeStructMember),
                        members: x.members.map(_writeStructMember),
                    },
                };
            case 'union':
                return {
                    tag: 12,
                    type: metatypes.union,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        members: x.members.map(member => {
                            return {
                                name: writeString(member.name),
                                type: Value.createAsOtherSumType(metatypes.type, _writeType(member.type), metatypes.object).getReferenceTo() as unknown as Value<t.Reference<t.Void>>,
                            };
                        }),
                    },
                };
            case 'slice':
                return {
                    tag: 13,
                    type: metatypes.slice,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        items: Value.createAsOtherSumType(metatypes.type, _writeType(x.items), metatypes.object).getReferenceTo() as unknown as Value<t.Reference<t.Void>>,
                        len_offset: x.lenOffset,
                        ptr_offset: x.ptrOffset,
                    },
                };
            case 'sum':
                return {
                    tag: 14,
                    type: metatypes.sum,
                    value: {
                        name,
                        size: x.size,
                        align: x.align,
                        preferred_align: x.preferredAlign,
                        mut: false,
                        volatile: false,
                        value,
                        tag_type: Value.create(metatypes.uint, _writeType(x.tagType).value as WriteJSValueOfType<typeof metatypes.uint>).getReferenceTo(),
                        members: x.members.map(member => {
                            return Value.createAsOtherSumType(metatypes.type, _writeType(member), metatypes.object).getReferenceTo() as unknown as Value<t.Reference<t.Void>>;
                        }),
                        tag_offset: x.tagOffset,
                        value_offset: x.valueOffset,
                    },
                };
            case 'template':
                throw new Error('Cannot write template type');
            case 'template-function':
                throw new Error('Cannot write template function type');
            default:
                assertNever(x);
        }
    }

    export function writeType(x: Type): Value<typeof metatypes.type> {
        return Value.create(metatypes.type, _writeType(x));
    }

}


export namespace metacode {

    export const simple_position = t.createStruct([
        ['file', t.string],
        ['line', t.size],
        ['col', t.size],
        ['func', t.optional(t.string)],
    ] as const);

    export function readSimplePosition(value: Value<typeof simple_position>): SimplePosition {
        let data = value.read();
        return {
            file: readString(data.file),
            line: Number(data.line),
            col: Number(data.col),
            func: readOptional(data.func, readString),
        };
    }

    export const position = t.createStruct([
        simple_position,
        ['invoked_at', t.optional(t.slice(t.reference(simple_position)))],
    ] as const);

    export function readPosition(value: Value<typeof position>): Position {
        let data = value.read();
        return {
            file: readString(data.file),
            line: Number(data.line),
            col: Number(data.col),
            func: readOptional(data.func, readString),
            invokedAt: readOptional(data.invoked_at, x => x.map(y => readSimplePosition(y.deref()))),
        };
    }

    export const base_token = t.createStruct([
        ['pos', position],
    ] as const);

    export const symbol_token = t.createStruct([
        base_token,
        ['symbol', t.string],
    ] as const);

    export const identifier_token = t.createStruct([
        base_token,
        ['name', t.string],
    ] as const);

    export const keyword_token = t.createStruct([
        base_token,
        ['value', t.string],
    ] as const);

    export const number_literal_token = t.createStruct([
        base_token,
        ['value', t.number],
    ] as const);

}


let scope = new ir.Scope();

export let intrinsics: ir.Block = {
    pos: INTRINSIC_POS,
    kind: 'block',
    type: t.never,
    scope,
    data: [],
};

function identifier(name: string): ir.DeclarationIdentifier {
    let match = name.match(/^([a-zA-Z0-9_]+)(.|::)([a-zA-Z0-9_]+)$/)
    if (match) {
        return {
            pos: INTRINSIC_POS,
            kind: 'member-identifier',
            op: match[2] as ir.MemberOperator,
            value: {
                pos: INTRINSIC_POS,
                kind: 'identifier',
                name: match[1],
            },
            member: {
                pos: INTRINSIC_POS,
                kind: 'identifier',
                name: match[3],
            },
        }
    } else {
        return {
            pos: INTRINSIC_POS,
            kind: 'identifier',
            name,
        };   
    }
}

function _createVariableDeclaration<T extends t.Object>(name: string, type: T, value: Value<T>): ir.VariableDeclaration {
    return {
        pos: INTRINSIC_POS,
        kind: 'variable-declaration',
        scope,
        name: identifier(name),
        type,
        value: {
            pos: INTRINSIC_POS,
            kind: 'value',
            type,
            value,
        },
        attributes: {
            const: true,
        },
        members: {},
    };
}

type ParamData<T extends t.Object = t.Object> = [T] | [T, string | undefined] | [T, string | undefined, Value<T>];
type ParamDataToParameter<T extends ParamData> = T extends [infer Type extends t.Object] ? (T extends [t.Object, infer Name extends string] ? Parameter<Type, Name> : Parameter<Type, undefined>) : never;
type ParamDataListToParameters<T extends ParamData[]> = T extends [infer Head extends ParamData, ...infer Tail extends ParamData[]] ? [ParamDataToParameter<Head>, ...ParamDataListToParameters<Tail>] : [];

function _createIntrinsicFunctionDeclaration<Params extends ParamData[], ReturnType extends t.Returnable>(name: string, paramData: Params, returnType: ReturnType, jsFunc: ir.JSFuncForIntrinsicFunctionDeclaration<ParamDataListToParameters<Params>, ReturnType>): ir.IntrinsicFunctionDeclaration {
    let params = paramData.map((param): Parameter => {
        let defaultValue: ir.Expression | undefined = undefined;
        if (param[2] !== undefined) {
            defaultValue = {
                pos: INTRINSIC_POS,
                kind: 'value',
                type: param[2].type,
                value: param[2],
            };
        }
        return {
            pos: INTRINSIC_POS,
            kind: 'parameter',
            type: param[0],
            name: param[1],
            defaultValue,
        };
    });
    return {
        pos: INTRINSIC_POS,
        kind: 'intrinsic-function-declaration',
        scope,
        name: identifier(name),
        type: t.function_(returnType, params),
        returnType,
        params,
        jsFunc,
        attributes: {
            const: true,
        },
        members: {},
    };
}


function _addDeclaration(name: string, decl: ir.VariableDeclaration | ir.IntrinsicFunctionDeclaration): void {
    intrinsics.data.push(decl);
    if (!(name.includes('.') || name.includes('::'))) {
        if (decl.kind === 'variable-declaration') {
            scope.addVariable(name, decl);
        } else {
            scope.addFunction(name, decl);
        }
    }
    if (decl.name.kind === 'member-identifier') {
        let valueName = decl.name.value.name;
        let memberName = decl.name.member.name;
        let variable = scope.get(valueName);
        if (variable === undefined) {
            throw new Error(`Cannot add member '${memberName}' onto nonexistent variable '${valueName}'`);
        }
        if (variable.length !== 1) {
            throw new Error(`Cannot add member '${memberName}' onto overloaded (${variable.length} overloads) variable '${valueName}'`);
        }
        variable[0].members[memberName] = decl;
    }
}

function addVariable<T extends t.Object>(name: string, type: T, value: Value<T>): void {
    _addDeclaration(name, _createVariableDeclaration(name, type, value));
}

function addFunction<Params extends ParamData[], ReturnType extends t.Returnable>(name: string, paramData: Params, returnType: ReturnType, jsFunc: ir.JSFuncForIntrinsicFunctionDeclaration<ParamDataListToParameters<Params>, ReturnType>): void {
    _addDeclaration(name, _createIntrinsicFunctionDeclaration(name, paramData, returnType, jsFunc));
}


addVariable('null', t.void_, Value.create(t.void_, undefined));
addVariable('false', t.bool, Value.create(t.bool, false));
addVariable('true', t.bool, Value.create(t.bool, true));

addVariable('never', metatypes.type, metatypes.writeType(t.never));
addVariable('void', metatypes.type, metatypes.writeType(t.void_));
addVariable('bool', metatypes.type, metatypes.writeType(t.bool));

addVariable('int', metatypes.type, metatypes.writeType(t.int_));
addFunction('int.operator<>', [[t.size, 'bits']] as const, metatypes.type, size => metatypes.writeType(t.int(size)));

addVariable('uint', metatypes.type, metatypes.writeType(t.uint_));
addFunction('uint.operator<>', [[t.size, 'bits']] as const, metatypes.type, size => metatypes.writeType(t.uint(size)));

addVariable('float16', metatypes.type, metatypes.writeType(t.float16));
addVariable('float32', metatypes.type, metatypes.writeType(t.float32));
addVariable('float64', metatypes.type, metatypes.writeType(t.float64));

addVariable('size', metatypes.type, metatypes.writeType(t.size));
addVariable('ssize', metatypes.type, metatypes.writeType(t.ssize));
addVariable('char', metatypes.type, metatypes.writeType(t.char));
addVariable('string', metatypes.type, metatypes.writeType(t.string));

addVariable('type', metatypes.type, metatypes.writeType(metatypes.type));
