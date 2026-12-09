
import {addExtension} from 'cbor-x';

import {assertNever, indent, DEEP_COPY_SYMBOL, deepCopy, Position, EOF, CQQSymbol, Keyword} from './base.js';
import {BitTypeStorageData, cTypeBits, dataLayout, POINTERS, stringToBytes, bytesToString, ByteArray} from './memory.js';


export namespace t {

    // base types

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

    export const char = t.uint(8);
    export const int_ = t.int(cTypeBits['int']);
    export const uint_ = t.uint(cTypeBits['int']);
    export const size = t.uint(cTypeBits['size_t']);
    export const ssize = t.int(cTypeBits['ptrdiff_t']);

    export type FloatingTypeName = 'float16' | 'float32' | 'float64';

    export interface BaseFloating<Type extends FloatingTypeName> extends BaseObject<Type> {
        bits: number;
    }

    export type Float16 = BaseFloating<'float16'>;
    export type Float32 = BaseFloating<'float32'>;
    export type Float64 = BaseFloating<'float64'>;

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

    export interface Auto extends BaseObject<'auto'> {
        // templateParam: ir.Identifier | undefined;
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
        // templateParam: undefined,
    };

    // export function getAutoForTemplateParam(param: ir.Identifier): Auto {
    //     let out = structuredClone(auto);
    //     out.templateParam = param;
    //     return out;
    // }

    // non-primitive types

    export interface Pointer<T extends HasAddress = HasAddress> extends BaseObject<'pointer'> {
        to: T;
    }

