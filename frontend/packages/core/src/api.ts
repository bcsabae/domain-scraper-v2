import type { Database, Json } from '@crm/api-types';
import { RPC_ARGS, VIEW_COLUMNS } from './generated/api.gen';

export type { Database, Json };

export type Api = Database['api_v1'];
export type ViewName = keyof Api['Views'];
export type RpcName = keyof Api['Functions'];
export type ViewRow<V extends ViewName> = Api['Views'][V]['Row'];
export type ViewColumn<V extends ViewName> = keyof ViewRow<V> & string;
export type RpcArgs<R extends RpcName> = Api['Functions'][R]['Args'];
export type RpcResult<R extends RpcName> = Api['Functions'][R]['Returns'];

export type Role = 'owner' | 'member' | 'integration' | 'worker';

type ColumnsOf = { readonly [V in ViewName]: readonly ViewColumn<V>[] };
type ArgsOf = { readonly [R in RpcName]: readonly (keyof RpcArgs<R> & string)[] };

export const VIEW_COLUMN_NAMES: ColumnsOf = VIEW_COLUMNS satisfies ColumnsOf;
export const RPC_ARG_NAMES: ArgsOf = RPC_ARGS satisfies ArgsOf;
export const VIEW_NAMES = Object.keys(VIEW_COLUMNS) as ViewName[];
export const RPC_NAMES = Object.keys(RPC_ARGS) as RpcName[];
