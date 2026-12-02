
import {assertNever, deepCopy, Position, EOF, CQQSymbol, Keyword} from './base.js';
import {BitTypeStorageData, cTypeBits, dataLayout, POINTERS, bytesToString, ByteArray} from './memory.js';


export namespace t {

    export interface Name {
        file: string;
        name: string;
    }

    export interface BaseType<Type extends string> {
        type: Type;
        _key: string;
        name?: Name;
    }

    export interface BaseObject<Type extends string> extends BaseType<Type> {
        size: number;
        align: number;
        preferredAlign: number;
        mut: boolean;
        volatile: boolean;
        value?: ByteArray;
    }

    export function getKey(type: Type): string {
        if (!isObject(type)) {
            return type._key;
        }
        let key = type._key;
        if (type.name !== undefined) {
            // this works because both the module and the name cannot have spaces
            key = `#[named ${type.name.file} ${type.name.name}] ${key};`;
        }
        if (type.volatile) {
            key = `volatile ${key}`;
        }
        if (type.mut) {
            key = `mut ${key}`;
        }
        if (type.value !== undefined) {
            key = `${key} #[value ${type.value.join(', ')}]`;
        }
        return key;
    }

    // primitive types

    export interface Never extends BaseType<'never'> {
        // empty
    }

    export const never: Never = {
        type: 'never',
        _key: 'never',
        name: undefined,
    };

    export interface Void extends BaseObject<'void'> {
        // empty
    }

    export const void_: Void = {
        type: 'void',
        _key: 'void',
        name: undefined,
        size: 0,
        align: 1,
        preferredAlign: 1,
        mut: false,
        volatile: false,
    };

    export interface Bool extends BaseObject<'bool'> {
        // empty
    }

    let i1 = dataLayout.getIntegerType(1);
    export const bool: Bool = {
        type: 'bool',
        _key: 'bool',
        name: undefined,
        size: i1.byteSize,
        align: i1.byteAlign,
        preferredAlign: i1.bytePreferredAlign,
        mut: false,
        volatile: false,
    };

    export interface BaseInteger<Type extends string, Signed extends boolean> extends BaseObject<Type> {
        signed: Signed;
        bits: number;
    }

    export type Int = BaseInteger<'int', true>;
    export function int(bits: number): Int {
        let data = dataLayout.getIntegerType(bits);
        return {
            type: 'int',
            _key: `int<${bits}>`,
            name: undefined,
            size: data.byteSize,
            align: data.byteAlign,
            preferredAlign: data.bytePreferredAlign,
            signed: true,
            bits: data.bits,
            mut: false,
            volatile: false,
        };
    }

    export type Uint = BaseInteger<'uint', false>;
    export function uint(bits: number): Uint {
        let data = dataLayout.getIntegerType(bits);
        return {
            type: 'uint',
            _key: `uint<${bits}>`,
            name: undefined,
            size: data.byteSize,
            align: data.byteAlign,
            preferredAlign: data.bytePreferredAlign,
            signed: false,
            bits: data.bits,
            mut: false,
            volatile: false,
        };
    }

    export const char = t.int(8);
    export const int_ = t.int(cTypeBits['int']);
    export const uint_ = t.uint(cTypeBits['int']);
    export const size = t.uint(cTypeBits['size_t']);
    export const ssize = t.int(cTypeBits['ptrdiff_t']);

    export type Integer = Int | Uint;
    export type SignedInteger = Extract<Integer, {signed: true}>;
    export type UnsignedInteger = Extract<Integer, {signed: false}>;

    export type FloatingTypeName = 'float16' | 'float32' | 'float64';

    export interface BaseFloating<Type extends FloatingTypeName> extends BaseObject<Type> {
        bits: number;
    }

    export type Float16 = BaseFloating<'float16'>;
    export type Float32 = BaseFloating<'float32'>;
    export type Float64 = BaseFloating<'float64'>;

    export type Floating = Float16 | Float32 | Float64;

    const FLOAT_TYPE_DATA: {[K in FloatingTypeName]: BitTypeStorageData} = {
        'float16': dataLayout.floatingTypes[16],
        'float32': dataLayout.floatingTypes[32],
        'float64': dataLayout.floatingTypes[64],
    };

    function float<T extends FloatingTypeName>(type: T): BaseFloating<T> {
        let data = FLOAT_TYPE_DATA[type];
        return {
            type,
            _key: type,
            name: undefined,
            size: data.byteSize,
            align: data.byteAlign,
            preferredAlign: data.bytePreferredAlign,
            mut: false,
            volatile: false,
            bits: data.bits,
        };
    }

    export const float16 = float('float16');
    export const float32 = float('float32');
    export const float64 = float('float64');

    export type Number = Integer | Floating;

    export interface Auto extends BaseObject<'auto'> {
        templateParam: ir.Identifier | undefined;
    }

    export const auto: Auto = {
        type: 'auto',
        _key: 'auto',
        name: undefined,
        size: 0,
        align: 0,
        preferredAlign: 0,
        mut: false,
        volatile: false,
        templateParam: undefined,
    };

    export function getAutoForTemplateParam(param: ir.Identifier): Auto {
        let out = structuredClone(auto);
        out.templateParam = param;
        return out;
    }

    export type Primitive = Never | Void | Bool | Number | Auto;
    export type PrimitiveObject = Extract<Primitive, BaseObject<string>>;

    // type property setting

    export function setName<T extends Type>(type: T, file: string, name: string): T {
        let out = deepCopy(type);
        out.name = {file, name};
        return out as T;
    }