    export function pointer<T extends HasAddress>(type: T): Pointer<T> {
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

    export interface Reference<T extends HasAddress = HasAddress> extends BaseObject<'reference'> {
        to: T;
    }

    export function reference<T extends HasAddress = HasAddress>(type: T): Reference<T> {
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

    export interface Array<T extends Object = Object> extends BaseObject<'array'> {
        itemSize: number;
        items: T;
        len: number;
    }

    export function array<T extends Object>(items: T, len: number): Array<T> {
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

    export interface Function extends BaseType<'function'> {
        returnType: Returnable;
        params: Parameter[];
    }

    function getParamsKey(params: Parameter[]): string {
        return params.map(param => {
            let out = `(${getKey(param.type)})`;
            if (param.name) {
                out += ` ${param.name}`;
            }
            return out;
        }).join(', ');
    }

    export function function_(returnType: Returnable, params: Parameter[]): Function {
        let key = `(${getKey(returnType)})(${getParamsKey(params)})`;
        return {
            type: 'function',
            _key: key,
            name: undefined,
            returnType,
            params,
        };;
    }

    export interface StructMember<T extends Object = Object, Name extends string | undefined = string | undefined> {
        type: T;
        name: Name;
        value: ByteArray | undefined;
        offset: number;
    };

    export type StructTypeInferenceData = {[key: string]: Object};

    export interface Struct<T extends StructTypeInferenceData = StructTypeInferenceData> extends BaseObject<'struct'> {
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
        members = members.concat(inheritsFrom.map((type, i) => {
            return {
                type,
                name: `extends ${i}`,
                value: undefined,
            };
        }));
        let layout = getStructLayout(members);
        let key = `struct {${layout.members.map(member => {
            let out = `${member.offset} (${getKey(member.type)})`;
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

    type CreateStructParam = Struct | [Object] | [string, Object] | [string, Object, ByteArray];

    type ConvertCreateStructParam<Param extends CreateStructParam> =
        Param extends Struct<infer Data extends StructTypeInferenceData> ? Data :
        Param extends [infer T extends Object] ? {} :
        Param extends [infer Name extends string, infer T extends Object] ? {[K in Name]: T} :
        Param extends [infer Name extends string, infer T extends Object, ByteArray] ? {[K in Name]: T} :
        never
    ;

    type ConvertCreateStructParams<T extends CreateStructParam[]> = T extends readonly [infer Head extends CreateStructParam, ...infer Tail extends CreateStructParam[]] ? ConvertCreateStructParam<Head> & ConvertCreateStructParams<Tail> : {};

    export function createStruct<T extends CreateStructParam[]>(data: T): Struct<ConvertCreateStructParams<T>> {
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

    export interface Slice<T extends Object = Object> extends BaseObject<'slice'> {
        items: T;
        itemSize: number;
        lenOffset: number;
        ptrOffset: number;
    }

    let sliceLayout = getStructLayout([
        {
            type: size,
            name: 'len',
            value: undefined,
        },
        {
            type: pointer(t.void_),
            name: 'ptr',
            value: undefined,
        },
    ]);
    let sliceLenOffset = (sliceLayout.members.find(x => x.name === 'len') as StructMember).offset;
    let slicePtrOffset = (sliceLayout.members.find(x => x.name === 'ptr') as StructMember).offset;;

    export function slice<T extends Object>(items: T): Slice<T> {
        let itemSize = Math.ceil(items.size / items.align) * items.align;
        return {
            type: 'slice',
            _key: `(${getKey(items)})[]`,
            name: undefined,
            size: sliceLayout.size,
            align: sliceLayout.align,
            preferredAlign: sliceLayout.preferredAlign,
            mut: false,
            volatile: false,
            items,
            itemSize,
            lenOffset: sliceLenOffset,
            ptrOffset: slicePtrOffset,
        };
    }

    export const string = t.setName(t.slice(t.char), '', 'string');
    export type String = Slice<Uint>;

    export interface Sum<T extends Object[] = Object[]> extends BaseObject<'sum'> {
        tagType: Uint;
        members: Object[];
        tagOffset: number;
        valueOffset: number;
    }

    export function sum<T extends Object[] = Object[]>(members: T): Sum<T> {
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
        }) as T;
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
        let layout = getStructLayout([
            {
                type: tagType,
                name: undefined,
                value: undefined,
            },
            {
                type: unionType,
                name: undefined,
                value: undefined,
            },
        ]);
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

    export type Optional<T extends Object> = Sum<[Void, T]>;
    export function optional<T extends Object>(type: T): Optional<T> {
        return sum([void_, type]);
    }

    export interface Template extends BaseType<'template'> {
        decl: ir.TemplateVariableDeclaration;
    }

    export function template(decl: ir.TemplateVariableDeclaration): Template {
        let key = `template <${getParamsKey(decl.templateParams)}> ${tokensToRawString(decl.varType)}`;
        return {
            type: 'template',
            _key: key,
            name: undefined,
            decl,
        };
    }

    export interface TemplateFunction extends BaseType<'template-function'> {
        decl: ir.TemplateFunctionDeclaration;
    }

    export function templateFunction(decl: ir.TemplateFunctionDeclaration): TemplateFunction {
        let key = `template <${getParamsKey(decl.templateParams)}> ${tokensToRawString(decl.returnType)}(${decl.params.map(tokensToRawString).join(' #[param_sep] ')})`;
        return {
            type: 'template-function',
            _key: key,
            name: undefined,
            decl,
        };
    }
    
    export type OverloadType = Object | Function | Template | TemplateFunction;

    export interface Overload extends BaseType<'overload'> {
        types: OverloadType[];
    }

    export function overload(types: OverloadType[]): Overload {
        let key = types.map(x => `#[overload ${getKey(x)}]`).join(' ');
        return {
            type: 'overload',
            _key: key,
            name: undefined,
            types,
        };
    }

    export type Integer = Int | Uint;
    export type Floating = Float16 | Float32 | Float64;
    export type Number = Integer | Floating;

    export type Primitive = Never | Void | Bool | Number | Auto;
    export type PrimitiveObject = Void | Bool | Number | Auto;


    export type Derived = Pointer | Reference | Array | Function | Struct | Union | Slice | Sum | Template | TemplateFunction | Overload;
    export type DerivedObject = Pointer | Reference | Array | Struct | Union | Slice | Sum;

    // Never | Void | Bool | Int | Uint | Float16 | Float32 | Float64 | Auto | Pointer | Reference | Array | Function | Struct | Union | Slice | Sum
    export type Type = Primitive | Derived;

    export type Object = PrimitiveObject | DerivedObject;
    export type NonVoidObject = Exclude<Object, Void>;
    export type NonObject = Exclude<Type, Object>;

    export type HasAddress = Object | Function;
    export type Returnable = Object | Never;

    export function eq(x: Type, y: Type): boolean {
        return getKey(x) === getKey(y);
    }

    function _paramsToString(params: Parameter[], depth: number): string {
        return params.map(param => {
            let out = _toString(param.type, depth - 1, false);
            if (param.name !== undefined) {
                out += ` ${param.name}`;
            }
            return out;
        }).join(', ');
    }

    function _toString(type: Type, depth: number, ignoreName: boolean): string {
        if (type.name !== undefined && !ignoreName) {
            if (depth <= 0) {
                return type.name.name;
            } else {
                return _toString(type, depth - 1, true);
            }
        }
        let out = ((): string => {
            switch (type.type) {
                case 'never':
                case 'auto':
                    return type.type;
                case 'function':
                    return `(${_toString(type.returnType, depth - 1, false)}(${type.params.map(param => {

                    }).join(', ')}))`;
                case 'reference':
                    return `${_toString(type, depth - 1, false)}&`;
                case 'void':
                case 'bool':
                case 'float16':
                case 'float32':
                case 'float64':
                    return type.type;
                case 'int':
                case 'uint':
                    return `${type.type}${type.bits}`;
                case 'pointer':
                    return `${_toString(type, depth - 1, false)}*`;
                case 'array':
                    return `${_toString(type, depth - 1, false)}[${type.len}]`;
                case 'struct': {
                    let out = `struct`;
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
                    return out;
                }
                case 'union': {
                    let out = `union {\n`;
                    for (let member of type.members) {
                        out += `    ${indent(_toString(member.type, depth - 1, false))};\n`;
                    }
                    out += '}';
                    return out;
                }
                case 'slice':
                    return `${_toString(type.items, depth - 1, false)}[]`;
                case 'sum':
                    return type.members.map(value => _toString(value, depth - 1, false)).join('|');
                case 'template': {
                    let decl = type.decl;
                    return `template <${_paramsToString(decl.templateParams, depth)}> ${tokensToRawString(decl.varType)}`;
                }
                case 'template-function': {
                    let decl = type.decl;
                    return `template <${_paramsToString(decl.templateParams, depth)}> ${tokensToRawString(decl.returnType)} (${decl.params.map(tokensToRawString).join(', ')})`;
                }
                case 'overload':
                    return type.types.map(x => `(${_toString(x, depth - 1, false)})`).join(' & ');
                default:
                    assertNever(type);
            }
        })();
        if (t.isObject(type)) {
            if (type.volatile) {
                out = `volatile ${out}`;
            }
            if (type.mut) {
                out = `mut ${out}`;
            }
        }
        return out;
    }

    export function toString(type: Type, depth: number = 0): string {
        return _toString(type, depth, true);
    }

    export function isInteger(type: Type): type is Integer {
        return type.type === 'int' || type.type === 'uint';
    }

    export function isFloating(type: Type): type is Floating {
        return type.type === 'float16' || type.type === 'float32' || type.type === 'float64';
    }
    
    export function isNumber(type: Type): type is Number {
        return type.type === 'int' || type.type === 'uint' || type.type === 'float16' || type.type === 'float32' || type.type === 'float64';
    }

    export function isPrimitive(type: Type): type is Primitive {
        return type.type === 'never' || type.type === 'void' || type.type === 'bool' || type.type === 'int' || type.type === 'uint' || type.type === 'float16' || type.type === 'float32' || type.type === 'float64' || type.type === 'auto';
    }

    export function isPrimitiveObject(type: Type): type is PrimitiveObject {
        return type.type === 'void' || type.type === 'bool' || type.type === 'int' || type.type === 'uint' || type.type === 'float16' || type.type === 'float32' || type.type === 'float64' || type.type === 'auto';
    }

    export function isDerived(type: Type): type is Derived {
        return type.type === 'pointer' || type.type === 'reference' || type.type === 'array' || type.type === 'function' || type.type === 'struct' || type.type === 'union' || type.type === 'slice' || type.type === 'sum';
    }

    export function isDerivedObject(type: Type): type is DerivedObject {
        return type.type === 'pointer' || type.type === 'reference' || type.type === 'array' || type.type === 'struct' || type.type === 'union' || type.type === 'slice' || type.type === 'sum';
    }

    export function isObject(type: Type): type is Object {
        return !(type.type === 'never' || type.type === 'function');
    }

    export function isNonVoidObject(type: Type): type is Object {
        return !(type.type === 'never' || type.type === 'function' || type.type === 'void');
    }

    export function isHasAddress(type: Type): type is HasAddress {
        return !(type.type === 'never');
    }

    export function isReturnable(type: Type): type is Returnable {
        return !(type.type === 'function');
    }

    export function add(types: Type[]): Type {
        types = types.flatMap(type => {
            if (type.type === 'sum' && type.name === undefined) {
                return type.members;
            } else {
                return type;
            }
        });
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
        let methodList = methods.get(key);
        if (methodList !== undefined) {
            methodList.push(method);
        } else {
            methods.set(key, [method]);
        }
    }

}

export type Type = t.Type;


type JSValueOfSumType<T extends t.Object[]> = T extends [...infer Head extends t.Object[], infer Tail extends t.Object] ? JSValueOfSumType<Head> | {tag: Head['length'], type: Tail, value: JSValueOfType<Tail>} : never;

export type JSValueOfType<T extends t.Object> =
    T extends t.Void ? undefined :
    T extends t.Bool ? boolean :
    T extends t.Int ? bigint :
    T extends t.Uint ? bigint :
    T extends t.Floating ? number :
    T extends t.Pointer ? Value<T> :
    T extends t.Reference ? Value<T> :
    T extends t.Array<infer Items extends t.Object> ? JSValueOfType<Items>[] :
    T extends t.Struct<infer Data extends t.StructTypeInferenceData> ? {[K in keyof Data]: JSValueOfType<Data[K]>} :
    T extends t.Union ? ByteArray :
    T extends t.Slice<infer Items extends t.Object> ? JSValueOfType<Items>[] :
    T extends t.Sum<infer Members extends t.Object[]> ? JSValueOfSumType<Members> :
    never
;

type WriteJSValueOfSumType<T extends t.Object[]> = T extends [...infer Head extends t.Object[], infer Tail extends t.Object] ? WriteJSValueOfSumType<Head> | {tag: Head['length'], type: Tail, value: WriteJSValueOfType<Tail>} : never;

export type WriteJSValueOfType<T extends t.Object> =
    T extends t.Void ? undefined :
    T extends t.Bool ? boolean :
    T extends t.Int ? number | bigint :
    T extends t.Uint ? number | bigint :
    T extends t.Floating ? number :
    T extends t.Pointer ? Value<T> :
    T extends t.Reference ? Value<T> :
    T extends t.Array<infer Items extends t.Object> ? WriteJSValueOfType<Items>[] :
    T extends t.Struct<infer Data extends t.StructTypeInferenceData> ? {[K in keyof Data]: WriteJSValueOfType<Data[K]>} :
    T extends t.Union ? ByteArray :
    T extends t.Slice<infer Items extends t.Object> ? WriteJSValueOfType<Items>[] :
    T extends t.Sum<infer Members extends t.Object[]> ? WriteJSValueOfSumType<Members> :
    never
;

function _readValue(type: t.Object, value: ByteArray, offset: number): unknown {
    switch (type.type) {
        case 'void':
            return undefined;
        case 'bool':
            return Boolean(value.getByte(offset));
        case 'int':
            return value.getInt(offset, type.bits);
        case 'uint':
            return value.getUint(offset, type.bits);
        case 'float16':
            return value.getFloat16(offset);
        case 'float32':
            return value.getFloat32(offset);
        case 'float64':
            return value.getFloat64(offset);
        case 'auto':
            throw new Error(`Cannot read auto`);
        case 'pointer':
            return new Value(type, value.slice(offset, offset + POINTERS.size));
        case 'reference':
            return new Value(type, value.slice(offset, offset + POINTERS.size));
        case 'array': {
            let out: unknown[] = [];
            for (let i = 0; i < type.len; i++) {
                out.push(_readValue(type.items, value, offset + i * type.itemSize));
            }
            return out;
        }
        case 'struct': {
            let out: {[key: string]: unknown} = {};
            for (let member of type.inheritsFrom) {
                if (member.name !== undefined) {
                    Object.assign(out, _readValue(member.type, value, offset + member.offset));
                }
            }
            for (let member of type.members) {
                if (member.name !== undefined) {
                    out[member.name] = _readValue(member.type, value, offset + member.offset);
                }
            }
            return out;
        }
        case 'union':
            return value.slice(offset, offset + type.size);
        case 'slice': {
            let len = Number(value.getUint(offset + type.lenOffset, t.size.bits));
            let data = value.derefAsPointer(offset + type.ptrOffset, type.size);
            let out: unknown[] = [];
            for (let i = 0; i < len; i++) {
                out.push(_readValue(type.items, data, i * type.itemSize));
            }
            return out;
        }
        case 'sum': {
            let tagValue = Number(value.getUint(offset + type.tagOffset, type.tagType.bits));
            let outType = type.members[tagValue];
            return {
                tag: tagValue,
                type: outType,
                value: _readValue(outType, value, type.valueOffset),
            };
        }
        default:
            assertNever(type);
    }
}

function _writeValue(out: ByteArray, offset: number, type: t.Object, value: unknown): void {
    switch (type.type) {
        case 'void':
            break;
        case 'bool':
            if (typeof value !== 'boolean') {
                throw new Error(`Invalid JS value for writing to CQQ boolean type: '${value}' of type ${typeof value} (expected boolean)`);
            }
            out.setInt(offset, 8, (value as boolean) ? 1n : 0n);
            break;
        case 'int':
            if (!(typeof value === 'number' || typeof value === 'bigint')) {
                throw new Error(`Invalid JS value for writing to CQQ int type: '${value}' of type ${typeof value} (expected number or bigint)`);
            }
            out.setInt(offset, type.bits, BigInt(value));
            break;
        case 'uint':
            if (!(typeof value === 'number' || typeof value === 'bigint')) {
                throw new Error(`Invalid JS value for writing to CQQ uint type: '${value}' of type ${typeof value} (expected number or bigint)`);
            }
            out.setUint(offset, type.bits, BigInt(value));
            break;
        case 'float16':
            if (typeof value !== 'number') {
                throw new Error(`Invalid JS value for writing to CQQ float16 type: '${value}' of type ${typeof value} (expected number)`);
            }
            out.setFloat16(offset, value);
            break;
        case 'float32':
            if (typeof value !== 'number') {
                throw new Error(`Invalid JS value for writing to CQQ float32 type: '${value}' of type ${typeof value} (expected number)`);
            }
            out.setFloat32(offset, value);
            break;
        case 'float64':
            if (typeof value !== 'number') {
                throw new Error(`Invalid JS value for writing to CQQ float64 type: '${value}' of type ${typeof value} (expected number)`);
            }
            out.setFloat64(offset, value);
            break;
        case 'auto':
            throw new Error(`Cannot write auto`);
        case 'pointer':
            if (!(value instanceof Value)) {
                throw new Error(`Invalid JS value for writing to CQQ pointer type: '${value}' of type ${typeof value} (expected Value)`);
            }
            out.set(offset, value.value);
            break;
        case 'reference':
            if (!(value instanceof Value)) {
                throw new Error(`Invalid JS value for writing to CQQ reference type: '${value}' of type ${typeof value} (expected Value)`);
            }
            out.set(offset, value.value);
            break;
        case 'array': {
            if (!Array.isArray(value)) {
                throw new Error(`Invalid JS value for writing to CQQ array type: '${value}' of type ${typeof value} (expected array)`);
            }
            for (let i = 0; i < type.len; i++) {
                _writeValue(out, offset + i * type.itemSize, type.items, value[i]);
            }            
        } break;
        case 'struct': {
            if (!(typeof value === 'object' && value !== null)) {
                throw new Error(`Invalid JS value for writing to CQQ struct type: '${value}' of type ${typeof value} (expected object)`);
            }
            let value2 = value as {[key: string]: unknown};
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
                    let toWrite = value2[member.name];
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
                let toWrite = value2[member.name];
                _writeValue(out, member.offset, member.type, toWrite);
            }
        } break;
        case 'union':
            if (value instanceof ByteArray) {
                out.set(offset, value);
            } else if (value instanceof Value) {
                _writeValue(out, offset, value.type, value.value);
            } else {
                throw new Error(`Invalid JS value for writing to CQQ union type: '${value}' of type ${typeof value} (expected ByteArray or Value)`);
            }
            break;
        case 'slice': {
            if (!Array.isArray(value)) {
                throw new Error(`Invalid JS value for writing to CQQ slice type: '${value}' of type ${typeof value} (expected array)`);
            }
            let data = new ByteArray(type.itemSize * value.length);
            for (let i = 0; i < value.length; i++) {
                _writeValue(data, i * type.itemSize, type.items, value[i]);
            }
            out.setUint(type.lenOffset, t.size.bits, BigInt(value.length));
            out.set(type.ptrOffset, data.getPointerTo(0));
        } break;
        case 'sum': {
            if (!(value instanceof Value)) {
                throw new Error(`Invalid JS value for writing to CQQ union type: '${value}' of type ${typeof value} (expected Value)`);
            }
            let tagValue = type.members.findIndex(member => t.getKey(member) === t.getKey(type));
            if (tagValue === undefined) {
                throw new Error(`Cannot write value of type '${t.toString(value.type)}' to sum type '${t.toString(type)}`);
            }
            out.setUint(offset + type.tagOffset, type.tagType.bits, BigInt(tagValue));
            out.set(offset + type.valueOffset, value.value);
        } break;
        default:
            assertNever(type);
    }
}

export class Value<T extends t.Object = t.Object> {

    type: T;
    value: ByteArray;

    constructor(type: T, value: ByteArray) {
        this.type = type;
        this.value = value;
    }

    read(): JSValueOfType<T> {
        return _readValue(this.type, this.value, 0) as JSValueOfType<T>;
    }

    write(value: WriteJSValueOfType<T>): void {
        _writeValue(this.value, 0, this.type, value);
    }

    static create<T extends t.Object>(type: T, value: WriteJSValueOfType<T>): Value<T> {
        let out = new Value(type, new ByteArray(type.size));
        out.write(value)
        return out;
    }

    getPointerTo(): Value<t.Pointer<T>> {
        return new Value(t.pointer(this.type), this.value.getPointerTo(0));
    }

    getReferenceTo(): Value<t.Reference<T>> {
        return new Value(t.reference(this.type), this.value.getPointerTo(0));
    }

    deref<T extends t.Object>(this: Value<t.Pointer<T> | t.Reference<T>>): Value<T> {
        return new Value(this.type.to, this.value.derefAsPointer(0, this.type.to.size));
    }

    readAsOtherSumType<T extends t.Sum, U extends T>(this: Value<T>, to: U): JSValueOfSumType<U['members']> {
        let value = this.read();
        for (let i = 0; i < to.members.length; i++) {
            if (t.eq(value.type, to.members[i])) {
                return {
                    tag: i,
                    type: value.type,
                    value: value.value,
                } as JSValueOfSumType<U['members']>;
            }
        }
        throw new Error(`Cannot convert (for reading) value of sum type '${t.toString(value.type)}' to sum type '${t.toString(to)}'`);
    }

    static createAsOtherSumType<T extends t.Sum, U extends T>(type: T, value: WriteJSValueOfType<T>, to: U): Value<U> {
        for (let i = 0; i < to.members.length; i++) {
            if (t.eq(value.type, to.members[i])) {
                return this.create(to, {
                    tag: i,
                    type: value.type,
                    value: value.value,
                } as WriteJSValueOfType<U>);
            }
        }
        throw new Error(`Cannot convert (for writing) value of sum type '${t.toString(value.type)}' to sum type '${t.toString(to)}'`);
    }

}

addExtension({
    Class: Value,
    tag: 1366413665,
    encode(value, encode) {
        return encode([value.type, value.value]);
    },
    decode(data: any) {
        return new Value(data[0], data[1]);
    },
});

export type RealValue<T extends t.Object = t.Object> = Value<T>;
export const RealValue = Value;

export const NULL_VALUE = Value.create(t.void_, undefined);

export function readString(str: bigint[]): string {
    return bytesToString(new Uint8Array(str.map(Number)));
}

export function writeString(str: string): bigint[] {
    return Array.from(stringToBytes(str)).map(BigInt);
}

export function readOptional<T extends t.Object>(value: JSValueOfType<t.Sum<[t.Void, T]>>): JSValueOfType<T> | undefined;
export function readOptional<T extends t.Object, U>(value: JSValueOfType<t.Sum<[t.Void, T]>>, func: (value: JSValueOfType<T>) => U): U | undefined;
export function readOptional(value: JSValueOfType<t.Sum<[t.Void, t.Object]>>, func?: (value: JSValueOfType<t.Object>) => unknown): unknown | undefined {
    if (value.tag === 0) {
        return undefined;
    } else {
        if (func === undefined) {
            return value.value;
        } else {
            return func(value.value);
        }
    }
}

export function writeOptional<T extends t.Object, U>(type: T, value: U | undefined): WriteJSValueOfType<t.Sum<[t.Void, T]>>;
export function writeOptional<T extends t.Object, U>(type: T, value: U | undefined, func: (value: U) => WriteJSValueOfType<T>): WriteJSValueOfType<t.Sum<[t.Void, T]>>;
export function writeOptional(type: t.Object, value: any, func?: (value: unknown) => WriteJSValueOfType<t.Object>): WriteJSValueOfType<t.Sum<[t.Void, t.Object]>> {
    if (value === undefined) {
        return {
            tag: 0,
            type: t.void_,
            value: undefined,
        };
    } else {
        return {
            tag: 1,
            type,
            value: func === undefined ? value : func(value),
        };
    }
}

export const OPTIONAL_NULL: WriteJSValueOfType<t.Sum<[t.Void, t.Object]>> = {
    tag: 0,
    type: t.void_,
    value: undefined,
};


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
    number: Value<t.Number>;
    raw: string;
}

export interface StringLiteralToken extends BaseToken<'string-literal'> {
    string: Value<t.String>;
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

export function tokenToString(token: Token | EOF): string {
    if (token === EOF) {
        return `end of file`;
    } else {
        return `${STRING_TOKEN_NAMES[token.type]} ${getTokenRaw(token)}`;
    }
}

export function getTokenRaw(token: Token): string {
    if (token.type === 'symbol' || token.type === 'keyword') {
        return token.value;
    } else if (token.type === 'identifier') {
        return token.name;
    } else {
        return token.raw;
    }
}

export function tokensToRawString(data: Token[]): string {
    return data.map(getTokenRaw).join(' ');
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
        decls: AnyDeclaration[];
    }

