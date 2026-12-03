import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema/index.js';

export function createDb(url: string) {
  return drizzle(postgres(url), { schema });
}
export type Db = ReturnType<typeof createDb>;

export {
  and,
  asc,
  DrizzleQueryError,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
export { schema };