    export function setMut<T extends Object>(type: T, mut: boolean): T {
        let out = deepCopy(type);
        out.mut = mut;
        return out;
    }

    export function setVolatile<T extends Object>(type: T, mut: boolean): T {
        let out = deepCopy(type);
        out.mut = mut;
        return out;
    }

    export function setValue<T extends Object>(type: T, value: Value<T>): T {
        let out = deepCopy(type);
        out.value = value.value;
        return out;
    }

    export function mut<T extends Object>(type: T): T {
        return setMut(type, true);
    }

    export function const_<T extends Object>(type: T): T {
        return setMut(type, false);
    }

    export function volatile<T extends Object>(type: T): T {
        return setVolatile(type, true);
    }

    export function nonvolatile<T extends Object>(type: T): T {
        return setVolatile(type, false);
    }

    // non-primitive types

    export interface Pointer extends BaseObject<'pointer'> {
        to: Type;
    }

    export function pointer(type: Type): Pointer {
        return {
            type: 'pointer',
            _key: `(${getKey(type)})*`,
            name: undefined,
            size: POINTERS.size,
            align: POINTERS.align,
            preferredAlign: POINTERS.preferredAlign,
            mut: false,
            volatile: false,
            to: type,
        };
    }

    export type Referenceable = Object | Function;

    export interface Reference extends BaseObject<'reference'> {
        to: Referenceable;
    }

    export function reference(type: Referenceable): Reference {
        return {
            type: 'reference',
            _key: `(${getKey(type)})&`,
            name: undefined,
            size: POINTERS.size,
            align: POINTERS.align,
            preferredAlign: POINTERS.preferredAlign,
            mut: false,
            volatile: false,
            to: type,
        };;
    }

    export interface Array extends BaseObject<'array'> {
        itemSize: number;
        items: Object;
        len: number;
    }

    export function array(items: Object, len: number): Array {
        let itemSize = Math.ceil(items.size / items.align) * items.align;
        return {
            type: 'array',
            _key: `(${getKey(items)})[${len}]`,
            name: undefined,
            size: itemSize * len,
            align: items.align,
            preferredAlign: items.preferredAlign,
            mut: false,
            volatile: false,
            itemSize,
            items,
            len,
        };
    }

    export type Parameter = ir.Parameter;

    export type FunctionReturnType = Object | Never;

    export interface Function extends BaseType<'function'> {
        returnType: FunctionReturnType;
        params: Parameter[];
    }

    export function function_(returnType: FunctionReturnType, params: Parameter[]): Function {
        let key = `(${getKey(returnType)})(${params.map(param => {
            let out = `(${getKey(param.type)})`;
            if (param.name) {
                out += ` ${param.name}`;
            }
            return out;
        })}).join(', ')})`;
        return {
            type: 'function',
            _key: key,
            name: undefined,
            returnType,
            params,
        };;
    }

    export interface StructMember<T extends Object = Object> {
        type: T;
        name?: string;
        value?: ByteArray;
        offset: number;
    };

    export interface Struct extends BaseObject<'struct'> {
        inheritsFrom: StructMember[];
        members: StructMember[];
    }

    export type ParamStructMember = Omit<StructMember, 'offset'>;

    export interface StructLayout {
        members: StructMember[];
        size: number;
        align: number;
        preferredAlign: number;
    }

    function getPermutations<T>(array: T[]): T[][] {
        if (array.length <= 1) {
            return [array];
        }
        let out: T[][] = [];
        for (let i = 0; i < array.length; i++) {
            let current = array[i];
            let remaining = array.slice(0, i).concat(array.slice(i + 1));
            for (let perm of getPermutations(remaining)) {
                out.push([current, ...perm]);
            }
        }
        return out;
    }

    function getStructLayoutNoReorder(members: ParamStructMember[]): StructLayout {
        let out: StructMember[] = [];
        let size = 0;
        let align = 1;
        let preferredAlign = 1;
        for (let member of members) {
            align = Math.max(align, member.type.align);
            preferredAlign = Math.max(preferredAlign, member.type.preferredAlign);
            if (size % member.type.align !== 0) {
                size += (size - member.type.align);
            }
            out.push({
                type: member.type,
                name: member.name,
                value: member.value,
                offset: size,
            });
        }
        return {
            members: out,
            size,
            align,
            preferredAlign,
        };
    }

    export function getStructLayout(members: ParamStructMember[]): StructLayout {
        let out: StructLayout = getStructLayoutNoReorder(members);
        for (let perm of getPermutations(members)) {
            let layout = getStructLayoutNoReorder(perm);
            if (layout.size < out.size) {
                out = layout;
            }
        }
        return out;
    }