    export interface Value extends BaseExpression<'value'> {
        value: typeof RealValue extends new (...args: any[]) => infer T ? T : never;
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
        // only used for disambiguating overloads
        casts: (Call | undefined)[];
    }

    // blocks

    export interface Block extends BaseExpression<'block'> {
        scope: Scope;
        body: Expression[];
    }

    // declarations

    export interface AttributeData {
        const: boolean;
    }

    export const DEFAULT_ATTRIBUTES: AttributeData = {
        const: false,
    };

    export interface MemberIdentifier extends BaseNode<'member-identifier'> {
        op: MemberOperator;
        value: Identifier;
        member: Identifier;
    }

    export type DeclarationIdentifier = Identifier | MemberIdentifier;

    export function declIdentifierToString(name: DeclarationIdentifier): string {
        if (name.kind === 'identifier') {
            return name.name;
        } else {
            return `${name.value.name}${name.op}${name.member.name}`;
        }
    }

    export type MemberData = {[key: string]: AnyDeclaration};

    export interface BaseDeclaration<Kind extends string> extends BaseExpression<Kind> {
        scope: Scope;
        name: DeclarationIdentifier;
        attributes: AttributeData;
        members: MemberData;
    }

    export interface Parameter<Type extends t.Object = t.Object, Name extends string | undefined = string | undefined> extends BaseNode<'parameter'> {
        attributes: AttributeData;
        members: MemberData;
        type: Type;
        name: Name;
        defaultValue: Expression | undefined;
    }

