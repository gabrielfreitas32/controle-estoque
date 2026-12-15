// Simulador do banco D1 da Cloudflare em cima do SQLite do Node, só para os testes.
// Imita a API usada pelo sistema: prepare().bind().first()/all()/run() e batch() (tudo ou nada).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const esquema = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'schema.sql'), 'utf8');

export function d1Simulado() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec(esquema);

  class Comando {
    constructor(sql, args = []) { this.sql = sql; this.args = args; }
    bind(...args) {
      // Como no D1 de verdade: undefined não é aceito (pega erros de programação nos testes).
      args.forEach((a, i) => { if (a === undefined) throw new Error(`D1_TYPE_ERROR: Type 'undefined' not supported for value at index ${i}`); });
      return new Comando(this.sql, args);
    }
    _executar() {
      const r = db.prepare(this.sql).run(...this.args);
      return { success: true, results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    }
    async first() { const l = db.prepare(this.sql).get(...this.args); return l ? { ...l } : null; }
    async all() { return { success: true, results: db.prepare(this.sql).all(...this.args).map((l) => ({ ...l })) }; }
    async run() { return this._executar(); }
  }

  return {
    prepare: (sql) => new Comando(sql),
    async batch(comandos) {
      db.exec('BEGIN');
      try {
        const res = comandos.map((c) => c._executar());
        db.exec('COMMIT');
        return res;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    sqlite: db,
  };
}