    export function struct(inheritsFrom: Object[], members: ParamStructMember[]): Struct {
        members = members.concat(inheritsFrom.map((type, i) => ({type, name: `extends ${i}`})));
        let layout = getStructLayout(members);
        let key = `struct {${layout.members.map(member => {
            let out = `#[offset ${member.offset}] (${getKey(member.type)})`;
            if (member.name !== undefined) {
                out += ` ${member.name}`;
            }
            return out;
        }).join(', ')}}`;
        return {
            type: 'struct',
            _key: key,
            name: undefined,
            size: layout.size,
            align: layout.align,
            preferredAlign: layout.preferredAlign,
            mut: false,
            volatile: false,
            inheritsFrom: layout.members.filter(member => member.name && member.name.startsWith('extends ')) as StructMember<Struct>[],
            members: layout.members.filter(member => !(member.name && member.name.startsWith('extends '))),
        };
    }

    export function structHasHoles(type: Struct): boolean {
        let members = type.members.concat(type.inheritsFrom);
        members.sort((x, y) => x.offset - y.offset)
        let expected = 0;
        for (let member of members) {
            if (member.offset !== expected) {
                return true;
            }
            expected += member.type.size;
        }
        return false;
    }

    export function createStruct(...data: (Object | [Object] | [string, Object] | [string, Object, ByteArray])[]): Struct {
        let inheritsFrom: Object[] = [];
        let members: ParamStructMember[] = [];
        for (let member of data) {
            if (!Array.isArray(member)) {
                inheritsFrom.push(member);
            } else {
                let type: Object;
                let name: string | undefined;
                let value: ByteArray | undefined;
                if (member.length === 1) {
                    type = member[0];
                    name = undefined;
                    value = undefined;
                } else if (member.length === 2) {
                    type = member[1];
                    name = member[0];
                    value = undefined;
                } else {
                    type = member[1];
                    name = member[0];
                    value = member[2];
                }
                members.push({type, name, value});
            }
        }
        return struct(inheritsFrom, members);
    }

    export interface UnionMember {
        name: string;
        type: Object;
    }

    export interface Union extends BaseObject<'union'> {
        members: UnionMember[];
    }

    export function union(members: UnionMember[]): Union {
        members = members.sort((x, y) => {
            if (x.name < y.name) {
                return -1;
            } else if (x.name > y.name) {
                return 1;
            } else {
                throw new Error(`Two union members with the same name`);
            }
        });
        let key = `union {${members.map(member => `(${getKey(member.type)}) ${member.name}`).join(', ')}}`;
        let size = 0;
        let align = 1;
        let preferredAlign = 1;
        for (let member of members) {
            size = Math.max(size, member.type.size);
            align = Math.max(align, member.type.align);
            preferredAlign = Math.max(preferredAlign, member.type.preferredAlign);
        }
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

    export interface Slice extends BaseObject<'slice'> {
        items: Object;
        itemSize: number;
        lenOffset: number;
        ptrOffset: number;
    }

    export function slice(items: Object): Slice {
        let itemSize = Math.ceil(items.size / items.align) * items.align;
        let layout = getStructLayout([{type: size, name: 'len'}, {type: pointer(items), name: 'ptr'}]);
        let lenOffset = (layout.members.find(x => x.name === 'len') as StructMember).offset;
        let ptrOffset = (layout.members.find(x => x.name === 'ptr') as StructMember).offset;
        return {
            type: 'slice',
            _key: `(${getKey(items)})[]`,
            name: undefined,
            size: layout.size,
            align: layout.align,
            preferredAlign: layout.preferredAlign,
            mut: false,
            volatile: false,
            items,
            itemSize,
            lenOffset,
            ptrOffset,
        };
    }

    export const string = t.setName(t.slice(t.char), '', 'string');

    export interface Sum extends BaseObject<'sum'> {
        tagType: Uint;
        members: Object[];
        tagOffset: number;
        valueOffset: number;
    }

    export function sum(members: Object[]): Sum {
        let members2: Object[] = [];
        for (let member of members) {
            if (members2.some(x => getKey(x) === getKey(member))) {
                continue;
            }
            members2.push(member);
        }
        members = members2.sort((x, y) => {
            if (getKey(x) < getKey(y)) {
                return -1;
            } else {
                return 1;
            }
        });
        let key = members.map(member => getKey(member)).join(' | ');
        let tagType = uint(Math.ceil(Math.log2(members.length)));
        let unionSize = 0;
        let unionAlign = 1;
        let unionPreferredAlign = 1;
        for (let member of members) {
            unionSize = Math.max(unionSize, member.size);
            unionAlign = Math.max(unionAlign, member.align);
            unionPreferredAlign = Math.max(unionPreferredAlign, member.align);
        }
        let unionType: Union = {
            type: 'union',
            _key: `#[internal_sum_type_union ${key}]`,
            name: undefined,
            size: unionSize,
            align: unionAlign,
            preferredAlign: unionPreferredAlign,
            mut: false,
            volatile: false,
            members: members.map((member, i) => ({name: '_' + i, type: member})),
        };
        let layout = getStructLayout([{type: tagType}, {type: unionType}]);
        let tagOffset = (layout.members.find(member => member.type === tagType) as StructMember).offset;
        let valueOffset = (layout.members.find(member => member.type === unionType) as StructMember).offset;
        return {
            type: 'sum',
            _key: key,
            name: undefined,
            size: layout.size,
            align: layout.align,
            preferredAlign: layout.preferredAlign,
            mut: false,
            volatile: false,
            tagType,
            members,
            tagOffset,
            valueOffset,
        };
    }

    export function optional(type: Object): Sum {
        return sum([type, void_]);
    }

    export type Derived = Pointer | Reference | Array | Function | Struct | Union | Slice | Sum;
    export type DerivedObject = Extract<Derived, BaseObject<string>>;

    // Never | Void | Bool | Int | Uint | Float16 | Float32 | Float64 | Auto | Pointer | Reference | Array | Function | Struct | Union | Slice | Sum
    export type Type = Primitive | Derived;

    export type Object = Extract<Type, BaseObject<string>>;
    export type NonVoidObject = Exclude<Object, Void>;
    export type NonObject = Exclude<Type, Object>;

    export function eq(x: Type, y: Type): boolean {
        return getKey(x) === getKey(y);
    }

    function indent(value: string): string {
        return value.split('\n').map(line => `    ${line}`).join('\n');
    }

    function _toString(type: Type, depth: number, ignoreName: boolean): string {
        if (type.name !== undefined && !ignoreName) {
            if (depth <= 0) {
                return type.name.name;
            } else {
                return _toString(type, depth - 1, true);
            }
        }
        let out: string;
        switch (type.type) {
            case 'never':
            case 'auto': {
                return type.type;
            } case 'function': {
                return `(${_toString(type.returnType, depth - 1, false)}(${type.params.map(param => {
                    let out = _toString(param.type, depth - 1, false);
                    if (param.name !== undefined) {
                        out += ` ${param.name}`;
                    }
                    return out;
                }).join(', ')}))`;
            } case 'reference': {
                return `${_toString(type, depth - 1, false)}&`;
            }
            case 'void':
            case 'bool':
            case 'float16':
            case 'float32':
            case 'float64': {
                out = type.type;
            } break;
            case 'int':
            case 'uint': {
                out = `${type.type}${type.bits}`;
            } break; case 'pointer': {
                out = `${_toString(type, depth - 1, false)}*`;
            } break; case 'array': {
                out = `${_toString(type, depth - 1, false)}[${type.len}]`;
            } break; case 'struct': {
                out = `struct`;
                if (type.inheritsFrom.length > 0) {
                    out += ` extends ${type.inheritsFrom.map(value => _toString(value.type, depth - 1, false)).join(', ')}`;
                }
                if (type.members.length === 0) {
                    out += ` {}`;
                } else {
                    out += ` {\n`;
                    for (let member of type.members) {
                        out += `    ${indent(_toString(member.type, depth - 1, false))}`;
                        if (member.name !== undefined) {
                            out += ` ${member.name}`;
                        }
                        out += ';\n';
                    }
                    out += '}';
                }
            } break; case 'union': {
                out = `union {\n`;
                for (let member of type.members) {
                    out += `    ${indent(_toString(member.type, depth - 1, false))};\n`;
                }
                out += '}';
            } break; case 'slice': {
                out = `${_toString(type.items, depth - 1, false)}[]`;
            } break; case 'sum': {
                out = type.members.map(value => _toString(value, depth - 1, false)).join('|');
            } break; default: {
                assertNever(type);
            }
        }
        if (type.volatile) {
            out = `volatile ${out}`;
        }
        if (type.mut) {
            out = `mut ${out}`;
        }
        return out;
    }

    export function toString(type: Type, depth: number = 0): string {
        return _toString(type, depth, true);
    }

    export function isObject(type: Type): type is Object {
        return !(type.type === 'never' || type.type === 'reference' || type.type === 'function');
    }

    export function isPrimitive(type: Type): type is Primitive {
        return type.type === 'never' || type.type === 'void' || type.type === 'bool' || type.type === 'int' || type.type === 'uint' || type.type === 'float16' || type.type === 'float32' || type.type === 'float64' || type.type === 'auto';
    }

    export function isFloating(type: Type): type is Floating {
        return type.type === 'float16' || type.type === 'float32' || type.type === 'float64';
    }

    export function add(types: Type[]): Type {
        types = types.filter(type => type.type !== 'never');
        if (types.length === 0) {
            return t.never;
        } else if (types.length === 1) {
            return types[0];
        } else {
            if (types.some(type => type.type === 'function')) {
                throw new Error(`Cannot sum type of types that are mixed between object and function`);
            }
            return t.sum(types as t.Object[]);
        }
    }

    export let methods = new Map<string, ir.AnyFunctionDeclaration[]>();

    export function getMethods(type: Type): ir.AnyFunctionDeclaration[] {
        return methods.get(getKey(type)) ?? [];
    }

    export function addMethod(type: Type, method: ir.AnyFunctionDeclaration): void {
        let key = getKey(type);
        let value = methods.get(key);
        if (value !== undefined) {
            value.push(method);
        } else {
            methods.set(key, [method]);
        }
    }

}