    export interface VariableDeclaration extends BaseDeclaration<'variable-declaration'> {
        type: t.Object;
        value: Expression | undefined;
    }

    export interface TemplateVariableDeclaration extends BaseDeclaration<'template-variable-declaration'> {
        type: t.Template;
        templateParams: Parameter[];
        varType: Token[];
        varValue: Token[] | undefined;
        instantiations: Map<string, VariableDeclaration>;
    }

    export type AnyVariableDeclaration = VariableDeclaration | TemplateVariableDeclaration;

    export interface FunctionDeclaration extends BaseDeclaration<'function-declaration'> {
        type: t.Function;
        returnType: t.Returnable;
        params: Parameter[];
        body: Expression[];
    }

    export interface TemplateFunctionDeclaration extends BaseDeclaration<'template-function-declaration'> {
        type: t.TemplateFunction;
        templateParams: Parameter[];
        returnType: Token[];
        params: Token[][];
        body: Token[];
        instantiations: Map<string, FunctionDeclaration>;
    }

    export type JSValuesOfParameterList<T extends Parameter[]> = T extends [infer Head extends Parameter, ...infer Tail extends Parameter[]] ? [JSValueOfType<Head['type']>, ...JSValuesOfParameterList<Tail>] : [];

    export type JSFuncForIntrinsicFunctionDeclaration<Params extends Parameter[], ReturnType extends t.Returnable> = ReturnType extends t.Object ? (((...data: JSValuesOfParameterList<Params>) => (RealValue<ReturnType> | WriteJSValueOfType<ReturnType>)) | undefined) : undefined;

