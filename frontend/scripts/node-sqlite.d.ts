// @types/node is pinned at 20 here, which predates node:sqlite (the runtime has
// it — Node 24 ships it, behind an experimental warning). Only the surface
// check-db-utf8.ts uses is declared; delete this file when the types catch up.
declare module "node:sqlite" {
  export class StatementSync {
    all(...params: unknown[]): unknown[];
    get(...params: unknown[]): unknown;
    run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
  }
  export class DatabaseSync {
    constructor(path: string, options?: { readOnly?: boolean });
    prepare(sql: string): StatementSync;
    exec(sql: string): void;
    close(): void;
  }
}