export type Type = t.Type;


export type JSStructValue = {[key: string]: AnyJSValueOfType};

export type AnyJSValueOfType = undefined | boolean | bigint | number | ByteArray | Value | AnyJSValueOfType[] | JSStructValue | {ptr: ByteArray, len: bigint};

export type JSValueOfType<T extends t.Object> =
    T extends t.Void ? undefined :
    T extends t.Bool ? boolean :
    T extends t.Int ? bigint :
    T extends t.Uint ? bigint :
    T extends t.Floating ? number :
    T extends t.Pointer ? ByteArray :
    T extends t.Array ? AnyJSValueOfType[] :
    T extends t.Struct ? {[key: string]: AnyJSValueOfType} :
    T extends t.Union ? ByteArray :
    T extends t.Slice ? AnyJSValueOfType[] :
    T extends t.Sum ? Value :
    never
;

export type WriteJSValueOfType<T extends t.Object> =
    T extends t.Void ? undefined :
    T extends t.Bool ? boolean :
    T extends t.Int ? number | bigint :
    T extends t.Uint ? number | bigint :
    T extends t.Floating ? number :
    T extends t.Pointer ? ByteArray :
    T extends t.Array ? AnyJSValueOfType[] :
    T extends t.Struct ? {[key: string]: AnyJSValueOfType} :
    T extends t.Union ? ByteArray | Value :
    T extends t.Slice ? AnyJSValueOfType[] :
    T extends t.Sum ? Value :
    never
;