    export interface IntrinsicFunctionDeclaration<Params extends Parameter[] = Parameter[], ReturnType extends t.Returnable = t.Returnable> extends BaseDeclaration<'intrinsic-function-declaration'> {
        type: t.Function;
        returnType: ReturnType;
        params: Params;
        jsFunc: JSFuncForIntrinsicFunctionDeclaration<Params, ReturnType>;
        llvmOperator: string;
    }

    export type AnyFunctionDeclaration = FunctionDeclaration | TemplateFunctionDeclaration | IntrinsicFunctionDeclaration;

    export type Declaration = VariableDeclaration | FunctionDeclaration | IntrinsicFunctionDeclaration;
    export type TemplateDeclaration = TemplateVariableDeclaration | TemplateFunctionDeclaration;
    export type AnyDeclaration = Declaration | TemplateDeclaration;

    export function isTemplate(decl: AnyDeclaration): decl is TemplateDeclaration {
        return decl.kind === 'template-variable-declaration' || decl.kind === 'template-function-declaration';
    }

    export function isFunction(decl: AnyDeclaration): decl is AnyFunctionDeclaration {
        return decl.kind === 'function-declaration' || decl.kind === 'template-function-declaration' || decl.kind === 'intrinsic-function-declaration';
    }

    // control flow

    export interface If extends BaseExpression<'if'> {
        condition: Expression;
        ifTrue: Block;
        ifFalse: Block | If | undefined;
    }

    export interface Loop extends BaseExpression<'loop'> {
        body: Block;
    }

    export interface While extends BaseExpression<'while'> {
        condition: Expression;
        body: Block;
    }

    export interface ForIn extends BaseExpression<'for-in'> {
        variable: VariableDeclaration;
        iterator: Expression;
        body: Block;
    }

    export interface Break extends BaseExpression<'break'> {
        value: Expression | undefined;
    }

    export interface Continue extends BaseExpression<'continue'> {
        // empty
    }

    export interface Return extends BaseExpression<'return'> {
        value: Expression | undefined;
    }

    // used while parsing but not in the main tree

    export interface KeywordArgument extends BaseNode<'keyword-argument'> {
        name: Identifier;
        value: Expression;
    }

    export type Argument = Expression | KeywordArgument;

    // combined types

    export interface Module extends BaseNode<'module'> {
        path: string;
        scope: Scope;
        body: Expression[];
        exports: AnyDeclaration[];
    }

    export type Expression = Reference | Value | Member | Call | Block | AnyDeclaration | If | Loop | While | ForIn | Break | Continue | Return;

    export type Node = Identifier | Expression | Parameter | MemberIdentifier | KeywordArgument | Module;