function _readValue(type: t.Object, value: ByteArray, offset: number): AnyJSValueOfType {
    switch (type.type) {
        case 'void': {
            return undefined;
        } case 'bool': {
            return Boolean(value.getByte(offset));
        } case 'int': {
            return value.getInt(offset, type.bits);
        } case 'uint': {
            return value.getUint(offset, type.bits);
        } case 'float16': {
            return value.getFloat16(offset);
        } case 'float32': {
            return value.getFloat32(offset);
        } case 'float64': {
            return value.getFloat64(offset);
        } case 'auto': {
            throw new Error(`Cannot read auto`);
        } case 'pointer': {
            return value.slice(offset, offset + POINTERS.size);
        } case 'reference': {
            return value.slice(offset, offset + POINTERS.size);
        } case 'array': {
            let out: AnyJSValueOfType[] = [];
            for (let i = 0; i < type.len; i++) {
                out.push(_readValue(type.items, value, offset + i * type.itemSize));
            }
            return out;
        } case 'struct': {
            let out2: {[key: string]: AnyJSValueOfType} = {};
            for (let member of type.inheritsFrom) {
                if (member.name !== undefined) {
                    Object.assign(out2, _readValue(member.type, value, offset + member.offset));
                }
            }
            for (let member of type.members) {
                if (member.name !== undefined) {
                    out2[member.name] = _readValue(member.type, value, offset + member.offset);
                }
            }
            return out2;
        } case 'union': {
            return value.slice(offset, offset + type.size);
        } case 'slice': {
            let len = Number(value.getUint(offset + type.lenOffset, t.size.bits));
            let data = value.derefAsPointer(offset + type.ptrOffset, type.size);
            let out: AnyJSValueOfType[] = [];
            for (let i = 0; i < len; i++) {
                out.push(_readValue(type.items, data, i * type.itemSize));
            }
            return out;
        } case 'sum': {
            let tagValue = Number(value.getUint(offset + type.tagOffset, type.tagType.bits));
            let outType = type.members[tagValue];
            let outValue =  value.slice(offset + type.valueOffset, offset + type.valueOffset + outType.size);
            return new Value(outType, outValue);
        } default: {
            assertNever(type);
        }
    }
}

function _writeValue(out: ByteArray, offset: number, type: t.Object, value: AnyJSValueOfType): void {
    switch (type.type) {
        case 'void': {
            break;
        } case 'bool': {
            if (typeof value !== 'boolean') {
                throw new Error(`Invalid JS value for writing to CQQ boolean type: '${value}' of type ${typeof value} (expected boolean)`);
            }
            out.setInt(offset, 8, (value as boolean) ? 1n : 0n);
        } break; case 'int': {
            if (!(typeof value === 'number' || typeof value === 'bigint')) {
                throw new Error(`Invalid JS value for writing to CQQ int type: '${value}' of type ${typeof value} (expected number or bigint)`);
            }
            out.setInt(offset, type.bits, BigInt(value));
        } break; case 'uint': {
            if (!(typeof value === 'number' || typeof value === 'bigint')) {
                throw new Error(`Invalid JS value for writing to CQQ uint type: '${value}' of type ${typeof value} (expected number or bigint)`);
            }
            out.setUint(offset, type.bits, BigInt(value));
        } break; case 'float16': {
            if (typeof value !== 'number') {
                throw new Error(`Invalid JS value for writing to CQQ float16 type: '${value}' of type ${typeof value} (expected number)`);
            }
            out.setFloat16(offset, value);
        } break; case 'float32': {
            if (typeof value !== 'number') {
                throw new Error(`Invalid JS value for writing to CQQ float32 type: '${value}' of type ${typeof value} (expected number)`);
            }
            out.setFloat32(offset, value);
        } break; case 'float64': {
            if (typeof value !== 'number') {
                throw new Error(`Invalid JS value for writing to CQQ float64 type: '${value}' of type ${typeof value} (expected number)`);
            }
            out.setFloat64(offset, value);
        } break; case 'auto': {
            throw new Error(`Cannot write auto`);
        } case 'pointer': {
            if (!(value instanceof ByteArray)) {
                throw new Error(`Invalid JS value for writing to CQQ pointer type: '${value}' of type ${typeof value} (expected ByteArray)`);
            }
            out.setSlice(offset, value);
        } break; case 'reference': {
            if (!(value instanceof ByteArray)) {
                throw new Error(`Invalid JS value for writing to CQQ reference type: '${value}' of type ${typeof value} (expected ByteArray)`);
            }
            out.setSlice(offset, value);
        } break; case 'array': {
            for (let i = 0; i < type.len; i++) {
                _writeValue(out, offset + i * type.itemSize, type.items, (value as AnyJSValueOfType[])[i]);
            }
        } break; case 'struct': {
            if (!(typeof value === 'object' && value !== null)) {
                throw new Error(`Invalid JS value for writing to CQQ struct type: '${value}' of type ${typeof value} (expected object)`);
            }
            for (let inheritsMember of type.inheritsFrom) {
                let struct = inheritsMember.type;
                if (struct.type !== 'struct') {
                    throw new Error(`Cannot construct CQQ struct that inherits from a non-struct type`);
                }
                for (let member of struct.members) {
                    if (member.name === undefined) {
                        throw new Error(`Cannot construct CQQ struct with unnamed members`);
                    }
                    if (!(member.name in value)) {
                        throw new Error(`CQQ struct key '${member.name}' is missing in JS initializer`);
                    }
                    let offset = inheritsMember.offset + member.offset;
                    let toWrite = (value as {[key: string]: AnyJSValueOfType})[member.name];
                    _writeValue(out, offset, member.type, toWrite);
                }
            }
            for (let member of type.members) {
                if (member.name === undefined) {
                    throw new Error(`Cannot construct CQQ struct with unnamed members`);
                }
                if (!(member.name in value)) {
                    throw new Error(`CQQ struct key '${member.name}' is missing in JS initializer`);
                }
                let toWrite = (value as {[key: string]: AnyJSValueOfType})[member.name];
                _writeValue(out, member.offset, member.type, toWrite);
            }
        } break; case 'union': {
            if (value instanceof ByteArray) {
                out.setSlice(offset, value);
            } else if (value instanceof Value) {
                _writeValue(out, offset, value.type, value.value);
            } else {
                throw new Error(`Invalid JS value for writing to CQQ union type: '${value}' of type ${typeof value} (expected ByteArray or Value)`);
            }
        } break; case 'slice': {
            throw new Error(`Slices are not supported at compile time yet`);
        } case 'sum': {
            if (!(value instanceof Value)) {
                throw new Error(`Invalid JS value for writing to CQQ union type: '${value}' of type ${typeof value} (expected Value)`);
            }
            let tagValue = type.members.findIndex(member => t.getKey(member) === t.getKey(type));
            if (tagValue === undefined) {
                throw new Error(`Cannot write value of type '${t.toString(value.type)}' to sum type '${t.toString(type)}`);
            }
            out.setUint(offset + type.tagOffset, type.tagType.bits, BigInt(tagValue));
            out.setSlice(offset + type.valueOffset, value.value);
        } break; default: {
            assertNever(type);
        }
    }
}