    // scopes

    export type ScopeDeclarationData = AnyVariableDeclaration[] | AnyFunctionDeclaration[];

    export class Scope {

        parent: Scope | undefined;
        variables: Map<string, AnyVariableDeclaration[]>;
        functions: Map<string, AnyFunctionDeclaration[]>;

        constructor(parent?: Scope) {
            this.parent = parent;
            this.variables = new Map();
            this.functions = new Map();
        }

        [DEEP_COPY_SYMBOL](): Scope {
            let out = new Scope(this.parent);
            out.variables = deepCopy(this.variables);
            out.functions = deepCopy(this.functions);
            return out;
        }

        get(name: string): ScopeDeclarationData | undefined {
            let decls = this.variables.get(name);
            if (decls !== undefined) {
                let scope = this.parent;
                while (scope) {
                    let data = scope.variables.get(name);
                    if (data !== undefined) {
                        decls.push(...data);
                    }
                    scope = scope.parent;
                }
                return decls;
            } else {
                let decls = this.functions.get(name);
                if (decls !== undefined) {
                    let scope = this.parent;
                    while (scope) {
                        let data = scope.functions.get(name);
                        if (data !== undefined) {
                            decls.push(...data);
                        }
                        scope = scope.parent;
                    }
                    return decls;
                }
                if (this.parent) {
                    return this.parent.get(name);
                } else {
                    return undefined;
                }
            }
        }

        add(decl: AnyDeclaration): void {
            let name = decl.name;
            let key = declIdentifierToString(decl.name);
            if (name.kind === 'identifier') {
                key = name.name;
            } else {
                let valueName = name.value.name;
                let memberName = name.member.name;
                let variable = this.get(valueName);
                if (variable === undefined) {
                    throw new Error(`Cannot add member '${memberName}' onto nonexistent variable '${valueName}'`);
                }
                if (variable.length !== 1) {
                    throw new Error(`Cannot add member '${memberName}' onto overloaded (${variable.length} overloads) variable '${valueName}'`);
                }
                variable[0].members[memberName] = decl;
            }
            let oldVar = this.variables.get(key);
            if (oldVar !== undefined) {
                if (decl.kind === 'variable-declaration' || decl.kind === 'template-variable-declaration') {
                    oldVar.push(decl);
                } else {
                    throw new Error(`Cannot redeclare '${key}' as a function when it was already declared as a variable`);
                }
                return;
            }
            let oldFunc = this.functions.get(key);
            if (oldFunc !== undefined) {
                if (decl.kind === 'function-declaration' || decl.kind === 'template-function-declaration' || decl.kind === 'intrinsic-function-declaration') {
                    oldFunc.push(decl);
                } else {
                    throw new Error(`Cannot redeclare '${key}' as a variable when it was already declared as a function`);
                }
                return;
            }
            if (decl.kind === 'variable-declaration' || decl.kind === 'template-variable-declaration') {
                this.variables.set(key, [decl]);
            } else {
                this.functions.set(key, [decl]);
            }
        }

    }

    addExtension({
        Class: Scope,
        tag: 1366413666,
        encode(scope, encode) {
            return encode([scope.parent, scope.variables, scope.functions]);
        },
        decode(data: any) {
            let out = new Scope(data[0]);
            out.variables = data[1];
            out.functions = data[2];
            return out;
        },
    });

}

type Parameter = ir.Parameter;