export class Value<T extends t.Object = t.Object> {

    type: T;
    value: ByteArray;

    constructor(type: T, value: ByteArray) {
        this.type = type;
        this.value = value;
    }

    read<U extends JSValueOfType<T> = JSValueOfType<T>>(): U {
        return _readValue(this.type, this.value, 0) as U;
    }

    write(value: WriteJSValueOfType<T>): void {
        _writeValue(this.value, 0, this.type, value);
    }

    static create<T extends t.Object>(type: T, value: WriteJSValueOfType<T>): Value<T> {
        let out = new Value(type, new ByteArray(type.size));
        out.write(value)
        return out;
    }

    static createFromDeref<T extends t.Object = t.Object>(type: T, data: ByteArray): Value<T> {
        return new Value(type, data.derefAsPointer(0, type.size));
    }

}

export const CQQ_NULL = Value.create(t.void_, undefined);

export function getString(value: AnyJSValueOfType): string {
    return bytesToString(new Uint8Array((value as bigint[]).map(Number)));
}


export namespace metatypes {

    export const name = t.setName(t.createStruct(
        ['module', t.string],
        ['file', t.string],
    ), '', 'type.name');

    export const base = t.setName(t.createStruct(
        ['name', t.optional(t.pointer(name))],
    ), '', 'type.base');

    export const never = t.setName(t.createStruct(
        base,
    ), '', 'type.never');

    export const value = t.setName(t.slice(t.uint(8)), '', 'type.value');

    export const base_object = t.setName(t.createStruct(
        base,
        ['size', t.size],
        ['align', t.size],
        ['preferred_align', t.size],
        ['mut', t.bool],
        ['volatile', t.bool],
        ['value', t.optional(metatypes.value)],
    ), '', 'type.base_object');

    export const void_ = t.setName(t.createStruct(
        base_object,
    ), '', 'type.void');

    export const bool = t.setName(t.createStruct(
        base_object,
    ), '', 'type.bool');

    export const integer = t.setName(t.createStruct(
        base_object,
        ['signed', t.bool],
        ['bits', t.size],
    ), '', 'type.integer');

    export const float = t.setName(t.createStruct(
        base_object,
        ['bits', t.size],
    ), '', 'type.float');

    export const number_literal = t.setName(t.createStruct(
        base_object,
    ), '', 'type.number_literal');

    export const auto = t.setName(t.createStruct(
        base_object,
    ), '', 'type.auto');

    export const number = t.setName(t.sum([integer, float]), '', 'type.number');

    export const primitive_object = t.setName(t.sum([void_, bool, integer, float, number_literal, auto]), '', 'type.primitive_object');
    export const primitive = t.setName(t.sum([never, void_, bool, integer, float, number_literal, auto]), '', 'type.primitive');

    export const pointer = t.setName(t.createStruct(
        base_object,
        ['to', t.pointer(t.void_)],
    ), '', 'type.pointer');

    export const reference = t.setName(t.createStruct(
        base_object,
        ['to', t.pointer(metatypes.object)],
    ), '', 'type.reference');

    export const array = t.setName(t.createStruct(
        base_object,
        ['item_size', t.size],
        ['items', t.pointer(t.void_)],
        ['len', t.size],
    ), '', 'type.array');

    export const parameter = t.setName(t.createStruct(
        ['type', t.pointer(metatypes.object)],
        ['name', t.optional(t.string)],
    ), '', 'type.parameter');

    export const function_ = t.setName(t.createStruct(
        base_object,
        ['return_type', t.pointer(metatypes.object)],
        ['params', t.slice(parameter)],
    ), '', 'type.function');

    export const struct_member = t.setName(t.createStruct(
        ['type', t.pointer(t.void_)],
        ['name', t.optional(t.string)],
        ['value', t.optional(metatypes.value)],
        ['offset', t.size],
    ), '', 'type.struct_member');

    export const struct = t.setName(t.createStruct(
        base_object,
        ['inherits_from', t.slice(struct_member)],
        ['members', t.slice(struct_member)],
    ), '', 'type.struct');

    export const union_member = t.setName(t.createStruct(
        ['name', t.string],
        ['type', t.pointer(t.void_)],
    ), '', 'type.union_member');

    export const union = t.setName(t.createStruct(
        base_object,
        ['members', t.slice(union_member)],
    ), '', 'type.union');

    export const slice = t.setName(t.createStruct(
        base_object,
        ['items', t.pointer(t.void_)],
        ['len_offset', t.size],
        ['ptr_offset', t.size],
    ), '', 'type.slice');

    export const sum = t.setName(t.createStruct(
        base_object,
    ), '', 'type.sum');

    export const derived_object = t.setName(t.sum([pointer, array, struct, union, slice, sum]), '', 'type.derived_object');
    export const derived = t.setName(t.sum([pointer, reference, array, function_, struct, union, slice, sum]), '', 'type.derived');

    export const object = t.setName(t.sum([void_, bool, integer, float, pointer, array, struct, union, slice, sum]), '', 'type.object');
    export const type = t.setName(t.sum([never, void_, bool, integer, float, pointer, reference, array, function_, struct, union, slice, sum]), '', 'type');
    
    // add in the recursive members

    Object.assign(pointer, t.setName(t.createStruct(
        base_object,
        ['to', t.pointer(metatypes.type)],
    ), '', 'type.pointer'));

    Object.assign(array, t.setName(t.createStruct(
        base_object,
        ['item_size', t.size],
        ['items', t.pointer(metatypes.object)],
        ['len', t.size],
    ), '', 'type.array'));

    Object.assign(struct_member, t.setName(t.createStruct(
        ['type', t.pointer(metatypes.object)],
        ['name', t.optional(t.string)],
        ['value', t.optional(metatypes.value)],
        ['offset', t.size],
    ), '', 'type.struct_member'));

    Object.assign(union_member, t.setName(t.createStruct(
        ['name', t.string],
        ['type', t.pointer(metatypes.type)],
    ), '', 'type.union_member'));

    Object.assign(slice, t.setName(t.createStruct(
        base_object,
        ['items', t.pointer(metatypes.object)],
        ['len_offset', t.size],
        ['ptr_offset', t.size],
    ), '', 'type.slice'));

    function _readType(type: t.Struct, data: JSStructValue): Type {
        // `out2` instead of `out` because `out` will be specifically for objects
        let out2: Type;
        if (type === metatypes.never) {
            out2 = t.never;
        } else if (type === metatypes.reference) {
            out2 = readType(Value.createFromDeref(metatypes.type, data.to as ByteArray));
        } else if (type === metatypes.function_) {
            throw new Error('no reading function types');
        } else {
            let out: t.Object;
            throw new Error('no reading object types');
            out2 = out;
        }
        if (data.name !== undefined) {
            let file = getString((data.name as JSStructValue).file);
            let name = getString((data.name as JSStructValue).name);
            out2 = t.setName(out2, file, name);
        }
    }

    export function readType(fullValue: Value): Type {
        if (fullValue.type.type !== 'sum') {
            throw new Error(`Cannot read value not of sum type as type`);
        }
        let wrappedValue = (fullValue as Value<t.Sum>).read<Value<t.Struct>>();
        let type = wrappedValue.type;
        let data = wrappedValue.read();
        return _readType(type, data);
    }

    export function getTypeValue(type: Type): Value {

    }

}

// export function createObjectType(metaType: t.Struct, type: t.Object, data: {[key: string]: AnyJSValueOfType}): Value {
//     return value(metaType, {
//         'size': value(t.size, type.size),
//         'align': value(t.size, type.align),
//         'preferred_align': value(t.size, type.preferredAlign),
//         'mut': value(t.bool, type.mut),
//         'volatile': value(t.bool, type.volatile),
//         'value': type.value !== undefined ? new Value(metatypes.value, type.value) : undefined,
//         ...data,
//     });
// }


export interface BaseToken<Type extends string> {
    type: Type;
    pos: Position;
}

export interface SymbolToken<T extends CQQSymbol = CQQSymbol> extends BaseToken<'symbol'> {
    value: T;
}

export interface IdentifierToken extends BaseToken<'identifier'> {
    name: string;
}

export interface KeywordToken<T extends Keyword = Keyword> extends BaseToken<'keyword'> {
    value: T;
}

export interface NumberLiteralToken extends BaseToken<'number-literal'> {
    value: Value;
    raw: string;
}

export interface StringLiteralToken extends BaseToken<'string-literal'> {
    value: Value;
    raw: string;
}

export type Token = SymbolToken | IdentifierToken | KeywordToken | NumberLiteralToken | StringLiteralToken;

export const STRING_TOKEN_NAMES: {[K in Token['type']]: string} = {
    'symbol': 'symbol',
    'identifier': 'identifier',
    'keyword': 'keyword',
    'number-literal': 'number-literal',
    'string-literal': 'string literal',
};

export function getTokenRaw(token: Token): string {
    if (token.type === 'identifier') {
        return token.name;
    } else if (token.type === 'number-literal' || token.type === 'string-literal') {
        return token.raw;
    } else {
        return token.value;
    }
}

export function tokenToString(token: Token | EOF): string {
    if (token === EOF) {
        return `end of file`;
    } else {
        return `${STRING_TOKEN_NAMES[token.type]} ${getTokenRaw(token)}`;
    }
}


export namespace ir {

    // core nodes

    export interface BaseNode<Kind extends string> {
        pos: Position;
        kind: Kind;
    }

    export interface BaseExpression<Kind extends string> extends BaseNode<Kind> {
        type: Type;
    }

    export interface Identifier extends BaseNode<'identifier'> {
        name: string;
    }

    // primary expressions

    export interface Reference extends BaseExpression<'reference'> {
        value: Declaration;
    }

    export interface Value extends BaseExpression<'value'> {
        value: (typeof import('./types.js'))['Value'] extends new (...args: any[]) => infer T ? T : never;
    }

    // operators

    export type MemberOperator = '.' | '::';

    export interface Member extends BaseExpression<'member'> {
        op: MemberOperator;
        value: Expression;
        member: Identifier;
    }

    export interface Call extends BaseExpression<'call'> {
        func: Expression;
        args: (Expression | undefined)[];
    }

    // blocks

    export interface Block extends BaseExpression<'block'> {
        scope: Scope;
        data: Expression[];
    }

    // declarations

    export interface Parameter extends BaseNode<'parameter'> {
        type: t.Object;
        name: Identifier | undefined;
        defaultValue: Expression | undefined;
    }

    export interface AttributeData {
        const: boolean;
    }

    export const DEFAULT_ATTRIBUTES: AttributeData = {
        const: false,
    };

    export interface BaseDeclaration<Kind extends string> extends BaseExpression<Kind> {
        scope: Scope;
        name: Identifier;
        attributes: AttributeData;
    }

    export interface VariableDeclaration extends BaseDeclaration<'variable-declaration'> {
        type: t.Object;
        value: Expression | undefined;
    }

    export interface TemplateVariableDeclaration extends BaseDeclaration<'template-variable-declaration'> {
        templateParams: Parameter[];
        varType: Token[];
        varValue: Token[] | undefined;
    }

    export type AnyVariableDeclaration = VariableDeclaration | TemplateVariableDeclaration;

    export interface FunctionDeclaration extends BaseDeclaration<'function-declaration'> {
        type: t.Function;
        returnType: t.FunctionReturnType;
        params: Parameter[];
        data: Expression[];
    }

    export interface TemplateFunctionDeclaration extends BaseDeclaration<'template-function-declaration'> {
        templateParams: Parameter[];
        returnType: Token[];
        params: Token[][];
        value: Token[];
    }

    export type AnyFunctionDeclaration = FunctionDeclaration | TemplateFunctionDeclaration;

    export type Declaration = VariableDeclaration | FunctionDeclaration;
    export type TemplateDeclaration = TemplateVariableDeclaration | TemplateFunctionDeclaration;
    export type AnyDeclaration = Declaration | TemplateDeclaration;

    // control flow

    export interface If extends BaseExpression<'if'> {
        condition: Expression;
        ifTrue: Block;
        ifFalse: Block | If | undefined;
    }

    export interface Loop extends BaseExpression<'loop'> {
        data: Block;
    }

    export interface While extends BaseExpression<'while'> {
        condition: Expression;
        data: Block;
    }

    export interface ForIn extends BaseExpression<'for-in'> {
        variable: VariableDeclaration;
        iterator: Expression;
        data: Block;
    }

    export interface Break extends BaseExpression<'break'> {
        value: Expression | undefined;
    }

    export interface Continue extends BaseExpression<'continue'> {
        // empty
    }

    export interface Return extends BaseExpression<'return'> {
        value: (Omit<Expression, 'type'> & {type: t.FunctionReturnType}) | undefined;
    }

    // used while parsing but not in the main tree

    export interface KeywordArgument extends BaseNode<'keyword-argument'> {
        name: Identifier;
        value: Expression;
    }

    export type Argument = Expression | KeywordArgument;

    // combined types

    export type Expression = Reference | Value | Member | Call | Block | AnyDeclaration | If | Loop | While | ForIn | Break | Continue | Return;

    export type Node = Identifier | Expression | Parameter | KeywordArgument;

    // scopes

    export type ScopeDeclarationData = AnyVariableDeclaration[] | AnyFunctionDeclaration[];

    export class Scope {

        parent: Scope | undefined;
        variables: Map<string, AnyVariableDeclaration[]>;
        doneTemplateVariables: Map<string, VariableDeclaration>;
        functions: Map<string, AnyFunctionDeclaration[]>;
        doneTemplateFunctions: Map<string, FunctionDeclaration>;

        constructor(parent?: Scope) {
            this.parent = parent;
            this.variables = new Map();
            this.doneTemplateVariables = new Map();
            this.functions = new Map();
            this.doneTemplateFunctions = new Map();
        }

        get(name: string): ScopeDeclarationData | undefined {
            let value: ScopeDeclarationData | undefined = this.variables.get(name);
            if (value !== undefined) {
                return value;
            }
            value = this.functions.get(name);
            if (value !== undefined) {
                return value;
            }
            if (this.parent) {
                return this.parent.get(name);
            } else {
                return undefined;
            }
        }

        addVariable(name: string, value: AnyVariableDeclaration): void {
            let old = this.variables.get(name);
            if (old !== undefined) {
                old.push(value);
            } else {
                this.variables.set(name, [value]);
            }
        }

        getDoneTemplateVariable(name: string): VariableDeclaration | undefined {
            let value = this.doneTemplateVariables.get(name);
            if (value) {
                return value;
            } else if (this.parent) {
                return this.parent.getDoneTemplateVariable(name);
            } else {
                return undefined;
            }
        }

        addDoneTemplateVariable(name: string, value: VariableDeclaration): void {
            this.doneTemplateVariables.set(name, value);
        }

        addFunction(name: string, value: AnyFunctionDeclaration): void {
            let old = this.functions.get(name);
            if (old !== undefined) {
                old.push(value);
            } else {
                this.functions.set(name, [value]);
            }
        }

        getDoneTemplateFunction(name: string): FunctionDeclaration | undefined {
            let value = this.doneTemplateFunctions.get(name);
            if (value) {
                return value;
            } else if (this.parent) {
                return this.parent.getDoneTemplateFunction(name);
            } else {
                return undefined;
            }
        }

        addDoneTemplateFunction(name: string, value: FunctionDeclaration): void {
            this.doneTemplateFunctions.set(name, value);
        }

    }

}
